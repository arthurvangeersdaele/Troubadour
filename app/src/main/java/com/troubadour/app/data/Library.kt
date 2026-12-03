package com.troubadour.app.data

import android.content.Context
import com.troubadour.app.troubadour.LoopMode
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream

/**
 * The stories kept on the phone, like the iPhone app's database:
 * one JSON file per story, the shared soundbox, and the audio files ("blobs") they point to.
 * Every function does file work: call them off the main thread.
 */
object Library {
    private lateinit var root: File
    private val storiesDir get() = File(root, "stories")
    val blobsDir: File get() = File(root, "blobs")
    private val sharedFile get() = File(root, "soundbox.json")
    private val musicFile get() = File(root, "music.json")
    private val packsFile get() = File(root, "packs.json")

    private val _stories = MutableStateFlow<List<Story>>(emptyList())
    /** Every story, most recently changed first. */
    val stories: StateFlow<List<Story>> = _stories

    private val _shared = MutableStateFlow<List<Sound>>(emptyList())
    /** The shared soundbox: quick effects on every table. */
    val shared: StateFlow<List<Sound>> = _shared
    private val _music = MutableStateFlow<List<Sound>>(emptyList())
    /** The music library: musics kept apart from any story, ready on every table (the Music panel). */
    val music: StateFlow<List<Sound>> = _music

    /** A sound of an imported sound pack (.zip of the Sound finder): on this phone, in no story, offered by every
     *  picker. [kind] is music, ambience, events or soundbox. */
    data class PackSound(val sound: Sound, val kind: String, val packId: String, val packTitle: String)
    private val _packs = MutableStateFlow<List<PackSound>>(emptyList())
    val packs: StateFlow<List<PackSound>> = _packs

    private val lock = Any()

    /** When a story was last opened, and on which chapter (null: added but never played). */
    data class Recent(val at: Long, val chapter: Int?)
    private val recentFile get() = File(root, "recent.json")
    private val _recent = MutableStateFlow<Map<String, Recent>>(emptyMap())
    val recent: StateFlow<Map<String, Recent>> = _recent

    fun init(context: Context) {
        root = File(context.filesDir, "library")
        storiesDir.mkdirs()
        blobsDir.mkdirs()
    }

    // ------------------------------------------------------------------ reading

    fun reload() = synchronized(lock) {
        val list = storiesDir.listFiles { f -> f.name.endsWith(".json") }.orEmpty().mapNotNull { f ->
            runCatching { storyFrom(JSONObject(f.readText())) }.getOrNull()
        }
        _stories.value = list.sortedByDescending { it.updated }
        _recent.value = runCatching {
            val o = JSONObject(recentFile.readText())
            o.keys().asSequence().associateWith { k ->
                val r = o.getJSONObject(k)
                Recent(r.optLong("at"), if (r.isNull("chapter")) null else r.optInt("chapter"))
            }
        }.getOrDefault(emptyMap())
        settle()
        _shared.value = if (sharedFile.isFile) {
            runCatching { soundsFrom(JSONObject(sharedFile.readText()).optJSONArray("sounds")) }.getOrDefault(emptyList())
        } else emptyList()
        _music.value = if (musicFile.isFile) {
            runCatching { soundsFrom(JSONObject(musicFile.readText()).optJSONArray("sounds")) }.getOrDefault(emptyList())
        } else emptyList()
        _packs.value = if (packsFile.isFile) runCatching { packsFrom(JSONObject(packsFile.readText())) }.getOrDefault(emptyList()) else emptyList()
    }

    fun story(uid: String): Story? = _stories.value.firstOrNull { it.uid == uid }

    /** The key a story's cover is picked from: its .troubadour id, its Discovery id, else its uid. */
    fun coverKey(s: Story): String = s.id ?: s.source.removePrefix("discovery:").takeIf { s.source.startsWith("discovery:") } ?: s.uid

    fun coverOf(s: Story): com.troubadour.app.ui.CoverLook = com.troubadour.app.ui.Covers.look(coverKey(s), s.extra)

    /** A story keeps the cover it got the first time (it travels in its .troubadour, extra.cover). */
    private fun withCover(s: Story): Story {
        val look = coverOf(s)
        val extra = runCatching { JSONObject(s.extra) }.getOrDefault(JSONObject())
        val c = extra.optJSONObject("cover")
        if (c != null && c.optString("kind") == look.kind && c.optString("tint") == look.tint) return s
        // The tint is a role of the theme; its colour in the default theme rides along for tools that do not know themes.
        extra.put("cover", JSONObject().put("kind", look.kind).put("tint", look.tint).put("color", com.troubadour.app.ui.Covers.TINT_HEX[look.tint]))
        return s.copy(extra = extra.toString())
    }

    /** Every story gets its cover and a place in the recent list (a story never seen counts as just opened). */
    private fun settle() {
        val now = System.currentTimeMillis()
        val rec = _recent.value.toMutableMap()
        var changed = false
        _stories.value = _stories.value.map { st ->
            if (st.uid !in rec) { rec[st.uid] = Recent(if (st.updated > 0) st.updated else now, null); changed = true }
            val c = withCover(st)
            if (c !== st) writeAtomic(File(storiesDir, "${c.uid}.json"), storyJson(c).toString())
            c
        }
        val keep = _stories.value.map { it.uid }.toSet()
        if (rec.keys.retainAll(keep)) changed = true
        _recent.value = rec
        if (changed) saveRecent()
    }

    private fun saveRecent() {
        val o = JSONObject()
        _recent.value.forEach { (k, r) -> o.put(k, JSONObject().put("at", r.at).put("chapter", r.chapter ?: JSONObject.NULL)) }
        runCatching { writeAtomic(recentFile, o.toString()) }
    }

    /** The table shows [chapter] of this story: it becomes the last opened. */
    fun markRecent(uid: String, chapter: Int) = synchronized(lock) {
        _recent.value = _recent.value + (uid to Recent(System.currentTimeMillis(), chapter))
        saveRecent()
    }

    fun blobFile(key: String): File = File(blobsDir, key)
    /** The measured loudness of a sound (audio/Loudness.kt), kept apart from the sounds themselves. */
    private val loudnessDir: File get() = File(root, "loudness")
    fun loudnessFile(key: String): File = File(loudnessDir, key)

    /** Bytes used by distinct audio files. */
    fun bytesOf(sounds: List<Sound>): Long {
        val seen = HashSet<String>()
        var total = 0L
        for (s in sounds) if (seen.add(s.blob)) total += if (s.size > 0) s.size else blobFile(s.blob).length()
        return total
    }

    fun totalBytes(): Long = blobsDir.listFiles().orEmpty().sumOf { it.length() }

    // ------------------------------------------------------------------ writing

    /** Saves a story. With [touch], it moves to the front of the library. */
    fun putStory(story: Story, touch: Boolean = true): Story = synchronized(lock) {
        val saved = withCover(if (touch) story.copy(updated = System.currentTimeMillis()) else story)
        // A story just added counts as the last opened.
        if (saved.uid !in _recent.value) {
            _recent.value = _recent.value + (saved.uid to Recent(System.currentTimeMillis(), null))
            saveRecent()
        }
        writeAtomic(File(storiesDir, "${saved.uid}.json"), storyJson(saved).toString())
        val others = _stories.value.filter { it.uid != saved.uid }
        _stories.value = (others + saved).sortedByDescending { it.updated }
        saved
    }

    fun deleteStory(uid: String) = synchronized(lock) {
        File(storiesDir, "$uid.json").delete()
        if (uid in _recent.value) { _recent.value = _recent.value - uid; saveRecent() }
        _stories.value = _stories.value.filter { it.uid != uid }
        collect()
    }

    fun setMusic(sounds: List<Sound>) = synchronized(lock) {
        writeAtomic(musicFile, JSONObject().put("sounds", soundsJson(sounds)).toString())
        _music.value = sounds
        collect()
    }

    fun setShared(sounds: List<Sound>) = synchronized(lock) {
        writeAtomic(sharedFile, JSONObject().put("sounds", soundsJson(sounds)).toString())
        _shared.value = sounds
        collect()
    }

    /** Adds the sounds of a sound pack, replacing those of the same pack. */
    fun addPack(sounds: List<PackSound>) = synchronized(lock) {
        val ids = sounds.map { it.packId }.toSet()
        setPacksLocked(_packs.value.filter { it.packId !in ids } + sounds)
    }

    /** Removes a sound pack; sounds a story uses stay in that story. */
    fun removePack(id: String) = synchronized(lock) { setPacksLocked(_packs.value.filter { it.packId != id }) }

    private fun setPacksLocked(list: List<PackSound>) {
        val packs = JSONArray()
        list.groupBy { it.packId }.forEach { (id, ss) ->
            packs.put(
                JSONObject().put("id", id).put("title", ss.first().packTitle)
                    .put("kinds", JSONArray().apply { ss.forEach { put(it.kind) } })
                    .put("sounds", soundsJson(ss.map { it.sound })),
            )
        }
        writeAtomic(packsFile, JSONObject().put("packs", packs).toString())
        _packs.value = list
        collect()
    }

    private fun packsFrom(o: JSONObject): List<PackSound> = o.optJSONArray("packs").objects().flatMap { p ->
        val kinds = p.optJSONArray("kinds")
        soundsFrom(p.optJSONArray("sounds")).mapIndexed { i, s ->
            PackSound(s, kinds?.optString(i).orEmpty().ifBlank { "events" }, p.optString("id"), p.optString("title").ifBlank { "Sound pack" })
        }
    }

    /** Copies an audio stream into the storage. Returns its key and size. */
    fun putBlob(input: InputStream, extension: String): Pair<String, Long> {
        val key = "${uid()}.${extension.lowercase().ifBlank { "mp3" }.take(5)}"
        val target = blobFile(key)
        val tmp = File(blobsDir, "$key.part")
        tmp.outputStream().use { out -> input.use { it.copyTo(out, 64 * 1024) } }
        if (!tmp.renameTo(target)) {
            tmp.copyTo(target, overwrite = true)
            tmp.delete()
        }
        return key to target.length()
    }

    /** Moves (or copies) a file into the storage. */
    fun putBlobFile(file: File): Pair<String, Long> {
        val ext = file.name.substringAfterLast('.', "mp3")
        val key = "${uid()}.${ext.lowercase().take(5)}"
        val target = blobFile(key)
        if (!file.renameTo(target)) {
            file.copyTo(target, overwrite = true)
            file.delete()
        }
        return key to target.length()
    }

    /** Deletes audio files no story and no shared effect points to any more. */
    fun collect() = synchronized(lock) {
        val used = HashSet<String>()
        _stories.value.forEach { s -> s.allSounds().forEach { used.add(it.blob) } }
        _shared.value.forEach { used.add(it.blob) }
        _music.value.forEach { used.add(it.blob) }
        _packs.value.forEach { used.add(it.sound.blob) }
        val oldParts = System.currentTimeMillis() - 60 * 60 * 1000
        blobsDir.listFiles().orEmpty().forEach { f ->
            val partial = f.name.endsWith(".part")
            if ((!partial && f.name !in used) || (partial && f.lastModified() < oldParts)) f.delete()
        }
        loudnessDir.listFiles().orEmpty().forEach { f -> if (f.name !in used) f.delete() }
    }

    fun wipe() = synchronized(lock) {
        storiesDir.deleteRecursively()
        blobsDir.deleteRecursively()
        loudnessDir.deleteRecursively()
        sharedFile.delete()
        musicFile.delete()
        packsFile.delete()
        storiesDir.mkdirs()
        blobsDir.mkdirs()
        _stories.value = emptyList()
        _shared.value = emptyList()
        _music.value = emptyList()
        _packs.value = emptyList()
    }

    private fun writeAtomic(file: File, text: String) {
        val tmp = File(file.parentFile, "${file.name}.tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(file)) {
            file.writeText(text)
            tmp.delete()
        }
    }

    // ------------------------------------------------------------------ JSON

    private fun storyJson(s: Story): JSONObject = JSONObject()
        .put("uid", s.uid)
        .put("id", s.id ?: JSONObject.NULL)
        .put("revision", s.revision)
        .put("created", s.created ?: JSONObject.NULL)
        .put("bard", s.bard)
        .put("title", s.title)
        .put("description", s.description)
        .put("source", s.source)
        .put("updated", s.updated)
        .put("extra", JSONObject(s.extra))
        .put("soundbox", soundsJson(s.soundbox))
        .put("chapters", JSONArray().apply {
            s.chapters.forEach { c ->
                put(
                    JSONObject()
                        .put("uid", c.uid)
                        .put("title", c.title)
                        .put("extra", JSONObject(c.extra))
                        .put("music", soundsJson(c.music))
                        .put("ambience", soundsJson(c.ambience))
                        .put("events", soundsJson(c.events))
                )
            }
        })

    private fun storyFrom(o: JSONObject): Story = Story(
        uid = o.getString("uid"),
        id = o.optString("id").takeIf { it.isNotBlank() && it != "null" },
        revision = o.optInt("revision", 0),
        created = o.optString("created").takeIf { it.isNotBlank() && it != "null" },
        bard = o.optString("bard"),
        title = o.optString("title").ifBlank { "Untitled story" },
        description = o.optString("description"),
        source = o.optString("source", "new"),
        updated = o.optLong("updated", 0L),
        extra = (o.optJSONObject("extra") ?: JSONObject()).toString(),
        soundbox = soundsFrom(o.optJSONArray("soundbox")),
        chapters = o.optJSONArray("chapters").objects().map { c ->
            Chapter(
                uid = c.optString("uid").ifBlank { uid() },
                title = c.optString("title"),
                extra = (c.optJSONObject("extra") ?: JSONObject()).toString(),
                music = soundsFrom(c.optJSONArray("music")),
                ambience = soundsFrom(c.optJSONArray("ambience")),
                events = soundsFrom(c.optJSONArray("events")),
            )
        }.ifEmpty { listOf(Chapter(uid(), "Chapter 1")) },
    )

    private fun soundsJson(list: List<Sound>) = JSONArray().apply {
        list.forEach { s ->
            put(
                JSONObject()
                    .put("uid", s.uid)
                    .put("name", s.name)
                    .put("blob", s.blob)
                    .put("fileName", s.fileName)
                    .put("size", s.size)
                    .put("loop", s.loop.json)
                    .put("volume", s.volume.toDouble())
                    .put("duration", s.duration ?: JSONObject.NULL)
                    .put("extra", JSONObject(s.extra))
            )
        }
    }

    private fun soundsFrom(a: JSONArray?): List<Sound> = a.objects().mapNotNull { o ->
        val blob = o.optString("blob")
        if (blob.isBlank()) return@mapNotNull null
        val d = o.optDouble("duration", Double.NaN)
        Sound(
            uid = o.optString("uid").ifBlank { uid() },
            name = o.optString("name").ifBlank { "Sound" },
            blob = blob,
            fileName = o.optString("fileName", "sound.mp3"),
            size = o.optLong("size", 0L),
            loop = LoopMode.from(o.optString("loop")),
            volume = o.optDouble("volume", 0.75).toFloat().coerceIn(0f, 1f),
            duration = if (d.isNaN() || d <= 0) null else d,
            extra = (o.optJSONObject("extra") ?: JSONObject()).toString(),
        )
    }

    private fun JSONArray?.objects(): List<JSONObject> =
        if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }
}
