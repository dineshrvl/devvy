package com.thedevvy.studio.ui

import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.DefaultActionGroup
import com.intellij.openapi.actionSystem.impl.SimpleDataContext
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.ui.popup.ListPopup
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.StatusBar
import com.intellij.openapi.wm.StatusBarWidget
import com.intellij.openapi.wm.StatusBarWidgetFactory
import com.thedevvy.studio.Brand
import com.thedevvy.studio.engine.EngineManager

/** The status bar's engine item: running or not; click for Start, Stop, Install from File, Settings. */
class EngineStatusWidgetFactory : StatusBarWidgetFactory {
    override fun getId(): String = ID
    override fun getDisplayName(): String = "${Brand.shortName} Engine"
    override fun isAvailable(project: Project): Boolean = true
    override fun createWidget(project: Project): StatusBarWidget = EngineStatusWidget(project)
    override fun canBeEnabledOn(statusBar: StatusBar): Boolean = true
    companion object { const val ID = "DevvyEngineStatus" }
}

class EngineStatusWidget(private val project: Project) : StatusBarWidget, StatusBarWidget.MultipleTextValuesPresentation {
    private var bar: StatusBar? = null
    private val disposable = Disposer.newDisposable()

    override fun ID(): String = EngineStatusWidgetFactory.ID
    override fun getPresentation(): StatusBarWidget.WidgetPresentation = this

    override fun install(statusBar: StatusBar) {
        bar = statusBar
        EngineManager.get().addListener(disposable) { ApplicationManager.getApplication().invokeLater { bar?.updateWidget(ID()) } }
    }

    override fun getSelectedValue(): String = "${Brand.shortName}: " + if (EngineManager.get().current != null) "engine on" else "engine off"
    override fun getTooltipText(): String = EngineManager.get().statusText()

    override fun getPopup(): ListPopup {
        val am = ActionManager.getInstance()
        val group = DefaultActionGroup(listOfNotNull(am.getAction("Devvy.EngineStart"), am.getAction("Devvy.EngineStop"), am.getAction("Devvy.InstallEngine"), am.getAction("Devvy.OpenStudio"), am.getAction("Devvy.RequestTool")))
        return JBPopupFactory.getInstance().createActionGroupPopup("${Brand.shortName} Engine", group, SimpleDataContext.getProjectContext(project),
            JBPopupFactory.ActionSelectionAid.SPEEDSEARCH, true)
    }

    override fun dispose() { Disposer.dispose(disposable); bar = null }
}
