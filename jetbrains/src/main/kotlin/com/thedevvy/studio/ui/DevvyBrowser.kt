package com.thedevvy.studio.ui

import com.google.gson.JsonObject
import com.google.gson.JsonPrimitive
import com.intellij.ide.BrowserUtil
import com.intellij.ide.plugins.PluginManager
import com.intellij.ide.ui.LafManagerListener
import com.intellij.openapi.Disposable
import com.intellij.openapi.application.ApplicationInfo
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Disposer
import com.intellij.ui.JBColor
import com.intellij.ui.jcef.JBCefApp
import com.intellij.ui.jcef.JBCefBrowser
import com.intellij.util.ui.JBUI
import com.thedevvy.studio.Brand
import com.thedevvy.studio.bridge.HostBridge
import com.thedevvy.studio.content.AppAssets
import com.thedevvy.studio.content.AppRequestHandler
import com.thedevvy.studio.engine.EngineManager
import com.thedevvy.studio.settings.DevvySettings
import org.cef.browser.CefBrowser
import org.cef.browser.CefFrame
import org.cef.browser.CefMessageRouter
import org.cef.callback.CefQueryCallback
import org.cef.handler.CefLoadHandlerAdapter
import org.cef.handler.CefMessageRouterHandlerAdapter
import org.cef.network.CefRequest
import java.awt.BorderLayout
import java.net.URI
import javax.swing.JComponent
import javax.swing.JPanel

/**
 * What a Devvy view shows: `panel` the whole app (Open Devvy Studio), `tool` one tool in its own
 * editor tab (the app without its chrome), as the VS Code extension's panel and tool tabs. With
 * `studio`: the tab is that studio's, opened on `tool` in `section` (where search and the tree place it).
 */
data class ViewSpec(val view: String, val tool: String? = null, val instance: String? = null, val studio: String? = null, val section: String? = null)

/**
 * One JCEF view of the app with its bridge (HostBridge ↔ studio/src/platform/jetbrains.ts).
 *
 * Bundled mode: the page is served from the jar on https://devvy.plugin (content/AppAssets.kt) with
 * its config and the bridge in index.html. Hosted mode: the company's page is loaded with
 * `?devvy-host=jetbrains` and the bridge function is bound as it starts loading.
 * The message router answers only the main frame on the view's own origin: frames inside the app
 * (sandboxed previews of user code) cannot reach the IDE.
 */
class DevvyBrowser(val project: Project, val spec: ViewSpec) : Disposable {
    private val panel = JPanel(BorderLayout())
    val component: JComponent get() = panel
    var browser: JBCefBrowser? = null
        private set
    lateinit var bridge: HostBridge
        private set
    private var router: CefMessageRouter? = null
    private var url: String? = null
    private val hostedUrl: String? = DevvySettings.get().let { if (it.hosted) it.hostedAddress() else null }

    init {
        if (!JBCefApp.isSupported()) {
            panel.add(NoJcefPanel(project), BorderLayout.CENTER)
        } else {
            create()
        }
        DevvyViews.add(this)
        EngineManager.get().viewOpened()
        ApplicationManager.getApplication().messageBus.connect(this).subscribe(LafManagerListener.TOPIC, LafManagerListener {
            if (::bridge.isInitialized) bridge.theme(!JBColor.isBright())
        })
    }

    private fun create() {
        val b = JBCefBrowser.createBuilder().setEnableOpenDevToolsMenuItem(ApplicationManager.getApplication().isInternal).build()
        browser = b
        Disposer.register(this, b)
        val origin = hostedUrl?.let { originOf(it) } ?: AppAssets.ORIGIN
        val r = CefMessageRouter.create(CefMessageRouter.CefMessageRouterConfig(AppAssets.QUERY_FUNCTION, AppAssets.QUERY_CANCEL))
        r.addHandler(object : CefMessageRouterHandlerAdapter() {
            override fun onQuery(browser: CefBrowser?, frame: CefFrame?, queryId: Long, request: String?, persistent: Boolean, callback: CefQueryCallback?): Boolean {
                // Only the app's own page, never a frame inside it.
                if (frame?.isMain != true || originOf(frame.url ?: "") != origin || request == null) { callback?.failure(403, "Not allowed"); return true }
                callback?.success("")
                if (::bridge.isInitialized) bridge.onMessage(request)
                return true
            }
        }, true)
        b.jbCefClient.cefClient.addMessageRouter(r)
        router = r
        b.jbCefClient.addRequestHandler(AppRequestHandler(
            alsoAllowed = { u -> hostedUrl != null && originOf(u) == origin },
            onNavigateAway = { u -> if (u.startsWith("https://") || u.startsWith("mailto:")) BrowserUtil.browse(u); true },
        ), b.cefBrowser)
        if (hostedUrl != null) {
            b.jbCefClient.addLoadHandler(object : CefLoadHandlerAdapter() {
                override fun onLoadStart(browser: CefBrowser?, frame: CefFrame?, transitionType: CefRequest.TransitionType?) {
                    if (frame?.isMain == true && originOf(frame.url ?: "") == origin) frame.executeJavaScript(hostedBridgeScript(), frame.url, 0)
                }
            }, b.cefBrowser)
        }
        b.setPageBackgroundColor(if (JBColor.isBright()) "#ffffff" else "#1e1f22")
        panel.add(b.component, BorderLayout.CENTER)
        load()
    }

    /** (Re)load the page with the current settings and engine. */
    fun load() {
        val b = browser ?: return
        if (::bridge.isInitialized) bridge.dispose()
        bridge = HostBridge(IdeHostActions(project, this)) { json -> post(json) }
        url?.let { AppAssets.forget(it) }
        val u = if (hostedUrl != null) withHostParam(hostedUrl) else AppAssets.register(config())
        url = u
        b.loadURL(u)
    }

    /** Run `cb` once the page is ready (now, if it is). */
    fun whenReady(cb: (HostBridge) -> Unit) {
        if (::bridge.isInitialized && bridge.isReady) { cb(bridge); return }
        pendingReady += cb
    }
    internal val pendingReady = mutableListOf<(HostBridge) -> Unit>()

    /** IdeHostActions calls this when the page said 'ready'. */
    internal fun ready() {
        val cbs = pendingReady.toList()
        pendingReady.clear()
        cbs.forEach { runCatching { it(bridge) } }
    }

    private fun post(json: String) {
        val b = browser ?: return
        if (b.isDisposed) return
        val js = "window.__devvyJbReceive && window.__devvyJbReceive(${JsonPrimitive(json)})"
        b.cefBrowser.executeJavaScript(js, b.cefBrowser.url ?: AppAssets.ORIGIN, 0)
    }

    /** window.__DEVVY_HOST__ for the bundled page. The engine's key goes only to this page (our own origin). */
    private fun config(): JsonObject = JsonObject().apply {
        addProperty("kind", "jetbrains")
        addProperty("view", spec.view)
        spec.tool?.let { addProperty("tool", it) }
        spec.instance?.let { addProperty("instance", it) }
        spec.studio?.let { addProperty("studio", it) }
        spec.section?.let { addProperty("section", it) }
        addProperty("theme", DevvySettings.get().state.theme ?: "auto")
        addProperty("ideTheme", if (JBColor.isBright()) "light" else "dark")
        addProperty("offline", true)
        EngineManager.get().current?.let { c -> addProperty("backendUrl", c.url); addProperty("engineKey", c.key) }
        add("editor", JsonObject().apply {
            addProperty("name", ApplicationInfo.getInstance().fullApplicationName)
            addProperty("version", ApplicationInfo.getInstance().fullVersion)
            PluginManager.getPluginByClass(DevvyBrowser::class.java)?.version?.let { addProperty("extension", it) }
        })
    }


    override fun dispose() {
        DevvyViews.remove(this)
        EngineManager.get().viewClosed()
        if (::bridge.isInitialized) bridge.dispose()
        url?.let { AppAssets.forget(it) }
        router?.let { r -> browser?.takeIf { !it.isDisposed }?.jbCefClient?.cefClient?.removeMessageRouter(r); r.dispose() }
    }

    companion object {
        fun originOf(url: String): String? = try {
            val u = URI(url)
            if (u.scheme == null || u.host == null) null else "${u.scheme}://${u.host}${if (u.port != -1) ":${u.port}" else ""}"
        } catch (_: Exception) { null }

        fun withHostParam(url: String): String = url + (if (url.contains('?')) "&" else "?") + "devvy-host=jetbrains"

        /** The bridge for a hosted page (it cannot be put in a page the plugin does not serve). */
        fun hostedBridgeScript(): String = AppAssets.bootstrapScript(JsonObject()).substringAfter("\n")

        val background get() = JBUI.CurrentTheme.ToolWindow.background()
    }
}
