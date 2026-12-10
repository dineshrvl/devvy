package com.thedevvy.studio.catalog

import com.google.gson.Gson
import com.google.gson.JsonElement
import com.google.gson.JsonParseException

/**
 * The tool catalogue the native views list: devvy/catalog.json, exported at build time from the
 * studio's headless registry (scripts/export-catalog.mjs), the same data the VS Code extension reads
 * from studio/src/headless (categories(), functions(), nav(), entries(), textModes()), plus the tools
 * the app installed at run time ([withRuntime], RuntimeTools).
 */
data class CategoryInfo(val id: String = "", val name: String = "", val icon: String = "", val hue: Int = 0)

data class FunctionCategory(val id: String = "", val name: String = "", val icon: String = "", val hue: Int = 0, val tools: List<String> = emptyList())
data class FunctionInfo(val id: String = "", val name: String = "", val icon: String = "", val more: Boolean = false, val categories: List<FunctionCategory> = emptyList())

/**
 * An edition's business function as configured (edition.json `functions`), not resolved against the
 * catalogue, so tools installed at run time find their place in it (ToolTreeBuilder).
 * `tools` null: every tool of the category.
 */
data class FunctionConfigCategory(val id: String = "", val name: String = "", val icon: String = "", val hue: Int = 0, val tools: List<String>? = null)
data class FunctionConfig(val id: String = "", val name: String = "", val icon: String = "", val pinned: List<String> = emptyList(), val categories: List<FunctionConfigCategory> = emptyList())
data class FunctionLayout(val functions: List<FunctionConfig> = emptyList(), val ownCategories: List<String> = emptyList())

data class NavItem(val slug: String = "", val name: String = "", val tool: String = "")
data class NavSection(val id: String = "", val name: String = "", val items: List<NavItem> = emptyList())
data class StudioInfo(
    val id: String = "", val name: String = "", val icon: String = "", val description: String = "",
    val categories: List<String> = emptyList(), val tools: List<String> = emptyList(), val single: String? = null,
    val sections: List<NavSection> = emptyList(),
)

/**
 * A screen, mode or alias: what can be opened by its slug. A screen's slug is its tool id.
 * `studio` and `section`: where the app opens it (core/nav.ts placeOf), when a studio lists it.
 * `runtime`: installed in the app after the plugin was built (your own tools, packages, tool packs).
 */
data class EntryInfo(
    val slug: String = "", val name: String = "", val tool: String = "", val toolName: String = "", val category: String = "",
    val description: String = "", val icon: String = "", val hue: Int = 0, val bulk: Boolean = false,
    val studio: String = "", val section: String = "", val runtime: Boolean = false,
    /** Kept out of the tree and search (a Settings page kept for old links, a mobile-only screen); its slug still opens it. */
    val unlisted: Boolean = false,
) {
    val isScreen: Boolean get() = slug == tool
}

data class TextModeInfo(val id: String = "", val tool: String = "", val name: String = "", val language: String? = null, val needsBackend: Boolean = false)

/** Where a slug opens: a studio and one of its sections. */
data class Place(val studio: StudioInfo, val section: NavSection)

class Catalog(
    val categories: List<CategoryInfo>,
    val functions: List<FunctionInfo>,
    val nav: List<StudioInfo>,
    val entries: List<EntryInfo>,
    val textModes: List<TextModeInfo>,
    val functionLayout: FunctionLayout = FunctionLayout(),
) {
    val bySlug: Map<String, EntryInfo> = entries.associateBy { it.slug }
    private val categoryById = categories.associateBy { it.id }
    private val studioById = nav.associateBy { it.id }

    fun entry(slug: String): EntryInfo? = bySlug[slug]
    fun category(id: String): CategoryInfo? = categoryById[id]
    fun studio(id: String?): StudioInfo? = id?.let { studioById[it] }

    /** One row per screen, without the pages that live in Settings (extension/src/browse.ts IN_SETTINGS). */
    val screens: List<EntryInfo> by lazy { entries.filter { it.isScreen && !it.unlisted && !inSettings(it) } }

    /** A favourite or recent id as an entry: the slug itself, else the screen of that tool. */
    fun favoriteEntry(id: String): EntryInfo? = bySlug[id] ?: entries.firstOrNull { it.tool == id && it.isScreen }

    /**
     * The studio and section a slug opens in: the app's own placement (core/nav.ts placeOf, exported
     * with the entry), so the breadcrumb says where it opens. An older export without it: the first
     * section listing the slug, then its screen.
     */
    fun placeOf(slug: String): Place? {
        val e = bySlug[slug]
        if (e != null && e.studio.isNotEmpty()) {
            val s = studioById[e.studio]
            val x = s?.sections?.firstOrNull { it.id == e.section }
            if (s != null && x != null) return Place(s, x)
        }
        for (s in nav) for (x in s.sections) if (x.items.any { it.slug == slug }) return Place(s, x)
        val tool = e?.tool ?: return null
        for (s in nav) for (x in s.sections) if (x.items.any { it.tool == tool }) return Place(s, x)
        return null
    }

    /** "Category › Studio › Section" for a place (the same words a studio's tab says in the app: ToolFrame studioCrumb). */
    fun placeCrumb(place: Place): String {
        val catId = place.studio.categories.firstOrNull() ?: ""
        val parts = mutableListOf(category(catId)?.name ?: catId)
        parts += place.studio.name
        if (place.studio.sections.size > 1 && place.section.name != place.studio.name) parts += place.section.name
        return parts.filter { it.isNotEmpty() }.joinToString(" › ")
    }

    /** "Category › Studio › Section" for an entry. */
    fun breadcrumb(slug: String): String {
        val e = bySlug[slug] ?: return ""
        val place = placeOf(slug)
        if (place != null) return placeCrumb(place)
        val parts = mutableListOf(category(e.category)?.name ?: OTHER_NAME)
        if (!e.isScreen) parts += e.toolName
        return parts.joinToString(" › ")
    }

    /**
     * Whether opening `slug` in `place` shows a studio (its sections above the screen) rather than the
     * one screen: a studio of one screen is that screen (nav `single`).
     */
    fun opensAsStudio(place: Place?): Boolean = place != null && place.studio.single == null && place.studio.sections.isNotEmpty()

    /** The text modes for "Run Tool on Selection…", by id. */
    val textModeById: Map<String, TextModeInfo> by lazy { textModes.associateBy { it.id } }

    /**
     * This catalogue with the tools the app installed at run time: a screen entry for each tool not in
     * it already, an entry for each of its text modes, and those modes for the selection. Their
     * category is theirs when the catalogue has it, else "Other".
     */
    fun withRuntime(tools: List<RuntimeTool>): Catalog {
        if (tools.isEmpty()) return this
        val known = bySlug.keys.toMutableSet()
        val extraEntries = mutableListOf<EntryInfo>()
        val extraModes = mutableListOf<TextModeInfo>()
        for (t in tools) {
            if (t.id in known) continue
            known += t.id
            val cat = category(t.category)
            val icon = t.icon?.takeIf { it.isNotEmpty() } ?: cat?.icon ?: "Wrench"
            extraEntries += EntryInfo(slug = t.id, name = t.name, tool = t.id, toolName = t.name, category = t.category, description = t.description,
                icon = icon, hue = cat?.hue ?: 250, runtime = true)
            for (m in t.modes) {
                if (m.id in known) continue
                known += m.id
                extraEntries += EntryInfo(slug = m.id, name = m.name, tool = t.id, toolName = t.name, category = t.category, description = t.description,
                    icon = icon, hue = cat?.hue ?: 250, runtime = true)
                extraModes += TextModeInfo(id = m.id, tool = t.id, name = m.name, language = m.language)
            }
        }
        if (extraEntries.isEmpty()) return this
        return Catalog(categories, functions, nav, entries + extraEntries, textModes + extraModes, functionLayout)
    }

    companion object {
        const val OTHER_NAME = "Other"

        private data class Raw(
            val format: String? = null, val version: Int = 0,
            val categories: List<CategoryInfo>? = null, val functions: List<FunctionInfo>? = null, val nav: List<StudioInfo>? = null,
            val entries: List<EntryInfo>? = null, val textModes: List<TextModeInfo>? = null, val functionConfig: FunctionLayout? = null,
        )

        fun inSettings(e: EntryInfo): Boolean = e.tool == "devvy-connections" || e.slug == "cloud-connections"

        /** Parse catalog.json. Throws IllegalArgumentException when it is not one. */
        fun parse(json: String): Catalog {
            val raw = try { Gson().fromJson(json, Raw::class.java) } catch (e: JsonParseException) { throw IllegalArgumentException("Not a tool catalogue: ${e.message}") }
                ?: throw IllegalArgumentException("Empty tool catalogue")
            require(raw.format == "devvy-jetbrains-catalog") { "Not a tool catalogue (format ${raw.format})" }
            // Gson fills missing lists and strings with null despite the defaults: normalise each record.
            val layout = raw.functionConfig
            return Catalog(
                categories = raw.categories.orEmpty(),
                functions = raw.functions.orEmpty().map { f -> f.copy(categories = f.categories.orEmptyList().map { it.copy(tools = it.tools.orEmptyList()) }) },
                nav = raw.nav.orEmpty().map { s ->
                    s.copy(categories = s.categories.orEmptyList(), tools = s.tools.orEmptyList(),
                        sections = s.sections.orEmptyList().map { x -> x.copy(items = x.items.orEmptyList()) })
                },
                entries = raw.entries.orEmpty().filter { !it.slug.isNullOrEmpty() }.map { it.copy(studio = it.studio.orEmptyString(), section = it.section.orEmptyString()) },
                textModes = raw.textModes.orEmpty(),
                functionLayout = FunctionLayout(
                    functions = layout?.functions.orEmptyList().map { f ->
                        f.copy(pinned = f.pinned.orEmptyList(), categories = f.categories.orEmptyList())
                    },
                    ownCategories = layout?.ownCategories.orEmptyList(),
                ),
            )
        }

        @Suppress("UNNECESSARY_SAFE_CALL", "USELESS_ELVIS")
        private fun <T> List<T>?.orEmptyList(): List<T> = this ?: emptyList()
        @Suppress("UNNECESSARY_SAFE_CALL", "USELESS_ELVIS")
        private fun String?.orEmptyString(): String = this ?: ""

        /** The catalogue bundled in the plugin, or an empty one (a build without it). */
        val bundled: Catalog by lazy {
            val text = Catalog::class.java.getResourceAsStream("/devvy/catalog.json")?.use { String(it.readBytes(), Charsets.UTF_8) }
            if (text == null) empty() else try { parse(text) } catch (_: IllegalArgumentException) { empty() }
        }

        fun empty() = Catalog(emptyList(), emptyList(), emptyList(), emptyList(), emptyList())
    }
}

/** A text mode of a tool installed at run time. */
data class RuntimeMode(val id: String, val name: String, val language: String? = null)

/** A tool the app installed at run time (studio/src/platform/hostApp.ts runtimeTools). */
data class RuntimeTool(val id: String, val name: String, val category: String, val description: String = "", val icon: String? = null, val modes: List<RuntimeMode> = emptyList())

/**
 * The tools the app says it has installed at run time (the bridge's 'tools' message), checked: ids
 * as the app makes them, names and texts of a sane length, at most [MAX] tools. Anything else in the
 * message is ignored. Pure, so it is unit-tested.
 */
object RuntimeTools {
    const val MAX = 2000
    private val ID = Regex("^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$")
    private val ICON = Regex("^[A-Za-z][A-Za-z0-9]{0,60}$")

    fun parse(json: JsonElement?): List<RuntimeTool> {
        if (json == null || !json.isJsonArray) return emptyList()
        val out = ArrayList<RuntimeTool>()
        val seen = HashSet<String>()
        for (el in json.asJsonArray) {
            if (out.size >= MAX) break
            if (!el.isJsonObject) continue
            val o = el.asJsonObject
            val id = o.text("id") ?: continue
            if (!ID.matches(id) || !seen.add(id)) continue
            val name = o.text("name")?.trim()?.take(120)?.ifEmpty { null } ?: continue
            val category = o.text("category")?.takeIf { ID.matches(it) } ?: ""
            val modes = o.get("modes")?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { m ->
                if (!m.isJsonObject) return@mapNotNull null
                val mo = m.asJsonObject
                val mid = mo.text("id")?.takeIf { ID.matches(it) } ?: return@mapNotNull null
                val mname = mo.text("name")?.trim()?.take(120)?.ifEmpty { null } ?: return@mapNotNull null
                RuntimeMode(mid, mname, mo.text("language")?.takeIf { it.length <= 40 })
            }?.take(200).orEmpty()
            out += RuntimeTool(id, name, category, o.text("description")?.take(400).orEmpty(), o.text("icon")?.takeIf { ICON.matches(it) }, modes)
        }
        return out
    }

    private fun com.google.gson.JsonObject.text(k: String): String? = get(k)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isString }?.asString
}
