package com.thedevvy.studio.catalog

/**
 * The tool tree's structure, the same as the VS Code extension's Tools view (extension/src/tree.ts,
 * toolGroups.ts): Favourites and Recent first, then Category ▸ Studio ▸ Section ▸ tool, or, for a
 * company edition with business functions, Function ▸ Category ▸ Studio ▸ Section. Pure data, so it
 * is unit-tested without the IDE (ToolTreeBuilderTest); ui/ToolTreePanel.kt shows it in a Swing tree.
 *
 * Tools installed in the app at run time (Catalog.withRuntime) are placed like any other: under their
 * category, and under every function that lists that category (or them by id, or pins them).
 */
enum class NodeKind { FAVORITES, RECENT, FUNCTION, CATEGORY, STUDIO, SECTION, TOOL, EMPTY }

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
    /** The studio and section the row opens in (a row under a studio's section); null: where the app places the slug. */
    val studio: String? = null,
    val section: String? = null,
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
        out += when {
            catalog.functionLayout.functions.isNotEmpty() -> configuredFunctions(screens, allowed)
            catalog.functions.isNotEmpty() -> functionFolders(screens)
            else -> categoryFolders(screens)
        }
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

    private fun toolRow(e: EntryInfo, parent: String, label: String? = null, hint: String? = null, studio: String? = null, section: String? = null) = NavNode(
        id = "$parent/${e.slug}", label = label ?: e.name, kind = NodeKind.TOOL, slug = e.slug, hint = hint,
        tooltip = e.description.ifEmpty { null }, icon = e.icon, studio = studio, section = section,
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
        // Tools installed at run time in a category this build does not know.
        val known = catalog.categories.map { it.id }.toSet()
        val odd = screens.filter { it.category !in known }.sortedBy { it.name.lowercase() }
        if (odd.isNotEmpty()) {
            val key = "category:${OTHER_ID}"
            out += NavNode(id = key, label = Catalog.OTHER_NAME, kind = NodeKind.CATEGORY, hint = odd.size.toString(), icon = "Folder", children = odd.map { toolRow(it, key) })
        }
        return out
    }

    /** Function ▸ Category folders as exported, resolved at build time (an older catalogue); empty ones are left out. */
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

    /**
     * Function ▸ Category folders from the edition's configuration (platform/editionFunctions.ts
     * resolveFunctions), over every screen the role allows, those installed at run time included:
     * a category lists the tools it names, or every tool of the category; the function's pinned tools
     * come first. An edition's own category with nothing in it yet stays, with a hint, so people see
     * where its tools will go. Tools no function maps are listed last under "More".
     */
    private fun configuredFunctions(screens: List<EntryInfo>, allowed: (EntryInfo) -> Boolean): List<NavNode> {
        val layout = catalog.functionLayout
        val shown = screens.map { it.tool }.toSet()
        val own = layout.ownCategories.toSet()
        val mapped = HashSet<String>()
        val out = mutableListOf<NavNode>()
        for (f in layout.functions) {
            val key = "function:${f.id}"
            val cats = mutableListOf<NavNode>()
            for (c in f.categories) {
                val ck = "$key/${c.id}"
                val tools = c.tools?.filter { it in shown }?.distinct()
                    ?: screens.filter { it.category == c.id }.sortedBy { it.name.lowercase() }.map { it.tool }
                val name = c.name.ifEmpty { catalog.category(c.id)?.name ?: c.id }
                val icon = c.icon.ifEmpty { catalog.category(c.id)?.icon ?: "Folder" }
                if (tools.isEmpty()) {
                    if (c.id in own) cats += emptyCategory(ck, name, icon)
                    continue
                }
                mapped += tools
                val children = folderChildren(ck, tools, shown, null, screens)
                if (children.isNotEmpty()) cats += NavNode(id = ck, label = name, kind = NodeKind.CATEGORY, hint = children.size.toString(), icon = icon, children = children)
            }
            val pinned = f.pinned.mapNotNull { catalog.favoriteEntry(it) }.filter { it.tool in shown && allowed(it) }.distinctBy { it.slug }
            mapped += pinned.map { it.tool }
            if (cats.isEmpty() && pinned.isEmpty()) continue
            val rows = pinned.map { toolRow(it, "$key/pinned", label = if (it.isScreen || it.toolName.isEmpty()) null else "${it.toolName} › ${it.name}", hint = "pinned") } + cats
            out += NavNode(id = key, label = f.name, kind = NodeKind.FUNCTION, hint = cats.size.toString(), icon = f.icon.ifEmpty { "Briefcase" }, children = rows)
        }
        // Everything else, by category in menu order, then "Other": reachable, and plainly not part of a function.
        val rest = screens.filter { it.tool !in mapped }
        if (rest.isNotEmpty()) {
            val key = "function:$MORE_ID"
            val cats = mutableListOf<NavNode>()
            val known = catalog.categories.map { it.id }.toSet()
            val groups = catalog.categories.map { c -> c to rest.filter { it.category == c.id } } +
                listOf(CategoryInfo(OTHER_ID, Catalog.OTHER_NAME, "Folder") to rest.filter { it.category !in known })
            for ((c, list) in groups) {
                if (list.isEmpty()) continue
                val ck = "$key/${c.id}"
                val children = folderChildren(ck, list.sortedBy { it.name.lowercase() }.map { it.tool }, shown, null, screens)
                if (children.isNotEmpty()) cats += NavNode(id = ck, label = c.name, kind = NodeKind.CATEGORY, hint = children.size.toString(), icon = c.icon, children = children)
            }
            if (cats.isNotEmpty()) out += NavNode(id = key, label = "More", kind = NodeKind.FUNCTION, hint = cats.size.toString(), icon = "Ellipsis", children = cats)
        }
        return out
    }

    private fun emptyCategory(id: String, name: String, icon: String) = NavNode(
        id = id, label = name, kind = NodeKind.CATEGORY, hint = "0", icon = icon,
        tooltip = "No tools in $name yet. Tools added in the app (Tool Builder, packages, tool packs) appear here.",
        children = listOf(NavNode(id = "$id/$EMPTY_ID", label = NONE_YET, kind = NodeKind.EMPTY)),
    )

    /** A folder's rows: its studios (a studio of one screen as that screen), then the screens no studio owns. */
    private fun folderChildren(parent: String, tools: List<String>, shown: Set<String>, category: String?, screens: List<EntryInfo>): List<NavNode> {
        val (studios, loose) = studiosIn(tools, shown, category)
        val rows = studios.map { s ->
            val one = s.single?.let { catalog.entry(it) }
            if (one != null) toolRow(one, parent) else studioNode(s, parent)
        }
        val looseIds = loose.toSet()
        // Keep the order asked for (a function's own list), else by name.
        val bySlug = screens.filter { it.tool in looseIds }.associateBy { it.tool }
        val looseRows = (if (category == null) loose.mapNotNull { bySlug[it] } else bySlug.values.sortedBy { it.name.lowercase() }).map { toolRow(it, parent) }
        return rows + looseRows
    }

    private fun studioNode(s: StudioInfo, parent: String): NavNode {
        val id = "$parent/studio:${s.id}"
        val sections = s.sections.map { x ->
            val sid = "$id/${x.id}"
            if (x.items.size == 1) {
                NavNode(id = sid, label = x.name, kind = NodeKind.SECTION, slug = x.items[0].slug, tooltip = "${s.name} › ${x.name}", studio = s.id, section = x.id)
            } else {
                NavNode(id = sid, label = x.name, kind = NodeKind.SECTION, hint = x.items.size.toString(), tooltip = "${s.name} › ${x.name}",
                    children = x.items.mapNotNull { i -> catalog.entry(i.slug)?.let { toolRow(it, sid, label = i.name, studio = s.id, section = x.id) } },
                    studio = s.id, section = x.id)
            }
        }
        return NavNode(id = id, label = s.name, kind = NodeKind.STUDIO, hint = s.sections.size.toString(), tooltip = s.description.ifEmpty { null }, icon = s.icon, children = sections, studio = s.id)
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

    companion object {
        const val MORE_ID = "more"
        const val OTHER_ID = "other"
        const val EMPTY_ID = "(empty)"
        /** The row under an edition's own category that has no tools yet. */
        const val NONE_YET = "(none installed yet)"
    }
}

/** Favourites and recent lists, as the extension keeps them (browse.ts): newest first, no duplicates. */
object Recents {
    const val MAX = 12
    fun push(list: List<String>, slug: String, max: Int = MAX): List<String> = (listOf(slug) + list.filter { it != slug }).take(max)
    fun setFavorite(list: List<String>, slug: String, on: Boolean): List<String> =
        if (on) (if (slug in list) list else list + slug) else list.filter { it != slug }
}
