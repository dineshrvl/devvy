package com.thedevvy.studio.settings

import com.intellij.openapi.components.BaseState
import com.intellij.openapi.components.Service
import com.intellij.openapi.components.SimplePersistentStateComponent
import com.intellij.openapi.components.State
import com.intellij.openapi.components.Storage
import com.intellij.openapi.components.service
import com.thedevvy.studio.Brand

/**
 * The plugin's settings (Settings > Tools > Devvy Studio), kept by the IDE in devvy-studio.xml, with
 * the favourites and recent tools the tool tree shows (the app's own copy of them syncs with these
 * through the bridge's 'favorites' request, as in VS Code).
 */
@Service(Service.Level.APP)
@State(name = "DevvyStudio", storages = [Storage("devvy-studio.xml")])
class DevvySettings : SimplePersistentStateComponent<DevvySettings.S>(S()) {
    class S : BaseState() {
        /** "bundled" (the app in the plugin; the default, works offline) or "hosted" (a company's server). */
        var mode by string("bundled")
        /** The hosted app's https address (hosted mode only); an edition can set it. */
        var hostedUrl by string("")
        /** "auto" follows the IDE's light or dark theme; or "light" / "dark". */
        var theme by string("auto")
        /** Start the engine when a tool needs it (an engine must be installed: bundled, from file, or VS Code's). */
        var engineAutoStart by property(true)
        /** Minutes with no Devvy view open before the engine this IDE started stops; 0: never. */
        var idleStopMinutes by property(15)
        var favorites by list<String>()
        var recent by list<String>()
        /** The last tool run on a selection (offered first). */
        var lastTool by string("")
        /** The tools run on a selection, newest first (offered first in "Run Tool on Selection…"). */
        var selectionRecent by list<String>()
        /**
         * The tools the app installed at run time, as JSON (ui/DevvyCatalog.kt): the tool tree and search
         * show them before the app has loaded.
         */
        var runtimeTools by string("")
    }

    val hosted: Boolean get() = state.mode == "hosted" && hostedAddress() != null

    /** The hosted app's address when set and https; else null (bundled mode is used). */
    fun hostedAddress(): String? = (state.hostedUrl?.takeIf { it.isNotBlank() } ?: Brand.hostedUrl.takeIf { it.isNotBlank() })
        ?.trim()?.takeIf { it.startsWith("https://") && !it.contains(Regex("\\s")) }

    companion object {
        fun get(): DevvySettings = service()
    }
}
