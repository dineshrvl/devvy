/*
 * The Devvy Studio plugin for JetBrains IDEs (docs/guide/jetbrains.md).
 *
 *   ./gradlew buildPlugin                          the public plugin, the app bundled, no engine
 *   ./gradlew buildPlugin -Pedition=<id>           a company edition (editions/<id>/edition.json)
 *   ./gradlew buildPlugin -Pplatform=linux-x64 -PengineZip=/path/devvy-engine-linux-x64.zip -PengineSha256=<hex>
 *                                                  with the engine bundled for one platform (offline)
 *   ./gradlew buildPlugin -PappDir=/path/to/built/app -Pcatalog=/path/catalog.json
 *                                                  reuse an app already built (no npm run here)
 *
 * Everything the plugin shows is bundled: it makes no network calls unless the user turns on the
 * hosted mode. `offlineCheck` fails the build when the plugin or the app it bundles holds a hard-coded
 * address it could call at run time (scripts/offline-check.mjs).
 */
import groovy.json.JsonOutput
import groovy.json.JsonSlurper
import org.jetbrains.intellij.platform.gradle.IntelliJPlatformType
import org.jetbrains.intellij.platform.gradle.TestFrameworkType
import org.jetbrains.kotlin.gradle.dsl.JvmDefaultMode
import org.jetbrains.kotlin.gradle.dsl.JvmTarget
import org.jetbrains.kotlin.gradle.dsl.KotlinVersion
import java.security.MessageDigest
import java.util.Properties

plugins {
    id("java")
    id("org.jetbrains.kotlin.jvm") version "2.2.21"
    id("org.jetbrains.intellij.platform") version "2.20.1"
}

val repoRoot: File = rootDir.parentFile
val studioDir = File(repoRoot, "studio")
val editionId: String? = (findProperty("edition") as String?)?.trim()?.takeIf { it.isNotEmpty() }
val enginePlatform: String? = (findProperty("platform") as String?)?.trim()?.takeIf { it.isNotEmpty() }
val engineZip: String? = (findProperty("engineZip") as String?)?.trim()?.takeIf { it.isNotEmpty() }
val engineSha: String? = (findProperty("engineSha256") as String?)?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
val prebuiltApp: String? = (findProperty("appDir") as String?)?.trim()?.takeIf { it.isNotEmpty() }
val prebuiltCatalog: String? = (findProperty("catalog") as String?)?.trim()?.takeIf { it.isNotEmpty() }
val platforms = setOf("linux-x64", "macos-arm64", "macos-x64", "windows-x64")

if (enginePlatform != null) {
    require(enginePlatform in platforms) { "-Pplatform must be one of $platforms" }
    require(engineZip != null) { "-Pplatform needs -PengineZip=<path to the engine zip for $enginePlatform>" }
    require(engineSha != null && Regex("^[0-9a-f]{64}$").matches(engineSha)) { "-Pplatform needs -PengineSha256=<the zip's sha256>" }
}

/** editions/<id>/edition.json, or null for the public plugin. */
@Suppress("UNCHECKED_CAST")
val edition: Map<String, Any?>? = editionId?.let { id ->
    require(Regex("^[a-z0-9][a-z0-9-]{0,63}$").matches(id)) { "-Pedition: not an edition id: $id" }
    val f = File(repoRoot, "editions/$id/edition.json")
    require(f.isFile) { "editions/$id/edition.json not found" }
    JsonSlurper().parse(f) as Map<String, Any?>
}
@Suppress("UNCHECKED_CAST")
val jb: Map<String, Any?> = (edition?.get("jetbrains") as Map<String, Any?>?) ?: emptyMap()
@Suppress("UNCHECKED_CAST")
val ext: Map<String, Any?> = (edition?.get("extension") as Map<String, Any?>?) ?: emptyMap()

/** The brand the plugin shows: Devvy Studio, or the edition's. */
val brandName: String = (jb["name"] ?: ext["displayName"] ?: edition?.get("name") ?: "Devvy Studio") as String
val brandShort: String = (edition?.get("shortName") ?: edition?.get("name") ?: "Devvy") as String
val pluginId: String = (jb["id"] as String?) ?: editionId?.let { id ->
    val org = ((edition?.get("org") ?: id) as String).lowercase().replace(Regex("[^a-z0-9]+"), "")
    "com.$org.${id.replace('-', '_')}"
} ?: "com.thedevvy.studio"
val vendorName: String = (jb["vendor"] ?: edition?.get("org") ?: "Devvy") as String
val pluginDescription: String = (jb["description"] ?: ext["description"] ?: if (edition == null)
    "The Devvy Studio tools inside your IDE: browse them in a tool tree, open them in editor tabs, run them on the selection. Runs offline: the app is bundled in the plugin."
else "$brandName: the team's tools inside the IDE.") as String
/** The edition's wording for "Devvy Studio" and "Devvy" in visible text (ids and class names keep theirs). */
/**
 * The edition's wording in plugin.xml: only what people read (text, description and displayName
 * attributes, <name>, <description>, the notification group's name). Ids and class names stay, since
 * the code looks actions up by id.
 */
fun brandWords(s: String): String = s.replace("Devvy Studio", brandName).replace(Regex("\\bDevvy\\b"), brandShort)
fun brandText(xml: String): String = if (edition == null) xml else xml
    .replace(Regex("""\b(text|description|displayName)="([^"]*)"""")) { m -> "${m.groupValues[1]}=\"${brandWords(m.groupValues[2])}\"" }
    .replace(Regex("""<(name|description)>([\s\S]*?)</\1>""")) { m -> "<${m.groupValues[1]}>${brandWords(m.groupValues[2])}</${m.groupValues[1]}>" }
    .replace(Regex("""(<notificationGroup\s+id=)"[^"]*"""")) { m -> "${m.groupValues[1]}\"${brandName}\"" }
val artifactName: String = if (editionId == null) "devvy-studio" else "${editionId}-studio"

group = "com.thedevvy"
version = providers.gradleProperty("pluginVersion").get() + (enginePlatform?.let { "-$it" } ?: "")

kotlin {
    jvmToolchain(21)
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_21)
        // The IDE brings Kotlin's standard library; 2024.2 has 1.9.
        apiVersion.set(KotlinVersion.KOTLIN_1_9)
        languageVersion.set(KotlinVersion.KOTLIN_1_9)
        // Platform interfaces have Java default methods: no bridges for them in our classes
        // (they would override the platform's internal ones, which the Plugin Verifier refuses).
        jvmDefault.set(JvmDefaultMode.NO_COMPATIBILITY)
    }
}

repositories {
    mavenCentral()
    intellijPlatform { defaultRepositories() }
}

dependencies {
    intellijPlatform {
        create(IntelliJPlatformType.IntellijIdeaCommunity, providers.gradleProperty("platformVersion"))
        testFramework(TestFrameworkType.Platform)
        pluginVerifier()
        zipSigner()
    }
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.opentest4j:opentest4j:1.3.0")
}

intellijPlatform {
    buildSearchableOptions = false
    projectName = artifactName
    pluginConfiguration {
        id = pluginId
        name = brandName
        version = project.version.toString()
        description = pluginDescription
        vendor { name = vendorName }
        ideaVersion {
            sinceBuild = providers.gradleProperty("pluginSinceBuild")
            untilBuild = provider { null }
        }
    }
    pluginVerification {
        ides { create(IntelliJPlatformType.IntellijIdeaCommunity, providers.gradleProperty("platformVersion").get()) }
    }
}

// ---------------------------------------------------------------- the bundled app

val genDir = layout.buildDirectory.dir("generated/devvy")
val appOut = layout.buildDirectory.dir("studio-app")
val headlessOut = layout.buildDirectory.dir("studio-headless")

fun npx(vararg args: String): List<String> = listOf(if (System.getProperty("os.name").lowercase().contains("win")) "npx.cmd" else "npx") + args

/** The studio production build, for the tool window and the editor tabs (relative asset paths). */
val buildStudioApp by tasks.registering(Exec::class) {
    description = "Builds the Devvy app (studio/) to bundle in the plugin."
    onlyIf { prebuiltApp == null }
    workingDir = studioDir
    environment("NODE_ENV", "production")
    editionId?.let { environment("VITE_EDITION", it) }
    commandLine(npx("vite", "build", "--base", "./", "--outDir", appOut.get().asFile.absolutePath, "--emptyOutDir"))
    inputs.dir(File(studioDir, "src")).withPropertyName("studioSrc")
    inputs.property("edition", editionId ?: "")
    outputs.dir(appOut)
}

/** The registry for Node: what the tool tree, search and file actions list (scripts/export-catalog.mjs). */
val buildStudioHeadless by tasks.registering(Exec::class) {
    description = "Builds the headless registry to export the tool catalogue from."
    onlyIf { prebuiltCatalog == null }
    workingDir = studioDir
    environment("NODE_ENV", "production")
    environment("HEADLESS_OUT", headlessOut.get().asFile.absolutePath)
    editionId?.let { environment("VITE_EDITION", it) }
    commandLine(npx("vite", "build", "-c", "vite.headless.config.ts"))
    inputs.dir(File(studioDir, "src")).withPropertyName("studioSrc")
    inputs.property("edition", editionId ?: "")
    outputs.dir(headlessOut)
}

val exportCatalog by tasks.registering(Exec::class) {
    description = "Writes catalog.json: categories, studios, entries and text modes, for the native views."
    dependsOn(buildStudioHeadless)
    onlyIf { prebuiltCatalog == null }
    val out = genDir.get().file("catalog/devvy/catalog.json").asFile
    workingDir = rootDir
    commandLine("node", "scripts/export-catalog.mjs", headlessOut.get().file("devvy-core.cjs").asFile.absolutePath, out.absolutePath)
    inputs.dir(headlessOut)
    outputs.file(out)
}

/** brand.properties: the names the plugin's own code shows, and its hosted address and repository. */
val writeBrand by tasks.registering {
    val out = genDir.get().file("brand/devvy/brand.properties").asFile
    inputs.property("brand", listOf(brandName, brandShort, editionId ?: "", jb["hostedUrl"] ?: "", jb["repositoryUrl"] ?: "", enginePlatform ?: "", engineSha ?: "").joinToString("|"))
    outputs.file(out)
    doLast {
        out.parentFile.mkdirs()
        val p = Properties()
        p["name"] = brandName
        p["shortName"] = brandShort
        p["edition"] = editionId ?: ""
        p["hostedUrl"] = (jb["hostedUrl"] as String?) ?: ""
        p["repositoryUrl"] = (jb["repositoryUrl"] as String?) ?: ""
        p["enginePlatform"] = enginePlatform ?: ""
        p["engineSha256"] = engineSha ?: ""
        out.outputStream().use { p.store(it, "Generated by build.gradle.kts") }
    }
}

/** The engine for one platform, checked against its sha256 before it goes in the plugin. */
val bundleEngine by tasks.registering {
    val out = genDir.get().dir("engine/devvy-engine").asFile
    // Which engine (none for a build without -Pplatform): a build for another platform, or without one,
    // must not reuse the engine an earlier build staged here.
    inputs.property("engine", "${enginePlatform ?: ""}|${engineSha ?: ""}")
    outputs.dir(out)
    doLast {
        out.deleteRecursively()
        out.mkdirs()
        if (enginePlatform == null) return@doLast
        val zip = File(engineZip!!)
        require(zip.isFile) { "-PengineZip: $zip not found" }
        val md = MessageDigest.getInstance("SHA-256")
        zip.inputStream().use { s -> val buf = ByteArray(1 shl 16); while (true) { val n = s.read(buf); if (n < 0) break; md.update(buf, 0, n) } }
        val actual = md.digest().joinToString("") { "%02x".format(it) }
        require(actual == engineSha) { "The engine zip's sha256 is $actual, not $engineSha: not bundling it." }
        zip.copyTo(File(out, "$enginePlatform.zip"), overwrite = true)
        File(out, "$enginePlatform.sha256").writeText(actual)
    }
}

/** An icon recoloured for dark themes: every colour of a single-colour SVG becomes #AFB1B3 (the IDE's dark icon grey). */
fun darkIcon(svg: String): String = svg
    .replace(Regex("""\b(stroke|fill)="(?!none")[^"]*""""), "$1=\"#AFB1B3\"")
    .replace(Regex("""\b(stroke|fill)\s*:\s*(?!none)[^;"']+"""), "$1:#AFB1B3")
/** currentColor means nothing to the IDE's icon loader: the light theme's grey. */
fun lightIcon(svg: String): String = svg.replace("currentColor", "#6E6E6E")

/**
 * An edition's icons: the plugin icon (Settings > Plugins, jetbrains.icon) and the 13x13 icon of the
 * tool window's stripe, the tool tree's toolbar and the Tools menu (jetbrains.toolWindowIcon, and
 * toolWindowIconDark or the light one recoloured). What the edition does not give is a neutral
 * toolbox glyph (neutral-icons/), so an edition never shows the Devvy mark. The public plugin keeps
 * its own icons; the folder is emptied, so an earlier edition build leaves nothing behind.
 */
val editionIcons by tasks.registering {
    val out = genDir.get().dir("icon").asFile
    val neutral = file("neutral-icons")
    val editionDir = editionId?.let { File(repoRoot, "editions/$it") }
    fun editionFile(key: String): File? = (jb[key] as String?)?.let { File(editionDir, it) }
    inputs.property("icons", listOf(editionId ?: "", jb["icon"] ?: "", jb["toolWindowIcon"] ?: "", jb["toolWindowIconDark"] ?: "").joinToString("|"))
    inputs.files(listOfNotNull(editionFile("icon"), editionFile("toolWindowIcon"), editionFile("toolWindowIconDark"))).withPropertyName("editionIcons")
    inputs.dir(neutral).withPropertyName("neutralIcons")
    outputs.dir(out)
    doLast {
        out.deleteRecursively()
        out.mkdirs()
        if (edition == null) return@doLast
        fun read(f: File?, what: String): String? = f?.let { require(it.isFile) { "editions/$editionId: $what ${it.name} not found" }; it.readText() }
        val plugin = read(editionFile("icon"), "jetbrains.icon") ?: File(neutral, "pluginIcon.svg").readText()
        val light = lightIcon(read(editionFile("toolWindowIcon"), "jetbrains.toolWindowIcon") ?: File(neutral, "toolWindow.svg").readText())
        val dark = read(editionFile("toolWindowIconDark"), "jetbrains.toolWindowIconDark")?.let(::lightIcon) ?: darkIcon(light)
        File(out, "META-INF").mkdirs()
        File(out, "META-INF/pluginIcon.svg").writeText(plugin)
        File(out, "icons").mkdirs()
        for (name in listOf("toolWindow", "devvy")) {
            File(out, "icons/$name.svg").writeText(light)
            File(out, "icons/${name}_dark.svg").writeText(dark)
        }
    }
}

tasks.processResources {
    dependsOn(writeBrand, bundleEngine, editionIcons)
    if (prebuiltApp == null) dependsOn(buildStudioApp)
    if (prebuiltCatalog == null) dependsOn(exportCatalog)
    from(prebuiltApp?.let { File(it) } ?: appOut) { into("devvy-app") }
    if (prebuiltCatalog != null) from(File(prebuiltCatalog)) { into("devvy"); rename { "catalog.json" } }
    else from(genDir.map { it.dir("catalog") })
    from(genDir.map { it.dir("brand") })
    from(genDir.map { it.dir("engine") })
    from(genDir.map { it.dir("icon") })
    duplicatesStrategy = DuplicatesStrategy.INCLUDE
}

// Tests read the real catalogue when one was built (CatalogTest), else only the fixture.
tasks.test {
    systemProperty("devvy.catalog", prebuiltCatalog ?: genDir.get().file("catalog/devvy/catalog.json").asFile.absolutePath)
}

/**
 * No hard-coded address the plugin or its app could call at run time; the edition's wording
 * everywhere (an edition build that still says "Devvy" in plugin.xml or the plugin's strings fails).
 */
val offlineCheck by tasks.registering(Exec::class) {
    description = "Checks the bundled app and the plugin for network addresses and, for an edition, the brand."
    dependsOn(tasks.processResources, tasks.patchPluginXml)
    workingDir = rootDir
    val args = mutableListOf("node", "scripts/offline-check.mjs",
        "--app", layout.buildDirectory.dir("resources/main/devvy-app").get().asFile.absolutePath,
        "--plugin", file("src/main").absolutePath,
        "--plugin-xml", layout.buildDirectory.file("tmp/patchPluginXml/plugin.xml").get().asFile.absolutePath)
    // An edition: its wording, and none of the Devvy icons in what goes in the jar.
    if (editionId != null) args += listOf("--brand", brandShort, "--edition", editionId,
        "--resources", layout.buildDirectory.dir("resources/main").get().asFile.absolutePath,
        "--devvy-icons", file("src/main/resources").absolutePath)
    commandLine(args)
}
// The edition's wording in the plugin.xml that goes in the jar (patchPluginXml's output).
tasks.patchPluginXml {
    inputs.property("brand", "$brandName|$brandShort|${editionId ?: ""}")
    doLast {
        val f = outputFile.get().asFile
        f.writeText(brandText(f.readText()))
    }
}
tasks.buildPlugin { dependsOn(offlineCheck) }

/** The offline check's own tests: it finds what it must (scripts/offline-check.test.mjs). */
val offlineCheckTest by tasks.registering(Exec::class) {
    description = "Tests the offline check."
    workingDir = rootDir
    commandLine("node", "--test", "scripts/offline-check.test.mjs")
}
tasks.check { dependsOn(offlineCheckTest) }

/**
 * updatePlugins.xml for a private plugin repository (optional: a company with an intranet server).
 * Serve it with the zip; users add its address under Settings > Plugins > Manage Plugin Repositories.
 */
val updatePluginsXml by tasks.registering {
    description = "Writes build/distributions/updatePlugins.xml for a private plugin repository."
    dependsOn(tasks.buildPlugin)
    val out = layout.buildDirectory.file("distributions/updatePlugins.xml")
    outputs.file(out)
    inputs.property("plugin", listOf(pluginId, brandName, vendorName, pluginDescription, artifactName, project.version.toString(),
        (findProperty("repositoryUrl") as String?) ?: (jb["repositoryUrl"] as String?) ?: "").joinToString("\n"))
    doLast {
        val base = ((findProperty("repositoryUrl") as String?) ?: (jb["repositoryUrl"] as String?) ?: "https://intranet.invalid/plugins").trimEnd('/')
        val zipName = "$artifactName-${project.version}.zip"
        fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")
        out.get().asFile.writeText(
            """
            |<?xml version="1.0" encoding="UTF-8"?>
            |<plugins>
            |  <plugin id="${esc(pluginId)}" url="${esc("$base/$zipName")}" version="${esc(project.version.toString())}">
            |    <idea-version since-build="${providers.gradleProperty("pluginSinceBuild").get()}"/>
            |    <name>${esc(brandName)}</name>
            |    <vendor>${esc(vendorName)}</vendor>
            |    <description>${esc(pluginDescription)}</description>
            |  </plugin>
            |</plugins>
            |""".trimMargin(),
        )
        logger.lifecycle("updatePlugins.xml for $base/$zipName: ${out.get().asFile}")
    }
}

/** For scripts and CI: what this build is. */
val pluginInfo by tasks.registering {
    doLast { println(JsonOutput.toJson(mapOf("id" to pluginId, "name" to brandName, "version" to project.version.toString(), "zip" to "$artifactName-${project.version}.zip"))) }
}
