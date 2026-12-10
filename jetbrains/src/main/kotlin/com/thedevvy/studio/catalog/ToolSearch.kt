package com.thedevvy.studio.catalog

/**
 * Searching the catalogue: Search Everywhere's "Devvy Tools" tab, "Open Tool…" and "Run Tool on
 * Selection…". Every entry is searchable (screens, their modes and aliases), so a mode is found
 * by its own name and opens the right studio and section. Ranked: exact name, name prefix, a word of
 * the name, name contains, then tool name / description / breadcrumb.
 *
 * Near-identical results are shown once: two names for the same screen or mode that differ only in
 * case or punctuation (the Diff screen's aliases "Text Diff" and "Text diff").
 */
data class SearchHit(val entry: EntryInfo, val breadcrumb: String, val score: Int)

class ToolSearch(private val catalog: Catalog) {
    private val crumbs = HashMap<String, String>()
    private fun crumb(slug: String) = crumbs.getOrPut(slug) { catalog.breadcrumb(slug) }

    fun search(query: String, limit: Int = 50, allowed: (EntryInfo) -> Boolean = { true }, only: Set<String>? = null): List<SearchHit> {
        val q = query.trim().lowercase()
        val words = q.split(Regex("\\s+")).filter { it.isNotEmpty() }
        val out = ArrayList<SearchHit>()
        for (e in catalog.entries) {
            if (e.unlisted || Catalog.inSettings(e) || !allowed(e)) continue
            if (only != null && e.slug !in only) continue
            val s = score(e, q, words)
            if (s > 0) out += SearchHit(e, crumb(e.slug), s)
        }
        // Higher score first; then screens before their modes, then by name.
        val sorted = out.sortedWith(compareByDescending<SearchHit> { it.score }.thenBy { if (it.entry.isScreen) 0 else 1 }.thenBy { it.entry.name.lowercase() })
        return sorted.distinctBy { dedupeKey(it.entry) }.take(limit)
    }

    private fun score(e: EntryInfo, q: String, words: List<String>): Int {
        if (q.isEmpty()) return 1
        val name = e.name.lowercase()
        val hay = "${e.name} ${e.toolName} ${e.slug} ${e.description} ${crumb(e.slug)}".lowercase()
        if (words.any { it !in hay }) return 0
        // "json format": the tool's name and the mode's ("JSON Formatter › Format"), every word the start
        // of one of theirs; better when the last word starts the mode's own name.
        val nameWords = tokens(e.name)
        val both = tokens(e.toolName) + nameWords
        val byBoth = !e.isScreen && words.size > 1 && words.all { w -> both.any { it.startsWith(w) } }
        return when {
            name == q || e.slug == q -> 100
            name.startsWith(q) -> 80
            byBoth && nameWords.any { it.startsWith(words.last()) } -> 70
            byBoth -> 65
            name.split(Regex("[^a-z0-9]+")).any { it.startsWith(q) } -> 60
            q in name -> 50
            e.toolName.lowercase().contains(q) -> 30
            else -> 10
        }
    }

    private fun tokens(s: String): List<String> = s.lowercase().split(Regex("[^a-z0-9]+")).filter { it.isNotEmpty() }

    companion object {
        /** The same thing twice: one screen (tool) and the same name once case and punctuation are set aside. */
        fun dedupeKey(e: EntryInfo): String = e.tool + "|" + normalise(e.name)
        fun normalise(name: String): String = name.lowercase().replace(Regex("[^a-z0-9]+"), " ").trim()
    }
}
