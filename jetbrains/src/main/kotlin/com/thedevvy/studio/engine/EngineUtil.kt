package com.thedevvy.studio.engine

import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import java.io.InputStream
import java.net.URI
import java.nio.file.Files
import java.nio.file.Path
import java.security.MessageDigest
import java.util.zip.ZipFile

/**
 * The parts of finding, installing and starting the local engine that need no IDE, ported from the
 * VS Code extension (extension/src/engineUtil.ts; contract: docs/engine.md, backend/engine.py).
 * Unit-tested (EngineUtilTest). Nothing here uses the network: the engine comes bundled in the
 * plugin, from a file the user picks, or from a copy VS Code or the desktop app already installed.
 */
object EngineUtil {
    const val KEY_HEADER = "X-Devvy-Key"
    /** The lowest health-check `api` an engine must report to be used (backend/server.py ENGINE_API). */
    const val MIN_ENGINE_API = 2

    data class EngineInfo(val url: String, val key: String, val pid: Long, val version: String? = null, val owner: String? = null)
    data class Probe(val ok: Boolean, val engine: String? = null, val version: String? = null, val api: Int? = null) {
        val isCurrentEngine: Boolean get() = ok && engine == "devvy" && (api ?: 0) >= MIN_ENGINE_API
    }

    /** The engine's data dir: the same rules as backend/engine.py data_dir() and the extension's dataDir(). */
    fun dataDir(env: Map<String, String> = System.getenv(), os: String = System.getProperty("os.name"), home: String = System.getProperty("user.home")): File {
        env["DEVVY_DATA_DIR"]?.takeIf { it.isNotBlank() }?.let { return File(it) }
        val o = os.lowercase()
        return when {
            o.contains("mac") || o.contains("darwin") -> File(home, "Library/Application Support/Devvy Studio")
            o.contains("win") -> File(env["APPDATA"]?.takeIf { it.isNotBlank() } ?: home, "Devvy Studio")
            else -> File(env["XDG_DATA_HOME"]?.takeIf { it.isNotBlank() } ?: File(home, ".local/share").path, "devvy-studio")
        }
    }

    /** The release platform for this computer (the bundled engine zips are named by it), or null. */
    fun platformKey(os: String = System.getProperty("os.name"), arch: String = System.getProperty("os.arch")): String? {
        val o = os.lowercase()
        val a = arch.lowercase()
        val x64 = a == "amd64" || a == "x86_64" || a == "x64"
        val arm = a == "aarch64" || a == "arm64"
        return when {
            o.contains("win") -> if (x64 || arm) "windows-x64" else null // arm64 Windows runs x64 code
            o.contains("mac") || o.contains("darwin") -> if (arm) "macos-arm64" else if (x64) "macos-x64" else null
            o.contains("linux") -> if (x64) "linux-x64" else null
            else -> null
        }
    }

    fun binaryName(os: String = System.getProperty("os.name")): String = if (os.lowercase().contains("win")) "devvy-engine.exe" else "devvy-engine"

    /** Only a local http address: the key must never go anywhere else, whatever a file says. */
    fun isLocalUrl(url: String): Boolean = try {
        val u = URI(url)
        u.scheme == "http" && (u.host == "127.0.0.1" || u.host == "localhost")
    } catch (_: Exception) { false }

    /** engine.json text as the engine writes it; null when it is not a usable record. */
    fun parseEngineInfo(text: String): EngineInfo? {
        val j = try { JsonParser.parseString(text) } catch (_: Exception) { return null }
        if (!j.isJsonObject) return null
        val o = j.asJsonObject
        val url = o.s("url")?.trimEnd('/') ?: return null
        val key = o.s("key")?.takeIf { it.isNotEmpty() } ?: return null
        val pid = o.get("pid")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asDouble ?: return null
        if (!isLocalUrl(url) || pid <= 0 || pid != Math.floor(pid)) return null
        return EngineInfo(url, key, pid.toLong(), o.s("version"), o.s("owner"))
    }

    /** engine.json of a live engine (its process is running), or null. Does not check its health. */
    fun readEngineInfo(dir: File = dataDir(), alive: (Long) -> Boolean = ::pidAlive): EngineInfo? {
        val f = File(dir, "engine.json")
        val text = try { f.readText() } catch (_: Exception) { return null }
        val info = parseEngineInfo(text) ?: return null
        return if (alive(info.pid)) info else null
    }

    fun pidAlive(pid: Long): Boolean = ProcessHandle.of(pid).map { it.isAlive }.orElse(false)

    /** The health check's answer (GET <url>/api/, no key). */
    fun parseProbe(status: Int, body: String?): Probe {
        if (status !in 200..299) return Probe(false)
        val o = try { JsonParser.parseString(body ?: "").takeIf { it.isJsonObject }?.asJsonObject } catch (_: Exception) { null } ?: return Probe(true)
        return Probe(true, o.s("engine"), o.s("version"), o.get("api")?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asInt)
    }

    /** A JSON line the engine printed on stdout ({"ready":true,…} or {"already_running":true,…}). */
    fun parseEngineLine(line: String): JsonObject? {
        val t = line.trim()
        if (!t.startsWith("{")) return null
        return try { JsonParser.parseString(t).takeIf { it.isJsonObject }?.asJsonObject } catch (_: Exception) { null }
    }

    // ---------------------------------------------------------------- checks and unpacking

    fun sha256(file: File): String = file.inputStream().use { sha256(it) }
    fun sha256(input: InputStream): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(1 shl 16)
        while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    /** Constant-time comparison of two hex digests; false when `expected` is not a sha256. */
    fun sha256Matches(actualHex: String, expected: String): Boolean {
        val hex = Regex("^[0-9a-fA-F]{64}$")
        if (!hex.matches(actualHex) || !hex.matches(expected)) return false
        return MessageDigest.isEqual(actualHex.lowercase().toByteArray(), expected.lowercase().toByteArray())
    }

    /** The expected sha256 written next to a zip (`<zip>.sha256`, or a SHA256SUMS line naming it), or null. */
    fun expectedShaBeside(zip: File): String? {
        val one = File(zip.path + ".sha256")
        val hex = Regex("\\b([0-9a-fA-F]{64})\\b")
        if (one.isFile) hex.find(one.readText())?.let { return it.groupValues[1].lowercase() }
        val sums = File(zip.parentFile, "SHA256SUMS")
        if (sums.isFile) for (line in sums.readLines()) {
            val m = hex.find(line) ?: continue
            if (line.trim().endsWith(zip.name)) return m.groupValues[1].lowercase()
        }
        return null
    }

    /** Why a zip entry name is unsafe to extract (zip-slip), or null when it is fine. */
    fun unsafeEntry(name: String): String? {
        if (name.isEmpty()) return null
        if (name.contains('\u0000')) return "contains a NUL byte"
        val n = name.replace('\\', '/')
        if (n.startsWith("/") || Regex("^[A-Za-z]:").containsMatchIn(n)) return "is an absolute path"
        if (n.split('/').any { it == ".." }) return "leaves the folder (..)"
        return null
    }

    /** Throws when an entry of the zip is unsafe. */
    fun checkEntries(zip: File) {
        ZipFile(zip).use { z ->
            for (e in z.entries()) unsafeEntry(e.name)?.let { why -> throw IllegalStateException("The engine package is unsafe: \"${e.name}\" $why. Nothing was installed.") }
        }
    }

    /** Throws if anything under `root` is, or links to, a path outside it (after extraction). */
    fun checkTree(root: File) {
        val real = root.toPath().toRealPath()
        Files.walk(real).use { s ->
            for (p in s) {
                if (Files.isSymbolicLink(p)) {
                    val target: Path = try { p.toRealPath() } catch (_: Exception) { throw IllegalStateException("The engine package has a broken link: ${real.relativize(p)}.") }
                    if (!target.startsWith(real)) throw IllegalStateException("The engine package links outside its folder: ${real.relativize(p)}.")
                }
            }
        }
    }

    /** The engine binary in an unpacked copy: <dir>/devvy-engine/devvy-engine[.exe], or at its top. */
    fun findBinary(dir: File, os: String = System.getProperty("os.name")): File? {
        val name = binaryName(os)
        return listOf(File(dir, "devvy-engine/$name"), File(dir, name)).firstOrNull { it.isFile }
    }

    // ---------------------------------------------------------------- copies other Devvy apps installed

    /**
     * Engine copies the VS Code extension unpacked (its global storage, `<storage>/engine/current.json`
     * naming the folder in use), in VS Code and the editors built on it. Used as they are: the
     * extension checked each download's sha256 before unpacking it.
     */
    fun vsCodeEngineCandidates(env: Map<String, String> = System.getenv(), os: String = System.getProperty("os.name"), home: String = System.getProperty("user.home")): List<File> {
        val o = os.lowercase()
        val base = when {
            o.contains("mac") -> File(home, "Library/Application Support")
            o.contains("win") -> File(env["APPDATA"] ?: File(home, "AppData/Roaming").path)
            else -> File(env["XDG_CONFIG_HOME"]?.takeIf { it.isNotBlank() } ?: File(home, ".config").path)
        }
        val out = mutableListOf<File>()
        for (editor in listOf("Code", "Code - Insiders", "VSCodium", "Cursor", "Windsurf")) {
            val storage = File(base, "$editor/User/globalStorage/devvy.devvy")
            val rec = File(storage, "engine/current.json")
            val dirName = try { JsonParser.parseString(rec.readText()).asJsonObject.s("dir") } catch (_: Exception) { null } ?: continue
            if (!Regex("^\\d+(\\.\\d+){0,3}([-+][0-9A-Za-z.-]+)?$").matches(dirName)) continue
            findBinary(File(storage, "engine/$dirName"), os)?.let { out += it }
        }
        return out
    }

    // ---------------------------------------------------------------- idle stop (extension/src/idleStop.ts)

    /** Whether to look at the engine's status now: minutes passed with no Devvy view open, and it is ours. */
    fun idleDue(minutes: Int, ours: Boolean, views: Int, idleSince: Long?, now: Long): Boolean {
        if (minutes <= 0 || !ours || views > 0 || idleSince == null) return false
        return now - idleSince >= minutes * 60_000L
    }

    /** Why the engine must keep running though no view is open (GET /api/engine/status), or null when it may stop. */
    fun busyReason(status: JsonObject, minutes: Int): String? {
        val idle = status.get("idle_s")?.takeIf { it.isJsonPrimitive }?.asDouble
        val open = status.get("open")?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
        fun n(k: String) = open.get(k)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asInt ?: 0
        return when {
            idle != null && idle < minutes * 60 -> "it was used recently"
            n("script_runs") > 0 -> "a script is running"
            n("media_jobs_running") > 0 -> "a media job is running"
            n("websockets") > 0 || n("grpc_streams") > 0 -> "a connection is open"
            n("mocks_enabled") > 0 -> "mock APIs are on"
            n("schedules_enabled") > 0 -> "schedules are on"
            else -> null
        }
    }

    private fun JsonObject.s(k: String): String? = get(k)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString
}
