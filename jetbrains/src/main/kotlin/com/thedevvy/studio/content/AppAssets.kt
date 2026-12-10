package com.thedevvy.studio.content

import com.google.gson.JsonObject
import java.net.URI
import java.net.URLDecoder
import java.security.SecureRandom
import java.util.concurrent.ConcurrentHashMap

/**
 * The bundled app, served to JCEF from the plugin's jar on a private https origin
 * (https://devvy.plugin/). Being https makes it a secure context, so Web Crypto, module workers,
 * IndexedDB, WebAssembly and the clipboard work as on the web. Nothing is served over the network:
 * requests to the origin are answered from `/devvy-app/` in the jar (AppResourceHandler).
 *
 * Each view gets its own index.html, carrying its config (`window.__DEVVY_HOST__`), the bridge, a
 * nonce on every script, and a content security policy that lets the page reach only its own origin
 * and the engine on 127.0.0.1: the plugin makes no other network calls, whatever the app holds.
 * Pure functions, unit-tested (AppAssetsTest).
 */
object AppAssets {
    const val ORIGIN = "https://devvy.plugin"
    /** The message router's function the bridge calls (bridge/BrowserBridge.kt). */
    const val QUERY_FUNCTION = "devvyHostQuery"
    const val QUERY_CANCEL = "devvyHostQueryCancel"
    private const val ROOT = "/devvy-app/"

    /** The pages waiting to be served: a token in the address → that view's config. */
    private val pages = ConcurrentHashMap<String, PageConfig>()
    private val random = SecureRandom()

    data class PageConfig(val config: JsonObject, val nonce: String = token())

    fun token(): String {
        val b = ByteArray(18)
        random.nextBytes(b)
        return java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(b)
    }

    /** Register a view's config and get the address to load. Forget it with [forget] when the view closes. */
    fun register(config: JsonObject): String {
        val t = token()
        pages[t] = PageConfig(config)
        return "$ORIGIN/index.html?view=$t"
    }

    fun forget(url: String) { viewToken(url)?.let { pages.remove(it) } }

    fun viewToken(url: String): String? = try {
        URI(url).rawQuery?.split('&')?.firstOrNull { it.startsWith("view=") }?.substringAfter("view=")?.takeIf { Regex("^[A-Za-z0-9_-]{8,64}$").matches(it) }
    } catch (_: Exception) { null }

    fun pageFor(url: String): PageConfig? = viewToken(url)?.let { pages[it] }

    fun isAppUrl(url: String?): Boolean = url != null && (url == ORIGIN || url.startsWith("$ORIGIN/"))

    /**
     * The resource path in the jar for an address on the origin, or null when it is not one or leaves
     * the app folder. "/" is index.html.
     */
    fun resourcePath(url: String): String? {
        if (!isAppUrl(url)) return null
        val raw = try { URI(url).rawPath ?: "/" } catch (_: Exception) { return null }
        val path = try { URLDecoder.decode(raw.replace("+", "%2B"), Charsets.UTF_8) } catch (_: IllegalArgumentException) { return null }
        val rel = path.trimStart('/').ifEmpty { "index.html" }
        if (rel.contains('\\') || rel.contains('\u0000')) return null
        if (rel.split('/').any { it == ".." || it == "." || it.isEmpty() }) return null
        return ROOT + rel
    }

    private val MIME = mapOf(
        "html" to "text/html", "js" to "text/javascript", "mjs" to "text/javascript", "css" to "text/css", "json" to "application/json",
        "map" to "application/json", "wasm" to "application/wasm", "svg" to "image/svg+xml", "png" to "image/png", "jpg" to "image/jpeg",
        "jpeg" to "image/jpeg", "gif" to "image/gif", "webp" to "image/webp", "ico" to "image/x-icon", "avif" to "image/avif",
        "woff" to "font/woff", "woff2" to "font/woff2", "ttf" to "font/ttf", "otf" to "font/otf", "txt" to "text/plain",
        "xml" to "application/xml", "pdf" to "application/pdf", "bcmap" to "application/octet-stream", "pfb" to "application/octet-stream",
        "data" to "application/octet-stream", "zip" to "application/zip", "mp3" to "audio/mpeg", "wav" to "audio/wav", "mp4" to "video/mp4",
        "webm" to "video/webm", "onnx" to "application/octet-stream", "bin" to "application/octet-stream", "webmanifest" to "application/manifest+json",
    )

    fun mimeType(path: String): String = MIME[path.substringAfterLast('.', "").lowercase()] ?: "application/octet-stream"

    /**
     * The page's policy. Scripts: the app's own files, the bootstrap (nonce), eval and WebAssembly (the
     * playgrounds and codecs), workers from blobs. Network: this origin and the engine on 127.0.0.1
     * only, so no call leaves the computer (offline by default).
     */
    fun contentSecurityPolicy(nonce: String): String = listOf(
        "default-src 'self'",
        "script-src 'self' 'nonce-$nonce' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
        "worker-src 'self' blob: data:",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "media-src 'self' data: blob:",
        "connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*",
        "frame-src 'self' blob: data: http://localhost:* http://127.0.0.1:*",
        "child-src 'self' blob: data:",
        "form-action 'none'",
        "base-uri 'self'",
    ).joinToString("; ")

    /** A value as JavaScript inside an inline script (`<` escaped, so `</script>` in a value stays text). */
    fun js(v: String): String = v.replace("<", "\\u003c").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

    /** Runs before the app: its config and the bridge's page side (studio/src/platform/jetbrains.ts uses it). */
    fun bootstrapScript(config: JsonObject): String = """
window.__DEVVY_HOST__ = ${js(config.toString())};
(function () {
  var fn = ${js("\"$QUERY_FUNCTION\"")};
  window.__devvyJbPost = function (json) {
    var q = window[fn];
    if (typeof q !== 'function') { console.error('[devvy] the IDE bridge is not available'); return; }
    q({ request: String(json), persistent: false, onSuccess: function () {}, onFailure: function (code, msg) { console.warn('[devvy] bridge', code, msg); } });
  };
})();
""".trimIndent()

    /** The app's index.html for one view: policy, bootstrap, and the nonce on every script (as extension/src/html.ts). */
    fun buildPage(indexHtml: String, page: PageConfig): String {
        val head = "<script nonce=\"${page.nonce}\">${bootstrapScript(page.config)}</script>"
        var html = indexHtml.replace(Regex("<meta[^>]+http-equiv=[\"']Content-Security-Policy[\"'][^>]*>", RegexOption.IGNORE_CASE), "")
        val m = Regex("<head([^>]*)>", RegexOption.IGNORE_CASE).find(html)
        html = if (m != null) html.substring(0, m.range.last + 1) + "\n" + head + html.substring(m.range.last + 1) else head + html
        html = html.replace(Regex("<script(?![^>]*\\bnonce=)", RegexOption.IGNORE_CASE), "<script nonce=\"${page.nonce}\"")
        return html
    }
}
