package com.thedevvy.studio.engine

import com.google.gson.JsonParser
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.PathManager
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.service
import com.intellij.openapi.diagnostic.Logger
import com.intellij.util.io.Decompressor
import com.thedevvy.studio.Brand
import com.thedevvy.studio.settings.DevvySettings
import java.io.File
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.Proxy
import java.net.ServerSocket
import java.net.URI
import java.security.SecureRandom
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

/**
 * The local engine (docs/engine.md) for the plugin's views: the backend that runs the tools a page
 * cannot (requests through its proxy, SSH, Docker, scripts, heavy file tools). Like the VS Code
 * extension's EngineManager, without any download: the plugin works offline.
 *
 * ensure() looks, in order, for:
 * 1. A running engine named in <data dir>/engine.json that answers its health check (the desktop
 *    app's or VS Code's): shared, never stopped from here.
 * 2. An engine copy this plugin unpacked (<IDE system dir>/devvy-engine/<sha12>/): from the engine
 *    bundled in a platform build (checked against the sha256 the build recorded) or from
 *    "Install Engine from File…".
 * 3. A copy the VS Code extension unpacked on this computer (EngineUtil.vsCodeEngineCandidates).
 * Our own engine is started with a fresh key and `--parent-pid`, so it exits with the IDE, and
 * stops after a while with no Devvy view open (idle stop, as in VS Code).
 */
@Service(Service.Level.APP)
class EngineManager : Disposable {
    enum class Source { SHARED, OURS }
    data class Conn(val url: String, val key: String, val source: Source, val version: String? = null, val owner: String? = null)

    private val log = Logger.getInstance(EngineManager::class.java)
    private val listeners = CopyOnWriteArrayList<(Conn?) -> Unit>()
    private val timer = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "Devvy engine").apply { isDaemon = true } }
    @Volatile var current: Conn? = null
        private set
    @Volatile private var child: Process? = null
    @Volatile private var pending: CompletableFuture<Conn?>? = null
    @Volatile private var lastError: String? = null
    private var idleTask: ScheduledFuture<*>? = null
    @Volatile private var views = 0
    @Volatile private var idleSince: Long? = System.currentTimeMillis()

    /** Where this plugin keeps the engine copies it unpacked. */
    val storageDir: File get() = File(PathManager.getSystemPath(), "devvy-engine")

    fun addListener(parent: Disposable, l: (Conn?) -> Unit) {
        listeners += l
        com.intellij.openapi.util.Disposer.register(parent) { listeners -= l }
    }

    private fun set(c: Conn?) {
        val before = current
        current = c
        if (before?.url != c?.url || before?.key != c?.key) listeners.forEach { runCatching { it(c) } }
    }

    /** What the status bar and Settings show. */
    fun statusText(): String = when {
        current?.source == Source.OURS -> "Engine running (started by the IDE)"
        current != null -> "Engine running (shared: ${current?.owner ?: "another app"})"
        pending != null -> "Engine starting…"
        installedBinary() == null -> "No engine installed"
        else -> "Engine stopped" + (lastError?.let { ": $it" } ?: "")
    }

    /** A Devvy view opened or closed (idle stop counts them). */
    fun viewOpened() { views++; idleSince = null }
    fun viewClosed() { views = maxOf(0, views - 1); if (views == 0) idleSince = System.currentTimeMillis() }

    // ---------------------------------------------------------------- finding and starting

    /** An engine to talk to, or null. Starts ours when one is installed and none runs. Off the UI thread. */
    fun ensure(start: Boolean = true): CompletableFuture<Conn?> {
        pending?.let { return it }
        val f = CompletableFuture.supplyAsync({
            discover() ?: if (start) installedBinary()?.let { bin -> try { startEngine(bin) } catch (e: Exception) { lastError = e.message; log.warn("engine start failed", e); null } } else null
        }, ApplicationManager.getApplication()::executeOnPooledThread)
        pending = f
        f.whenComplete { _, _ -> pending = null }
        return f
    }

    /** An engine that is already running and healthy (ours, or another app's from engine.json). Starts nothing. */
    fun discover(): Conn? {
        current?.let { c -> if (probe(c.url).ok) return c }
        val info = EngineUtil.readEngineInfo(EngineUtil.dataDir())
        if (info != null) {
            val p = probe(info.url)
            if (p.ok && (p.api == null || p.api >= EngineUtil.MIN_ENGINE_API)) {
                val ours = child?.let { it.isAlive && it.pid() == info.pid } == true
                val c = Conn(info.url, info.key, if (ours) Source.OURS else Source.SHARED, info.version ?: p.version, info.owner)
                set(c)
                return c
            }
        }
        if (child?.isAlive != true) set(null)
        return null
    }

    /** The engine binary to start: ours (unpacking the bundled one first if needed), else VS Code's copy. */
    fun installedBinary(): File? {
        ourBinary()?.let { return it }
        unpackBundled()?.let { return it }
        return EngineUtil.vsCodeEngineCandidates().firstOrNull()
    }

    private fun ourBinary(): File? {
        val dir = try { JsonParser.parseString(File(storageDir, "current.json").readText()).asJsonObject.get("dir")?.asString } catch (_: Exception) { null } ?: return null
        if (!Regex("^[0-9a-f]{12}$").matches(dir)) return null
        return EngineUtil.findBinary(File(storageDir, dir))
    }

    /** The engine bundled in a platform build, unpacked once (checked against the sha256 the build recorded). */
    @Synchronized
    private fun unpackBundled(): File? {
        val platform = Brand.enginePlatform.ifEmpty { return null }
        if (platform != EngineUtil.platformKey()) return null
        val expected = Brand.engineSha256
        val res = EngineManager::class.java.getResource("/devvy-engine/$platform.zip") ?: return null
        val tmp = File.createTempFile("devvy-engine", ".zip")
        try {
            res.openStream().use { input -> tmp.outputStream().use { input.copyTo(it) } }
            return install(tmp, expected)
        } catch (e: Exception) {
            lastError = e.message
            log.warn("could not unpack the bundled engine", e)
            return null
        } finally { tmp.delete() }
    }

    /**
     * Install an engine zip ("Install Engine from File…", or the bundled one): check its sha256 against
     * `expected`, refuse unsafe entries, unpack into <storage>/<sha12>/ and make it the current copy.
     * Returns the binary. Throws with a message a person can act on.
     */
    @Synchronized
    fun install(zip: File, expected: String): File {
        val actual = EngineUtil.sha256(zip)
        if (!EngineUtil.sha256Matches(actual, expected)) throw IllegalStateException("The engine package is damaged or was changed (checksum ${actual.take(12)}… does not match). Nothing was installed.")
        val dirName = actual.take(12)
        val target = File(storageDir, dirName)
        EngineUtil.findBinary(target)?.let { writeCurrent(dirName); return it }
        EngineUtil.checkEntries(zip)
        val work = File(storageDir, "$dirName.partial")
        work.deleteRecursively()
        work.mkdirs()
        Decompressor.Zip(zip).withZipExtensions().extract(work.toPath())
        EngineUtil.checkTree(work)
        val bin = EngineUtil.findBinary(work) ?: run { work.deleteRecursively(); throw IllegalStateException("This zip holds no Devvy engine (no ${EngineUtil.binaryName()} in it).") }
        bin.setExecutable(true, true)
        target.deleteRecursively()
        if (!work.renameTo(target)) { work.copyRecursively(target, overwrite = true); work.deleteRecursively() }
        writeCurrent(dirName)
        lastError = null
        return EngineUtil.findBinary(target)!!
    }

    private fun writeCurrent(dir: String) {
        storageDir.mkdirs()
        File(storageDir, "current.json").writeText("{\"dir\":\"$dir\"}")
    }

    private fun startEngine(bin: File): Conn? {
        val port = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1")).use { it.localPort }
        val key = ByteArray(32).also { SecureRandom().nextBytes(it) }.let { Base64.getUrlEncoder().withoutPadding().encodeToString(it) }
        val pb = ProcessBuilder(bin.absolutePath, "--port", port.toString(), "--owner", "jetbrains", "--parent-pid", ProcessHandle.current().pid().toString())
            .redirectErrorStream(true)
        pb.environment()["DEVVY_ENGINE_KEY"] = key
        pb.environment().remove("DEVVY_EDITION_UNLOCKED")
        log.info("starting the engine: ${bin.absolutePath} on port $port")
        val p = pb.start()
        child = p
        val ready = CompletableFuture<Conn?>()
        Thread({
            try {
                p.inputStream.bufferedReader().forEachLine { line ->
                    val j = EngineUtil.parseEngineLine(line)
                    if (j?.get("ready")?.asBoolean == true) {
                        val url = j.get("url")?.asString?.trimEnd('/') ?: "http://127.0.0.1:$port"
                        if (EngineUtil.isLocalUrl(url)) ready.complete(Conn(url, key, Source.OURS, j.get("version")?.asString, "jetbrains"))
                    } else if (j?.get("already_running")?.asBoolean == true) {
                        ready.complete(discover())
                    } else if (line.isNotBlank()) log.debug("engine: $line")
                }
            } catch (_: Exception) {}
            if (!ready.isDone) ready.complete(null)
            if (child === p) { child = null; if (current?.source == Source.OURS) set(null) }
        }, "Devvy engine output").apply { isDaemon = true }.start()
        val c = try { ready.get(120, TimeUnit.SECONDS) } catch (_: Exception) { null }
        if (c == null) { p.destroy(); throw IllegalStateException("The engine did not start. See idea.log for its output.") }
        set(c)
        scheduleIdleStop()
        return c
    }

    /** Stop the engine this IDE started (a shared one is left to the app that started it). */
    fun stop(): String {
        val c = current
        if (c != null && c.source != Source.OURS) return "This engine was started by ${c.owner ?: "another app"}. Stop it from there."
        val p = child ?: return "The engine is not running."
        child = null
        p.destroy()
        if (!p.waitFor(8, TimeUnit.SECONDS)) p.destroyForcibly()
        set(null)
        return "The engine stopped."
    }

    fun restart(): CompletableFuture<Conn?> { stop(); return ensure(true) }

    private fun scheduleIdleStop() {
        if (idleTask != null) return
        idleTask = timer.scheduleWithFixedDelay({
            try {
                val minutes = service<DevvySettings>().state.idleStopMinutes
                val c = current ?: return@scheduleWithFixedDelay
                if (!EngineUtil.idleDue(minutes, c.source == Source.OURS && child != null, views, idleSince, System.currentTimeMillis())) return@scheduleWithFixedDelay
                val status = get(c, "/api/engine/status")?.let { JsonParser.parseString(it).asJsonObject }
                if (status != null && EngineUtil.busyReason(status, minutes) != null) return@scheduleWithFixedDelay
                log.info("stopping the engine: no Devvy view for $minutes minutes")
                stop()
            } catch (e: Exception) { log.debug("idle check", e) }
        }, 1, 1, TimeUnit.MINUTES)
    }

    // ---------------------------------------------------------------- talking to it (127.0.0.1 only, never through a proxy)

    fun probe(url: String): EngineUtil.Probe {
        if (!EngineUtil.isLocalUrl(url)) return EngineUtil.Probe(false)
        return try {
            val conn = URI("$url/api/").toURL().openConnection(Proxy.NO_PROXY) as HttpURLConnection
            conn.connectTimeout = 1500; conn.readTimeout = 1500
            val body = conn.inputStream.use { String(it.readBytes()) }
            EngineUtil.parseProbe(conn.responseCode, body)
        } catch (_: Exception) { EngineUtil.Probe(false) }
    }

    private fun get(c: Conn, path: String): String? {
        if (!EngineUtil.isLocalUrl(c.url)) return null
        return try {
            val conn = URI(c.url + path).toURL().openConnection(Proxy.NO_PROXY) as HttpURLConnection
            conn.connectTimeout = 2000; conn.readTimeout = 4000
            conn.setRequestProperty(EngineUtil.KEY_HEADER, c.key)
            if (conn.responseCode !in 200..299) null else conn.inputStream.use { String(it.readBytes()) }
        } catch (_: Exception) { null }
    }

    override fun dispose() {
        idleTask?.cancel(false)
        timer.shutdownNow()
        child?.let { p -> p.destroy(); if (!p.waitFor(3, TimeUnit.SECONDS)) p.destroyForcibly() }
        child = null
    }

    companion object {
        fun get(): EngineManager = service()
    }
}
