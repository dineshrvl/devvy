package com.thedevvy.studio.catalog

/**
 * The tool tree's structure, the same as the VS Code extension's Tools view (extension/src/tree.ts,
 * toolGroups.ts): Favourites and Recent first, then Category ▸ Studio ▸ Section ▸ tool, or, for a
 * company edition with business functions, Function ▸ Category ▸ Studio ▸ Section. Pure data, so it
 * is unit-tested without the IDE (ToolTreeBuilderTest); ui/ToolTreePanel.kt shows it in a Swing tree.
 */
enum class NodeKind { FAVORITES, RECENT, FUNCTION, CATEGORY, STUDIO, SECTION, TOOL }

data class NavNode(
    /** Unique in the tree (the path of ids), so selection and expansion survive a rebuild. */
    val id: String,
    val label: String,
    val kind: NodeKind,
    /** What opening the row opens (a leaf, or a studio of one screen); null for folders. */
    val slug: String? = null,
    /** Shown after the label in grey: a count, or a favourite's category. */
    val hint: String? = null,
    val tooltip: String? = null,
    /** The lucide icon name the app uses (ui/DevvyIcons maps it to an IDE icon). */
    val icon: String? = null,
    val children: List<NavNode> = emptyList(),
) {
    val isLeaf: Boolean get() = children.isEmpty() && slug != null
    override fun toString(): String = label
}

class ToolTreeBuilder(private val catalog: Catalog) {

    /** The whole tree for these favourites and recent tools (ids or slugs, newest first), allowing `allowed` screens only. */
    fun build(favorites: List<String> = emptyList(), recent: List<String> = emptyList(), allowed: (EntryInfo) -> Boolean = { true }): List<NavNode> {
        val screens = catalog.screens.filter(allowed)
        val out = mutableListOf<NavNode>()
        sectionOf(NodeKind.FAVORITES, "Favorites", favorites, allowed)?.let { out += it }
        sectionOf(NodeKind.RECENT, "Recent", recent, allowed)?.let { out += it }
        out += if (catalog.functions.isNotEmpty()) functionFolders(screens) else categoryFolders(screens)
        return out
    }

    private fun sectionOf(kind: NodeKind, label: String, ids: List<String>, allowed: (EntryInfo) -> Boolean): NavNode? {
        val key = if (kind == NodeKind.FAVORITES) "favorites" else "recent"
        val rows = ids.mapNotNull { catalog.favoriteEntry(it) }.filter { allowed(it) }.distinctBy { it.slug }
        if (rows.isEmpty()) return null
        return NavNode(
            id = "section:$key", label = label, kind = kind,
            children = rows.map { e -> toolRow(e, key, hint = catalog.category(e.category)?.name ?: e.category) },
        )
    }

    private fun toolRow(e: EntryInfo, parent: String, label: String? = null, hint: String? = null) = NavNode(
        id = "$parent/${e.slug}", label = label ?: e.name, kind = NodeKind.TOOL, slug = e.slug, hint = hint,
        tooltip = e.description.ifEmpty { null }, icon = e.icon,
    )

    /** Category folders with studios (tree.ts studioCategories): each category with a studio or a screen no studio owns. */
    private fun categoryFolders(screens: List<EntryInfo>): List<NavNode> {
        val shown = screens.map { it.tool }.toSet()
        val owned = catalog.nav.flatMap { it.tools }.toSet()
        val out = mutableListOf<NavNode>()
        for (c in catalog.categories) {
            val inCat = screens.filter { it.category == c.id }.map { it.tool }
            val loose = inCat.filter { it !in owned }
            val has = catalog.nav.any { s -> c.id in s.categories && s.sections.any { x -> x.items.any { it.tool in shown } } }
            if (!has && loose.isEmpty()) continue
            val key = "category:${c.id}"
            val children = folderChildren(key, inCat, shown, c.id, screens)
            if (children.isEmpty()) continue
            out += NavNode(id = key, label = c.name, kind = NodeKind.CATEGORY, hint = children.size.toString(), icon = c.icon, children = children)
        }
        return out
    }

    /** Function ▸ Category folders (toolGroups.ts functionGroups); empty ones are left out. */
    private fun functionFolders(screens: List<EntryInfo>): List<NavNode> {
        val shown = screens.map { it.tool }.toSet()
        return catalog.functions.mapNotNull { f ->
            val key = "function:${f.id}"
            val cats = f.categories.mapNotNull { c ->
                val tools = c.tools.filter { it in shown }
                if (tools.isEmpty()) return@mapNotNull null
                val ck = "$key/${c.id}"
                val children = folderChildren(ck, tools, shown, null, screens)
                if (children.isEmpty()) null
                else NavNode(id = ck, label = c.name, kind = NodeKind.CATEGORY, hint = children.size.toString(), icon = c.icon, children = children)
            }
            if (cats.isEmpty()) null else NavNode(id = key, label = f.name, kind = NodeKind.FUNCTION, hint = cats.size.toString(), icon = f.icon, children = cats)
        }
    }

    /** A folder's rows: its studios (a studio of one screen as that screen), then the screens no studio owns. */
    private fun folderChildren(parent: String, tools: List<String>, shown: Set<String>, category: String?, screens: List<EntryInfo>): List<NavNode> {
        val (studios, loose) = studiosIn(tools, shown, category)
        val rows = studios.map { s ->
            val one = s.single?.let { catalog.entry(it) }
            if (one != null) toolRow(one, parent) else studioNode(s, parent)
        }
        val looseIds = loose.toSet()
        val looseRows = screens.filter { it.tool in looseIds }.sortedBy { it.name.lowercase() }.map { toolRow(it, parent) }
        return rows + looseRows
    }

    private fun studioNode(s: StudioInfo, parent: String): NavNode {
        val id = "$parent/studio:${s.id}"
        val sections = s.sections.map { x ->
            val sid = "$id/${x.id}"
            if (x.items.size == 1) {
                NavNode(id = sid, label = x.name, kind = NodeKind.SECTION, slug = x.items[0].slug, tooltip = "${s.name} › ${x.name}")
            } else {
                NavNode(id = sid, label = x.name, kind = NodeKind.SECTION, hint = x.items.size.toString(), tooltip = "${s.name} › ${x.name}",
                    children = x.items.mapNotNull { i -> catalog.entry(i.slug)?.let { toolRow(it, sid, label = i.name) } })
            }
        }
        return NavNode(id = id, label = s.name, kind = NodeKind.STUDIO, hint = s.sections.size.toString(), tooltip = s.description.ifEmpty { null }, icon = s.icon, children = sections)
    }

    /**
     * The studios to list in a folder and the screens no studio there owns (toolGroups.ts studiosIn).
     * A category lists every studio listed under it; another folder (a function's category) lists the
     * studios that own its screens. Sections and items show only screens the role allows.
     */
    fun studiosIn(tools: List<String>, shown: Set<String>, category: String?): Pair<List<StudioInfo>, List<String>> {
        fun visible(s: StudioInfo): StudioInfo? {
            val sections = s.sections.map { x -> x.copy(items = x.items.filter { it.tool in shown }) }.filter { it.items.isNotEmpty() }
            if (sections.isEmpty()) return null
            val items = sections.flatMap { it.items }
            val one = items.size == 1 || (sections.size == 1 && items.map { it.tool }.toSet().size == 1 && items.all { it.slug == it.tool })
            return s.copy(sections = sections, single = if (one) items[0].slug else null)
        }
        val owner = LinkedHashMap<String, StudioInfo>()
        for (s in catalog.nav) for (t in s.tools) owner.putIfAbsent(t, s)
        val picked = LinkedHashMap<String, StudioInfo>()
        if (category != null) {
            for (s in catalog.nav) if (category in s.categories) visible(s)?.let { picked[s.id] = it }
        } else {
            for (t in tools) { val s = owner[t] ?: continue; if (s.id !in picked) visible(s)?.let { picked[s.id] = it } }
        }
        val loose = tools.filter { t -> val o = owner[t]; o == null || (category == null && o.id !in picked) }
        return picked.values.sortedBy { it.name.lowercase() } to loose
    }
}

/** Favourites and recent lists, as the extension keeps them (browse.ts): newest first, no duplicates. */
object Recents {
    const val MAX = 12
    fun push(list: List<String>, slug: String, max: Int = MAX): List<String> = (listOf(slug) + list.filter { it != slug }).take(max)
    fun setFavorite(list: List<String>, slug: String, on: Boolean): List<String> =
        if (on) (if (slug in list) list else list + slug) else list.filter { it != slug }
}
