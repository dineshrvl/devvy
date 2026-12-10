package com.thedevvy.studio.catalog

/**
 * The list "Run Tool on Selection…" shows: every text mode, the relevant ones first.
 *
 * 1. The last tool run on a selection, then the other recent picks (newest first).
 * 2. The modes for the file's language (FileTools.languageOf): its text modes, then modes that name
 *    the language ("Escape JSON string"); among them formatters first ("JSON Formatter › Format").
 * 3. Everything else by name.
 *
 * A mode whose name says little on its own ("Format", "Sign") is shown as "Tool › Mode", and the
 * filter matches the tool's name, the mode's and where it lives, so "json format" finds
 * "JSON Formatter › Format". Pure, so it is unit-tested (SelectionToolsTest).
 */
data class SelectionChoice(val slug: String, val label: String, val where: String, val icon: String?, val filterText: String, val relevant: Boolean)

object SelectionTools {
    /** Words that name a language in a tool's or mode's name. */
    private val LANGUAGE_WORDS: Map<String, List<String>> = mapOf(
        "json" to listOf("json"), "yaml" to listOf("yaml", "yml"), "xml" to listOf("xml"), "csv" to listOf("csv", "tsv"),
        "sql" to listOf("sql"), "markdown" to listOf("markdown"), "javascript" to listOf("javascript", "js"),
        "typescript" to listOf("typescript", "ts"), "html" to listOf("html"), "css" to listOf("css"), "ini" to listOf("ini", "toml"),
        "shell" to listOf("shell", "bash"), "plaintext" to listOf("text", "lines"),
    )

    private fun words(s: String): List<String> = s.lowercase().split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }

    /** "Tool › Mode" when the mode's name alone is ambiguous or says nothing of its tool. */
    fun label(mode: TextModeInfo, toolName: String, duplicateNames: Set<String>): String {
        val n = ToolSearch.normalise(mode.name)
        if (toolName.isEmpty() || n == ToolSearch.normalise(toolName)) return mode.name
        val shared = words(mode.name).toSet().intersect(words(toolName).filter { it.length >= 3 }.toSet())
        return if (n in duplicateNames || shared.isEmpty()) "$toolName › ${mode.name}" else mode.name
    }

    fun choices(catalog: Catalog, extension: String?, recent: List<String> = emptyList(), allowed: (EntryInfo) -> Boolean = { true }): List<SelectionChoice> {
        val language = FileTools.languageOf(extension)
        val modes = catalog.textModes.filter { m -> catalog.entry(m.id)?.let { allowed(it) } == true }
        val counts = modes.groupingBy { ToolSearch.normalise(it.name) }.eachCount()
        val duplicates = counts.filterValues { it > 1 }.keys
        val order = catalog.textModes.withIndex().associate { it.value.id to it.index }
        val langWords = language?.let { LANGUAGE_WORDS[it] }.orEmpty()

        fun relevance(m: TextModeInfo, e: EntryInfo): Int {
            if (language == null) return 0
            if (m.language == language) return 2
            val named = (words(m.name) + words(e.toolName) + words(m.id)).toSet()
            // Plain text files: modes that take any text; a structured format: modes that name it.
            if (language == "plaintext") return if (m.language == null) 1 else 0
            return if (langWords.any { it in named }) 1 else 0
        }

        data class Row(val m: TextModeInfo, val e: EntryInfo, val rel: Int, val label: String)
        val rows = modes.map { m ->
            val e = catalog.entry(m.id)!!
            Row(m, e, relevance(m, e), label(m, e.toolName, duplicates))
        }
        val recentIdx = recent.withIndex().associate { it.value to it.index }
        val sorted = rows.sortedWith(
            compareBy<Row>({ recentIdx[it.m.id] ?: Int.MAX_VALUE })
                .thenByDescending { it.rel }
                // Among the relevant ones: formatters first, then by tool, the modes in the tool's own order.
                .thenBy { if (it.rel > 0 && "format" in it.e.toolName.lowercase()) 0 else 1 }
                .thenBy { if (it.rel > 0) it.e.toolName.lowercase() else "" }
                .thenBy { if (it.rel > 0) order[it.m.id] ?: 0 else 0 }
                .thenBy { it.label.lowercase() },
        )
        return sorted.map { r ->
            val where = catalog.breadcrumb(r.m.id)
            SelectionChoice(r.m.id, r.label, where, r.e.icon, "${r.e.toolName} ${r.m.name} $where", r.rel > 0)
        }
    }
}
