package com.thedevvy.studio.bridge

import com.google.gson.Gson
import com.google.gson.JsonArray
import com.google.gson.JsonElement
import com.google.gson.JsonNull
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.google.gson.JsonPrimitive
import java.util.Base64
import java.util.concurrent.CompletableFuture
import java.util.concurrent.CompletionException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * The plugin's side of the messages with the app in a JCEF view: the same protocol as the VS Code
 * extension's webviews (extension/src/protocol.ts, studio/src/platform/host.ts), over JSON instead
 * of postMessage (studio/src/platform/jetbrains.ts). Bytes travel as {"$bytes": "<base64>"}.
 *
 * No IDE classes here: the IDE's answers come through [HostActions], and messages leave through
 * `post` (a JSON string the browser hands to `window.__devvyJbReceive`). Unit-tested (HostBridgeTest).
 */
interface HostActions {
    /**
     * Answer one request from the app ('openDialog', 'saveAs', 'write', 'openExternal', 'store', …).
     * Complete exceptionally with a message the app can show; unknown methods must fail, never hang.
     */
    fun request(method: String, params: JsonObject, bridge: HostBridge): CompletableFuture<Any?>
    /** What every Devvy view shares changed in this one (studio/src/state/panelStorage.ts): pass it on. */
    fun shared(name: String, value: String, bridge: HostBridge) {}
    /** The page is ready for messages. */
    fun ready(bridge: HostBridge) {}
    /** The tools the app installed at run time (your own, packages, tool packs), for the tool tree and search. */
    fun tools(list: JsonArray, bridge: HostBridge) {}
}

class HostBridge(private val actions: HostActions, private val post: (String) -> Unit) {
    @Volatile var isReady = false
        private set
    private val queue = ArrayList<String>()
    private val runs = ConcurrentHashMap<String, CompletableFuture<JsonObject>>()
    private val seq = AtomicLong()
    @Volatile private var disposed = false

    /** A message from the page (the JSON string the page passed to `__devvyJbPost`). Malformed ones are ignored. */
    fun onMessage(json: String) {
        if (disposed || json.length > MAX_MESSAGE) return
        val msg = try { JsonParser.parseString(json) } catch (_: Exception) { return }
        if (!msg.isJsonObject) return
        val o = msg.asJsonObject
        when (o.str("type")) {
            "ready" -> {
                val q: List<String>
                synchronized(queue) { isReady = true; q = ArrayList(queue); queue.clear() }
                q.forEach(post)
                actions.ready(this)
            }
            "request" -> {
                val id = o.str("id") ?: return
                val method = o.str("method") ?: return
                val params = o.get("params")?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
                val future = try { actions.request(method, params, this) } catch (e: Exception) { CompletableFuture.failedFuture(e) }
                future.whenComplete { result, error ->
                    if (error != null) reply(id, false, null, messageOf(error)) else reply(id, true, result, null)
                }
            }
            "shared" -> {
                val name = o.str("name") ?: return
                val value = o.str("value") ?: return
                actions.shared(name, value, this)
            }
            "tools" -> {
                val list = o.get("tools")?.takeIf { it.isJsonArray }?.asJsonArray ?: return
                actions.tools(list, this)
            }
            "runResult" -> {
                val id = o.str("id") ?: return
                runs.remove(id)?.complete(o)
            }
            else -> {}
        }
    }

    /** Send a message to the page; held until the page says it is ready. */
    fun send(msg: JsonObject) {
        if (disposed) return
        val json = msg.toString()
        synchronized(queue) { if (!isReady) { queue += json; return } }
        post(json)
    }

    fun send(type: String, fields: Map<String, Any?> = emptyMap()) {
        val o = JsonObject()
        o.addProperty("type", type)
        for ((k, v) in fields) o.add(k, toJson(v))
        send(o)
    }

    /**
     * Open a tool, optionally with text for its first input or a file (OpenMsg); in a studio's tab,
     * in that studio and section.
     */
    fun open(slug: String, input: String? = null, file: JsonObject? = null, studio: String? = null, section: String? = null) =
        send("open", buildMap {
            put("slug", slug); if (input != null) put("input", input); if (file != null) put("file", file)
            if (studio != null) put("studio", studio); if (section != null) put("section", section)
        })

    /** Show the app's tool search; the tool picked opens with `input` (the IDE's "Run Tool on Selection…"). */
    fun pick(input: String? = null, query: String? = null) =
        send("pick", buildMap { if (input != null) put("input", input); if (query != null) put("query", query) })

    /** The IDE's theme changed. */
    fun theme(dark: Boolean) = send("theme", mapOf("theme" to if (dark) "dark" else "light"))

    /** Run a text tool in the page (RunMsg); completes with the runResult message. */
    fun run(slug: String, text: String): CompletableFuture<JsonObject> {
        val id = "jb${seq.incrementAndGet()}"
        val f = CompletableFuture<JsonObject>()
        runs[id] = f
        send("run", mapOf("id" to id, "slug" to slug, "text" to text))
        return f
    }

    private fun reply(id: String, ok: Boolean, result: Any?, error: String?) {
        val o = JsonObject()
        o.addProperty("type", "reply")
        o.addProperty("id", id)
        o.addProperty("ok", ok)
        if (ok) o.add("result", toJson(result)) else o.addProperty("error", error ?: "The IDE could not do that.")
        // Replies go out even before 'ready': the page asks for secrets and saved data before the app has started.
        if (!disposed) post(o.toString())
    }

    fun dispose() {
        disposed = true
        runs.values.forEach { it.completeExceptionally(IllegalStateException("The Devvy view was closed.")) }
        runs.clear()
        synchronized(queue) { queue.clear() }
    }

    companion object {
        const val BYTES_KEY = "\$bytes"
        /** Larger messages are refused (a file of about 150 MB, as base64). */
        const val MAX_MESSAGE = 200_000_000
        private val gson = Gson()

        fun messageOf(e: Throwable): String {
            val c = if (e is CompletionException && e.cause != null) e.cause!! else e
            return c.message?.takeIf { it.isNotBlank() } ?: "The IDE could not do that."
        }

        /** {"$bytes": base64} */
        fun bytes(b: ByteArray): JsonObject = JsonObject().apply { addProperty(BYTES_KEY, Base64.getEncoder().encodeToString(b)) }

        /** Bytes from the page: {"$bytes": base64}, or a string (its UTF-8). Null when neither. */
        fun bytesOf(v: JsonElement?): ByteArray? = when {
            v == null || v.isJsonNull -> null
            v.isJsonObject && v.asJsonObject.get(BYTES_KEY)?.isJsonPrimitive == true ->
                try { Base64.getDecoder().decode(v.asJsonObject.get(BYTES_KEY).asString) } catch (_: IllegalArgumentException) { null }
            v.isJsonPrimitive && v.asJsonPrimitive.isString -> v.asString.toByteArray(Charsets.UTF_8)
            else -> null
        }

        /** A HostFile for the page: {id, name, bytes, writable}. */
        fun hostFile(id: String, name: String, data: ByteArray, writable: Boolean, path: String? = null): JsonObject = JsonObject().apply {
            addProperty("id", id); addProperty("name", name); add("bytes", bytes(data)); addProperty("writable", writable)
            if (path != null) addProperty("path", path)
        }

        fun toJson(v: Any?): JsonElement = when (v) {
            null, Unit -> JsonNull.INSTANCE
            is JsonElement -> v
            is ByteArray -> bytes(v)
            is String -> JsonPrimitive(v)
            is Number -> JsonPrimitive(v)
            is Boolean -> JsonPrimitive(v)
            is Map<*, *> -> JsonObject().apply { for ((k, x) in v) add(k.toString(), toJson(x)) }
            is Iterable<*> -> JsonArray().apply { for (x in v) add(toJson(x)) }
            is Array<*> -> JsonArray().apply { for (x in v) add(toJson(x)) }
            else -> gson.toJsonTree(v)
        }
    }
}

fun JsonObject.str(key: String): String? = get(key)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString
fun JsonObject.bool(key: String): Boolean = get(key)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isBoolean }?.asBoolean ?: false
fun JsonObject.strings(key: String): List<String> = get(key)?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { e -> e.takeIf { it.isJsonPrimitive }?.asString } ?: emptyList()
