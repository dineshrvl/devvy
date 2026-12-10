package com.thedevvy.studio.catalog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** "Open With Tool…" by file type, and the search behind Search Everywhere and "Open Tool…". */
class FileToolsAndSearchTest {
    private val c = Fixture.catalog()

    @Test fun `the action shows for files a tool opens`() {
        for (ext in listOf("json", "JSON", "yaml", "yml", "csv", "xlsx", "pdf", "docx", "pptx", "xml", "sql", "md", "txt")) assertTrue(ext, FileTools.handles(ext))
        for (ext in listOf(null, "", "exe", "class", "png")) assertFalse("$ext", FileTools.handles(ext))
    }

    @Test fun `documents open in their viewer, writable for spreadsheets`() {
        val pdf = FileTools.forExtension("pdf", c)
        assertEquals(listOf("pdf-workspace"), pdf.map { it.slug })
        assertEquals(FileTool.Kind.VIEWER, pdf[0].kind)
        assertFalse(pdf[0].writable)
        val sheet = FileTools.forExtension("xlsx", c).single()
        assertEquals("sheet-vue", sheet.slug)
        assertTrue(sheet.writable)
        assertTrue(FileTools.isDocument("pdf"))
        assertFalse(FileTools.isDocument("csv"))
    }

    @Test fun `text formats offer the text tools for their language`() {
        assertEquals(listOf("json-formatter", "json-minifier"), FileTools.forExtension("json", c).map { it.slug })
        assertEquals(FileTool.Kind.TEXT, FileTools.forExtension("json", c)[0].kind)
        assertEquals("Data › Converters › JSON", FileTools.forExtension("json", c)[0].breadcrumb)
        // A viewer missing from the catalogue (an edition hid it) is left out.
        assertTrue(FileTools.forExtension("docx", c).isEmpty())
    }

    @Test fun `search finds screens and modes by name, best first`() {
        val s = ToolSearch(c)
        assertEquals("json-formatter", s.search("json formatter").first().entry.slug)
        assertEquals(listOf("json-formatter", "json-minifier", "json-tools").sorted(), s.search("json").map { it.entry.slug }.filter { it.startsWith("json") }.sorted())
        assertEquals("JSON Tools", s.search("json").first().entry.name) // a screen before its modes at the same score
        assertEquals("Data › Converters › JSON", s.search("minify").first().breadcrumb)
        assertTrue(s.search("zzz").isEmpty())
        // Settings pages are not tools.
        assertFalse(s.search("connections").any { it.entry.tool == "devvy-connections" })
        // The role's access.
        assertTrue(s.search("json", allowed = { it.category != "data" }).isEmpty())
        // Description and words in any order.
        assertEquals("case-converter", s.search("title upper").first().entry.slug)
    }
}
