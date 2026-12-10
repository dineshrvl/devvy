package com.thedevvy.studio.ui

import com.intellij.ide.actions.searcheverywhere.SearchEverywhereContributor
import com.intellij.ide.actions.searcheverywhere.SearchEverywhereContributorFactory
import com.intellij.openapi.actionSystem.AnActionEvent
import com.intellij.openapi.progress.ProgressIndicator
import com.intellij.openapi.project.Project
import com.intellij.ui.ColoredListCellRenderer
import com.intellij.ui.SimpleTextAttributes
import com.intellij.util.Processor
import com.thedevvy.studio.Brand
import com.thedevvy.studio.catalog.SearchHit
import com.thedevvy.studio.catalog.ToolSearch
import javax.swing.JList
import javax.swing.ListCellRenderer

/**
 * Search Everywhere's "Devvy Tools" tab (also in "All"): every tool and mode by name, with where it
 * lives (Category › Studio › Section); choosing one opens it in its studio and section, in its tab.
 */
class DevvySearchContributor(private val project: Project) : SearchEverywhereContributor<SearchHit> {
    private val search = ToolSearch(DevvyCatalog.current())

    override fun getSearchProviderId(): String = ID
    override fun getGroupName(): String = "${Brand.shortName} Tools"
    override fun getSortWeight(): Int = 600
    override fun showInFindResults(): Boolean = false
    override fun isShownInSeparateTab(): Boolean = true

    override fun fetchElements(pattern: String, progressIndicator: ProgressIndicator, consumer: Processor<in SearchHit>) {
        if (pattern.isBlank()) return
        for (hit in search.search(pattern, limit = 40, allowed = { DevvyViews.allows(it.tool, it.category) })) {
            if (progressIndicator.isCanceled || !consumer.process(hit)) return
        }
    }

    /** Opens where the breadcrumb says: the studio and section the app places it in (DevvyEditors.openTool). */
    override fun processSelectedItem(selected: SearchHit, modifiers: Int, searchText: String): Boolean {
        DevvyEditors.openTool(project, selected.entry.slug)
        return true
    }

    override fun getElementsRenderer(): ListCellRenderer<in SearchHit> = object : ColoredListCellRenderer<SearchHit>() {
        override fun customizeCellRenderer(list: JList<out SearchHit>, value: SearchHit, index: Int, selected: Boolean, hasFocus: Boolean) {
            icon = DevvyIcons.forLucide(value.entry.icon)
            append(value.entry.name)
            append("  ${value.breadcrumb}", SimpleTextAttributes.GRAYED_ATTRIBUTES)
        }
    }

    override fun getDataForItem(element: SearchHit, dataId: String): Any? = null

    class Factory : SearchEverywhereContributorFactory<SearchHit> {
        override fun createContributor(initEvent: AnActionEvent): SearchEverywhereContributor<SearchHit> = DevvySearchContributor(initEvent.project!!)
        override fun isAvailable(project: Project?): Boolean = project != null
    }

    companion object { const val ID = "DevvyToolsSearch" }
}
