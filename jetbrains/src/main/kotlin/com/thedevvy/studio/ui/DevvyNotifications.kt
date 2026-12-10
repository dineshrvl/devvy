package com.thedevvy.studio.ui

import com.intellij.ide.BrowserUtil
import com.intellij.notification.NotificationAction
import com.intellij.notification.NotificationGroupManager
import com.intellij.notification.NotificationType
import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.ActionPlaces
import com.intellij.openapi.actionSystem.ex.ActionUtil
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.ui.components.JBLabel
import com.intellij.util.ui.JBUI
import com.intellij.util.ui.UIUtil
import com.thedevvy.studio.Brand
import com.thedevvy.studio.settings.DevvySettings
import java.awt.GridBagConstraints
import java.awt.GridBagLayout
import javax.swing.JButton
import javax.swing.JPanel

/** The IDE's notifications for the plugin (group "Devvy Studio", or the edition's name, in Settings > Notifications). */
object DevvyNotifications {
    private fun group() = NotificationGroupManager.getInstance().getNotificationGroup(Brand.name)

    fun info(project: Project?, text: String, action: NotificationAction? = null) {
        val n = group().createNotification(text, NotificationType.INFORMATION)
        action?.let { n.addAction(it) }
        n.notify(project)
    }

    fun error(project: Project?, text: String) = group().createNotification(text, NotificationType.ERROR).notify(project)

    /** A tool needs the engine and none can start: say how to get one (no download: the plugin is offline). */
    fun noEngine(project: Project?) {
        val n = group().createNotification(
            "${Brand.shortName} engine is not running",
            "This tool needs the engine, which runs only on this computer. Install it from a file your team provides, or start it in Settings.",
            NotificationType.WARNING,
        )
        n.addAction(NotificationAction.createSimpleExpiring("Install Engine from File…") { runAction("Devvy.InstallEngine", project) })
        n.addAction(NotificationAction.createSimple("Settings") { com.intellij.openapi.options.ShowSettingsUtil.getInstance().showSettingsDialog(project, Brand.name) })
        n.notify(project)
    }

    fun runAction(id: String, project: Project?) {
        val a = ActionManager.getInstance().getAction(id) ?: return
        val ctx = if (project != null) com.intellij.openapi.actionSystem.impl.SimpleDataContext.getProjectContext(project) else com.intellij.openapi.actionSystem.DataContext.EMPTY_CONTEXT
        ActionUtil.invokeAction(a, ctx, ActionPlaces.NOTIFICATION, null, null)
    }
}

/**
 * Shown instead of a view when the IDE has no JCEF (remote development / Gateway's thin client, or
 * an IDE runtime without it). The hosted app, when one is set, can open in the system browser; the
 * bundled app needs JCEF.
 */
class NoJcefPanel(project: Project) : JPanel(GridBagLayout()) {
    init {
        border = JBUI.Borders.empty(16)
        val c = GridBagConstraints().apply { gridx = 0; gridy = 0; insets = JBUI.insets(4) }
        add(JBLabel("<html><b>${Brand.name} needs the IDE's embedded browser (JCEF)</b></html>"), c)
        c.gridy++
        add(JBLabel("<html>This IDE runs without it (remote development, or a runtime without JCEF).<br>" +
            "Switch the IDE runtime to one with JCEF (Help > Find Action > Choose Boot Java Runtime), or use ${Brand.shortName} in a browser.</html>").apply { foreground = UIUtil.getContextHelpForeground() }, c)
        val hosted = DevvySettings.get().hostedAddress()
        if (hosted != null) {
            c.gridy++
            add(JButton("Open in the System Browser").apply { addActionListener { BrowserUtil.browse(hosted) } }, c)
        } else {
            c.gridy++
            add(JButton("How to Get JCEF").apply {
                addActionListener { Messages.showInfoMessage(project, "Choose a boot runtime with JCEF: Help > Find Action > \"Choose Boot Java Runtime for the IDE\", pick a JetBrains Runtime with JCEF, and restart.", Brand.name) }
            }, c)
        }
    }
}
