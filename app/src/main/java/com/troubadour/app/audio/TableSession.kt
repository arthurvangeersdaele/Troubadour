package com.troubadour.app.audio

import android.content.Context
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.troubadour.app.troubadour.LoopMode
import com.troubadour.app.data.Library
import com.troubadour.app.data.Sound
import com.troubadour.app.data.Story
import com.troubadour.app.data.Zone
import com.troubadour.app.settings.AppSettings
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.Executors

/** What the table reads from the engine about 15 times a second. */
class Live(val states: IntArray, val progress: FloatArray, val times: FloatArray)

/** A sound card at the table. [slot] is the engine voice it holds, if any. */
class Card(val chapterIndex: Int, val zone: Zone, sound: Sound) {
    var sound by mutableStateOf(sound)
    @Volatile var slot: Int? = null
    var failed by mutableStateOf(false)
    /** Random events: true while the sound keeps coming back. */
    var randomOn by mutableStateOf(false)
    /** Random events: when it plays again (uptime ms), 0 while it plays. */
    var nextAt by mutableLongStateOf(0L)
    @Volatile var startedAt = 0L
    /** Play after: the engine state seen at the last poll, and whether its end was asked for (stop, fade, chapter). */
    var lastState = -1
    @Volatile var endAsked = false
    /** Simple volume buttons: the volume heard right now while it moves to [Sound.volume], or -1 when still. */
    var shownVolume by mutableStateOf(-1f)
    var volumeJob: Job? = null
    /** Living ambiances: the drift under way, as an offset of the volume (from, to), and when the next one starts. */
    var lifeOn = false
    /** The volume heard right now while it drifts (for the mark on the card), or -1. */
    var heard by androidx.compose.runtime.mutableFloatStateOf(-1f)
    var lifeFrom = 0f
    var lifeTo = 0f
    var lifeStart = 0L
    var lifeDur = 1L
    var lifeAt = 0L
    /** Even out the loudness: the measured loudness of the sound (LUFS), null until known (audio/Loudness.kt). */
    @Volatile var lufs: Float? = null

    /** A random event between two plays. */
    val waiting: Boolean get() = randomOn && nextAt > 0L
}

class Pad(val sound: Sound, val own: Boolean, val index: Int) {
    /** 0 loading, 1 ready, 2 unavailable */
    var state by mutableIntStateOf(0)
    var fired by mutableIntStateOf(0)
}

/**
 * One story open at the mixing table: owns the engine voices for its cards.
 * A voice is a loaded sound (up to 20). The chapter on screen is loaded first, so its sounds start
 * instantly; other chapters' sounds load when played, taking the voice of an idle card.
 */
class TableSession(
    private val context: Context,
    story: Story,
    private val settings: AppSettings,
    private val scope: CoroutineScope,
    private val onMessage: (String) -> Unit,
) {
    var story by mutableStateOf(story)
        private set
    val cards: List<Card> = story.chapters.flatMapIndexed { ci, c ->
        Zone.values().flatMap { z -> c.sounds(z).map { Card(ci, z, it) } }
    } + Library.music.value.map { Card(LIB, Zone.MUSIC, it) }

    /** The Music panel: what the chapter on screen does not hold yet, the musics of the other chapters (each once,
     *  with its chapter), then the music library's. */
    fun musicEntries(): List<Pair<Card, String>> {
        val here = cardsOf(chapterIndex, Zone.MUSIC) + guests[chapterIndex].orEmpty()
        val seen = here.map { it.sound.blob }.toHashSet()
        val others = cards.filter { it.zone == Zone.MUSIC && it.chapterIndex != LIB && it.chapterIndex != chapterIndex && it !in here && seen.add(it.sound.blob) }
            .map { it to (this.story.chapters.getOrNull(it.chapterIndex)?.title ?: "") }
        return others + cards.filter { it.chapterIndex == LIB && it !in here }.map { it to "" }
    }

    /** Musics played from the Music panel, per chapter: they join its Music row, the last one first, and stay
     *  there (whatever their chapter, or the library) until the table closes. */
    var guests by mutableStateOf<Map<Int, List<Card>>>(emptyMap())
        private set

    fun addGuest(c: Card) {
        val list = listOf(c) + guests[chapterIndex].orEmpty().filter { it !== c }
        guests = guests + (chapterIndex to list)
    }

    /** The cards of a row at the table: for Music, the musics added from the panel first. */
    fun rowOf(chapter: Int, zone: Zone): List<Card> {
        val row = cardsOf(chapter, zone)
        val g = guests[chapter].orEmpty()
        if (zone != Zone.MUSIC || g.isEmpty()) return row
        return g + row.filter { it !in g }
    }

    /** The music heard now: playing or fading, else paused. */
    fun currentMusic(l: Live = live): Card? {
        val m = cards.filter { it.zone == Zone.MUSIC }
        return m.firstOrNull { stateOf(it, l).let { s -> s == NativeEngine.PLAYING || s == NativeEngine.ENDING || s == NativeEngine.PAUSING } }
            ?: m.firstOrNull { stateOf(it, l) == NativeEngine.PAUSED }
    }
    var chapterIndex by mutableIntStateOf(0)
        private set
    var live by mutableStateOf(Live(IntArray(N), FloatArray(N), FloatArray(2 * N)))
        private set
    var pausedByAll by mutableStateOf<List<Card>>(emptyList())
        private set
    var pads by mutableStateOf<List<Pad>>(emptyList())
        private set

    private val owner = arrayOfNulls<Card>(N)
    private val engine = Executors.newSingleThreadExecutor { r -> Thread(r, "troubadour-table").apply { priority = Thread.NORM_PRIORITY + 1 } }
        .asCoroutineDispatcher()
    private var poll: Job? = null
    /** Random events that were waiting when everything was paused, started again on resume. */
    private var heldRandom by mutableStateOf<List<Card>>(emptyList())
    private var saveJob: Job? = null
    private var closed = false

    fun cardsOf(chapter: Int, zone: Zone) = cards.filter { it.chapterIndex == chapter && it.zone == zone }

    fun open(startChapter: Int) {
        NativeEngine.start()
        applyMaster()
        applySoundboxVolume()
        PlaybackController.attach(context, this)
        setChapter(startChapter)
        poll = scope.launch {
            val states = IntArray(N)
            val progress = FloatArray(N)
            val times = FloatArray(2 * N)
            while (isActive) {
                NativeEngine.readStates(states)
                NativeEngine.readProgress(progress)
                NativeEngine.readTimes(times)
                live = Live(states.copyOf(), progress.copyOf(), times.copyOf())
                if (pausedByAll.isNotEmpty() && pausedByAll.none {
                        val st = stateOf(it)
                        st == NativeEngine.PAUSED || st == NativeEngine.PAUSING
                    }
                ) pausedByAll = emptyList()
                runRandom()
                runAfter()
                runOneShot()
                runLife()
                PlaybackController.update(anyPlaying())
                delay(66)
            }
        }
        loadPads()
    }

    /** Lets go of the voices and effects. The returned job ends once the engine is free for another table. */
    fun close(): Job? {
        if (closed) return null
        closed = true
        offer = null
        oneShot = null
        poll?.cancel()
        flushSave()
        PlaybackController.detach(this)
        return scope.launch(engine) {
            for (i in 0 until N) if (owner[i] != null) NativeEngine.end(i, 150)
            NativeEngine.stopPads()
            delay(200)
            for (i in 0 until N) {
                NativeEngine.unload(i)
                owner[i]?.slot = null
                owner[i] = null
            }
            withContext(Dispatchers.IO) { NativeEngine.clearPads() }
            engine.close()
            measurer.close()
        }
    }

    // ------------------------------------------------------------------ state of a card

    fun stateOf(card: Card, l: Live = live): Int {
        val s = card.slot ?: return -1
        return if (owner[s] === card) l.states[s] else -1
    }

    fun isActive(card: Card, l: Live = live): Boolean = stateOf(card, l).let {
        it == NativeEngine.PLAYING || it == NativeEngine.ENDING || it == NativeEngine.PAUSING
    }

    /** 0..1, or -1 for a running infinite loop. */
    fun progressOf(card: Card, l: Live = live): Float {
        val st = stateOf(card, l)
        if (st != NativeEngine.PLAYING && st != NativeEngine.ENDING && st != NativeEngine.PAUSING && st != NativeEngine.PAUSED) return 0f
        return l.progress[card.slot ?: return 0f]
    }

    /** Seconds left, null when unknown or infinite. */
    fun remainingOf(card: Card, l: Live = live): Double? {
        val s = card.slot ?: return null
        if (owner[s] !== card) return null
        val total = l.times[2 * s + 1]
        if (total <= 0f) return null
        return (total - l.times[2 * s]).toDouble().coerceAtLeast(0.0)
    }

    fun anyPlaying(l: Live = live) = cards.any { stateOf(it, l) == NativeEngine.PLAYING }

    /** A chapter with a sound on: a card shown in several chapters (a music added to another) lights the chapter
     *  open if it is one of them, else its own (or the first it was added to). */
    fun chapterPlaying(chapter: Int, l: Live = live) = cards.any { c ->
        if (!(isActive(c, l) || c.waiting)) return@any false
        val at = guests.filterValues { c in it }.keys.toMutableList()
        if (c.chapterIndex != LIB) at.add(c.chapterIndex)
        (if (chapterIndex in at) chapterIndex else at.firstOrNull()) == chapter
    }

    // ------------------------------------------------------------------ actions

    fun setChapter(i: Int) {
        val next = i.coerceIn(0, story.chapters.lastIndex)
        // Silence between chapters (setting): the sounds of the other chapters fade out over 4 s.
        if (settings.silenceChapters && next != chapterIndex) {
            // The music library plays on across chapters.
            cards.filter { it.chapterIndex != next && it.chapterIndex != LIB && (isActive(it) || stateOf(it) == NativeEngine.PAUSED || it.waiting) }
                .forEach { end(it, 4000) }
            pausedByAll = pausedByAll.filter { it.chapterIndex == next || it.chapterIndex == LIB }
            heldRandom = heldRandom.filter { it.chapterIndex == next || it.chapterIndex == LIB }
        }
        chapterIndex = next
        com.troubadour.app.data.Library.markRecent(story.uid, next)
        val target = chapterIndex
        scope.launch(engine) {
            // Preload the chapter on screen, so its sounds start the moment they are tapped.
            for (card in cards.filter { it.chapterIndex == target }) {
                if (closed || chapterIndex != target) return@launch
                if (card.slot != null && owner[card.slot!!] === card) continue
                val slot = freeSlot(target, card, allowCurrentChapter = false) ?: break
                loadInto(card, slot)
            }
        }
    }

    fun toggle(card: Card) {
        val st = stateOf(card)
        if (card.waiting) {
            // Between two plays: tapping stops the random event.
            card.randomOn = false
            card.nextAt = 0L
            return
        }
        if (st == NativeEngine.PLAYING) {
            pause(card)
            return
        }
        val fade = settings.fadeMs
        // A tap on Play rises over the fade-in (music, ambiances); events strike at once. Replays never come here.
        var fadeIn = if (card.zone == Zone.EVENTS) 30 else settings.fadeInMs.coerceAtLeast(30)
        if (card.zone == Zone.MUSIC && st != NativeEngine.ENDING) {
            val others = cards.filter { it !== card && it.zone == Zone.MUSIC && (isActive(it) || stateOf(it) == NativeEngine.PAUSED) }
            val crossing = others.any { isActive(it) }
            others.forEach { end(it, if (settings.crossfade) fade else 150) }
            if (crossing && settings.crossfade && st != NativeEngine.PAUSED) fadeIn = fade
        }
        if (card.sound.loop == LoopMode.RANDOM) {
            card.randomOn = true
            card.nextAt = 0L
        }
        card.startedAt = SystemClock.uptimeMillis()
        play(card, fadeIn)
        pausedByAll = pausedByAll.filter { it !== card }
    }

    /** Plays the random events again, after a pause of 0.5 s to the maximum set in the settings. */
    private fun runRandom() {
        val now = SystemClock.uptimeMillis()
        for (c in cards) {
            if (!c.randomOn) continue
            val st = stateOf(c)
            val sounding = st == NativeEngine.PLAYING || st == NativeEngine.PAUSING || st == NativeEngine.PAUSED || st == NativeEngine.ENDING
            if (sounding) {
                if (c.nextAt != 0L) c.nextAt = 0L
            } else if (now - c.startedAt > 400) {
                if (c.nextAt == 0L) {
                    c.nextAt = now + randomPause(c)
                } else if (now >= c.nextAt) {
                    c.nextAt = 0L
                    c.startedAt = now
                    play(c, 30)
                }
            }
        }
    }

    /** "Play after" makes a playlist of the row: a music that ended on its own (its 1× or 2× played through,
     *  not stopped) starts the next track set to play after. */
    private fun runAfter() {
        for (c in cards) {
            if (c.zone != Zone.MUSIC) continue
            val st = stateOf(c)
            val was = c.lastState
            c.lastState = st
            if (was != NativeEngine.PLAYING || st != NativeEngine.DONE || c.endAsked) continue
            val row = cards.filter { it.chapterIndex == c.chapterIndex && it.zone == Zone.MUSIC }
            if (row.any { it !== c && isActive(it) }) continue // another music already took over
            // A playlist: after one of its tracks, the next one in the row (the last one ends it);
            // after any other track, the first one that follows it in the row (from the start again).
            val at = row.indexOf(c)
            val order = if (c.sound.loop == LoopMode.AFTER) row.drop(at + 1) else row.drop(at + 1) + row.take(at)
            val next = order.firstOrNull { it.sound.loop == LoopMode.AFTER } ?: continue
            next.startedAt = SystemClock.uptimeMillis()
            play(next, settings.fadeInMs.coerceAtLeast(30))
        }
    }

    /** Between two plays of a random sound: 0.5 s up to its card's own longest pause, else the one of the settings. */
    private fun randomPause(card: Card): Long {
        val max = (card.sound.ownPause ?: settings.randomMax) * 1000L
        return 500L + kotlin.random.Random.nextLong((max - 500L).coerceAtLeast(1L))
    }

    private fun play(card: Card, fadeInMs: Int) {
        PlaybackController.willPlay(context)
        scope.launch(engine) {
            var slot = card.slot?.takeIf { owner[it] === card }
            if (slot == null) {
                slot = freeSlot(chapterIndex, card, allowCurrentChapter = true)
                if (slot == null) {
                    withContext(Dispatchers.Main) {
                        onMessage("${N} sounds are already playing or paused. End one to start another.")
                    }
                    return@launch
                }
                if (!loadInto(card, slot)) return@launch
            }
            card.endAsked = false
            NativeEngine.play(slot, fadeInMs)
        }
    }

    /** Pause with a fade out: the card's pause button fades like its stop button, the master button over 3 s. */
    fun pause(card: Card, ms: Int = settings.fadeMs) {
        val s = card.slot ?: return
        if (owner[s] === card) NativeEngine.pause(s, ms)
    }

    fun end(card: Card, ms: Int = settings.fadeMs) {
        card.endAsked = true
        card.randomOn = false
        card.nextAt = 0L
        val s = card.slot ?: return
        // Fade-out Off: a click-free 30 ms.
        if (owner[s] === card) NativeEngine.end(s, ms.coerceAtLeast(30))
    }

    fun setLoop(card: Card, loop: LoopMode) {
        card.sound = card.sound.copy(loop = loop)
        if (loop == LoopMode.RANDOM) {
            card.randomOn = isActive(card) || stateOf(card) == NativeEngine.PAUSED
        } else {
            card.randomOn = false
            card.nextAt = 0L
        }
        card.slot?.let { if (owner[it] === card) NativeEngine.setLoop(it, loop.engine) }
        saveSoon()
    }

    // ------------------------------------------------------------------ intro and outro

    /** The intro or outro card offered: the gold ring closes at [until] (uptime ms) and the music plays. */
    class OneShotOffer(val card: Card, val kind: String, val auto: Boolean, val waitMs: Long) {
        val until: Long = if (auto) SystemClock.uptimeMillis() + waitMs else Long.MAX_VALUE
    }
    private fun newOffer(c: Card, kind: String) = OneShotOffer(c, kind, settings.ioAuto, settings.ioWait * 1000L)
    var offer by mutableStateOf<OneShotOffer?>(null)
        private set
    private var oneShot: Card? = null
    private var oneShotKind = ""
    private var oneShotStarted = false
    private var oneShotLoop: LoopMode? = null
    /** The outro played through (or Leave now): the table closes. Set by the app. */
    var onOutroDone: (() -> Unit)? = null
    /** True while the outro plays: a second Leave leaves at once. */
    val leaving: Boolean get() = oneShot != null && oneShotKind == "outro"

    private fun roleCard(kind: String) = cards.firstOrNull { it.zone == Zone.MUSIC && it.sound.role == kind }

    fun offerIntro() {
        if (!settings.introOutro) return
        roleCard("intro")?.let { offer = newOffer(it, "intro") }
    }

    /** The outro to offer before leaving, or null (none, the setting off, or it already plays). */
    fun outroToOffer(): Card? {
        if (!settings.introOutro) return null
        val c = roleCard("outro") ?: return null
        return if (stateOf(c) == NativeEngine.PLAYING || c.failed) null else c
    }

    fun offerOutro(c: Card) { offer = newOffer(c, "outro") }

    /** Play now (or the ring closed). */
    fun takeOffer() {
        val o = offer ?: return
        offer = null
        playOnce(o.card, o.kind)
    }

    /** Skip the intro, or Leave now. */
    fun skipOffer() {
        val o = offer ?: return
        offer = null
        if (o.kind == "outro") onOutroDone?.invoke()
    }

    /** The table closes: the music played once gets its own loop back. */
    fun resetOneShot() {
        offer = null
        finishOneShot(stay = true)
    }

    /** Plays the card once (1×) whatever its loop, which it gets back at its end. The outro fades every other sound out. */
    private fun playOnce(card: Card, kind: String) {
        // Its card joins the chapter open, first of the Music row, as a music taken from the panel.
        if (card.chapterIndex != chapterIndex) addGuest(card)
        oneShot = card
        oneShotKind = kind
        oneShotStarted = false
        oneShotLoop = card.sound.loop
        card.sound = card.sound.copy(loop = LoopMode.ONCE)
        card.randomOn = false
        card.slot?.let { if (owner[it] === card) NativeEngine.setLoop(it, LoopMode.ONCE.engine) }
        if (kind == "outro") {
            cards.filter { it !== card }.forEach { end(it) }
            pausedByAll = emptyList()
            heldRandom = emptyList()
            NativeEngine.stopPads()
        }
        if (stateOf(card) != NativeEngine.PLAYING) toggle(card)
    }

    private fun runOneShot() {
        offer?.let { o ->
            if (SystemClock.uptimeMillis() >= o.until) takeOffer()
            // A music started meanwhile: the intro gives way.
            else if (o.kind == "intro" && cards.any { it !== o.card && it.zone == Zone.MUSIC && isActive(it) }) offer = null
        }
        val c = oneShot ?: return
        val st = stateOf(c)
        if (st == NativeEngine.PLAYING || st == NativeEngine.ENDING || st == NativeEngine.PAUSING) oneShotStarted = true
        else if (oneShotStarted && st != NativeEngine.PAUSED) { finishOneShot(stay = false); return }
        // Another music taken during the outro: the troubadour stays.
        if (oneShotKind == "outro" && cards.any { it !== c && it.zone == Zone.MUSIC && stateOf(it) == NativeEngine.PLAYING }) finishOneShot(stay = true)
    }

    private fun finishOneShot(stay: Boolean) {
        val c = oneShot ?: return
        val kind = oneShotKind
        oneShot = null
        oneShotLoop?.let { l ->
            c.sound = c.sound.copy(loop = l)
            c.slot?.let { if (owner[it] === c) NativeEngine.setLoop(it, l.engine) }
        }
        oneShotLoop = null
        if (kind == "outro" && !stay) onOutroDone?.invoke()
    }

    /** Living ambiances: while an ambiance plays, it drifts up to 10 points above or below its volume, a new drift about
     *  every settings.lifeEvery seconds (a little sooner or later each time), glided so it never jumps. */
    private fun runLife() {
        val now = SystemClock.uptimeMillis()
        cards.forEach { c ->
            if (c.zone != Zone.AMBIENCE) return@forEach
            val slot = c.slot ?: return@forEach
            if (owner[slot] !== c || c.volumeJob?.isActive == true) return@forEach
            if (!settings.lifeEvents || stateOf(c) != NativeEngine.PLAYING) {
                if (c.lifeOn) { c.lifeOn = false; c.heard = -1f; NativeEngine.setVolume(slot, heard(c, c.sound.volume)) }
                return@forEach
            }
            val every = settings.lifeEvery * 1000L
            if (!c.lifeOn || now >= c.lifeAt) {
                val f0 = if (c.lifeOn) ((now - c.lifeStart).toFloat() / c.lifeDur).coerceIn(0f, 1f) else 0f
                c.lifeFrom = if (c.lifeOn) c.lifeFrom + (c.lifeTo - c.lifeFrom) * f0 else 0f
                c.lifeTo = (Math.random().toFloat() * 2f - 1f) * 0.1f
                c.lifeStart = now
                c.lifeDur = (every * 0.9).toLong().coerceAtLeast(500L)
                c.lifeAt = now + (every * (0.75 + Math.random() * 0.5)).toLong()
                c.lifeOn = true
            }
            val f = ((now - c.lifeStart).toFloat() / c.lifeDur).coerceIn(0f, 1f)
            val off = c.lifeFrom + (c.lifeTo - c.lifeFrom) * f
            val h = (c.sound.volume + off).coerceIn(0f, 1f)
            c.heard = h
            NativeEngine.setVolume(slot, heard(c, h))
        }
    }

    fun setVolume(card: Card, v: Float) {
        card.volumeJob?.cancel(); card.shownVolume = -1f
        card.sound = card.sound.copy(volume = (v * 100).toInt() / 100f)
        card.slot?.let { if (owner[it] === card) NativeEngine.setVolume(it, heard(card, v)) }
        saveSoon()
    }

    /** Simple volume buttons: one step of 25 %, reached smoothly over 2 s (several steps queue up). */
    fun stepVolume(card: Card, dir: Int) {
        val from = if (card.shownVolume >= 0f) card.shownVolume else card.sound.volume
        val q = card.sound.volume * 4f
        val target = if (dir > 0) ((kotlin.math.floor(q + 1e-4f) + 1f) / 4f).coerceAtMost(1f)
        else ((kotlin.math.ceil(q - 1e-4f) - 1f) / 4f).coerceAtLeast(0f)
        if (target == card.sound.volume) return
        card.sound = card.sound.copy(volume = target)
        saveSoon()
        val ms = (kotlin.math.abs(target - from) / 0.25f * 2000f).toLong().coerceAtLeast(300L)
        card.volumeJob?.cancel()
        card.volumeJob = scope.launch(Dispatchers.Main) {
            val start = SystemClock.uptimeMillis()
            while (isActive) {
                val f = ((SystemClock.uptimeMillis() - start).toFloat() / ms).coerceIn(0f, 1f)
                val v = from + (target - from) * f
                card.shownVolume = v
                card.slot?.let { if (owner[it] === card) NativeEngine.setVolume(it, heard(card, v)) }
                if (f >= 1f) break
                delay(30)
            }
            card.shownVolume = -1f
        }
    }

    /** Master pause and resume, faded over 3 s (an interruption pauses at once). */
    fun pauseAll(fadeMs: Int = MASTER_FADE_MS) {
        interrupted = false
        if (pausedByAll.isNotEmpty() || heldRandom.isNotEmpty()) {
            pausedByAll.forEach { if (stateOf(it) == NativeEngine.PAUSED || stateOf(it) == NativeEngine.PAUSING) play(it, fadeMs) }
            pausedByAll = emptyList()
            val now = SystemClock.uptimeMillis()
            // Random events come back: one still sounding plays on, the others draw their next play.
            heldRandom.forEach {
                val st = stateOf(it)
                val sounding = st == NativeEngine.PLAYING || st == NativeEngine.PAUSING || st == NativeEngine.PAUSED || st == NativeEngine.ENDING
                it.randomOn = true
                it.nextAt = if (sounding) 0L else now + randomPause(it)
            }
            heldRandom = emptyList()
        } else {
            val playing = cards.filter { stateOf(it) == NativeEngine.PLAYING }
            playing.forEach { pause(it, fadeMs) }
            // Every random event holds still: between two plays, and the one sounding now too (its play may end
            // during the 3 s fade, and must not draw a next one while everything is paused).
            val random = cards.filter { it.randomOn }
            random.forEach { it.randomOn = false; it.nextAt = 0L }
            heldRandom = random
            pausedByAll = playing
        }
    }

    /** True while "Resume all" is offered. */
    val holding: Boolean get() = pausedByAll.isNotEmpty() || heldRandom.isNotEmpty()

    /** True while the table was paused by a call (or another app taking the sound), not by the troubadour. */
    private var interrupted = false

    /** Pauses what plays (calls, unplugged headphones). Does nothing when all is already quiet.
     *  With [resumable] (a call), [resumeAfterInterruption] brings the table back as it was. */
    fun pauseForInterruption(resumable: Boolean = false) {
        if (!holding && (anyPlaying() || cards.any { it.waiting })) {
            pauseAll(150)
            interrupted = resumable
        }
    }

    /** After a call: the table comes back as it was, like on the web, iPhone, Ballade and Map
     *  (261118_troubadour_unifier.md, decision 1). Nothing happens if the troubadour paused or resumed meanwhile. */
    fun resumeAfterInterruption() {
        if (interrupted && holding) pauseAll()
        interrupted = false
    }

    /** Leaving the table: every sound fades out over [ms]. Returns whether anything was heard. */
    fun fadeAll(ms: Int): Boolean {
        val sounding = cards.any { isActive(it) || it.waiting }
        cards.forEach { end(it, ms) }
        interrupted = false
        pausedByAll = emptyList()
        heldRandom = emptyList()
        NativeEngine.stopPads()
        return sounding
    }

    fun stopAll() {
        cards.forEach { end(it, MASTER_FADE_MS) }
        pausedByAll = emptyList()
        heldRandom = emptyList()
        NativeEngine.stopPads()
    }

    fun applyMaster() = NativeEngine.setMasterVolume(curve(settings.master))
    fun applySoundboxVolume() = NativeEngine.setSoundboxVolume(curve(settings.soundboxVolume))

    // ------------------------------------------------------------------ soundbox

    private fun loadPads() {
        val list = story.soundbox.map { it to true } + Library.shared.value.map { it to false }
        pads = list.take(NativeEngine.MAX_PADS).mapIndexed { i, (s, own) -> Pad(s, own, i) }
        scope.launch(Dispatchers.IO) {
            for (p in pads) {
                if (closed) return@launch
                val d = runCatching { NativeEngine.loadPad(Library.blobFile(p.sound.blob), p.index) }.getOrDefault(-1f)
                withContext(Dispatchers.Main) { p.state = if (d > 0f) 1 else 2 }
            }
        }
    }

    fun fire(p: Pad) {
        if (p.state != 1) return
        PlaybackController.willPlay(context)
        val g = (p.sound.volume / 0.75f).coerceAtMost(1f)
        NativeEngine.firePad(p.index, g * g)
        p.fired++
    }

    // ------------------------------------------------------------------ voices

    /** A voice for [card]: a free one, else one held by an idle card (other chapters first). Engine thread. */
    private fun freeSlot(chapter: Int, card: Card, allowCurrentChapter: Boolean): Int? {
        (0 until N).firstOrNull { owner[it] == null }?.let { return it }
        val states = IntArray(N).also { NativeEngine.readStates(it) }
        fun idle(i: Int) = states[i] == NativeEngine.READY || states[i] == NativeEngine.LOADING ||
            states[i] == NativeEngine.DONE || states[i] == NativeEngine.EMPTY
        (0 until N).firstOrNull { idle(it) && owner[it]?.chapterIndex != chapter }?.let { return it }
        if (allowCurrentChapter) (0 until N).firstOrNull { idle(it) && owner[it] !== card }?.let { return it }
        return null
    }

    /** Engine thread. */
    private fun loadInto(card: Card, slot: Int): Boolean {
        owner[slot]?.slot = null
        owner[slot] = card
        card.slot = slot
        val ok = runCatching {
            NativeEngine.load(Library.blobFile(card.sound.blob), slot, card.sound.loop.engine)
        }.getOrDefault(false)
        if (!ok) {
            owner[slot] = null
            card.slot = null
            scope.launch(Dispatchers.Main) { card.failed = true }
            return false
        }
        NativeEngine.setVolume(slot, heard(card, card.sound.volume))
        measureSoon(card)
        return true
    }

    // ------------------------------------------------------------------ even out the loudness

    /** What the engine plays for a card volume [v]: the shared curve, times the card's evening-out gain. */
    private fun heard(card: Card, v: Float): Float =
        curve(v) * (if (settings.evenLoudness) Loudness.gain(card.lufs, card.zone) else 1f)

    /** Sounds are measured one at a time, on a quiet thread of their own, never on the table's. */
    private val measurer = Executors.newSingleThreadExecutor { r -> Thread(r, "troubadour-loudness").apply { priority = Thread.MIN_PRIORITY } }
        .asCoroutineDispatcher()

    private fun measureSoon(card: Card) {
        if (card.lufs != null) return
        scope.launch(measurer) {
            val l = Loudness.lufsOf(card.sound.blob) ?: return@launch
            card.lufs = l
            if (closed) return@launch
            runCatching { withContext(engine) { applyHeard(card) } } // the table may close meanwhile
        }
    }

    /** The card's volume again, once its loudness is known or the setting changed (a drift or a step in progress
     *  takes it at its next tick). */
    private fun applyHeard(card: Card) {
        val slot = card.slot ?: return
        if (owner[slot] !== card || card.volumeJob?.isActive == true || card.lifeOn) return
        NativeEngine.setVolume(slot, heard(card, card.sound.volume))
    }

    /** Settings: "Even out the loudness" was turned on or off. */
    fun evenLoudnessChanged() {
        if (closed) return
        scope.launch(engine) { cards.forEach { applyHeard(it) } }
    }

    // ------------------------------------------------------------------ saving loop and volume changes

    private fun saveSoon() {
        saveJob?.cancel()
        saveJob = scope.launch {
            delay(800)
            save()
        }
    }

    private fun flushSave() {
        if (saveJob?.isActive == true) {
            saveJob?.cancel()
            save()
        }
    }

    private fun save() {
        val bySound = cards.associateBy { it.sound.uid }
        val updated = story.copy(chapters = story.chapters.map { c ->
            c.copy(
                music = c.music.map { s -> bySound[s.uid]?.let { c0 -> if (c0 === oneShot && oneShotLoop != null) c0.sound.copy(loop = oneShotLoop!!) else c0.sound } ?: s },
                ambience = c.ambience.map { bySound[it.uid]?.sound ?: it },
                events = c.events.map { bySound[it.uid]?.sound ?: it },
            )
        })
        story = updated
        scope.launch(Dispatchers.IO) { runCatching { Library.putStory(updated, touch = false) } }
        // Loop and volume of the music library's musics, changed at the table.
        val lib = cards.filter { it.chapterIndex == LIB }.associateBy { it.sound.uid }
        val music = Library.music.value
        if (music.any { s -> lib[s.uid]?.sound?.let { it != s } == true }) {
            scope.launch(Dispatchers.IO) { runCatching { Library.setMusic(music.map { lib[it.uid]?.sound ?: it }) } }
        }
    }

    companion object {
        const val N = NativeEngine.MAX_VOICES
        /** The chapter of the music library's cards: none, outside the rail. */
        const val LIB = -1
        /** The master play, pause and stop buttons fade over 3 s. */
        const val MASTER_FADE_MS = 3000
        /** The gold ring of the intro and outro card: the music plays by itself after 5 s. */
        const val ONE_SHOT_WAIT_MS = 5000L
        fun curve(v: Float) = v * v
    }
}
