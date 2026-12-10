package com.thedevvy.studio.catalog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/** A small catalogue in the export's format (scripts/export-catalog.mjs). */
object Fixture {
    fun json(functions: String = "[]") = """
    {"format":"devvy-jetbrains-catalog","version":1,
     "categories":[{"id":"data","name":"Data","icon":"Braces","hue":200},{"id":"text","name":"Text","icon":"Type","hue":40},{"id":"pdf","name":"PDF","icon":"FileText","hue":0},{"id":"office","name":"Office","icon":"Sheet","hue":90}],
     "functions":$functions,
     "nav":[
       {"id":"converters","name":"Converters","icon":"Repeat","description":"Convert data","categories":["data","text"],"tools":["json-tools","yaml-tools"],
        "sections":[{"id":"json","name":"JSON","items":[{"slug":"json-formatter","name":"Format","tool":"json-tools"},{"slug":"json-minifier","name":"Minify","tool":"json-tools"}]},
                    {"id":"yaml","name":"YAML","items":[{"slug":"yaml-tools","name":"YAML","tool":"yaml-tools"}]}]},
       {"id":"pdf-studio","name":"PDF Studio","icon":"FileText","description":"","categories":["pdf"],"tools":["pdf-workspace"],
        "sections":[{"id":"main","name":"PDF Studio","items":[{"slug":"pdf-workspace","name":"PDF Studio","tool":"pdf-workspace"}]}]}
     ],
     "entries":[
       {"slug":"json-tools","name":"JSON Tools","tool":"json-tools","toolName":"JSON Tools","category":"data","description":"Format, minify and check JSON","icon":"Braces","hue":200,"bulk":false},
       {"slug":"json-formatter","name":"JSON Formatter","tool":"json-tools","toolName":"JSON Tools","category":"data","description":"Pretty-print JSON","icon":"Braces","hue":200,"bulk":true},
       {"slug":"json-minifier","name":"JSON Minifier","tool":"json-tools","toolName":"JSON Tools","category":"data","description":"Minify JSON","icon":"Braces","hue":200,"bulk":true},
       {"slug":"yaml-tools","name":"YAML Tools","tool":"yaml-tools","toolName":"YAML Tools","category":"data","description":"YAML","icon":"Braces","hue":200,"bulk":false},
       {"slug":"case-converter","name":"Case Converter","tool":"case-converter","toolName":"Case Converter","category":"text","description":"UPPER, lower, Title","icon":"Type","hue":40,"bulk":true},
       {"slug":"pdf-workspace","name":"PDF Studio","tool":"pdf-workspace","toolName":"PDF Studio","category":"pdf","description":"View and edit PDF","icon":"FileText","hue":0,"bulk":false},
       {"slug":"sheet-vue","name":"Spreadsheet","tool":"sheet-vue","toolName":"Spreadsheet","category":"office","description":"Spreadsheets","icon":"Sheet","hue":90,"bulk":false},
       {"slug":"devvy-connections","name":"Connections","tool":"devvy-connections","toolName":"Connections","category":"data","description":"","icon":"Plug","hue":0,"bulk":false}
     ],
     "textModes":[
       {"id":"json-formatter","tool":"json-tools","name":"JSON Formatter","language":"json","needsBackend":false},
       {"id":"json-minifier","tool":"json-tools","name":"JSON Minifier","language":"json","needsBackend":false},
       {"id":"case-converter","tool":"case-converter","name":"Case Converter","language":null,"needsBackend":false}
     ]}
    """.trimIndent()

    fun catalog(functions: String = "[]") = Catalog.parse(json(functions))
}

class CatalogTest {
    @Test fun `keeps unlisted entries out of the tree and search, but can still open them`() {
        val c = Catalog.parse("""
            {"format":"devvy-jetbrains-catalog","version":1,"categories":[],"entries":[
              {"slug":"pdf-convert","name":"PDF Convert","tool":"pdf-convert","toolName":"PDF Convert","category":"pdf","description":"Convert PDF"},
              {"slug":"ocr-languages","name":"OCR languages","tool":"ocr-languages","toolName":"OCR languages","category":"pdf","description":"OCR language packs","unlisted":true}
            ]}
        """.trimIndent())
        assertEquals(listOf("pdf-convert"), c.screens.map { it.slug })
        assertTrue(ToolSearch(c).search("ocr languages").none { it.entry.slug == "ocr-languages" })
        assertNotNull(c.entry("ocr-languages"))
        assertFalse(c.entry("pdf-convert")!!.unlisted)
    }

    @Test fun `parses the export and leaves out Settings pages`() {
        val c = Fixture.catalog()
        assertEquals(8, c.entries.size)
        assertFalse(c.screens.any { it.tool == "devvy-connections" })
        assertTrue(c.entry("json-formatter")!!.let { !it.isScreen && it.tool == "json-tools" })
    }

    @Test(expected = IllegalArgumentException::class)
    fun `refuses something that is not a catalogue`() { Catalog.parse("""{"format":"other"}""") }

    @Test fun `breadcrumbs name the category, studio and section`() {
        val c = Fixture.catalog()
        assertEquals("Data › Converters › JSON", c.breadcrumb("json-formatter"))
        assertEquals("PDF › PDF Studio", c.breadcrumb("pdf-workspace"))
        assertEquals("Text", c.breadcrumb("case-converter"))
    }

    @Test fun `a favourite id is a slug or a tool`() {
        val c = Fixture.catalog()
        assertEquals("json-formatter", c.favoriteEntry("json-formatter")!!.slug)
        assertEquals("yaml-tools", c.favoriteEntry("yaml-tools")!!.slug)
        assertNull(c.favoriteEntry("nope"))
    }

    /** The catalogue the build exported from the real registry, when there is one (build.gradle.kts sets devvy.catalog). */
    @Test fun `the exported catalogue builds a tree and every viewer exists`() {
        val f = System.getProperty("devvy.catalog")?.let { File(it) }
        assumeTrue("no exported catalogue", f != null && f.isFile)
        val c = Catalog.parse(f!!.readText())
        assertTrue(c.entries.size > 100)
        val tree = ToolTreeBuilder(c).build()
        assertTrue(tree.isNotEmpty())
        for (ext in listOf("xlsx", "csv", "pdf", "docx", "pptx")) assertEquals(ext, FileTool.Kind.VIEWER, FileTools.forExtension(ext, c).firstOrNull()?.kind)
        assertTrue(FileTools.forExtension("json", c).any { it.slug == "json-formatter" })
        assertNotNull(ToolSearch(c).search("json format").firstOrNull())
    }
}
