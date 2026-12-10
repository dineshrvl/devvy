package com.thedevvy.studio.content

import com.google.gson.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppAssetsTest {
    @Test fun `addresses map to the app folder in the jar and never out of it`() {
        assertEquals("/devvy-app/index.html", AppAssets.resourcePath("https://devvy.plugin/"))
        assertEquals("/devvy-app/index.html", AppAssets.resourcePath("https://devvy.plugin/index.html?view=abc"))
        assertEquals("/devvy-app/assets/app-1.js", AppAssets.resourcePath("https://devvy.plugin/assets/app-1.js#x"))
        assertEquals("/devvy-app/assets/a b.js", AppAssets.resourcePath("https://devvy.plugin/assets/a%20b.js"))
        for (bad in listOf("https://devvy.plugin/../secret", "https://devvy.plugin/a/%2e%2e/b", "https://devvy.plugin/a//b", "https://devvy.plugin/a\\b",
            "https://other.example/index.html", "http://devvy.plugin/index.html", "https://devvy.plugin.evil/x")) assertNull(bad, AppAssets.resourcePath(bad))
    }

    @Test fun `each view has its own page, forgotten when it closes`() {
        val url = AppAssets.register(JsonObject().apply { addProperty("kind", "jetbrains"); addProperty("view", "tool"); addProperty("tool", "json-tools") })
        assertTrue(url.startsWith("https://devvy.plugin/index.html?view="))
        val page = AppAssets.pageFor(url)
        assertNotNull(page)
        assertEquals("json-tools", page!!.config.get("tool").asString)
        assertNull(AppAssets.pageFor("https://devvy.plugin/index.html?view=guess-me-12345"))
        AppAssets.forget(url)
        assertNull(AppAssets.pageFor(url))
    }

    @Test fun `the page gets its config, the bridge and a nonce on every script`() {
        val page = AppAssets.PageConfig(JsonObject().apply { addProperty("kind", "jetbrains"); addProperty("name", "</script><script>alert(1)</script>") }, nonce = "N0NCE")
        val html = AppAssets.buildPage(
            """<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><script type="module" src="./assets/a.js"></script></head><body><script>x()</script></body></html>""",
            page,
        )
        assertFalse(html.contains("default-src *"))
        assertTrue(html.indexOf("window.__DEVVY_HOST__") < html.indexOf("./assets/a.js"))
        assertTrue(html.contains("""<script nonce="N0NCE" type="module" src="./assets/a.js">"""))
        assertTrue(html.contains("""<script nonce="N0NCE">x()</script>"""))
        assertFalse(html.contains("</script><script>alert(1)"))
        assertTrue(html.contains("devvyHostQuery"))
    }

    @Test fun `the policy lets the page reach only its origin and the engine on this computer`() {
        val csp = AppAssets.contentSecurityPolicy("abc")
        val connect = csp.split("; ").first { it.startsWith("connect-src") }
        assertEquals("connect-src 'self' data: blob: http://127.0.0.1:* http://localhost:* ws://127.0.0.1:* ws://localhost:*", connect)
        assertFalse(csp.contains("https:"))
        assertTrue(csp.contains("'nonce-abc'"))
        assertFalse(csp.split("; ").first { it.startsWith("script-src") }.contains("unsafe-inline"))
    }

    @Test fun `mime types`() {
        assertEquals("text/javascript", AppAssets.mimeType("/devvy-app/a.mjs"))
        assertEquals("application/wasm", AppAssets.mimeType("/devvy-app/codec.WASM"))
        assertEquals("application/octet-stream", AppAssets.mimeType("/devvy-app/LICENSE"))
    }
}
