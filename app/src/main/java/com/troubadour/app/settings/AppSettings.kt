package com.troubadour.app.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/**
 * Themes. The [special] ones are limited editions, offered until 31 December 2026: choosing one before
 * then collects it on this phone for good. Same rule as the web and iPhone editions (docs/themes.js).
 */
enum class ThemeName(val id: String, val label: String, val special: Boolean = false) {
    OBSIDIAN("obsidian", "Obsidian"), PARCHMENT("parchment", "Parchment"),
    BLOOD("blood", "Blood"), DIVINATION("divination", "Divination"),
    PUMPKIN("pumpkin", "Pumpkin", true), SANTA("santa", "Santa", true), PRIDE("pride", "Pride", true),
    DRAGONFIRE("dragonfire", "Dragonfire", true), ABYSS("abyss", "Abyss", true), EXCALIBUR("excalibur", "Excalibur", true);

    companion object {
        fun from(id: String?) = values().firstOrNull { it.id == id } ?: OBSIDIAN
        /** The limited editions are offered until the night of 31 December 2026. */
        fun specialsOpen(): Boolean = java.time.LocalDate.now().isBefore(java.time.LocalDate.of(2027, 1, 1))
    }
}

/** Volume control on the table cards of a row: none (narrowest cards), two buttons, or a slider. */
enum class VolumeMode(val id: String, val label: String) {
    HIDDEN("hidden", "Hidden"), SIMPLE("simple", "Simple"), FULL("full", "Full");

    companion object {
        fun from(id: String?) = values().firstOrNull { it.id == id } ?: SIMPLE
    }
}

enum class Appearance(val id: String, val label: String) {
    DARK("dark", "Dark"), LIGHT("light", "Light"), SYSTEM("system", "System");

    companion object {
        fun from(id: String?) = values().firstOrNull { it.id == id } ?: DARK
    }
}

/** Settings kept on the phone, observable by the screens. Same choices as the iPhone app. */
class AppSettings(context: Context) {
    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences("troubadour.settings", Context.MODE_PRIVATE)

    /** Limited editions collected on this phone. */
    var collected by mutableStateOf(prefs.getStringSet("themesCollected", emptySet()).orEmpty().toSet())
        private set
    var theme by mutableStateOf(ThemeName.from(prefs.getString("theme", null)))
        private set

    /** The themes Settings offers: every everyday theme, and the limited editions still open or collected here. */
    val themes: List<ThemeName> get() = ThemeName.values().filter { !it.special || ThemeName.specialsOpen() || it.id in collected }

    /** The theme to paint: a limited edition no longer offered falls back to Obsidian. */
    val shownTheme: ThemeName get() = if (theme in themes) theme else ThemeName.OBSIDIAN

    private fun collect(t: ThemeName) {
        if (!t.special || t.id in collected || !ThemeName.specialsOpen()) return
        collected = collected + t.id
        prefs.edit().putStringSet("themesCollected", collected).apply()
    }

    init { collect(theme) }
    var appearance by mutableStateOf(Appearance.from(prefs.getString("mode", null)))
        private set
    /** Fade-in of music and ambiances started with Play (0: off). Replays and events start at once. */
    var fadeInMs by mutableIntStateOf(prefs.getInt("fadeIn", 2000))
        private set
    var fadeMs by mutableIntStateOf(prefs.getInt("fade", 4000))
        private set
    var crossfade by mutableStateOf(prefs.getBoolean("crossfade", true))
        private set
    /** Even out the loudness: every sound at the level of its kind (audio/Loudness.kt), as on the web. On by default. */
    var evenLoudness by mutableStateOf(prefs.getBoolean("even", true))
        private set
    var keepAwake by mutableStateOf(prefs.getBoolean("awake", true))
        private set
    /** Opening another chapter fades out the sounds of the previous one over 4 s. */
    var silenceChapters by mutableStateOf(prefs.getBoolean("silence", true))
    /** Intro and outro: a story's intro is offered as it opens, its outro before leaving (each plays once). */
    var introOutro by mutableStateOf(prefs.getBoolean("introOutro", true))
    /** Intro and outro: Autoplay (the ring of the card plays it) and its seconds, as Map's music card. */
    var ioAuto by mutableStateOf(prefs.getBoolean("ioAuto", true))
    var ioWait by mutableIntStateOf(prefs.getInt("ioWait", 5).coerceIn(2, 30))
        private set
    var master by mutableFloatStateOf(prefs.getFloat("master", 0.8f))
        private set
    var soundboxVolume by mutableFloatStateOf(prefs.getFloat("sbVol", 0.8f))
        private set
    var soundboxOpen by mutableStateOf(prefs.getBoolean("sbOpen", false))
    /** The Music panel at the table, and whether it covers the table (full screen). */
    var musicOpen by mutableStateOf(prefs.getBoolean("musicOpen", false))
    var musicFull by mutableStateOf(prefs.getBoolean("musicFull", false))
        private set
    /** Random events: longest pause before a sound plays again, in seconds (1 to 30, 17 by default). The shortest is 0.5 s. */
    var randomMax by mutableIntStateOf(prefs.getInt("randomMax", 17).coerceIn(1, com.troubadour.app.data.Sound.RANDOM_TOP))
        private set
    /** Living ambiances: ambiances drift up to 10 points around their volume, a new drift about every [lifeEvery] s. On by default, every 13 s. */
    var lifeEvents by mutableStateOf(prefs.getBoolean("life", true))
        private set
    var lifeEvery by mutableIntStateOf(prefs.getInt("lifeEvery", 13).coerceIn(2, 30))
        private set
    /** Volume on the cards, per row (music, ambience, events): simple by default. */
    var volMusic by mutableStateOf(VolumeMode.from(prefs.getString("volMusic", null)))
        private set
    var volAmbience by mutableStateOf(VolumeMode.from(prefs.getString("volAmbience", null)))
        private set
    var volEvents by mutableStateOf(VolumeMode.from(prefs.getString("volEvents", null)))
        private set
    /** Lock landscape (on by default); off, the app turns with the phone. */
    var landscape by mutableStateOf(prefs.getBoolean("landscape", true))
        private set
    /** The tip about the website's Story builder, shown on entering the editor until turned off. */
    var exportTip by mutableStateOf(prefs.getBoolean("exportTip", prefs.getBoolean("forgeTip", true))) // "forgeTip" before 18 Nov 2026
        private set
    var pins by mutableStateOf(prefs.getString("pins", "").orEmpty().split(',').filter { it.isNotBlank() })
        private set
    /** GitHub connection (optional): the sign-in token, the GitHub username and the registered troubadour name. */
    var ghToken by mutableStateOf(prefs.getString(TroubadourNameSettings.KEY_TOKEN, "").orEmpty())
        private set
    var ghLogin by mutableStateOf(prefs.getString(TroubadourNameSettings.KEY_LOGIN, "").orEmpty())
        private set
    var ghName by mutableStateOf(prefs.getString(TroubadourNameSettings.KEY_NAME, "").orEmpty().trim())
        private set
    /** Signs every exported .troubadour file: the registered troubadour name, else Forgotten Troubadour. */
    val troubadourName: String get() = ghName.ifBlank { TroubadourNameSettings.FORGOTTEN }

    fun changeTheme(v: ThemeName) { collect(v); theme = v; prefs.edit().putString("theme", v.id).apply() }
    /** Lettering: "taverne" (Grenze Troubadour titles, the default) or "runes" (Tektur), as on the web apps. */
    var lettering by mutableStateOf(prefs.getString("lettering", "taverne").let { if (it == "runes") "runes" else "taverne" }.also { com.troubadour.app.ui.Lettering.id = it })
        private set
    fun changeLettering(v: String) { lettering = v; com.troubadour.app.ui.Lettering.id = v; prefs.edit().putString("lettering", v).apply() }
    fun changeAppearance(v: Appearance) { appearance = v; prefs.edit().putString("mode", v.id).apply() }
    fun changeFade(ms: Int) { fadeMs = ms; prefs.edit().putInt("fade", ms).apply() }
    fun changeFadeIn(ms: Int) { fadeInMs = ms; prefs.edit().putInt("fadeIn", ms).apply() }
    fun changeCrossfade(v: Boolean) { crossfade = v; prefs.edit().putBoolean("crossfade", v).apply() }
    fun changeEvenLoudness(v: Boolean) { evenLoudness = v; prefs.edit().putBoolean("even", v).apply() }
    fun changeSilenceChapters(v: Boolean) { silenceChapters = v; prefs.edit().putBoolean("silence", v).apply() }
    fun changeIntroOutro(v: Boolean) { introOutro = v; prefs.edit().putBoolean("introOutro", v).apply() }
    fun changeIoAuto(v: Boolean) { ioAuto = v; prefs.edit().putBoolean("ioAuto", v).apply() }
    fun changeIoWait(v: Int) { ioWait = v.coerceIn(2, 30); prefs.edit().putInt("ioWait", ioWait).apply() }
    fun changeKeepAwake(v: Boolean) { keepAwake = v; prefs.edit().putBoolean("awake", v).apply() }
    fun changeMaster(v: Float) { master = v; prefs.edit().putFloat("master", v).apply() }
    fun changeSoundboxVolume(v: Float) { soundboxVolume = v; prefs.edit().putFloat("sbVol", v).apply() }
    fun changeRandomMax(v: Int) { randomMax = v.coerceIn(1, com.troubadour.app.data.Sound.RANDOM_TOP); prefs.edit().putInt("randomMax", randomMax).apply() }
    fun changeLifeEvents(v: Boolean) { lifeEvents = v; prefs.edit().putBoolean("life", v).apply() }
    fun changeLifeEvery(v: Int) { lifeEvery = v.coerceIn(2, 30); prefs.edit().putInt("lifeEvery", lifeEvery).apply() }
    fun changeVolMusic(v: VolumeMode) { volMusic = v; prefs.edit().putString("volMusic", v.id).apply() }
    fun changeVolAmbience(v: VolumeMode) { volAmbience = v; prefs.edit().putString("volAmbience", v.id).apply() }
    fun changeVolEvents(v: VolumeMode) { volEvents = v; prefs.edit().putString("volEvents", v.id).apply() }
    fun changeLandscape(v: Boolean) { landscape = v; prefs.edit().putBoolean("landscape", v).apply() }
    fun hideExportTip() { exportTip = false; prefs.edit().putBoolean("exportTip", false).remove("forgeTip").apply() }
    fun changeSoundboxOpen(v: Boolean) {
        soundboxOpen = v; prefs.edit().putBoolean("sbOpen", v).apply()
        if (v && musicOpen) changeMusicOpen(false)
    }
    fun changeMusicOpen(v: Boolean) {
        musicOpen = v; prefs.edit().putBoolean("musicOpen", v).apply()
        if (v && soundboxOpen) changeSoundboxOpen(false)
    }
    fun changeMusicFull(v: Boolean) { musicFull = v; prefs.edit().putBoolean("musicFull", v).apply() }
    fun setAccount(token: String, login: String, name: String) {
        ghToken = token
        ghLogin = login
        ghName = name.trim()
        prefs.edit().putString(TroubadourNameSettings.KEY_TOKEN, token).putString(TroubadourNameSettings.KEY_LOGIN, login)
            .putString(TroubadourNameSettings.KEY_NAME, ghName).apply()
    }

    fun clearAccount() = setAccount("", "", "")

    fun togglePin(uid: String) {
        pins = if (uid in pins) pins - uid else pins + uid
        prefs.edit().putString("pins", pins.joinToString(",")).apply()
    }

    fun forgetPins(uids: Collection<String>) {
        if (uids.none { it in pins }) return
        pins = pins.filter { it !in uids }
        prefs.edit().putString("pins", pins.joinToString(",")).apply()
    }
}
