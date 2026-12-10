package com.thedevvy.studio.ui

import com.intellij.icons.AllIcons
import com.intellij.openapi.Disposable
import com.intellij.openapi.actionSystem.ActionManager
import com.intellij.openapi.actionSystem.ActionUpdateThread
import com.intellij.openapi.actionSystem.AnAction
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.actionSystem.DataKey
import com.intellij.openapi.actionSystem.DataSink
import com.intellij.openapi.actionSystem.DefaultActionGroup
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.project.DumbAwareAction
import com.intellij.openapi.project.Project
import com.intellij.openapi.ui.SimpleToolWindowPanel
import com.intellij.openapi.util.Disposer
import com.intellij.openapi.wm.ToolWindow
import com.intellij.openapi.wm.ToolWindowFactory
import com.intellij.ui.ColoredTreeCellRenderer
import com.intellij.ui.PopupHandler
import com.intellij.ui.ScrollPaneFactory
import com.intellij.ui.SimpleTextAttributes
import com.intellij.ui.TreeSpeedSearch
import com.intellij.ui.content.ContentFactory
import com.intellij.ui.treeStructure.Tree
import com.intellij.util.ui.tree.TreeUtil
import com.thedevvy.studio.Brand
import com.thedevvy.studio.catalog.Catalog
import com.thedevvy.studio.catalog.NavNode
import com.thedevvy.studio.catalog.NodeKind
import com.thedevvy.studio.catalog.ToolTreeBuilder
import com.thedevvy.studio.settings.DevvySettings
import java.awt.datatransfer.StringSelection
import java.awt.event.KeyAdapter
import java.awt.event.KeyEvent
import java.awt.event.MouseAdapter
import java.awt.event.MouseEvent
import javax.swing.JTree
import javax.swing.tree.DefaultMutableTreeNode
import javax.swing.tree.DefaultTreeModel
import javax.swing.tree.TreePath

/** The "Devvy Studio" tool window: the native tool tree (right side). */
class DevvyToolWindowFactory : ToolWindowFactory, com.intellij.openapi.project.DumbAware {
    /** The stripe shows the brand (an edition's name) before the window is first opened. */
    override fun init(toolWindow: ToolWindow) {
        toolWindow.stripeTitle = Brand.name
    }

    override fun createToolWindowContent(project: Project, toolWindow: ToolWindow) {
        val panel = ToolTreePanel(project)
        val content = ContentFactory.getInstance().createContent(panel, "Tools", false)
        content.setDisposer(panel)
        toolWindow.contentManager.addContent(content)
        toolWindow.stripeTitle = Brand.name
    }
}

/**
 * The tools as a Swing tree, the same structure as the VS Code extension's Tools view (catalog/
 * ToolTreeBuilder.kt): Favorites, Recent, then Category ▸ Studio ▸ Section (Function first in an
 * edition with business functions). Double-click or Enter opens a tool in an editor tab; typing
 * searches the tree; right-click: Open, Open in New Tab, Add to / Remove from Favorites, Copy Link.
 */
class ToolTreePanel(private val project: Project) : SimpleToolWindowPanel(true, true), Disposable {
    private val catalog: Catalog get() = DevvyCatalog.current()
    private val root = DefaultMutableTreeNode("root")
    private val model = DefaultTreeModel(root)
    val tree = Tree(model)

    init {
        tree.isRootVisible = false
        tree.showsRootHandles = true
        tree.cellRenderer = Renderer()
        TreeSpeedSearch.installOn(tree, false) { path -> (TreeUtil.getUserObject(path.lastPathComponent) as? NavNode)?.label ?: "" }
        tree.addMouseListener(object : MouseAdapter() {
            override fun mouseClicked(e: MouseEvent) {
                if (e.clickCount == 2 && e.button == MouseEvent.BUTTON1) selectedNode()?.let { n -> if (n.slug != null) { open(n); e.consume() } }
            }
        })
        tree.addKeyListener(object : KeyAdapter() {
            override fun keyPressed(e: KeyEvent) { if (e.keyCode == KeyEvent.VK_ENTER) selectedNode()?.let { n -> if (n.slug != null) { open(n); e.consume() } } }
        })
        PopupHandler.installPopupMenu(tree, popupGroup(), "DevvyToolTreePopup")
        setContent(ScrollPaneFactory.createScrollPane(tree, true))
        val toolbar = ActionManager.getInstance().createActionToolbar("DevvyToolTree", toolbarGroup(), true)
        toolbar.targetComponent = tree
        setToolbar(toolbar.component)
        rebuild()
        val off = DevvyViews.onTreeChange { rebuild() }
        Disposer.register(this) { off() }
    }

    /** Rebuild from the catalogue, keeping what was expanded and selected. */
    fun rebuild() {
        val s = DevvySettings.get().state
        val expanded = TreeUtil.collectExpandedUserObjects(tree).mapNotNull { (it as? NavNode)?.id }.toSet()
        val selected = selectedNode()?.id
        root.removeAllChildren()
        val nodes = ToolTreeBuilder(catalog).build(s.favorites.toList(), s.recent.toList()) { e -> DevvyViews.allows(e.tool, e.category) }
        fun add(parent: DefaultMutableTreeNode, n: NavNode) {
            val t = DefaultMutableTreeNode(n)
            parent.add(t)
            n.children.forEach { add(t, it) }
        }
        nodes.forEach { add(root, it) }
        model.reload()
        TreeUtil.treeNodeTraverser(root).forEach { t ->
            val n = (t as? DefaultMutableTreeNode)?.userObject as? NavNode ?: return@forEach
            val path = TreePath((t as DefaultMutableTreeNode).path)
            if (n.id in expanded || (expanded.isEmpty() && (n.kind == NodeKind.FAVORITES || n.kind == NodeKind.RECENT))) tree.expandPath(path)
            if (n.id == selected) tree.selectionPath = path
        }
    }

    fun selectedNode(): NavNode? = (tree.selectionPath?.lastPathComponent as? DefaultMutableTreeNode)?.userObject as? NavNode

    /** A row under a studio's section opens in that studio and section; any other where the app places it. */
    private fun open(n: NavNode, newTab: Boolean = false) {
        val slug = n.slug ?: return
        if (newTab) DevvyEditors.openToolInNewTab(project, slug, n.studio, n.section) else DevvyEditors.openTool(project, slug, studio = n.studio, section = n.section)
    }

    override fun uiDataSnapshot(sink: DataSink) {
        super.uiDataSnapshot(sink)
        sink[NODE] = selectedNode()
    }

    private fun popupGroup() = DefaultActionGroup().apply {
        add(nodeAction("Open", AllIcons.Actions.MenuOpen) { n -> open(n) })
        add(nodeAction("Open in New Tab", AllIcons.Actions.OpenNewTab) { n -> open(n, newTab = true) })
        addSeparator()
        add(object : DumbAwareAction() {
            override fun getActionUpdateThread() = ActionUpdateThread.EDT
            override fun update(e: AnActionEvent) {
                val n = selectedNode()
                e.presentation.isEnabledAndVisible = n?.slug != null
                val fav = n?.slug?.let { isFavorite(it) } == true
                e.presentation.text = if (fav) "Remove from Favorites" else "Add to Favorites"
                e.presentation.icon = if (fav) AllIcons.Actions.Cancel else AllIcons.Nodes.Favorite
            }
            override fun actionPerformed(e: AnActionEvent) {
                val slug = selectedNode()?.slug ?: return
                DevvyViews.toggleFavorite(favoriteKey(slug), !isFavorite(slug))
            }
        })
        add(nodeAction("Copy Link", AllIcons.Actions.Copy) { n -> CopyPasteManager.getInstance().setContents(StringSelection(linkFor(n.slug!!))) })
    }

    private fun isFavorite(slug: String): Boolean { val favs = DevvyViews.favorites(); return slug in favs || favoriteKey(slug) in favs }
    /** A screen is starred by its tool id, a mode by its own slug (as in the app). */
    private fun favoriteKey(slug: String): String = catalog.entry(slug)?.let { if (it.isScreen) it.tool else it.slug } ?: slug

    /** A link to the tool: the hosted app's address with ?tool= when there is one, else the tool's slug. */
    private fun linkFor(slug: String): String = DevvySettings.get().hostedAddress()?.let { "${it.trimEnd('/')}/?tool=$slug" } ?: slug

    private fun nodeAction(text: String, icon: javax.swing.Icon, run: (NavNode) -> Unit) = object : DumbAwareAction(text, null, icon) {
        override fun getActionUpdateThread() = ActionUpdateThread.EDT
        override fun update(e: AnActionEvent) { e.presentation.isEnabledAndVisible = selectedNode()?.slug != null }
        override fun actionPerformed(e: AnActionEvent) { selectedNode()?.let(run) }
    }

    private fun toolbarGroup() = DefaultActionGroup().apply {
        add(object : DumbAwareAction("Open ${Brand.name}", null, DevvyIcons.App) {
            override fun actionPerformed(e: AnActionEvent) = DevvyEditors.openStudio(project)
        })
        add(ActionManager.getInstance().getAction("Devvy.OpenTool"))
        add(object : DumbAwareAction("Clear Recent", null, AllIcons.Actions.GC) {
            override fun getActionUpdateThread() = ActionUpdateThread.EDT
            override fun update(e: AnActionEvent) { e.presentation.isEnabled = DevvySettings.get().state.recent.isNotEmpty() }
            override fun actionPerformed(e: AnActionEvent) = DevvyViews.clearRecent()
        })
        add(object : DumbAwareAction("Collapse All", null, AllIcons.Actions.Collapseall) {
            override fun actionPerformed(e: AnActionEvent) = TreeUtil.collapseAll(tree, 0)
        })
    }

    override fun dispose() {}

    private class Renderer : ColoredTreeCellRenderer() {
        override fun customizeCellRenderer(tree: JTree, value: Any?, selected: Boolean, expanded: Boolean, leaf: Boolean, row: Int, hasFocus: Boolean) {
            val n = (value as? DefaultMutableTreeNode)?.userObject as? NavNode ?: return
            icon = when (n.kind) {
                NodeKind.FAVORITES -> AllIcons.Nodes.Favorite
                NodeKind.RECENT -> AllIcons.Vcs.History
                NodeKind.FUNCTION -> AllIcons.Nodes.ModuleGroup
                NodeKind.CATEGORY -> AllIcons.Nodes.Folder
                NodeKind.STUDIO -> AllIcons.Nodes.Module
                NodeKind.SECTION -> if (n.children.isEmpty()) DevvyIcons.forLucide(n.icon) else AllIcons.Nodes.Package
                NodeKind.TOOL -> DevvyIcons.forLucide(n.icon)
                NodeKind.EMPTY -> null
            }
            if (n.kind == NodeKind.EMPTY) { append(n.label, SimpleTextAttributes.GRAYED_ITALIC_ATTRIBUTES); toolTipText = null; return }
            append(n.label, if (n.kind == NodeKind.FAVORITES || n.kind == NodeKind.RECENT) SimpleTextAttributes.REGULAR_BOLD_ATTRIBUTES else SimpleTextAttributes.REGULAR_ATTRIBUTES)
            n.hint?.let { append("  $it", SimpleTextAttributes.GRAYED_ATTRIBUTES) }
            toolTipText = n.tooltip
        }
    }

    companion object {
        val NODE: DataKey<NavNode> = DataKey.create("devvy.navNode")
    }
}
