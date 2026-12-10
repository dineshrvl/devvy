package com.thedevvy.studio.bridge

import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * The app's saved data, kept by the plugin in the Devvy data folder (the one the engine, the desktop
 * app and the VS Code extension use), so it needs no engine and outlives the plugin and the IDE's
 * browser storage. The same rules as the extension's (extension/src/userStore.ts): every item carries
 * the time it was last changed and the newer one wins; a deletion is an item with a null value.
 * Its own file (jetbrains-saved-data.json), so it never races VS Code writing its file; the engine's
 * database is what all of them share (studio/src/platform/persist.ts).
 */
class UserStore(private val dir: File) {
    val file: File get() = File(dir, FILE)
    private var items: LinkedHashMap<String, JsonObject>? = null

    @Synchronized
    private fun load(): LinkedHashMap<String, JsonObject> {
        items?.let { return it }
        val out = LinkedHashMap<String, JsonObject>()
        if (file.isFile) {
            try {
                val root = JsonParser.parseString(file.readText()).asJsonObject
                root.getAsJsonObject("items")?.entrySet()?.forEach { (k, v) -> if (v.isJsonObject) out[k] = v.asJsonObject }
            } catch (_: Exception) {
                // A damaged file is kept aside, never overwritten silently.
                runCatching { file.renameTo(File(dir, "$FILE.damaged-${System.currentTimeMillis()}")) }
            }
        }
        items = out
        return out
    }

    @Synchronized
    fun list(): JsonArray = JsonArray().apply { load().values.forEach { add(it) } }

    /** Take the newer of each item; returns how many changed. Written to disk before it returns. */
    @Synchronized
    fun put(incoming: JsonArray): Int {
        val all = load()
        var n = 0
        for (e in incoming) {
            if (!e.isJsonObject) continue
            val it = e.asJsonObject
            val ns = it.str("ns") ?: continue
            val key = it.str("key") ?: continue
            val updated = it.get("updated")?.takeIf { u -> u.isJsonPrimitive && u.asJsonPrimitive.isNumber }?.asDouble ?: continue
            val id = "$ns/$key"
            val have = all[id]?.get("updated")?.asDouble
            if (have != null && have >= updated) continue
            all[id] = JsonObject().apply {
                addProperty("ns", ns); addProperty("key", key)
                add("value", it.get("value") ?: JsonNull.INSTANCE)
                add("updated", it.get("updated"))
            }
            n++
        }
        if (n > 0) save()
        return n
    }

    /** One whole write, to a temporary file first, so a crash never leaves half a file. */
    private fun save() {
        dir.mkdirs()
        val root = JsonObject().apply {
            addProperty("version", 1)
            add("items", JsonObject().apply { items!!.forEach { (k, v) -> add(k, v) } })
        }
        val tmp = File(dir, "$FILE.${ProcessHandle.current().pid()}.tmp")
        tmp.writeText(root.toString())
        runCatching { tmp.setReadable(false, false); tmp.setReadable(true, true); tmp.setWritable(false, false); tmp.setWritable(true, true) }
        Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE)
    }

    /** The page's requests: {op: 'get'} or {op: 'put', items}. */
    fun handle(params: JsonObject): JsonElement = when (params.str("op")) {
        "get" -> JsonObject().apply { add("items", list()) }
        "put" -> JsonObject().apply { addProperty("saved", put(params.get("items")?.takeIf { it.isJsonArray }?.asJsonArray ?: JsonArray())) }
        else -> throw IllegalArgumentException("Unknown store request")
    }

    companion object { const val FILE = "jetbrains-saved-data.json" }
}
