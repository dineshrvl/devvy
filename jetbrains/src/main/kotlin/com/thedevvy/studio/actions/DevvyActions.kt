package com.thedevvy.studio.actions

import com.intellij.ide.BrowserUtil
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.CommonDataKeys
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.editor.Editor
import com.intellij.openapi.fileChooser.FileChooser
import com.intellij.openapi.fileChooser.FileChooserDescriptor
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.progress.ProgressManager
import com.intellij.openapi.progress.Task
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.Messages
import com.intellij.openapi.ui.popup.JBPopupFactory
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.ui.ColoredListCellRenderer
import com.intellij.ui.SimpleTextAttributes
import com.thedevvy.studio.Brand
import com.thedevvy.studio.bridge.HostBridge
import com.thedevvy.studio.catalog.Recents
import com.thedevvy.studio.catalog.SelectionTools
import com.thedevvy.studio.catalog.FileTool
import com.thedevvy.studio.catalog.FileTools
import com.thedevvy.studio.catalog.ToolSearch
import com.thedevvy.studio.engine.EngineManager
import com.thedevvy.studio.engine.EngineUtil
import com.thedevvy.studio.settings.DevvySettings
import com.thedevvy.studio.ui.DevvyCatalog
import com.thedevvy.studio.ui.DevvyEditors
import com.thedevvy.studio.ui.DevvyIcons
import com.thedevvy.studio.ui.DevvyNotifications
import com.thedevvy.studio.ui.DevvyViews
import java.io.File
import javax.swing.JList

/** A row of a tool chooser: what to open and where it lives; `filter`: the words typing matches (default: name and where). */
data class ToolChoice(val slug: String, val name: String, val where: String, val icon: String?, val filter: String = "$name $where")

private fun chooseTool(project: Project, title: String, choices: List<ToolChoice>, onChosen: (ToolChoice) -> Unit) {
    if (choices.isEmpty()) { Messages.showInfoMessage(project, "No ${Brand.shortName} tool takes this.", title); return }
    JBPopupFactory.getInstance().createPopupChooserBuilder(choices)
        .setTitle(title)
        .setNamerForFiltering { it.filter }
        .setRenderer(object : ColoredListCellRenderer<ToolChoice>() {
            override fun customizeCellRenderer(list: JList<out ToolChoice>, value: ToolChoice, index: Int, selected: Boolean, hasFocus: Boolean) {
                icon = DevvyIcons.forLucide(value.icon)
                append(value.name)
                if (value.where.isNotEmpty()) append("  ${value.where}", SimpleTextAttributes.GRAYED_ATTRIBUTES)
            }
        })
        .setItemChosenCallback(onChosen)
        .setVisibleRowCount(16)
        .createPopup()
        .showCenteredInCurrentWindow(project)
}

private fun allowed(slug: String): Boolean = DevvyCatalog.current().entry(slug)?.let { DevvyViews.allows(it.tool, it.category) } ?: false

/** Where "Request a tool" goes: the website's request page (the same flow as the website and the apps). */
const REQUEST_TOOL_URL = "https://thedevvy.com/request/"

/** Tools > Request a Tool…: need a tool we don't have? Ask, and we build it free. A company edition has its own support instead. */
class RequestToolAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabledAndVisible = Brand.edition.isEmpty() }
    override fun actionPerformed(e: AnActionEvent) { BrowserUtil.browse(REQUEST_TOOL_URL) }
}

/** Tools > Open Devvy Studio: the whole app in an editor tab. */
class OpenStudioAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabled = e.project != null; e.presentation.text = "Open ${Brand.name}" }
    override fun actionPerformed(e: AnActionEvent) { DevvyEditors.openStudio(e.project ?: return) }
}

/** Tools > Open Tool…: every tool and mode, searchable, with where it lives; opens in its tab. */
class OpenToolAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabled = e.project != null }
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val hits = ToolSearch(DevvyCatalog.current()).search("", limit = 5000, allowed = { DevvyViews.allows(it.tool, it.category) })
        val recent = DevvySettings.get().state.recent.toList()
        val ordered = hits.sortedWith(compareBy({ val i = recent.indexOf(it.entry.slug); if (i < 0) Int.MAX_VALUE else i }, { it.entry.name.lowercase() }))
        chooseTool(project, "Open ${Brand.shortName} Tool", ordered.map { ToolChoice(it.entry.slug, it.entry.name, it.breadcrumb, it.entry.icon, "${it.entry.toolName} ${it.entry.name} ${it.breadcrumb}") }) { DevvyEditors.openTool(project, it.slug) }
    }
}

/** The editor's selection, or the whole document when nothing is selected. */
internal fun selectionOf(editor: Editor): String = editor.selectionModel.selectedText?.takeIf { it.isNotEmpty() } ?: editor.document.text

/**
 * Run Tool on Selection… (editor menu, Ctrl+Alt+D): the text tools, the ones picked last first, then
 * those for the file's type (SelectionTools); the one picked opens in its tab (its studio's, where it
 * has one) with the selection (or the whole file) as its input.
 */
class RunOnSelectionAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabledAndVisible = e.project != null && e.getData(CommonDataKeys.EDITOR) != null }
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR) ?: return
        val text = selectionOf(editor)
        val file = e.getData(CommonDataKeys.VIRTUAL_FILE) ?: com.intellij.openapi.fileEditor.FileDocumentManager.getInstance().getFile(editor.document)
        val ext = file?.extension ?: file?.fileType?.defaultExtension
        val st = DevvySettings.get().state
        val recent = (listOfNotNull(st.lastTool?.takeIf { it.isNotEmpty() }) + st.selectionRecent).distinct()
        val choices = SelectionTools.choices(DevvyCatalog.current(), ext, recent) { DevvyViews.allows(it.tool, it.category) }
        chooseTool(project, "Run ${Brand.shortName} Tool on Selection", choices.map { ToolChoice(it.slug, it.label, it.where, it.icon, it.filterText) }) { c ->
            st.lastTool = c.slug
            st.selectionRecent = Recents.push(st.selectionRecent.toList(), c.slug, 8).toMutableList()
            DevvyEditors.openTool(project, c.slug, input = text)
        }
    }
}

/** Run Last Tool on Selection (Ctrl+Alt+Shift+D). */
class RunLastToolAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) {
        e.presentation.isEnabledAndVisible = e.project != null && e.getData(CommonDataKeys.EDITOR) != null && !DevvySettings.get().state.lastTool.isNullOrEmpty()
    }
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val editor = e.getData(CommonDataKeys.EDITOR) ?: return
        val slug = DevvySettings.get().state.lastTool?.takeIf { it.isNotEmpty() } ?: return
        DevvyEditors.openTool(project, slug, input = selectionOf(editor))
    }
}

/** Open Selection in Devvy Studio: the app's own tool search, with the selection for the tool picked there. */
class OpenSelectionInStudioAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) { e.presentation.isEnabledAndVisible = e.project != null && e.getData(CommonDataKeys.EDITOR) != null; e.presentation.text = "Open Selection in ${Brand.name}" }
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val text = selectionOf(e.getData(CommonDataKeys.EDITOR) ?: return)
        DevvyEditors.openStudio(project) { it.pick(input = text) }
    }
}

/**
 * Open With Tool… (editor tab and Project view menus): the tools for the file's type (FileTools): the
 * app's viewer for documents (spreadsheets, PDF, Word, PowerPoint), the text tools for its language.
 */
class OpenWithToolAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun update(e: AnActionEvent) {
        val f = e.getData(CommonDataKeys.VIRTUAL_FILE)
        e.presentation.isEnabledAndVisible = e.project != null && f != null && !f.isDirectory && f.isInLocalFileSystem && FileTools.handles(f.extension)
    }
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project ?: return
        val f = e.getData(CommonDataKeys.VIRTUAL_FILE) ?: return
        val catalog = DevvyCatalog.current()
        val tools = FileTools.forExtension(f.extension, catalog).filter { allowed(it.slug) }
        chooseTool(project, "Open ${f.name} With", tools.map { ToolChoice(it.slug, it.name + if (it.kind == FileTool.Kind.VIEWER) "  (viewer)" else "", it.breadcrumb, catalog.entry(it.slug)?.icon) }) { c ->
            openFileWith(project, f, tools.first { it.slug == c.slug })
        }
    }

    companion object {
        fun openFileWith(project: Project, f: VirtualFile, tool: FileTool) {
            if (f.length > 150L * 1024 * 1024) { Messages.showErrorDialog(project, "${f.name} is too large to open here (over 150 MB).", Brand.name); return }
            if (tool.kind == FileTool.Kind.VIEWER || FileTools.isDocument(f.extension)) {
                // The viewer gets the file's bytes; a writable viewer saves back to it (the 'write' request).
                val writable = tool.writable && f.isWritable
                val id = com.thedevvy.studio.ui.FileGrants.grant(f)
                DevvyEditors.openTool(project, tool.slug, file = HostBridge.hostFile(id, f.name, f.contentsToByteArray(), writable))
            } else {
                DevvyEditors.openTool(project, tool.slug, input = String(f.contentsToByteArray(), f.charset))
            }
        }
    }
}

/** Install Engine from File…: an engine zip your team provides, checked against its sha256 before it is unpacked. */
class InstallEngineAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project
        val d = FileChooserDescriptor(true, false, true, true, false, false).withTitle("Choose the ${Brand.shortName} Engine Zip").withFileFilter { it.extension.equals("zip", true) }
        val vf = FileChooser.chooseFile(d, project, null) ?: return
        val zip = File(vf.path)
        val fromFile = EngineUtil.expectedShaBeside(zip)
        val actual = EngineUtil.sha256(zip)
        val expected = fromFile ?: Messages.showInputDialog(project,
            "Paste the sha256 checksum your team published for ${zip.name}. The engine is installed only if it matches.\n(Put it in ${zip.name}.sha256 beside the zip to skip this.)",
            "Check the Engine Package", null, "", null)?.trim()?.lowercase() ?: return
        if (!EngineUtil.sha256Matches(actual, expected)) {
            Messages.showErrorDialog(project, "The checksum does not match (the file's is $actual). Nothing was installed.", Brand.name); return
        }
        ProgressManager.getInstance().run(object : Task.Backgroundable(project, "Installing the ${Brand.shortName} engine", false) {
            override fun run(indicator: ProgressIndicator) {
                try {
                    EngineManager.get().install(zip, expected)
                    EngineManager.get().ensure(true).get()
                    DevvyNotifications.info(project, "${Brand.shortName} engine installed: ${EngineManager.get().statusText()}")
                } catch (ex: Exception) {
                    DevvyNotifications.error(project, ex.message ?: "The engine could not be installed.")
                }
            }
        })
    }
}

class EngineStartAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project
        EngineManager.get().ensure(true).thenAccept { c ->
            ApplicationManager.getApplication().invokeLater {
                if (c == null) DevvyNotifications.noEngine(project) else DevvyNotifications.info(project, EngineManager.get().statusText())
            }
        }
    }
}

class EngineStopAction : DumbAwareAction() {
    override fun getActionUpdateThread() = ActionUpdateThread.BGT
    override fun actionPerformed(e: AnActionEvent) {
        val project = e.project
        ApplicationManager.getApplication().executeOnPooledThread { val msg = EngineManager.get().stop(); DevvyNotifications.info(project, msg) }
    }
}
