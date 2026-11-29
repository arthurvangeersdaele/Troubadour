package com.troubadour.app.troubadour

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

/** A story unpacked on the phone: each sound's `file` path points to a copy inside [dir]. */
/** An archive read to a folder. [pack] is true for a sound pack (pack.json): sounds, not a story. */
class UnpackedStory(val story: TroubadourStory, val dir: File, val pack: Boolean = false) {
    fun fileFor(sound: TroubadourSound): File = File(dir, sound.file)
}

/** Reads and writes .troubadour archives (a ZIP with story.json and the audio, stored entries). */
object TroubadourArchive {
    private const val STORY_JSON = "story.json"
    private const val PACK_JSON = "pack.json"
    private val PACK_KINDS = setOf("music", "ambience", "events", "soundbox")

    /** Unpacks a .troubadour stream into [dir], which is emptied first. Call off the main thread. */
    fun unpack(input: InputStream, dir: File): UnpackedStory {
        dir.deleteRecursively()
        dir.mkdirs()
        val root = dir.canonicalPath + File.separator
        var storyJson: String? = null
        var packJson: String? = null
        ZipInputStream(input.buffered()).use { zip ->
            while (true) {
                val entry = zip.nextEntry ?: break
                if (entry.isDirectory) continue
                if (entry.name == STORY_JSON) {
                    storyJson = zip.readBytes().toString(Charsets.UTF_8)
                    continue
                }
                if (entry.name == PACK_JSON) {
                    packJson = zip.readBytes().toString(Charsets.UTF_8)
                    continue
                }
                val target = File(dir, entry.name).canonicalFile
                if (!target.path.startsWith(root)) throw TroubadourFormatException("Unsafe path in the archive: ${entry.name}")
                target.parentFile?.mkdirs()
                target.outputStream().use { zip.copyTo(it) }
            }
        }
        val storyObject = storyJson?.let { JSONObject(it) }
            ?: packJson?.let { packToStory(JSONObject(it)) }
            ?: throw TroubadourFormatException("This file is neither a .troubadour nor a sound pack: it has no story.json or pack.json.")
        val story = TroubadourStory.fromJson(storyObject)
        story.allSounds().forEach {
            if (!File(dir, it.file).isFile) throw TroubadourFormatException("Missing sound in the archive: ${it.file}")
        }
        return UnpackedStory(story, dir, pack = storyJson == null)
    }

    /** A sound pack (pack.json, TROUBADOUR_FORMAT.md "Sound packs") opens as a tale of one chapter named after the
     *  pack, each sound in its row; sounds of the soundbox kind go to the tale's soundbox. */
    fun packToStory(pack: JSONObject): JSONObject {
        if (pack.optString("format") != "troubadour-pack") throw TroubadourFormatException("pack.json is not a Troubadour sound pack.")
        val version = pack.optInt("version", -1)
        if (version != 1) throw TroubadourFormatException("This sound pack uses version $version, which this app does not know yet.")
        val title = pack.optString("title").trim().ifBlank { "Sound pack" }
        val rows = mapOf("music" to JSONArray(), "ambience" to JSONArray(), "events" to JSONArray())
        val soundbox = JSONArray()
        val sounds = pack.optJSONArray("sounds") ?: JSONArray()
        for (i in 0 until sounds.length()) {
            val s = sounds.optJSONObject(i) ?: continue
            if (s.optString("file").isBlank()) continue
            val kind = s.optString("kind").takeIf { it in PACK_KINDS } ?: "events"
            val sound = JSONObject(s.toString()).apply { remove("kind") }
            if (kind == "soundbox") soundbox.put(sound) else rows.getValue(kind).put(sound)
        }
        val chapter = JSONObject().put("title", title)
        rows.forEach { (k, v) -> chapter.put(k, v) }
        return JSONObject()
            .put("format", "troubadour").put("version", 2)
            .put("id", pack.optString("id")).put("revision", 1)
            .put("bard", pack.optString("bard")).put("title", title)
            .put("description", pack.optString("description"))
            .put("created", pack.optString("created"))
            .put("chapters", JSONArray().put(chapter))
            .put("soundbox", soundbox)
    }

    /** Writes [story] and its sounds as a .troubadour archive. Call off the main thread. */
    fun pack(story: TroubadourStory, fileFor: (TroubadourSound) -> File, output: OutputStream) {
        ZipOutputStream(output.buffered()).use { zip ->
            zip.setMethod(ZipOutputStream.STORED)
            val json = story.toJson().toString(2).toByteArray(Charsets.UTF_8)
            putStored(zip, STORY_JSON, json.size.toLong(), CRC32().apply { update(json) }.value) { it.write(json) }
            val written = HashSet<String>()
            for (sound in story.allSounds()) {
                if (!written.add(sound.file)) continue
                val file = fileFor(sound)
                putStored(zip, sound.file, file.length(), crcOf(file)) { out -> file.inputStream().use { it.copyTo(out) } }
            }
        }
    }

    private fun putStored(zip: ZipOutputStream, name: String, size: Long, crc: Long, write: (OutputStream) -> Unit) {
        val entry = ZipEntry(name).apply {
            method = ZipEntry.STORED
            this.size = size
            compressedSize = size
            this.crc = crc
        }
        zip.putNextEntry(entry)
        write(zip)
        zip.closeEntry()
    }

    private fun crcOf(file: File): Long {
        val crc = CRC32()
        val buffer = ByteArray(64 * 1024)
        file.inputStream().use { input ->
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                crc.update(buffer, 0, read)
            }
        }
        return crc.value
    }
}
