package com.thedevvy.studio.engine

import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class EngineUtilTest {
    @Test fun `the data folder follows the engine's rules`() {
        assertEquals(File("/d"), EngineUtil.dataDir(mapOf("DEVVY_DATA_DIR" to "/d"), "Linux", "/h"))
        assertEquals(File("/h/.local/share/devvy-studio"), EngineUtil.dataDir(emptyMap(), "Linux", "/h"))
        assertEquals(File("/x/devvy-studio"), EngineUtil.dataDir(mapOf("XDG_DATA_HOME" to "/x"), "Linux", "/h"))
        assertEquals(File("/h/Library/Application Support/Devvy Studio"), EngineUtil.dataDir(emptyMap(), "Mac OS X", "/h"))
        assertEquals(File("C:/AppData/Devvy Studio"), EngineUtil.dataDir(mapOf("APPDATA" to "C:/AppData"), "Windows 11", "C:/h"))
    }

    @Test fun `platforms`() {
        assertEquals("linux-x64", EngineUtil.platformKey("Linux", "amd64"))
        assertNull(EngineUtil.platformKey("Linux", "aarch64"))
        assertEquals("macos-arm64", EngineUtil.platformKey("Mac OS X", "aarch64"))
        assertEquals("macos-x64", EngineUtil.platformKey("Mac OS X", "x86_64"))
        assertEquals("windows-x64", EngineUtil.platformKey("Windows 10", "aarch64"))
        assertEquals("devvy-engine.exe", EngineUtil.binaryName("Windows 10"))
    }

    @Test fun `engine json is used only for a local address with a key`() {
        val ok = EngineUtil.parseEngineInfo("""{"url":"http://127.0.0.1:4711/","key":"k","pid":42,"owner":"desktop"}""")!!
        assertEquals("http://127.0.0.1:4711", ok.url)
        assertEquals(42L, ok.pid)
        assertEquals("desktop", ok.owner)
        for (bad in listOf("""{"url":"http://evil.example:1","key":"k","pid":1}""", """{"url":"https://127.0.0.1:1","key":"k","pid":1}""",
            """{"url":"http://127.0.0.1:1","key":"","pid":1}""", """{"url":"http://127.0.0.1:1","key":"k","pid":0}""", """{"url":"http://127.0.0.1:1","key":"k","pid":1.5}""", "nope"))
            assertNull(bad, EngineUtil.parseEngineInfo(bad))
    }

    @Test fun `a dead engine's file is ignored`() {
        val dir = Files.createTempDirectory("devvy-data").toFile()
        try {
            File(dir, "engine.json").writeText("""{"url":"http://127.0.0.1:4711","key":"k","pid":42}""")
            assertNull(EngineUtil.readEngineInfo(dir) { false })
            assertNotNull(EngineUtil.readEngineInfo(dir) { it == 42L })
        } finally { dir.deleteRecursively() }
    }

    @Test fun `health check answers`() {
        assertTrue(EngineUtil.parseProbe(200, """{"engine":"devvy","api":2,"version":"2.1.0"}""").isCurrentEngine)
        assertFalse(EngineUtil.parseProbe(200, """{"engine":"devvy","api":1}""").isCurrentEngine)
        assertFalse(EngineUtil.parseProbe(200, "<html>").isCurrentEngine)
        assertTrue(EngineUtil.parseProbe(200, "<html>").ok)
        assertFalse(EngineUtil.parseProbe(500, "{}").ok)
        assertEquals(true, EngineUtil.parseEngineLine("""{"ready":true,"url":"http://127.0.0.1:5"}""")!!.get("ready").asBoolean)
        assertNull(EngineUtil.parseEngineLine("INFO started"))
    }

    @Test fun `zip entries that leave the folder are refused`() {
        assertNull(EngineUtil.unsafeEntry("devvy-engine/devvy-engine"))
        assertEquals("leaves the folder (..)", EngineUtil.unsafeEntry("a/../../etc/passwd"))
        assertEquals("is an absolute path", EngineUtil.unsafeEntry("/etc/passwd"))
        assertEquals("is an absolute path", EngineUtil.unsafeEntry("C:\\Windows\\x"))
        assertEquals("leaves the folder (..)", EngineUtil.unsafeEntry("a\\..\\..\\b"))
        val dir = Files.createTempDirectory("devvy-zip").toFile()
        try {
            val zip = File(dir, "e.zip")
            ZipOutputStream(zip.outputStream()).use { z -> z.putNextEntry(ZipEntry("../evil")); z.write(1); z.closeEntry() }
            try { EngineUtil.checkEntries(zip); fail("unsafe zip accepted") } catch (e: IllegalStateException) { assertTrue(e.message!!.contains("unsafe")) }
        } finally { dir.deleteRecursively() }
    }

    @Test fun `checksums`() {
        val dir = Files.createTempDirectory("devvy-sha").toFile()
        try {
            val f = File(dir, "devvy-engine-linux-x64.zip").apply { writeText("abc") }
            val sha = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
            assertEquals(sha, EngineUtil.sha256(f))
            assertTrue(EngineUtil.sha256Matches(sha, sha.uppercase()))
            assertFalse(EngineUtil.sha256Matches(sha, "0".repeat(64)))
            assertFalse(EngineUtil.sha256Matches(sha, "not-a-sha"))
            assertNull(EngineUtil.expectedShaBeside(f))
            File(dir, "SHA256SUMS").writeText("${"1".repeat(64)}  other.zip\n$sha  devvy-engine-linux-x64.zip\n")
            assertEquals(sha, EngineUtil.expectedShaBeside(f))
            File(dir, "devvy-engine-linux-x64.zip.sha256").writeText("${"2".repeat(64)}\n")
            assertEquals("2".repeat(64), EngineUtil.expectedShaBeside(f))
        } finally { dir.deleteRecursively() }
    }

    @Test fun `an unpacked copy's binary`() {
        val dir = Files.createTempDirectory("devvy-bin").toFile()
        try {
            assertNull(EngineUtil.findBinary(dir, "Linux"))
            File(dir, "devvy-engine").mkdirs(); File(dir, "devvy-engine/devvy-engine").writeText("")
            assertEquals(File(dir, "devvy-engine/devvy-engine"), EngineUtil.findBinary(dir, "Linux"))
        } finally { dir.deleteRecursively() }
    }

    @Test fun `VS Code's installed copy is found from its record`() {
        val home = Files.createTempDirectory("devvy-home").toFile()
        try {
            val storage = File(home, ".config/Code/User/globalStorage/devvy.devvy/engine")
            File(storage, "2.0.0+abcdef123456/devvy-engine").mkdirs()
            File(storage, "2.0.0+abcdef123456/devvy-engine/devvy-engine").writeText("")
            File(storage, "current.json").writeText("""{"dir":"2.0.0+abcdef123456","version":"2.0.0","sha256":"${"a".repeat(64)}"}""")
            assertEquals(1, EngineUtil.vsCodeEngineCandidates(emptyMap(), "Linux", home.path).size)
            File(storage, "current.json").writeText("""{"dir":"../../evil"}""")
            assertTrue(EngineUtil.vsCodeEngineCandidates(emptyMap(), "Linux", home.path).isEmpty())
        } finally { home.deleteRecursively() }
    }

    @Test fun `idle stop`() {
        assertTrue(EngineUtil.idleDue(15, true, 0, 0, 15 * 60_000L))
        assertFalse(EngineUtil.idleDue(15, true, 1, 0, 99 * 60_000L))
        assertFalse(EngineUtil.idleDue(15, false, 0, 0, 99 * 60_000L))
        assertFalse(EngineUtil.idleDue(0, true, 0, 0, 99 * 60_000L))
        assertFalse(EngineUtil.idleDue(15, true, 0, null, 99 * 60_000L))
        fun st(j: String) = JsonParser.parseString(j).asJsonObject
        assertNull(EngineUtil.busyReason(st("""{"idle_s":2000,"open":{}}"""), 15))
        assertEquals("it was used recently", EngineUtil.busyReason(st("""{"idle_s":10}"""), 15))
        assertEquals("schedules are on", EngineUtil.busyReason(st("""{"idle_s":2000,"open":{"schedules_enabled":1}}"""), 15))
    }
}
