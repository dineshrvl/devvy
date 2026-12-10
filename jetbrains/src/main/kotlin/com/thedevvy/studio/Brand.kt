package com.thedevvy.studio

import java.util.Properties

/**
 * The names the plugin shows, and what an edition sets (build.gradle.kts writes devvy/brand.properties):
 * Devvy Studio for the public plugin, the company's name for an edition.
 */
object Brand {
    private val props: Properties = Properties().apply {
        Brand::class.java.getResourceAsStream("/devvy/brand.properties")?.use { load(it) }
    }
    private fun prop(key: String): String = props.getProperty(key)?.trim().orEmpty()

    /** "Devvy Studio", or the edition's name. */
    val name: String get() = prop("name").ifEmpty { "Devvy Studio" }
    /** "Devvy", or the edition's short name. */
    val shortName: String get() = prop("shortName").ifEmpty { "Devvy" }
    /** The edition id, or "" for the public plugin. */
    val edition: String get() = prop("edition")
    /** The edition's hosted app (optional; the bundled app is the default). */
    val hostedUrl: String get() = prop("hostedUrl")
    /** The platform whose engine is bundled in this build ("" when none is). */
    val enginePlatform: String get() = prop("enginePlatform")
    /** The bundled engine zip's sha256, checked again before it is unpacked. */
    val engineSha256: String get() = prop("engineSha256")
}
