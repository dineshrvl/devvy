package com.thedevvy.studio.ui

import com.google.gson.JsonObject
import com.intellij.credentialStore.CredentialAttributes
import com.intellij.credentialStore.Credentials
import com.intellij.credentialStore.generateServiceName
import com.intellij.ide.BrowserUtil
import com.intellij.ide.passwordSafe.PasswordSafe
import com.intellij.notification.NotificationAction
import com.intellij.openapi.application.ApplicationManager
import com.intellij.openapi.application.ModalityState
import com.intellij.openapi.application.ReadAction
import com.intellij.openapi.application.WriteAction
import com.intellij.openapi.fileChooser.FileChooser
import com.intellij.openapi.fileChooser.FileChooserDescriptor
import com.intellij.openapi.fileChooser.FileChooserFactory
import com.intellij.openapi.fileChooser.FileSaverDescriptor
import com.intellij.openapi.fileEditor.FileEditorManager
import com.intellij.openapi.fileEditor.OpenFileDescriptor
import com.intellij.openapi.fileTypes.FileTypeManager
import com.intellij.openapi.ide.CopyPasteManager
import com.intellij.openapi.project.Project
import com.intellij.openapi.project.guessProjectDir
import com.intellij.openapi.vfs.LocalFileSystem
import com.intellij.openapi.vfs.VfsUtilCore
import com.intellij.openapi.vfs.VirtualFile
import com.intellij.testFramework.LightVirtualFile
import com.thedevvy.studio.Brand
import com.thedevvy.studio.bridge.HostActions
import com.thedevvy.studio.bridge.HostBridge
import com.thedevvy.studio.bridge.SecretStore
import com.thedevvy.studio.bridge.Secrets
import com.thedevvy.studio.bridge.UserStore
import com.thedevvy.studio.bridge.bool
import com.thedevvy.studio.bridge.str
import com.thedevvy.studio.bridge.strings
import com.thedevvy.studio.engine.EngineManager
import com.thedevvy.studio.engine.EngineUtil
import com.thedevvy.studio.settings.DevvySettings
import java.awt.datatransfer.DataFlavor
import java.awt.datatransfer.StringSelection
import java.io.File
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap

/**
 * Files the app may write back to: the ids it was given for files the user picked, saved, or opened
 * with a tool. An id is random, so a page cannot guess another file's.
 */
object FileGrants {
    private val granted = ConcurrentHashMap<String, VirtualFile>()
    fun grant(f: VirtualFile): String { val id = "f-" + com.thedevvy.studio.content.AppAssets.token(); granted[id] = f; return id }
    fun get(id: String): VirtualFile? = granted[id]
}

/**
 * What the IDE does when the app asks (the 'request' messages of extension/src/protocol.ts), for one
 * Devvy view. Dialogs are the IDE's own (file chooser and saver), links open in the system browser,
 * saved data goes to the Devvy data folder, secrets to the IDE's password safe. Requests the IDE
 * cannot answer yet fail with a message, so the app never waits.
 */
class IdeHostActions(private val project: Project, private val view: DevvyBrowser) : HostActions {

    override fun ready(bridge: HostBridge) = ApplicationManager.getApplication().invokeLater { view.ready() }

    override fun shared(name: String, value: String, bridge: HostBridge) = DevvyViews.shared(view, name, value)

    override fun tools(list: com.google.gson.JsonArray, bridge: HostBridge) = ApplicationManager.getApplication().invokeLater { DevvyCatalog.setRuntime(list) }

    override fun request(method: String, params: JsonObject, bridge: HostBridge): CompletableFuture<Any?> = when (method) {
        "openDialog" -> onEdt { openDialog(params) }
        "openFiles" -> onEdt { openFiles(params.bool("folder")) }
        "write" -> onEdt { write(params) }
        "saveAs" -> onEdt { saveAs(params) }
        "openExternal", "openShare" -> onEdt { openExternal(params.str("url").orEmpty(), share = method == "openShare") }
        "openTool" -> onEdt {
            val slug = params.str("slug").orEmpty()
            require(Regex("^@?[\\w./-]{1,120}$").matches(slug)) { "No such tool." }
            DevvyEditors.openTool(project, slug); mapOf("ok" to true)
        }
        "openPanel" -> onEdt {
            val panel = params.str("panel").orEmpty()
            require(panel == "settings" || panel in SETTINGS_SECTIONS) { "No such page." }
            DevvyEditors.openTool(project, if (panel == "settings") "@settings" else "@settings/$panel"); mapOf("ok" to true)
        }
        "ensureEngine" -> EngineManager.get().ensure(DevvySettings.get().state.engineAutoStart).thenApply { c ->
            if (c == null) DevvyNotifications.noEngine(project)
            mapOf("ok" to (c != null), "url" to c?.url)
        }
        "engine" -> engine(params.str("op") ?: "info")
        "favorites" -> done {
            val list = params.strings("list")
            if (params.has("list")) DevvyViews.setFavorites(list, view)
            mapOf("list" to DevvyViews.favorites())
        }
        "collection" -> done { mapOf("collection" to params.get("collection")) }
        "myTeam" -> done { mapOf("team" to params.get("team"), "industry" to params.get("industry")) }
        "setToolAccess" -> done { DevvyViews.setAccess(params.getAsJsonObject("role")); mapOf("ok" to true) }
        "usage" -> done { mapOf("enabled" to false, "setting" to false, "telemetryOff" to true, "pending" to null, "today" to emptyMap<String, Int>()) }
        "store" -> async { userStore.handle(params) }
        "secrets" -> async { secrets.handle(params) }
        "fullscreen" -> done { mapOf("ok" to true, "mode" to "off") }
        // IDE-only requests (studio/src/platform/jetbrains.ts).
        "editorSelection" -> onEdt { editorSelection() }
        "activeFile" -> onEdt { activeFile() }
        "openInEditor" -> onEdt { openInEditor(params) }
        "clipboard" -> onEdt { clipboard(params) }
        else -> CompletableFuture.failedFuture(IllegalArgumentException(
            if (method in NOT_YET) "This is not available in the IDE yet. Use ${Brand.name} in VS Code or the desktop app for it." else "Unknown request $method"))
    }

    // ---------------------------------------------------------------- files

    private fun grant(f: VirtualFile): String = FileGrants.grant(f)

    private fun startDir(): VirtualFile? = project.guessProjectDir()

    private fun descriptorFor(params: JsonObject): FileChooserDescriptor {
        val exts = params.get("types")?.takeIf { it.isJsonArray }?.asJsonArray
            ?.flatMap { t -> t.takeIf { it.isJsonObject }?.asJsonObject?.strings("extensions") ?: emptyList() }
            ?.map { it.trimStart('.').lowercase() }?.filter { it.isNotEmpty() && it != "*" }?.toSet().orEmpty()
        val d = FileChooserDescriptor(true, false, false, false, false, false).withTitle("Open")
        if (exts.isNotEmpty()) d.withFileFilter { f -> f.isDirectory || f.extension?.lowercase() in exts }
        return d
    }

    private fun openDialog(params: JsonObject): Any? {
        val f = FileChooser.chooseFile(descriptorFor(params), project, startDir()) ?: return null
        return HostBridge.hostFile(grant(f), f.name, f.contentsToByteArray(), f.isWritable)
    }

    private fun openFiles(folder: Boolean): Any? {
        val d = if (folder) FileChooserDescriptor(false, true, false, false, false, false).withTitle("Use This Folder")
        else FileChooserDescriptor(true, false, false, false, false, true).withTitle("Add Files")
        val picked = FileChooser.chooseFiles(d, project, startDir())
        if (picked.isEmpty()) return null
        val files = if (folder) filesIn(picked[0]) else picked.take(MAX_BULK_FILES)
        return files.map { f ->
            val rel = if (folder) VfsUtilCore.getRelativePath(f, picked[0], '/') else null
            HostBridge.hostFile(grant(f), f.name, f.contentsToByteArray(), false, rel)
        }
    }

    /** The files in a folder and its sub-folders, leaving out hidden ones, up to MAX_BULK_FILES (as appHost.ts filesIn). */
    private fun filesIn(dir: VirtualFile): List<VirtualFile> {
        val out = mutableListOf<VirtualFile>()
        fun walk(d: VirtualFile, depth: Int) {
            if (depth > 8 || out.size >= MAX_BULK_FILES) return
            for (c in d.children.sortedBy { it.name.lowercase() }) {
                if (out.size >= MAX_BULK_FILES) return
                if (c.name.startsWith(".")) continue
                if (c.isDirectory) walk(c, depth + 1) else out += c
            }
        }
        walk(dir, 0)
        return out
    }

    private fun write(params: JsonObject): Any {
        val f = FileGrants.get(params.str("id").orEmpty()) ?: throw IllegalStateException("This file was not opened through the IDE, so it cannot be written. Use Save As.")
        val bytes = HostBridge.bytesOf(params.get("bytes")) ?: throw IllegalArgumentException("Nothing to write.")
        WriteAction.run<Exception> { f.setBinaryContent(bytes) }
        return mapOf("ok" to true)
    }

    private fun saveAs(params: JsonObject): Any? {
        val name = sanitiseName(params.str("suggestedName") ?: "untitled")
        val bytes = HostBridge.bytesOf(params.get("bytes")) ?: throw IllegalArgumentException("Nothing to save.")
        val ext = name.substringAfterLast('.', "").takeIf { it.isNotEmpty() && it.length <= 10 && it != name }
        val descriptor = if (ext != null) FileSaverDescriptor("Save", "", ext) else FileSaverDescriptor("Save", "")
        val wrapper = FileChooserFactory.getInstance().createSaveFileDialog(descriptor, project).save(startDir(), name) ?: return null
        val target: File = wrapper.file
        target.parentFile?.mkdirs()
        target.writeBytes(bytes)
        val vf = LocalFileSystem.getInstance().refreshAndFindFileByIoFile(target)
        DevvyNotifications.info(project, "Saved ${target.name}", vf?.let { f -> NotificationAction.createSimpleExpiring("Open") { FileEditorManager.getInstance(project).openFile(f, true) } })
        return mapOf("id" to (vf?.let { grant(it) } ?: ""), "name" to target.name)
    }

    // ---------------------------------------------------------------- links

    private fun openExternal(url: String, share: Boolean): Any {
        val ok = url.startsWith("https://", ignoreCase = true) || url.startsWith("mailto:", ignoreCase = true) || (share && url.startsWith("slack://open"))
        require(ok) { "Only https links can be opened." }
        BrowserUtil.browse(url)
        return mapOf("ok" to true)
    }

    // ---------------------------------------------------------------- the editor

    private fun editorSelection(): Any? {
        val ed = FileEditorManager.getInstance(project).selectedTextEditor ?: return null
        val file = FileEditorManager.getInstance(project).selectedFiles.firstOrNull()
        val text = ReadAction.compute<String, RuntimeException> { ed.selectionModel.selectedText ?: ed.document.text }
        return mapOf("text" to text, "fileName" to file?.name, "language" to file?.fileType?.name?.lowercase())
    }

    private fun activeFile(): Any? {
        val f = FileEditorManager.getInstance(project).selectedFiles.firstOrNull { it.isInLocalFileSystem } ?: return null
        return HostBridge.hostFile(grant(f), f.name, f.contentsToByteArray(), f.isWritable)
    }

    /** A result in an IDE editor tab: a new unsaved file with the text (or bytes) and the name given. */
    private fun openInEditor(params: JsonObject): Any {
        val name = sanitiseName(params.str("name") ?: "result.txt")
        val text = params.str("text") ?: HostBridge.bytesOf(params.get("bytes"))?.toString(Charsets.UTF_8) ?: ""
        val type = FileTypeManager.getInstance().getFileTypeByFileName(name)
        val vf = LightVirtualFile(name, type, text)
        FileEditorManager.getInstance(project).openEditor(OpenFileDescriptor(project, vf), true)
        return mapOf("ok" to true)
    }

    private fun clipboard(params: JsonObject): Any? = when (params.str("op")) {
        "write" -> { CopyPasteManager.getInstance().setContents(StringSelection(params.str("text").orEmpty())); mapOf("ok" to true) }
        "read" -> mapOf("text" to CopyPasteManager.getInstance().getContents<String>(DataFlavor.stringFlavor))
        else -> throw IllegalArgumentException("Unknown clipboard request.")
    }

    // ---------------------------------------------------------------- the engine (Settings → Engine in the app)

    private fun engine(op: String): CompletableFuture<Any?> {
        val m = EngineManager.get()
        fun info(extra: Map<String, Any?> = emptyMap()): Map<String, Any?> {
            val c = m.current
            return mapOf(
                "source" to when (c?.source) { EngineManager.Source.OURS -> "ours"; EngineManager.Source.SHARED -> "shared"; null -> null },
                "owner" to c?.owner, "url" to c?.url, "version" to c?.version, "running" to (c != null), "installed" to (m.installedBinary() != null),
            ) + extra
        }
        return when (op) {
            "start" -> m.ensure(true).thenApply { c -> info(mapOf("ok" to (c != null))) }
            "restart" -> m.restart().thenApply { c -> info(mapOf("ok" to (c != null))) }
            "stop" -> async { val msg = m.stop(); info(mapOf("ok" to (m.current == null), "message" to msg)) }
            "diagnostics" -> done { mapOf("ok" to true, "dataDir" to EngineUtil.dataDir().path, "status" to m.statusText()) }
            "info" -> async { if (m.current == null) m.discover(); info() }
            else -> CompletableFuture.failedFuture(IllegalArgumentException("Unknown engine request."))
        }
    }

    // ---------------------------------------------------------------- helpers

    private fun <T> onEdt(f: () -> T): CompletableFuture<Any?> {
        val out = CompletableFuture<Any?>()
        ApplicationManager.getApplication().invokeLater({
            try { out.complete(f()) } catch (e: Throwable) { out.completeExceptionally(e) }
        }, ModalityState.any())
        return out
    }

    private fun <T> async(f: () -> T): CompletableFuture<Any?> = CompletableFuture.supplyAsync({ f() as Any? }, ApplicationManager.getApplication()::executeOnPooledThread)
    private fun <T> done(f: () -> T): CompletableFuture<Any?> = try { CompletableFuture.completedFuture(f()) } catch (e: Throwable) { CompletableFuture.failedFuture(e) }

    companion object {
        const val MAX_BULK_FILES = 5000
        val SETTINGS_SECTIONS = setOf("general", "variables", "connections", "cloud", "tools", "access")
        /** Requests of the VS Code extension the IDE does not answer yet (they fail with a message). */
        val NOT_YET = setOf("appCollections", "openCollectionItem", "backup")

        val userStore by lazy { UserStore(EngineUtil.dataDir()) }
        val secrets by lazy {
            Secrets(object : SecretStore {
                private fun attrs(key: String) = CredentialAttributes(generateServiceName(Brand.name, key))
                override fun get(key: String): String? = PasswordSafe.instance.getPassword(attrs(key))
                override fun set(key: String, value: String?) = PasswordSafe.instance.set(attrs(key), value?.let { Credentials(key, it) })
            })
        }

        /** A file name the app suggested, without folders. */
        fun sanitiseName(name: String): String {
            val base = name.split('/', '\\').last().ifEmpty { "untitled" }
            return base.replace(Regex("[<>:\"|?*\\u0000-\\u001f]"), "_").take(200).ifEmpty { "untitled" }
        }
    }
}
