package com.thedevvy.studio.bridge

import com.google.gson.JsonArray
import com.google.gson.JsonObject

/**
 * Secret variable values while no engine runs, kept in the IDE's password safe (the system keychain
 * or KeePass, as the IDE is set up): the 'secrets' request, the same as the VS Code extension's
 * (extension/src/secretVars.ts): {op: 'list'} → {values}, {op: 'write', put: {id: value}, delete: [id]}.
 */
interface SecretStore {
    fun get(key: String): String?
    /** null removes it. */
    fun set(key: String, value: String?)
}

class Secrets(private val store: SecretStore) {
    private val idRe = Regex("^[\\w.:-]{1,200}$")

    private fun index(): MutableSet<String> = store.get(INDEX)?.split('\n')?.filter { idRe.matches(it) }?.toMutableSet() ?: mutableSetOf()

    @Synchronized
    fun handle(params: JsonObject): JsonObject = when (params.str("op")) {
        "list" -> JsonObject().apply {
            add("values", JsonObject().apply { for (id in index()) store.get(PREFIX + id)?.let { addProperty(id, it) } })
        }
        "write" -> {
            val put = params.get("put")?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()
            val del = params.get("delete")?.takeIf { it.isJsonArray }?.asJsonArray ?: JsonArray()
            require(put.size() <= MAX_BATCH && del.size() <= MAX_BATCH) { "Too many secret values at once." }
            for ((id, v) in put.entrySet()) {
                require(idRe.matches(id)) { "Not a secret id." }
                require(v.isJsonPrimitive && v.asJsonPrimitive.isString && v.asString.length <= MAX_VALUE) { "A secret value is too large." }
            }
            val delIds = del.map { e -> require(e.isJsonPrimitive && idRe.matches(e.asString)) { "Not a secret id." }; e.asString }
            val ids = index()
            for (id in delIds) { store.set(PREFIX + id, null); ids -= id }
            for ((id, v) in put.entrySet()) { store.set(PREFIX + id, v.asString); ids += id }
            store.set(INDEX, ids.sorted().joinToString("\n").ifEmpty { null })
            JsonObject().apply { addProperty("ok", true) }
        }
        else -> throw IllegalArgumentException("Unknown secrets request.")
    }

    companion object {
        const val PREFIX = "secret:"
        const val INDEX = "index"
        const val MAX_BATCH = 500
        const val MAX_VALUE = 100_000
    }
}
