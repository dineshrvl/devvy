package com.thedevvy.studio.bridge

import com.google.gson.JsonArray
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.concurrent.CompletableFuture

/** The bridge's messages: the same protocol as the VS Code extension's webviews, over JSON. */
class HostBridgeTest {
    private val posted = mutableListOf<JsonObject>()
    private val requests = mutableListOf<Pair<String, JsonObject>>()
    private val shared = mutableListOf<Pair<String, String>>()
    private var readyCalls = 0
    private val actions = object : HostActions {
        override fun request(method: String, params: JsonObject, bridge: HostBridge): CompletableFuture<Any?> {
            requests += method to params
            return when (method) {
                "echo" -> CompletableFuture.completedFuture(mapOf("got" to params, "bytes" to "hi".toByteArray()))
                "slow" -> CompletableFuture()
                "boom" -> throw IllegalStateException("It broke.")
                else -> CompletableFuture.failedFuture(IllegalArgumentException("Unknown request $method"))
            }
        }
        override fun shared(name: String, value: String, bridge: HostBridge) { shared += name to value }
        override fun ready(bridge: HostBridge) { readyCalls++ }
        override fun tools(list: JsonArray, bridge: HostBridge) { toolLists += list }
    }
    private val toolLists = mutableListOf<JsonArray>()
    private val bridge = HostBridge(actions) { posted += JsonParser.parseString(it).asJsonObject }

    @Test fun `messages to the page wait until it is ready, in order`() {
        bridge.open("json-formatter", input = "{}")
        bridge.theme(dark = false)
        assertTrue(posted.isEmpty())
        bridge.onMessage("""{"type":"ready"}""")
        assertEquals(listOf("open", "theme"), posted.map { it.str("type") })
        assertEquals("{}", posted[0].str("input"))
        assertEquals("light", posted[1].str("theme"))
        assertEquals(1, readyCalls)
        bridge.pick(input = "abc")
        assertEquals("pick", posted.last().str("type"))
        assertEquals("abc", posted.last().str("input"))
    }

    @Test fun `a request is answered with the result, bytes as base64`() {
        bridge.onMessage("""{"type":"request","id":"r1","method":"echo","params":{"a":1}}""")
        val reply = posted.single()
        assertEquals("reply", reply.str("type"))
        assertEquals("r1", reply.str("id"))
        assertTrue(reply.get("ok").asBoolean)
        assertEquals(1, reply.getAsJsonObject("result").getAsJsonObject("got").get("a").asInt)
        assertArrayEquals("hi".toByteArray(), HostBridge.bytesOf(reply.getAsJsonObject("result").get("bytes")))
    }

    @Test fun `replies go out before the page is ready (the start asks for secrets and saved data)`() {
        assertFalse(bridge.isReady)
        bridge.onMessage("""{"type":"request","id":"r2","method":"echo"}""")
        assertEquals(1, posted.size)
    }

    @Test fun `unknown and failing requests are answered with an error, never left waiting`() {
        bridge.onMessage("""{"type":"request","id":"r3","method":"nope","params":{}}""")
        bridge.onMessage("""{"type":"request","id":"r4","method":"boom","params":{}}""")
        assertEquals(listOf(false, false), posted.map { it.get("ok").asBoolean })
        assertEquals("Unknown request nope", posted[0].str("error"))
        assertEquals("It broke.", posted[1].str("error"))
    }

    @Test fun `malformed messages are ignored`() {
        for (m in listOf("", "not json", "[]", "42", """{"type":"request"}""", """{"type":"request","id":"x"}""", """{"no":"type"}""", """{"type":"shared","name":1}""")) bridge.onMessage(m)
        assertTrue(posted.isEmpty())
        assertTrue(requests.isEmpty())
        assertTrue(shared.isEmpty())
    }

    @Test fun `shared state is handed on`() {
        bridge.onMessage("""{"type":"shared","name":"devvy-studio-v2","value":"{}"}""")
        assertEquals(listOf("devvy-studio-v2" to "{}"), shared)
    }

    @Test fun `a run completes with the page's runResult`() {
        bridge.onMessage("""{"type":"ready"}""")
        val f = bridge.run("case-converter", "abc")
        val sent = posted.last()
        assertEquals("run", sent.str("type"))
        assertFalse(f.isDone)
        bridge.onMessage("""{"type":"runResult","id":"${sent.str("id")}","ok":true,"result":{"ms":3}}""")
        assertTrue(f.get().get("ok").asBoolean)
    }

    @Test fun `closing the view fails pending runs and sends nothing more`() {
        bridge.onMessage("""{"type":"ready"}""")
        val f = bridge.run("x", "y")
        val n = posted.size
        bridge.dispose()
        assertTrue(f.isCompletedExceptionally)
        bridge.send("theme")
        bridge.onMessage("""{"type":"request","id":"r9","method":"echo"}""")
        assertEquals(n, posted.size)
    }

    @Test fun `bytes both ways`() {
        val o = HostBridge.hostFile("f1", "a.bin", byteArrayOf(0, 1, 2, -1), true)
        assertEquals("AAEC/w==", o.getAsJsonObject("bytes").get("\$bytes").asString)
        assertArrayEquals(byteArrayOf(0, 1, 2, -1), HostBridge.bytesOf(o.get("bytes")))
        assertArrayEquals("text".toByteArray(), HostBridge.bytesOf(com.google.gson.JsonPrimitive("text")))
        assertNull(HostBridge.bytesOf(JsonObject().apply { addProperty("\$bytes", "***") }))
        assertNull(HostBridge.bytesOf(null))
    }

    @Test fun `the app's run-time tools reach the IDE, before or after ready, and anything else is ignored`() {
        bridge.onMessage("""{"type":"tools","tools":[{"id":"pkg-a","name":"A","category":"my-tools"}]}""")
        bridge.onMessage("""{"type":"tools","tools":"nope"}""")
        bridge.onMessage("""{"type":"tools"}""")
        assertEquals(1, toolLists.size)
        assertEquals("pkg-a", toolLists[0][0].asJsonObject.str("id"))
    }

    @Test fun `open names the studio and section when the tab is a studio's`() {
        bridge.onMessage("""{"type":"ready"}""")
        bridge.open("json-diff", studio = "json-studio", section = "compare")
        assertEquals("json-studio", posted.last().str("studio"))
        assertEquals("compare", posted.last().str("section"))
        bridge.open("json-diff")
        assertFalse(posted.last().has("studio"))
    }
}

class UserStoreTest {
    @Test fun `the newer item wins and survives a reload`() {
        val dir = Files.createTempDirectory("devvy-store").toFile()
        try {
            val s = UserStore(dir)
            fun item(key: String, v: String?, t: Long) = JsonObject().apply { addProperty("ns", "ls"); addProperty("key", key); if (v != null) addProperty("value", v); addProperty("updated", t) }
            assertEquals(2, s.put(JsonArray().apply { add(item("a", "1", 10)); add(item("b", "2", 10)) }))
            assertEquals(0, s.put(JsonArray().apply { add(item("a", "old", 5)) }))
            assertEquals(1, s.put(JsonArray().apply { add(item("a", null, 20)) }))
            val again = UserStore(dir).handle(JsonObject().apply { addProperty("op", "get") }).asJsonObject.getAsJsonArray("items")
            assertEquals(2, again.size())
            assertTrue(again.map { it.asJsonObject }.first { it.str("key") == "a" }.get("value").isJsonNull)
        } finally { dir.deleteRecursively() }
    }

    @Test fun `a damaged file is kept aside`() {
        val dir = Files.createTempDirectory("devvy-store").toFile()
        try {
            File(dir, UserStore.FILE).writeText("{broken")
            assertEquals(0, UserStore(dir).list().size())
            assertTrue(dir.listFiles()!!.any { it.name.startsWith("${UserStore.FILE}.damaged-") })
        } finally { dir.deleteRecursively() }
    }
}

class SecretsTest {
    private val mem = HashMap<String, String>()
    private val secrets = Secrets(object : SecretStore {
        override fun get(key: String) = mem[key]
        override fun set(key: String, value: String?) { if (value == null) mem.remove(key) else mem[key] = value }
    })
    private fun req(json: String) = secrets.handle(JsonParser.parseString(json).asJsonObject)

    @Test fun `write, list and delete`() {
        req("""{"op":"write","put":{"env.token":"s3cret","b":"2"}}""")
        assertEquals("s3cret", req("""{"op":"list"}""").getAsJsonObject("values").get("env.token").asString)
        req("""{"op":"write","delete":["b"]}""")
        assertEquals(setOf("env.token"), req("""{"op":"list"}""").getAsJsonObject("values").keySet())
    }

    @Test(expected = IllegalArgumentException::class)
    fun `refuses ids that are not ids`() { req("""{"op":"write","put":{"a b/../c":"x"}}""") }
}
