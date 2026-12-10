package com.thedevvy.studio.ui

import com.google.gson.JsonArray
import com.google.gson.JsonParser
import com.thedevvy.studio.catalog.Catalog
import com.thedevvy.studio.catalog.RuntimeTool
import com.thedevvy.studio.catalog.RuntimeTools
import com.thedevvy.studio.settings.DevvySettings

/**
 * The catalogue the native views use: the one bundled at build time plus the tools the app installed
 * at run time (your own, packages added from a folder, tool packs, an edition's own tools), which the
 * app sends over the bridge ('tools', studio/src/platform/hostApp.ts startToolSync). The last list is
 * kept in the plugin's settings, so the tree and search show those tools from the next IDE start on,
 * before any page of the app has loaded.
 */
object DevvyCatalog {
    @Volatile private var cached: Pair<String, Catalog>? = null

    /** The bundled catalogue with the last known run-time tools. */
    fun current(): Catalog {
        val json = DevvySettings.get().state.runtimeTools.orEmpty()
        cached?.let { (k, c) -> if (k == json) return c }
        val c = Catalog.bundled.withRuntime(parse(json))
        cached = json to c
        return c
    }

    fun parse(json: String): List<RuntimeTool> =
        if (json.isBlank()) emptyList() else try { RuntimeTools.parse(JsonParser.parseString(json)) } catch (_: Exception) { emptyList() }

    /** The app's list of run-time tools: kept, and the tree rebuilt, when it changed. */
    fun setRuntime(list: JsonArray?) {
        val tools = RuntimeTools.parse(list)
        val json = com.google.gson.Gson().toJson(tools)
        val s = DevvySettings.get().state
        if (s.runtimeTools == json) return
        s.runtimeTools = json
        DevvyViews.treeChanged()
    }
}
