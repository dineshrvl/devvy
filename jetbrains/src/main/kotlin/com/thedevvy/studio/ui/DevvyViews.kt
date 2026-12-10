package com.thedevvy.studio.ui

import com.intellij.openapi.application.ApplicationManager
import com.thedevvy.studio.catalog.Recents
import com.thedevvy.studio.engine.EngineManager
import com.thedevvy.studio.settings.DevvySettings
import java.util.concurrent.CopyOnWriteArrayList

/**
 * Every open Devvy view, for what they share (as the extension's liveHosts and sync.ts): a change to
 * the shared state in one view goes to the others; settings and a new engine reload them; the
 * favourites and recent tools feed the tool tree.
 */
object DevvyViews {
    private val views = CopyOnWriteArrayList<DevvyBrowser>()
    private val treeListeners = CopyOnWriteArrayList<() -> Unit>()
    @Volatile private var engineHooked = false

    fun add(v: DevvyBrowser) {
        views += v
        if (!engineHooked) {
            engineHooked = true
            // A new engine (started, restarted on another port, stopped): views reload with its address,
            // as VS Code's do (extension.ts).
            EngineManager.get().addListener(EngineManager.get()) { reloadAll() }
        }
    }
    fun remove(v: DevvyBrowser) { views -= v }
    fun all(): List<DevvyBrowser> = views.toList()

    fun reloadAll() = ApplicationManager.getApplication().invokeLater { views.forEach { it.load() } }

    /** The settings changed: reload every view (hosted or bundled, theme). */
    fun settingsChanged() { reloadAll(); treeChanged() }

    /** Shared state from one view, for the others. */
    fun shared(from: DevvyBrowser, name: String, value: String) {
        for (v in views) if (v !== from && v.project.isDisposed.not()) v.whenReady { it.send("shared", mapOf("name" to name, "value" to value)) }
    }

    // ---- favourites and recent tools (the tool tree) ----

    fun onTreeChange(l: () -> Unit): () -> Unit { treeListeners += l; return { treeListeners -= l } }
    fun treeChanged() = ApplicationManager.getApplication().invokeLater { treeListeners.forEach { it() } }

    fun favorites(): List<String> = DevvySettings.get().state.favorites.toList()

    /** Set the favourites (from the tree or from the app) and tell every view and the tree. */
    fun setFavorites(list: List<String>, from: DevvyBrowser? = null) {
        val clean = list.filter { it.isNotBlank() && it.length <= 120 }.distinct().take(500)
        if (clean == favorites()) return
        DevvySettings.get().state.favorites = clean.toMutableList()
        for (v in views) if (v !== from) v.whenReady { it.send("favorites", mapOf("list" to clean)) }
        treeChanged()
    }

    fun toggleFavorite(slug: String, on: Boolean) = setFavorites(Recents.setFavorite(favorites(), slug, on))

    fun opened(slug: String) {
        if (slug.startsWith("@")) return
        val s = DevvySettings.get().state
        s.recent = Recents.push(s.recent.toList(), slug).toMutableList()
        treeChanged()
    }

    // ---- tool access by role (the app sends its rule: setToolAccess; extension/src/access.ts) ----

    @Volatile var accessRole: com.google.gson.JsonObject? = null
        private set

    fun setAccess(role: com.google.gson.JsonObject?) { accessRole = role; treeChanged() }

    /** Whether the active role may use this tool (access.ts roleAllows). */
    fun allows(tool: String, category: String): Boolean {
        val r = accessRole ?: return true
        val mode = r.get("mode")?.asString ?: return true
        if (mode == "all") return true
        fun list(k: String) = r.get(k)?.takeIf { it.isJsonArray }?.asJsonArray?.map { it.asString }.orEmpty()
        val listed = tool in list("tools") || category in list("categories")
        return if (mode == "allow") listed else !listed
    }

    fun clearRecent() { DevvySettings.get().state.recent = mutableListOf(); treeChanged() }
}
