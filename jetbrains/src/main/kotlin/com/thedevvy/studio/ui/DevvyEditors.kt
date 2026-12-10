package com.thedevvy.studio.ui

import com.google.gson.JsonObject
import com.intellij.icons.AllIcons
import com.intellij.ide.FileIconProvider
import com.intellij.openapi.fileEditor.FileEditor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.FileEditorPolicy
import com.intellij.openapi.fileEditor.FileEditorProvider
import com.intellij.openapi.fileEditor.FileEditorState
import com.intellij.openapi.fileTypes.PlainTextFileType
import com.intellij.openapi.project.DumbAware
import com.intellij.openapi.project.Project
import com.intellij.openapi.util.Iconable
import com.intellij.openapi.util.Key
import com.intellij.openapi.util.UserDataHolderBase
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile
import com.thedevvy.studio.Brand
import com.thedevvy.studio.bridge.HostBridge
import java.beans.PropertyChangeListener
import javax.swing.Icon
import javax.swing.JComponent

/**
 * Devvy views as IDE editor tabs, as the VS Code extension's tool tabs and Studio panel are editor
 * tabs: one light virtual file per tab (a tool, a page, or the whole app), shown by DevvyFileEditor
 * (a JCEF view). The IDE's own tab actions (close, close others, split, move to another window) work
 * on them as on any file.
 */
class DevvyToolFile(val spec: ViewSpec, title: String) : LightVirtualFile(title, PlainTextFileType.INSTANCE, "") {
    /** The tab's key: one tab per studio or per tool (its screen), one for the whole app, one for Settings. */
    val key: String = when (spec.view) {
        "panel" -> "@app"
        else -> (spec.studio?.let { DevvyEditors.studioKey(it) } ?: spec.tool?.let { DevvyEditors.keyOf(it) } ?: "@app") + (spec.instance?.let { "#$it" } ?: "")
    }
    init { isWritable = false }
    override fun toString(): String = "Devvy: $name"
}

class DevvyFileEditorProvider : FileEditorProvider, DumbAware {
    override fun accept(project: Project, file: VirtualFile): Boolean = file is DevvyToolFile
    override fun createEditor(project: Project, file: VirtualFile): FileEditor = DevvyFileEditor(project, file as DevvyToolFile)
    override fun getEditorTypeId(): String = "devvy-studio-view"
    override fun getPolicy(): FileEditorPolicy = FileEditorPolicy.HIDE_DEFAULT_EDITOR
}

class DevvyFileEditor(project: Project, private val file: DevvyToolFile) : UserDataHolderBase(), FileEditor {
    val view = DevvyBrowser(project, file.spec)
    override fun getComponent(): JComponent = view.component
    override fun getPreferredFocusedComponent(): JComponent? = view.browser?.component
    override fun getName(): String = Brand.name
    override fun getFile(): VirtualFile = file
    override fun setState(state: FileEditorState) {}
    override fun isModified(): Boolean = false
    override fun isValid(): Boolean = true
    override fun addPropertyChangeListener(listener: PropertyChangeListener) {}
    override fun removePropertyChangeListener(listener: PropertyChangeListener) {}
    override fun dispose() = view.dispose()
}

/** The tab icon: Devvy's for the whole app, a tool's for a tool tab. */
class DevvyFileIconProvider : FileIconProvider {
    override fun getIcon(file: VirtualFile, @Iconable.IconFlags flags: Int, project: Project?): Icon? =
        (file as? DevvyToolFile)?.let { f ->
            if (f.spec.view == "panel") DevvyIcons.App
            else DevvyIcons.forLucide(DevvyCatalog.current().studio(f.spec.studio)?.icon ?: DevvyCatalog.current().entry(f.spec.tool ?: "")?.icon)
        }
}

object DevvyEditors {
    /** One tab per screen: a mode or alias opens in its tool's tab. */
    fun keyOf(slug: String): String = if (slug.startsWith("@")) slug.substringBefore('/') else DevvyCatalog.current().entry(slug)?.tool ?: slug

    /** One tab per studio. */
    fun studioKey(studio: String): String = "@studio:$studio"

    private fun titleOf(slug: String): String = when {
        slug.startsWith("@settings") || slug == "@variables" -> "${Brand.shortName} Settings"
        else -> DevvyCatalog.current().let { c -> c.entry(slug)?.let { e -> c.entry(e.tool)?.name ?: e.name } } ?: slug
    }

    /**
     * Where a slug opens: the studio and section asked for (a tree row under a section), else where the
     * app places it (catalog placeOf, the same place its breadcrumb names). Null: its own tool tab (a
     * page, a tool no studio lists, a studio of one screen).
     */
    fun placementOf(slug: String, studio: String? = null, section: String? = null): Pair<String, String>? {
        if (slug.startsWith("@")) return null
        val c = DevvyCatalog.current()
        val asked = c.studio(studio)
        val place = if (asked != null) {
            val x = asked.sections.firstOrNull { it.id == section } ?: asked.sections.firstOrNull { s -> s.items.any { it.slug == slug } }
                ?: asked.sections.firstOrNull { s -> s.items.any { it.tool == c.entry(slug)?.tool } }
            x?.let { com.thedevvy.studio.catalog.Place(asked, it) }
        } else c.placeOf(slug)
        if (!c.opensAsStudio(place)) return null
        return place!!.studio.id to place.section.id
    }

    /** The whole app in an editor tab ("Open Devvy Studio"). */
    fun openStudio(project: Project, then: ((HostBridge) -> Unit)? = null) {
        val fem = FileEditorManager.getInstance(project)
        val file = fem.openFiles.filterIsInstance<DevvyToolFile>().firstOrNull { it.key == "@app" } ?: DevvyToolFile(ViewSpec("panel"), Brand.name)
        fem.openFile(file, true)
        if (then != null) editorOf(project, file)?.view?.whenReady(then)
    }

    /**
     * Open a tool (screen, mode or alias slug, or a page such as '@settings') in its own tab, or switch
     * its open tab to it. A slug a studio lists opens in that studio's tab with its section and item
     * selected, so the tab and the page say what search and the tree said. `studio`/`section`: the
     * place asked for (a row under a studio's section); else where the app places it.
     * `input`: text for its first input; `file`: a HostFile for it to open.
     */
    fun openTool(project: Project, slug: String, input: String? = null, file: JsonObject? = null, studio: String? = null, section: String? = null) {
        val fem = FileEditorManager.getInstance(project)
        val place = placementOf(slug, studio, section)
        val key = place?.let { studioKey(it.first) } ?: keyOf(slug)
        val existing = fem.openFiles.filterIsInstance<DevvyToolFile>().firstOrNull { it.key == key }
        val vf = existing ?: DevvyToolFile(ViewSpec("tool", tool = slug, studio = place?.first, section = place?.second), tabTitle(slug, place))
        fem.openFile(vf, true)
        DevvyViews.opened(slug)
        // A new tab opens its tool itself; an open one is switched to the mode (and section), and either gets the text or file.
        if (existing != null || input != null || file != null) {
            editorOf(project, vf)?.view?.whenReady { it.open(slug, input, file, place?.first, place?.second) }
        }
    }

    private fun tabTitle(slug: String, place: Pair<String, String>?): String =
        place?.let { DevvyCatalog.current().studio(it.first)?.name } ?: titleOf(slug)

    /** A second (third…) tab of the same tool or studio, which keeps its own state (VS Code's Duplicate Tab / open to the side). */
    fun openToolInNewTab(project: Project, slug: String, studio: String? = null, section: String? = null) {
        val fem = FileEditorManager.getInstance(project)
        val place = placementOf(slug, studio, section)
        val key = place?.let { studioKey(it.first) } ?: keyOf(slug)
        val taken = fem.openFiles.filterIsInstance<DevvyToolFile>().map { it.key }.toSet()
        val n = (2..99).firstOrNull { "$key#$it" !in taken } ?: return openTool(project, slug, studio = studio, section = section)
        fem.openFile(DevvyToolFile(ViewSpec("tool", tool = slug, instance = n.toString(), studio = place?.first, section = place?.second), "${tabTitle(slug, place)} ($n)"), true)
        DevvyViews.opened(slug)
    }

    fun editorOf(project: Project, file: VirtualFile): DevvyFileEditor? =
        FileEditorManager.getInstance(project).getEditors(file).filterIsInstance<DevvyFileEditor>().firstOrNull()

    /** The Devvy view in front, if any (for actions that talk to it). */
    fun selectedView(project: Project): DevvyBrowser? =
        (FileEditorManager.getInstance(project).selectedEditor as? DevvyFileEditor)?.view

    val TOOL_KEY: Key<String> = Key.create("devvy.tool")
}

/** IDE icons for the app's lucide icon names (a small map; anything else gets a generic tool icon). */
object DevvyIcons {
    val App: Icon = com.intellij.openapi.util.IconLoader.getIcon("/icons/devvy.svg", DevvyIcons::class.java)
    private val map: Map<String, Icon> = mapOf(
        "Braces" to AllIcons.FileTypes.Json, "FileJson" to AllIcons.FileTypes.Json, "Code2" to AllIcons.Nodes.Function, "Code" to AllIcons.Nodes.Function,
        "Database" to AllIcons.Nodes.DataTables, "Table" to AllIcons.Nodes.DataTables, "Sheet" to AllIcons.Nodes.DataTables,
        "FileText" to AllIcons.FileTypes.Text, "Type" to AllIcons.FileTypes.Text, "Text" to AllIcons.FileTypes.Text,
        "Image" to AllIcons.FileTypes.Image, "Images" to AllIcons.FileTypes.Image, "Palette" to AllIcons.Actions.Colors,
        "Shield" to AllIcons.Nodes.SecurityRole, "Lock" to AllIcons.Nodes.Padlock, "Key" to AllIcons.Nodes.Padlock,
        "Globe" to AllIcons.General.Web, "Network" to AllIcons.General.Web, "Send" to AllIcons.Actions.Execute,
        "Terminal" to AllIcons.Debugger.Console, "Container" to AllIcons.Nodes.Deploy, "Server" to AllIcons.Nodes.Deploy,
        "Workflow" to AllIcons.Nodes.Related, "GitBranch" to AllIcons.Vcs.Branch, "Clock" to AllIcons.Vcs.History,
        "Calculator" to AllIcons.Nodes.Variable, "Wrench" to AllIcons.Nodes.Plugin, "Settings" to AllIcons.General.Settings,
        "FileArchive" to AllIcons.FileTypes.Archive, "Files" to AllIcons.Nodes.Folder, "Folder" to AllIcons.Nodes.Folder,
        "Music" to AllIcons.FileTypes.Any_type, "Video" to AllIcons.FileTypes.Any_type, "Briefcase" to AllIcons.Nodes.ModuleGroup,
    )
    fun forLucide(name: String?): Icon = name?.let { map[it] } ?: AllIcons.Nodes.Plugin
}
