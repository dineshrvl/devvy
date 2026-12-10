package com.thedevvy.studio.content

import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.callback.CefCallback
import org.cef.handler.CefRequestHandlerAdapter
import org.cef.handler.CefResourceHandler
import org.cef.handler.CefResourceRequestHandler
import org.cef.handler.CefResourceRequestHandlerAdapter
import org.cef.misc.BoolRef
import org.cef.misc.IntRef
import org.cef.misc.StringRef
import org.cef.network.CefRequest
import org.cef.network.CefResponse

/**
 * Answers requests to https://devvy.plugin/ from the jar (AppAssets): index.html with the view's
 * config and policy, everything else as it was built. Requests elsewhere are left to Chromium, and
 * the page's policy allows none but the engine on 127.0.0.1.
 */
class AppResourceHandler(private val url: String) : CefResourceHandler {
    private var data: ByteArray = ByteArray(0)
    private var status = 200
    private var mime = "text/plain"
    private var csp: String? = null
    private var offset = 0

    override fun processRequest(request: CefRequest, callback: CefCallback): Boolean {
        val path = AppAssets.resourcePath(url)
        val bytes = path?.let { AppResourceHandler::class.java.getResourceAsStream(it)?.use { s -> s.readBytes() } }
        if (path == null || bytes == null) {
            status = 404; data = "Not found".toByteArray(); mime = "text/plain"
        } else if (path.endsWith("/index.html")) {
            val page = AppAssets.pageFor(url)
            if (page == null) {
                // An address without a live view (a reload after the view's config was let go): nothing to show.
                status = 410; mime = "text/plain"; data = "This Devvy view was closed. Reopen it from the IDE.".toByteArray()
            } else {
                mime = "text/html"
                csp = AppAssets.contentSecurityPolicy(page.nonce)
                data = AppAssets.buildPage(String(bytes, Charsets.UTF_8), page).toByteArray(Charsets.UTF_8)
            }
        } else {
            mime = AppAssets.mimeType(path)
            data = bytes
        }
        callback.Continue()
        return true
    }

    override fun getResponseHeaders(response: CefResponse, responseLength: IntRef, redirectUrl: StringRef) {
        response.status = status
        response.mimeType = mime
        response.setHeaderByName("Cache-Control", "no-store", true)
        response.setHeaderByName("X-Content-Type-Options", "nosniff", true)
        // Cross-origin isolation is not needed; the app's workers and wasm come from this origin.
        csp?.let { response.setHeaderByName("Content-Security-Policy", it, true) }
        responseLength.set(data.size)
    }

    override fun readResponse(dataOut: ByteArray, bytesToRead: Int, bytesRead: IntRef, callback: CefCallback): Boolean {
        if (offset >= data.size) { bytesRead.set(0); return false }
        val n = minOf(bytesToRead, data.size - offset)
        System.arraycopy(data, offset, dataOut, 0, n)
        offset += n
        bytesRead.set(n)
        return true
    }

    override fun cancel() { data = ByteArray(0) }
}

/** The request handler a Devvy browser gets: the app's origin is served from the jar. */
class AppRequestHandler(
    /** Other pages the view may show (the hosted app's origin, in hosted mode). */
    private val alsoAllowed: (String) -> Boolean,
    private val onNavigateAway: (String) -> Boolean,
) : CefRequestHandlerAdapter() {
    override fun getResourceRequestHandler(
        browser: CefBrowser?, frame: CefFrame?, request: CefRequest, isNavigation: Boolean, isDownload: Boolean,
        requestInitiator: String?, disableDefaultHandling: BoolRef?,
    ): CefResourceRequestHandler? {
        if (!AppAssets.isAppUrl(request.url)) return null
        return object : CefResourceRequestHandlerAdapter() {
            override fun getResourceHandler(browser: CefBrowser?, frame: CefFrame?, request: CefRequest): CefResourceHandler =
                AppResourceHandler(request.url)
        }
    }

    /**
     * The main frame never leaves the app: a link to another site opens in the system browser
     * (onNavigateAway, https only), and the view stays where it is.
     */
    override fun onBeforeBrowse(browser: CefBrowser?, frame: CefFrame?, request: CefRequest, userGesture: Boolean, isRedirect: Boolean): Boolean {
        val url = request.url ?: return true
        if (frame?.isMain != true) return false
        if (AppAssets.isAppUrl(url) || alsoAllowed(url) || url.startsWith("devtools:") || url == "about:blank") return false
        return onNavigateAway(url)
    }
}
