package com.thedevvy.studio.catalog

import com.google.gson.Gson
import com.google.gson.JsonParseException

/**
 * The tool catalogue the native views list: devvy/catalog.json, exported at build time from the
 * studio's headless registry (scripts/export-catalog.mjs), the same data the VS Code extension reads
 * from studio/src/headless (categories(), functions(), nav(), entries(), textModes()).
 */
data class CategoryInfo(val id: String = "", val name: String = "", val icon: String = "", val hue: Int = 0)

data class FunctionCategory(val id: String = "", val name: String = "", val icon: String = "", val hue: Int = 0, val tools: List<String> = emptyList())
data class FunctionInfo(val id: String = "", val name: String = "", val icon: String = "", val more: Boolean = false, val categories: List<FunctionCategory> = emptyList())

data class NavItem(val slug: String = "", val name: String = "", val tool: String = "")
data class NavSection(val id: String = "", val name: String = "", val items: List<NavItem> = emptyList())
data class StudioInfo(
    val id: String = "", val name: String = "", val icon: String = "", val description: String = "",
    val categories: List<String> = emptyList(), val tools: List<String> = emptyList(), val single: String? = null,
    val sections: List<NavSection> = emptyList(),
)

/** A screen, mode or alias: what can be opened by its slug. A screen's slug is its tool id. */
data class EntryInfo(
    val slug: String = "", val name: String = "", val tool: String = "", val toolName: String = "", val category: String = "",
    val description: String = "", val icon: String = "", val hue: Int = 0, val bulk: Boolean = false,
) {
    val isScreen: Boolean get() = slug == tool
}

data class TextModeInfo(val id: String = "", val tool: String = "", val name: String = "", val language: String? = null, val needsBackend: Boolean = false)

class Catalog(
    val categories: List<CategoryInfo>,
    val functions: List<FunctionInfo>,
    val nav: List<StudioInfo>,
    val entries: List<EntryInfo>,
    val textModes: List<TextModeInfo>,
) {
    val bySlug: Map<String, EntryInfo> = entries.associateBy { it.slug }
    private val categoryById = categories.associateBy { it.id }

    fun entry(slug: String): EntryInfo? = bySlug[slug]
    fun category(id: String): CategoryInfo? = categoryById[id]

    /** One row per screen, without the pages that live in Settings (extension/src/browse.ts IN_SETTINGS). */
    val screens: List<EntryInfo> by lazy { entries.filter { it.isScreen && !inSettings(it) } }

    /** A favourite or recent id as an entry: the slug itself, else the screen of that tool. */
    fun favoriteEntry(id: String): EntryInfo? = bySlug[id] ?: entries.firstOrNull { it.tool == id && it.isScreen }

    /** The studio and section a slug opens in (core/nav.ts placeOf), for breadcrumbs. */
    fun placeOf(slug: String): Pair<StudioInfo, NavSection>? {
        for (s in nav) for (x in s.sections) if (x.items.any { it.slug == slug }) return s to x
        val tool = bySlug[slug]?.tool ?: return null
        for (s in nav) for (x in s.sections) if (x.items.any { it.tool == tool }) return s to x
        return null
    }

    /** "Category › Studio › Section" for an entry. */
    fun breadcrumb(slug: String): String {
        val e = bySlug[slug] ?: return ""
        val place = placeOf(slug)
        val cat = category(place?.first?.categories?.firstOrNull() ?: e.category)?.name ?: e.category
        val parts = mutableListOf(cat)
        if (place != null) {
            parts += place.first.name
            if (place.first.sections.size > 1 && place.second.name != place.first.name) parts += place.second.name
        } else if (!e.isScreen) parts += e.toolName
        return parts.joinToString(" › ")
    }

    companion object {
        private data class Raw(
            val format: String? = null, val version: Int = 0,
            val categories: List<CategoryInfo>? = null, val functions: List<FunctionInfo>? = null, val nav: List<StudioInfo>? = null,
            val entries: List<EntryInfo>? = null, val textModes: List<TextModeInfo>? = null,
        )

        fun inSettings(e: EntryInfo): Boolean = e.tool == "devvy-connections" || e.slug == "cloud-connections"

        /** Parse catalog.json. Throws IllegalArgumentException when it is not one. */
        fun parse(json: String): Catalog {
            val raw = try { Gson().fromJson(json, Raw::class.java) } catch (e: JsonParseException) { throw IllegalArgumentException("Not a tool catalogue: ${e.message}") }
                ?: throw IllegalArgumentException("Empty tool catalogue")
            require(raw.format == "devvy-jetbrains-catalog") { "Not a tool catalogue (format ${raw.format})" }
            // Gson fills missing lists with null despite the defaults: normalise each record.
            return Catalog(
                categories = raw.categories.orEmpty(),
                functions = raw.functions.orEmpty().map { f -> f.copy(categories = f.categories.orEmptyList().map { it.copy(tools = it.tools.orEmptyList()) }) },
                nav = raw.nav.orEmpty().map { s ->
                    s.copy(categories = s.categories.orEmptyList(), tools = s.tools.orEmptyList(),
                        sections = s.sections.orEmptyList().map { x -> x.copy(items = x.items.orEmptyList()) })
                },
                entries = raw.entries.orEmpty().filter { !it.slug.isNullOrEmpty() },
                textModes = raw.textModes.orEmpty(),
            )
        }

        @Suppress("UNNECESSARY_SAFE_CALL", "USELESS_ELVIS")
        private fun <T> List<T>?.orEmptyList(): List<T> = this ?: emptyList()

        /** The catalogue bundled in the plugin, or an empty one (a build without it). */
        val bundled: Catalog by lazy {
            val text = Catalog::class.java.getResourceAsStream("/devvy/catalog.json")?.use { String(it.readBytes(), Charsets.UTF_8) }
            if (text == null) empty() else try { parse(text) } catch (_: IllegalArgumentException) { empty() }
        }

        fun empty() = Catalog(emptyList(), emptyList(), emptyList(), emptyList(), emptyList())
    }
}
