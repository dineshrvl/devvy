package com.thedevvy.studio.catalog

/**
 * Which tools open a file, by its extension: "Open With Tool…" in the editor and Project view menus.
 *
 * - Documents open in the app's viewers, as the VS Code extension's custom editors do
 *   (extension/package.json customEditors, extension/src/editors.ts): spreadsheets and CSV in the
 *   spreadsheet, PDF in PDF Studio, Word and PowerPoint in their viewers. `writable`: saving writes
 *   the file back.
 * - Text formats (JSON, YAML, XML, CSV, SQL, Markdown, code…) offer the text tools for that language
 *   (catalog textModes), with the file's text as their input. Plain text files offer the plain text tools.
 */
data class FileTool(val slug: String, val name: String, val kind: Kind, val writable: Boolean = false, val breadcrumb: String = "") {
    enum class Kind { VIEWER, TEXT }
}

object FileTools {
    private data class Viewer(val slug: String, val writable: Boolean)

    /** extension/src/editors.ts EDITORS. */
    private val VIEWERS: Map<String, Viewer> = buildMap {
        for (e in listOf("xlsx", "xlsm", "xls", "ods", "csv", "tsv")) put(e, Viewer("sheet-vue", true))
        put("pdf", Viewer("pdf-workspace", false))
        for (e in listOf("docx", "docm", "dotx")) put(e, Viewer("word-viewer", false))
        put("pptx", Viewer("powerpoint-viewer", false))
    }

    /** The text tools' language for an extension (the languages the catalogue's text modes name). */
    private val LANGUAGE: Map<String, String> = buildMap {
        put("json", "json"); put("jsonc", "json"); put("json5", "json"); put("geojson", "json")
        put("yaml", "yaml"); put("yml", "yaml")
        for (e in listOf("xml", "xsd", "xsl", "svg", "plist", "pom")) put(e, "xml")
        put("csv", "csv"); put("tsv", "csv")
        put("sql", "sql")
        put("md", "markdown"); put("markdown", "markdown")
        for (e in listOf("js", "mjs", "cjs", "jsx")) put(e, "javascript")
        for (e in listOf("ts", "mts", "cts", "tsx")) put(e, "typescript")
        put("html", "html"); put("htm", "html")
        put("css", "css")
        put("ini", "ini"); put("properties", "ini"); put("cfg", "ini"); put("conf", "ini"); put("toml", "ini")
        for (e in listOf("sh", "bash", "zsh")) put(e, "shell")
        for (e in listOf("txt", "log", "text")) put(e, "plaintext")
    }

    /** The text tools' language for a file extension ("json", "yaml"…), or null. */
    fun languageOf(extension: String?): String? = extension?.lowercase()?.let { LANGUAGE[it] }

    /** Extensions some tool opens (for the action's visibility). */
    fun handles(extension: String?): Boolean {
        val e = extension?.lowercase() ?: return false
        return e in VIEWERS || e in LANGUAGE
    }

    /** True for files the app's viewers open as bytes (not text). */
    fun isDocument(extension: String?): Boolean = extension?.lowercase()?.let { it in VIEWERS && it != "csv" && it != "tsv" } ?: false

    /** The tools for a file with this extension: its viewer first, then the text tools for its language (plain text ones last). */
    fun forExtension(extension: String?, catalog: Catalog): List<FileTool> {
        val ext = extension?.lowercase() ?: return emptyList()
        val out = mutableListOf<FileTool>()
        VIEWERS[ext]?.let { v -> catalog.entry(v.slug)?.let { out += FileTool(v.slug, it.name, FileTool.Kind.VIEWER, v.writable, catalog.breadcrumb(v.slug)) } }
        val lang = LANGUAGE[ext]
        if (lang != null) {
            val modes = catalog.textModes.filter { it.language == lang }
            for (m in modes.sortedBy { it.name.lowercase() }) {
                if (out.any { it.slug == m.id }) continue
                if (catalog.entry(m.id) == null) continue
                out += FileTool(m.id, m.name, FileTool.Kind.TEXT, false, catalog.breadcrumb(m.id))
            }
        }
        return out
    }
}
