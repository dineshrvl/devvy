package com.thedevvy.studio.catalog

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ToolTreeBuilderTest {
    private fun labels(nodes: List<NavNode>) = nodes.map { it.label }
    private fun find(nodes: List<NavNode>, id: String): NavNode? {
        for (n in nodes) { if (n.id == id) return n; find(n.children, id)?.let { return it } }
        return null
    }

    @Test fun `categories list their studios, then the screens no studio owns`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build()
        val data = tree.first { it.id == "category:data" }
        assertEquals(listOf("Converters"), labels(data.children))
        val conv = data.children[0]
        assertEquals(NodeKind.STUDIO, conv.kind)
        assertEquals(listOf("JSON", "YAML"), labels(conv.children))
        // A section of several items is a folder of them, named as the studio names them.
        assertEquals(listOf("Format", "Minify"), labels(conv.children[0].children))
        assertEquals("json-formatter", conv.children[0].children[0].slug)
        // A section of one item opens it.
        assertEquals("yaml-tools", conv.children[1].slug)
        assertTrue(conv.children[1].isLeaf)
    }

    @Test fun `every category with something in it is listed, in the catalogue's order`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build()
        assertEquals(listOf("category:data", "category:text", "category:pdf", "category:office"), tree.map { it.id })
        // A studio of one screen is that screen.
        val pdf = tree.first { it.id == "category:pdf" }
        assertEquals(NodeKind.TOOL, pdf.children.single().kind)
        assertEquals("pdf-workspace", pdf.children.single().slug)
        // A studio listed under several categories appears under each.
        assertEquals("Converters", tree.first { it.id == "category:text" }.children.first().label)
        assertEquals("Case Converter", tree.first { it.id == "category:text" }.children.last().label)
    }

    @Test fun `favourites and recent come first, each row once`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build(favorites = listOf("json-tools", "json-formatter", "json-formatter"), recent = listOf("case-converter"))
        assertEquals(listOf("Favorites", "Recent"), labels(tree.take(2)))
        assertEquals(listOf("JSON Tools", "JSON Formatter"), labels(tree[0].children))
        assertEquals("Data", tree[0].children[0].hint)
        assertEquals(NodeKind.RECENT, tree[1].kind)
    }

    @Test fun `no favourites, no section`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build(favorites = listOf("gone"))
        assertFalse(tree.any { it.kind == NodeKind.FAVORITES })
    }

    @Test fun `the role's access hides tools and empty folders`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build { it.category != "pdf" && it.tool != "case-converter" }
        assertNull(find(tree, "category:pdf"))
        assertFalse(find(tree, "category:text")!!.children.any { it.slug == "case-converter" })
    }

    @Test fun `an edition with business functions shows Function then Category`() {
        val fns = """[{"id":"eng","name":"Engineering","icon":"Code2","categories":[{"id":"data","name":"Data","icon":"Braces","hue":200,"tools":["json-tools","yaml-tools"]},{"id":"pdf","name":"PDF","icon":"FileText","hue":0,"tools":[]}]},
                      {"id":"empty","name":"Empty","icon":"Box","categories":[{"id":"text","name":"Text","icon":"Type","hue":0,"tools":["nope"]}]}]"""
        val tree = ToolTreeBuilder(Fixture.catalog(fns)).build()
        assertEquals(listOf("Engineering"), labels(tree))
        val eng = tree[0]
        assertEquals(NodeKind.FUNCTION, eng.kind)
        assertEquals(listOf("Data"), labels(eng.children)) // PDF has no tools in it
        assertEquals("Converters", eng.children[0].children.single().label)
    }

    @Test fun `ids are unique`() {
        val tree = ToolTreeBuilder(Fixture.catalog()).build(favorites = listOf("json-tools"), recent = listOf("json-tools"))
        val ids = mutableListOf<String>()
        fun walk(n: List<NavNode>) { n.forEach { ids += it.id; walk(it.children) } }
        walk(tree)
        assertEquals(ids.size, ids.toSet().size)
    }

    @Test fun `recent and favourite lists`() {
        assertEquals(listOf("b", "a"), Recents.push(listOf("a", "b"), "b"))
        assertEquals(12, Recents.push((1..20).map { "$it" }, "x").size)
        assertEquals(listOf("a", "b"), Recents.setFavorite(listOf("a"), "b", true))
        assertEquals(listOf("a"), Recents.setFavorite(listOf("a"), "a", true))
        assertEquals(emptyList<String>(), Recents.setFavorite(listOf("a"), "a", false))
    }
}
