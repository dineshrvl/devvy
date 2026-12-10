package com.thedevvy.studio.settings

import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.ActionPlaces
import com.intellij.openapi.actionSystem.ex.ActionUtil
import com.intellij.openapi.options.BoundConfigurable
import com.intellij.openapi.ui.DialogPanel
import com.intellij.ui.dsl.builder.AlignX
import com.intellij.ui.dsl.builder.bindIntText
import com.intellij.ui.dsl.builder.bindItem
import com.intellij.ui.dsl.builder.bindSelected
import com.intellij.ui.dsl.builder.bindText
import com.intellij.ui.dsl.builder.panel
import com.intellij.ui.dsl.builder.MutableProperty
import com.thedevvy.studio.Brand
import com.thedevvy.studio.engine.EngineManager
import com.thedevvy.studio.ui.DevvyViews

/** Settings > Tools > Devvy Studio: where the app comes from, the theme, and the engine. */
class DevvyConfigurable : BoundConfigurable(Brand.name) {
    private val s get() = DevvySettings.get().state

    override fun createPanel(): DialogPanel = panel {
        group("App") {
            buttonsGroup {
                row { radioButton("Bundled in the plugin (works offline)", "bundled") }
                row { radioButton("Hosted on a server", "hosted") }
            }.bind(MutableProperty({ s.mode ?: "bundled" }, { s.mode = it }), String::class.java)
            row("Hosted address:") {
                textField().align(AlignX.FILL).bindText({ s.hostedUrl ?: "" }, { s.hostedUrl = it.trim() })
                    .comment("https only. Used only when \"Hosted on a server\" is chosen; ${if (Brand.hostedUrl.isNotEmpty()) "your edition's address is ${Brand.hostedUrl}" else "the plugin then loads that page instead of its bundled copy"}.")
            }
            row("Theme:") {
                comboBox(listOf("auto", "light", "dark")).bindItem({ s.theme ?: "auto" }, { s.theme = it ?: "auto" })
                    .comment("auto follows the IDE's light or dark theme.")
            }
        }
        group("Engine") {
            row { label(EngineManager.get().statusText()) }
            row { checkBox("Start the engine when a tool needs it").bindSelected({ s.engineAutoStart }, { s.engineAutoStart = it }) }
            row("Stop after") {
                intTextField(0..1440).bindIntText({ s.idleStopMinutes }, { s.idleStopMinutes = it })
                label("minutes with no view open (0: never)")
            }
            row {
                button("Install Engine from File…") { run("Devvy.InstallEngine") }
                button("Start") { run("Devvy.EngineStart") }
                button("Stop") { run("Devvy.EngineStop") }
            }
            row { comment("The plugin makes no network calls: the engine comes bundled in a platform build, from a file you pick, or from the copy the VS Code extension or the desktop app installed.") }
        }
    }

    private fun run(id: String) {
        val action = ActionManager.getInstance().getAction(id) ?: return
        ActionUtil.invokeAction(action, com.intellij.openapi.actionSystem.DataContext.EMPTY_CONTEXT, ActionPlaces.UNKNOWN, null, null)
    }

    override fun apply() {
        super.apply()
        DevvyViews.settingsChanged()
    }
}
