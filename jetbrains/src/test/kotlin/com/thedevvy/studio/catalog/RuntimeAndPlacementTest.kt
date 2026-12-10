package com.thedevvy.studio.catalog

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.io.File

/**
 * A catalogue like the real one's Diff and JSON tools: a mode listed by two studios, aliases that
 * differ only in case, the app's own placement exported with each entry, and an edition's functions.
 */
object PlacedFixture {
    fun json(functionConfig: String = """{"functions":[],"ownCategories":[]}""") = """
    {"format":"devvy-jetbrains-catalog","version":1,
     "categories":[{"id":"data","name":"Data","icon":"Braces","hue":200},{"id":"developer","name":"Developer","icon":"Code2","hue":160},{"id":"text","name":"Text","icon":"Type","hue":40},{"id":"my-tools","name":"My tools","icon":"Wrench","hue":250},{"id":"team-internal","name":"Team tools","icon":"Building","hue":300}],
     "functions":[],
     "functionConfig":$functionConfig,
     "nav":[
       {"id":"json-studio","name":"JSON Studio","icon":"Braces","description":"","categories":["data"],"tools":["json-tools"],
        "sections":[{"id":"format","name":"Format","items":[{"slug":"json-formatter","name":"Format","tool":"json-tools"},{"slug":"json-minifier","name":"Minify","tool":"json-tools"}]},
                    {"id":"compare","name":"Compare","items":[{"slug":"json-diff","name":"JSON diff","tool":"diff-tool"}]}]},
       {"id":"compare","name":"Diff & Compare","icon":"GitCompare","description":"","categories":["developer","data"],"tools":["diff-tool"],
        "sections":[{"id":"text","name":"Text","items":[{"slug":"diff-tool","name":"Diff","tool":"diff-tool"}]},
                    {"id":"json","name":"JSON","items":[{"slug":"json-diff","name":"JSON diff","tool":"diff-tool"}]}]}
     ],
     "entries":[
       {"slug":"json-tools","name":"JSON Formatter","tool":"json-tools","toolName":"JSON Formatter","category":"data","description":"","icon":"Braces","hue":200,"bulk":false,"studio":"json-studio","section":"format"},
       {"slug":"json-formatter","name":"Format","tool":"json-tools","toolName":"JSON Formatter","category":"data","description":"Pretty-print JSON","icon":"Braces","hue":200,"bulk":true,"studio":"json-studio","section":"format"},
       {"slug":"json-minifier","name":"Minify","tool":"json-tools","toolName":"JSON Formatter","category":"data","description":"","icon":"Braces","hue":200,"bulk":true,"studio":"json-studio","section":"format"},
       {"slug":"json-escape","name":"Escape string","tool":"json-tools","toolName":"JSON Formatter","category":"data","description":"","icon":"Braces","hue":200,"bulk":true,"studio":"json-studio","section":"format"},
       {"slug":"diff-tool","name":"Diff","tool":"diff-tool","toolName":"Diff","category":"developer","description":"","icon":"GitCompare","hue":160,"bulk":false,"studio":"compare","section":"text"},
       {"slug":"json-diff","name":"JSON diff","tool":"diff-tool","toolName":"Diff","category":"developer","description":"","icon":"GitCompare","hue":160,"bulk":false,"studio":"json-studio","section":"compare"},
       {"slug":"text-compare","name":"Text Diff","tool":"diff-tool","toolName":"Diff","category":"developer","description":"","icon":"GitCompare","hue":160,"bulk":false,"studio":"compare","section":"text"},
       {"slug":"text-diff","name":"Text diff","tool":"diff-tool","toolName":"Diff","category":"developer","description":"","icon":"GitCompare","hue":160,"bulk":false,"studio":"compare","section":"text"},
       {"slug":"sql-formatter","name":"SQL Formatter","tool":"sql-formatter","toolName":"SQL Formatter","category":"developer","description":"","icon":"Database","hue":160,"bulk":false},
       {"slug":"sql-format","name":"Format","tool":"sql-formatter","toolName":"SQL Formatter","category":"developer","description":"","icon":"Database","hue":160,"bulk":false},
       {"slug":"add-line-numbers","name":"Add line numbers","tool":"line-tools","toolName":"Line Tools","category":"text","description":"","icon":"Type","hue":40,"bulk":true},
       {"slug":"address-prefix","name":"Address in prefix list","tool":"ip-tools","toolName":"IP Tools","category":"developer","description":"","icon":"Network","hue":160,"bulk":true},
       {"slug":"case-converter","name":"Case Converter","tool":"case-converter","toolName":"Case Converter","category":"text","description":"","icon":"Type","hue":40,"bulk":true}
     ],
     "textModes":[
       {"id":"address-prefix","tool":"ip-tools","name":"Address in prefix list","language":null},
       {"id":"add-line-numbers","tool":"line-tools","name":"Add line numbers","language":null},
       {"id":"json-formatter","tool":"json-tools","name":"Format","language":"json"},
       {"id":"json-minifier","tool":"json-tools","name":"Minify","language":"json"},
       {"id":"json-escape","tool":"json-tools","name":"Escape string","language":null},
       {"id":"sql-format","tool":"sql-formatter","name":"Format","language":"sql"},
       {"id":"case-converter","tool":"case-converter","name":"Case Converter","language":null}
     ]}
    """.trimIndent()

    fun catalog(functionConfig: String = """{"functions":[],"ownCategories":[]}""") = Catalog.parse(json(functionConfig))

    /** What the app sends for a package added from a folder and a tool of the edition's own category. */
    val runtime = RuntimeTools.parse(JsonParser.parseString("""[
      {"id":"pkg-csv-cleaner","name":"CSV Cleaner","category":"team-internal","description":"Cleans team CSV exports","icon":"Table",
       "modes":[{"id":"pkg-csv-cleaner-run","name":"Clean","language":"csv"}]},
      {"id":"my-note","name":"Note Tidy","category":"my-tools","modes":[]},
      {"id":"pack-thing","name":"Pack Thing","category":"nowhere","modes":[]}
    ]"""))
}

class RuntimeAndPlacementTest {
    private fun find(nodes: List<NavNode>, id: String): NavNode? {
        for (n in nodes) { if (n.id == id) return n; find(n.children, id)?.let { return it } }
        return null
    }
    private fun all(nodes: List<NavNode>): List<NavNode> = nodes.flatMap { listOf(it) + all(it.children) }

    // ---- issue: search results open where their breadcrumb says ----

    @Test fun `the breadcrumb is the app's own placement, so it names where the entry opens`() {
        val c = PlacedFixture.catalog()
        val p = c.placeOf("json-diff")!!
        assertEquals("json-studio", p.studio.id)
        assertEquals("compare", p.section.id)
        assertEquals("Data › JSON Studio › Compare", c.breadcrumb("json-diff"))
        assertEquals("Developer › Diff & Compare › Text", c.breadcrumb("diff-tool"))
        assertTrue(c.opensAsStudio(p))
        // Not in any studio: its own tab.
        assertNull(c.placeOf("case-converter"))
        assertFalse(c.opensAsStudio(c.placeOf("case-converter")))
    }

    @Test fun `near-identical results are shown once`() {
        val s = ToolSearch(PlacedFixture.catalog())
        val hits = s.search("text diff").map { it.entry.slug }
        assertEquals(1, hits.count { it == "text-compare" || it == "text-diff" })
        // Different names of one screen stay.
        assertTrue(s.search("diff").map { it.entry.slug }.containsAll(listOf("diff-tool", "json-diff")))
    }

    @Test fun `the tool's name and the mode's together find a mode`() {
        val s = ToolSearch(PlacedFixture.catalog())
        // The screen named so, then its Format mode ("JSON Formatter › Format").
        assertEquals(listOf("json-tools", "json-formatter"), s.search("json format").take(2).map { it.entry.slug })
    }

    @Test fun `rows under a studio's section open there`() {
        val tree = ToolTreeBuilder(PlacedFixture.catalog()).build()
        val compare = all(tree).first { it.id.endsWith("studio:json-studio/compare") }
        assertEquals("json-diff", compare.slug)
        assertEquals("json-studio", compare.studio)
        assertEquals("compare", compare.section)
        val format = all(tree).first { it.id.endsWith("studio:json-studio/format/json-minifier") }
        assertEquals("json-studio" to "format", format.studio to format.section)
        // Favourites open where the app places them.
        val fav = ToolTreeBuilder(PlacedFixture.catalog()).build(favorites = listOf("json-diff"))[0].children[0]
        assertNull(fav.studio)
    }

    // ---- issue: tools installed at run time ----

    @Test fun `the app's run-time tools are checked`() {
        val parsed = RuntimeTools.parse(JsonParser.parseString("""[
          {"id":"ok-1","name":"Ok","category":"text","modes":[{"id":"ok-1-m","name":"Run"},{"id":"bad id","name":"x"},{"id":"no-name"}]},
          {"id":"ok-1","name":"Duplicate","category":"text"},
          {"id":"../etc","name":"Bad"},
          {"id":"noname"},
          {"id":"bad-cat","name":"Bad category","category":"<script>","icon":"not an icon!"},
          "junk", 3
        ]"""))
        assertEquals(listOf("ok-1", "bad-cat"), parsed.map { it.id })
        assertEquals(listOf("ok-1-m"), parsed[0].modes.map { it.id })
        assertEquals("", parsed[1].category)
        assertNull(parsed[1].icon)
        assertTrue(RuntimeTools.parse(JsonParser.parseString("{}")).isEmpty())
    }

    @Test fun `run-time tools join the entries and the text modes, once`() {
        val base = PlacedFixture.catalog()
        val c = base.withRuntime(PlacedFixture.runtime + RuntimeTool("json-tools", "Shadow", "data"))
        assertEquals("CSV Cleaner", c.entry("pkg-csv-cleaner")!!.name)
        assertTrue(c.entry("pkg-csv-cleaner")!!.isScreen && c.entry("pkg-csv-cleaner")!!.runtime)
        assertEquals("Table", c.entry("pkg-csv-cleaner")!!.icon)
        assertEquals("Wrench", c.entry("my-note")!!.icon) // its category's icon
        assertEquals("pkg-csv-cleaner", c.entry("pkg-csv-cleaner-run")!!.tool)
        assertEquals("csv", c.textModeById["pkg-csv-cleaner-run"]!!.language)
        // A built-in id is not replaced.
        assertEquals("JSON Formatter", c.entry("json-tools")!!.name)
        assertEquals("Team tools", c.breadcrumb("pkg-csv-cleaner"))
        assertEquals("Other", c.breadcrumb("pack-thing"))
        // Searchable, and the selection runner offers their text modes for their language.
        assertEquals("pkg-csv-cleaner", ToolSearch(c).search("csv cleaner").first().entry.slug)
        assertEquals("pkg-csv-cleaner-run", SelectionTools.choices(c, "csv").first().slug)
        assertTrue(base.withRuntime(emptyList()) === base)
    }

    @Test fun `public tree, run-time tools under their category, an unknown category under Other`() {
        val tree = ToolTreeBuilder(PlacedFixture.catalog().withRuntime(PlacedFixture.runtime)).build()
        assertEquals("my-note", find(tree, "category:my-tools")!!.children.single().slug)
        assertEquals("pkg-csv-cleaner", find(tree, "category:team-internal")!!.children.single().slug)
        assertEquals("pack-thing", find(tree, "category:other")!!.children.single().slug)
    }

    private val layout = """{"functions":[
        {"id":"eng","name":"Engineering","icon":"Code2","pinned":["pkg-csv-cleaner","json-formatter","gone"],
         "categories":[{"id":"data","name":"Data","icon":"Braces","hue":200},{"id":"team-internal","name":"Team tools","icon":"Building","hue":300}]},
        {"id":"ops","name":"Operations","icon":"Server","pinned":[],
         "categories":[{"id":"team-internal","name":"Team tools","icon":"Building","hue":300},{"id":"developer","name":"Developer","icon":"Code2","hue":160,"tools":["diff-tool","not-installed"]}]},
        {"id":"empty","name":"Empty","icon":"Box","pinned":[],"categories":[{"id":"text","name":"Text","icon":"Type","hue":40,"tools":["nope"]}]}
      ],"ownCategories":["team-internal"]}"""

    @Test fun `edition functions place run-time tools under every function with their category, pinned first`() {
        val tree = ToolTreeBuilder(PlacedFixture.catalog(layout).withRuntime(PlacedFixture.runtime)).build()
        assertEquals(listOf("Engineering", "Operations", "More"), tree.map { it.label })
        val eng = tree[0]
        // Pinned first (a run-time tool and a mode), then its categories.
        assertEquals(listOf("pkg-csv-cleaner", "json-formatter"), eng.children.take(2).map { it.slug })
        assertEquals(listOf("Data", "Team tools"), eng.children.drop(2).map { it.label })
        assertEquals("pkg-csv-cleaner", find(tree, "function:eng/team-internal")!!.children.single().slug)
        assertEquals("pkg-csv-cleaner", find(tree, "function:ops/team-internal")!!.children.single().slug)
        // An explicit list keeps what is installed.
        assertEquals("Diff & Compare", find(tree, "function:ops/developer")!!.children.single().label)
        // What no function maps is under More (Other for an unknown category).
        val more = tree.last()
        assertTrue(all(more.children).any { it.slug == "my-note" })
        assertTrue(all(more.children).any { it.slug == "pack-thing" })
        assertFalse(all(more.children).any { it.slug == "pkg-csv-cleaner" })
    }

    @Test fun `an edition's own category with nothing installed yet still shows, with a hint`() {
        val tree = ToolTreeBuilder(PlacedFixture.catalog(layout)).build()
        val team = find(tree, "function:eng/team-internal")!!
        assertEquals(NodeKind.CATEGORY, team.kind)
        val hint = team.children.single()
        assertEquals(NodeKind.EMPTY, hint.kind)
        assertEquals(ToolTreeBuilder.NONE_YET, hint.label)
        assertNull(hint.slug)
        // A built-in category with nothing in it is still left out.
        assertNull(find(tree, "function:empty"))
        // Pinned tools that are not installed are left out.
        assertEquals(listOf("json-formatter"), find(tree, "function:eng")!!.children.filter { it.kind == NodeKind.TOOL }.map { it.slug })
    }

    @Test fun `ids stay unique with functions, pinned rows and hints`() {
        val tree = ToolTreeBuilder(PlacedFixture.catalog(layout).withRuntime(PlacedFixture.runtime)).build(favorites = listOf("pkg-csv-cleaner"), recent = listOf("my-note"))
        val ids = all(tree).map { it.id }
        assertEquals(ids.size, ids.toSet().size)
    }

    // ---- issue: Run Tool on Selection ----

    @Test fun `a JSON selection lists the JSON tools first, the formatter on top`() {
        val list = SelectionTools.choices(PlacedFixture.catalog(), "json")
        assertEquals(listOf("json-formatter", "json-minifier", "json-escape"), list.take(3).map { it.slug })
        assertTrue(list.take(3).all { it.relevant })
        assertFalse(list.drop(3).any { it.relevant })
        // The rest by name.
        assertEquals(listOf("Add line numbers", "Case Converter", "IP Tools › Address in prefix list", "SQL Formatter › Format"), list.drop(3).map { it.label })
    }

    @Test fun `recent picks come first`() {
        val list = SelectionTools.choices(PlacedFixture.catalog(), "json", recent = listOf("case-converter", "json-minifier"))
        assertEquals(listOf("case-converter", "json-minifier", "json-formatter"), list.take(3).map { it.slug })
    }

    @Test fun `an ambiguous mode name says its tool, and the filter matches tool, mode and where`() {
        val list = SelectionTools.choices(PlacedFixture.catalog(), "txt")
        val fmt = list.first { it.slug == "json-formatter" }
        assertEquals("JSON Formatter › Format", fmt.label)
        assertTrue(fmt.filterText.lowercase().startsWith("json formatter format"))
        assertEquals("Add line numbers", list.first { it.slug == "add-line-numbers" }.label)
        assertEquals("Case Converter", list.first { it.slug == "case-converter" }.label)
        // Plain text files: the modes that take any text first.
        assertTrue(list.first().relevant)
        // No file type: alphabetical.
        assertEquals("Add line numbers", SelectionTools.choices(PlacedFixture.catalog(), null).first().label)
    }

    @Test fun `the role's access applies`() {
        val list = SelectionTools.choices(PlacedFixture.catalog(), "json") { it.tool != "json-tools" }
        assertFalse(list.any { it.slug.startsWith("json") })
    }

    /** The real catalogue, when the build exported one: placements resolve and the JSON formatter leads for JSON. */
    @Test fun `the exported catalogue places entries in its studios and ranks the JSON formatter first`() {
        val f = System.getProperty("devvy.catalog")?.let { File(it) }
        assumeTrue("no exported catalogue", f != null && f.isFile)
        val c = Catalog.parse(f!!.readText())
        assumeTrue("an export without placements", c.entries.any { it.studio.isNotEmpty() })
        for (e in c.entries) if (e.studio.isNotEmpty()) assertNotNull("${e.slug} placed in ${e.studio}/${e.section}", c.placeOf(e.slug)?.takeIf { it.studio.id == e.studio })
        assertEquals("json-formatter", SelectionTools.choices(c, "json").first().slug)
        val hits = ToolSearch(c).search("text diff", limit = 100).map { it.entry.slug }
        assertFalse(hits.contains("text-compare") && hits.contains("text-diff"))
    }
}
