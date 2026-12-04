package com.troubadour.app.ui

import androidx.compose.animation.core.animateFloat

import androidx.compose.foundation.horizontalScroll
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.troubadour.app.data.TroubadourIO
import com.troubadour.app.data.Library
import com.troubadour.app.data.Sound
import com.troubadour.app.data.formatSize
import com.troubadour.app.data.formatTime
import com.troubadour.app.data.plural
import com.troubadour.app.settings.Appearance
import com.troubadour.app.settings.ThemeName
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Everything drawn above the screens: sheets, settings, questions, work in progress, toasts. */
@Composable
fun Overlays(m: AppModel) {
    m.sheet?.let { SheetHost(m, it) }
    if (m.settingsOpen) SettingsPanel(m)
    m.ask?.let { AskDialog(m, it) }
    m.busy?.let { BusyVeil(it) }
    m.toast?.let { msg ->
        Box(Modifier.fillMaxSize().padding(bottom = 18.dp), contentAlignment = Alignment.BottomCenter) {
            Box(
                Modifier
                    .widthIn(max = 560.dp)
                    .clip(RoundedCornerShape(12.dp))
                    .background(C.text)
                    .padding(horizontal = 16.dp, vertical = 10.dp)
            ) { T(msg, color = C.bg, size = 15.sp, weight = FontWeight.Medium) }
        }
    }
}

/** A centred panel over a dimmed screen. Tapping outside closes it. */
@Composable
fun Panel(
    title: String,
    onClose: () -> Unit,
    width: Int = 600,
    content: @Composable ColumnScope.() -> Unit,
) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.5f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null, onClick = onClose),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier
                .widthIn(max = width.dp)
                .fillMaxWidth(0.92f)
                .heightIn(max = 900.dp)
                .padding(vertical = 12.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(C.bar)
                .border(1.dp, C.line, RoundedCornerShape(18.dp))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { },
        ) {
            Row(Modifier.padding(start = 20.dp, end = 12.dp, top = 12.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Title(title, 24, modifier = Modifier.weight(1f))
                IconBtn(BIcons.close, "Close", size = 36.dp, iconSize = 16.dp, onClick = onClose)
            }
            Column(
                Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(start = 20.dp, end = 20.dp, bottom = 18.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                content = content,
            )
        }
    }
}

@Composable
private fun SheetHost(m: AppModel, sheet: Sheet) {
    val close = { m.sheet = null }
    when (sheet) {
        is Sheet.Discovery -> Panel("Discovery stories", close) { DiscoveryBody(m, sheet) }
        is Sheet.Recueil -> Panel("The Recueil", close) { RecueilBody(m, sheet) }
        is Sheet.StoryInfo -> Panel("Story details", close) { StoryInfoBody(m) }
        is Sheet.AddStory -> Panel("Add a story", close) { AddStoryBody(m) }
        is Sheet.StoryMenu -> Panel(Library.story(sheet.uid)?.title?.ifBlank { "Untitled story" } ?: "Story", close) { StoryMenuBody(m, sheet.uid) }
        is Sheet.Picker -> Panel("Add to ${sheet.target.label}", close) { PickerBody(m, sheet.target) }
        is Sheet.Exported -> Panel(if (sheet.files.size > 1) "${sheet.files.size} stories exported" else "Your .troubadour is ready", close) {
            ExportedBody(m, sheet)
        }
    }
}

@Composable
private fun Muted(text: String, size: Int = 15) = T(text, color = C.muted, size = size.sp)

@Composable
private fun ListRow(title: String, meta: String, blurb: String?, action: @Composable () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(C.card)
            .border(1.dp, C.line, RoundedCornerShape(12.dp))
            .padding(12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            T(title, weight = FontWeight.SemiBold, size = 17.sp, maxLines = 1)
            T(meta, color = C.muted, size = 13.sp, maxLines = 1)
            if (!blurb.isNullOrBlank()) T(blurb, color = C.muted, size = 14.sp, maxLines = 3)
        }
        action()
    }
}

@Composable
private fun DiscoveryBody(m: AppModel, s: Sheet.Discovery) {
    val stories by Library.stories.collectAsState()
    Muted("The three stories of the web edition, with their sounds. Each one downloads once, then lives on your phone like any story you build, ready to edit and play offline.")
    val data = s.data
    when {
        s.error != null -> Muted(s.error!!)
        data == null -> Muted("Fetching the stories…")
        else -> data.stories.filter { it.files.isNotEmpty() }.forEach { meta ->
            val have = stories.firstOrNull { it.source == "discovery:${meta.id}" }
            ListRow(
                meta.title,
                "${plural(meta.chapters.size, "chapter")}, ${plural(meta.files.size, "sound")}, ${formatSize(meta.files.sumOf { it.size })}",
                meta.blurb,
            ) {
                if (have != null) Btn("Added", icon = BIcons.check) { m.sheet = null; m.openEditor(have.uid, 0) }
                else Btn("Add", kind = BtnKind.PRIMARY) { m.addDiscovery(meta, data) }
            }
        }
    }
}

@Composable
private fun RecueilBody(m: AppModel, s: Sheet.Recueil) {
    val stories by Library.stories.collectAsState()
    Muted("Tales shared by La Troupe. Adding one downloads it to your phone, sounds included: it then plays without a connection.")
    val tales = s.tales
    when {
        s.error != null -> Muted(s.error!!)
        tales == null -> Muted("Fetching the Recueil…")
        tales.isEmpty() -> Muted("The Recueil is empty for now.")
        else -> tales.forEach { t ->
            val have = stories.firstOrNull { it.id != null && it.id == t.id }
            val label = when {
                have == null -> "Add"
                t.revision > have.revision -> "Update"
                else -> "Added"
            }
            ListRow(
                t.title,
                listOfNotNull(
                    t.bard.takeIf { it.isNotBlank() }?.let { "by $it" }, plural(t.chapters, "chapter"),
                    t.sounds.takeIf { it > 0 }?.let { plural(it, "sound") }, t.size.takeIf { it > 0 }?.let { formatSize(it) },
                ).joinToString(", "),
                t.description,
            ) {
                if (label == "Added") Btn("Added", icon = BIcons.check) { m.addTale(t) }
                else Btn(label, kind = BtnKind.PRIMARY) { m.addTale(t) }
            }
        }
    }
}

@Composable
private fun StoryInfoBody(m: AppModel) {
    val e = m.ed ?: return
    val s = e.story
    var text by remember(s.uid) { mutableStateOf(s.description) }
    T("A few words for other troubadours", color = C.muted, size = 14.sp)
    BasicTextField(
        value = text,
        onValueChange = { v -> text = v.take(400); m.edit { it.copy(description = text) } },
        textStyle = TextStyle(fontFamily = UiFont, fontSize = 16.sp, color = C.text),
        cursorBrush = SolidColor(C.accent),
        minLines = 3,
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(C.card)
            .border(1.dp, C.line, RoundedCornerShape(10.dp))
            .padding(10.dp),
        decorationBox = { inner ->
            Box {
                if (text.isEmpty()) T("A flooded monastery, a choir of ghosts and a very angry abbot.", color = C.muted, size = 16.sp)
                inner()
            }
        },
    )
    val facts = buildList {
        add(if (s.revision > 0) "Exported as revision ${s.revision}${if (s.bard.isNotBlank()) ", signed by ${s.bard}" else ""}." else "Not exported yet: the first export makes revision 1.")
        if (s.source.startsWith("discovery")) add("A discovery story of the web edition.")
        add("${plural(s.chapters.size, "chapter")}, ${plural(s.allSounds().size, "sound")}, ${formatSize(Library.bytesOf(s.allSounds()))} on this phone.")
    }
    Muted(facts.joinToString(" "), 14)
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Btn("Export as .troubadour", icon = BIcons.share) { m.sheet = null; m.exportStories(listOf(s)) }
        Btn("Delete this story", icon = BIcons.trash, kind = BtnKind.DANGER) {
            m.sheet = null
            m.deleteStory(s) { m.goLibrary() }
        }
    }
}

/** Add 2 Musics, Add 1 Ambiance, Add 3 Events: the row's own word (soundboxes keep "sounds"). */
private fun addWord(t: Target, n: Int): String {
    val (one, many) = when (if (t == Target.MusicLibrary) "music" else (t as? Target.ChapterZone)?.zone?.id) {
        "music" -> "Music" to "Musics"
        "ambience" -> "Ambiance" to "Ambiances"
        "events" -> "Event" to "Events"
        else -> "sound" to "sounds"
    }
    return "Add $n ${if (n == 1) one else many}"
}

@Composable
private fun PickerBody(m: AppModel, t: Target) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Btn("Import from your files", icon = BIcons.files, kind = BtnKind.PRIMARY, height = 48.dp) { m.addFromFiles(t) }
        Muted("MP3, M4A, WAV or OGG, or a sound pack (.zip): its sounds join this phone, below. Choose several at once.", 14)
    }
    val all = remember(t) { m.reusable(t) }
    if (all.isEmpty()) return
    var query by remember { mutableStateOf("") }
    var chosen by remember { mutableStateOf(setOf<String>()) }
    T("Or reuse a sound already on this phone", weight = FontWeight.SemiBold, size = 16.sp, modifier = Modifier.padding(top = 6.dp))
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Field(query, { query = it }, Modifier.weight(1f), placeholder = "Search ${plural(all.size, "sound")}")
        Btn(
            if (chosen.isEmpty()) "Add" else addWord(t, chosen.size), kind = BtnKind.PRIMARY, enabled = chosen.isNotEmpty(),
        ) { m.addExisting(t, all.filter { it.first.blob in chosen }.map { it.first }) }
    }
    val q = query.trim().lowercase()
    all.filter { (s, from) -> q.isEmpty() || s.name.lowercase().contains(q) || from.lowercase().contains(q) }.take(200).forEach { (s, from) ->
        val on = s.blob in chosen
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(if (on) C.card else Color.Transparent)
                .clickable(role = Role.Checkbox) { chosen = if (on) chosen - s.blob else chosen + s.blob }
                .padding(horizontal = 10.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Box(
                Modifier
                    .size(22.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (on) C.accent else Color.Transparent)
                    .border(1.5.dp, if (on) C.accent else C.muted, RoundedCornerShape(6.dp)),
                contentAlignment = Alignment.Center,
            ) { if (on) Icon(BIcons.check, null, tint = C.onZ, modifier = Modifier.size(15.dp)) }
            Column(Modifier.weight(1f)) {
                T(s.name, weight = FontWeight.SemiBold, maxLines = 1)
                T(listOfNotNull(from, s.duration?.let { formatTime(it) }).joinToString(", "), color = C.muted, size = 13.sp, maxLines = 1)
            }
        }
    }
}

@Composable
private fun ExportedBody(m: AppModel, s: Sheet.Exported) {
    val total = s.files.sumOf { it.length() }
    Muted("${s.files.joinToString(", ") { it.name }} (${formatSize(total)}). Save it to your files or a cloud drive as a backup, or send it to another troubadour.")
    if (s.files.any { it.length() > TroubadourIO.SHARE_LIMIT }) {
        T("Over 100 MB: fine for a backup or a transfer, too big for the Recueil.", color = C.evt, size = 14.sp)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Btn("Share", icon = BIcons.share, kind = BtnKind.PRIMARY) { m.shareExported(s.files) }
        Btn(if (s.files.size > 1) "Save to a folder" else "Save to…", icon = BIcons.save) { m.saveExported(s.files) }
    }
}

// ---------------------------------------------------------------------- settings

@Composable
private fun SettingsPanel(m: AppModel) {
    val st = m.settings
    val context = LocalContext.current
    val dark = when (st.appearance) {
        Appearance.DARK -> true
        Appearance.LIGHT -> false
        Appearance.SYSTEM -> C.dark
    }
    Panel("Settings", { m.settingsOpen = false }) {
        SetSection("Theme")
        val themeScroll = rememberScrollState()
        Row(Modifier.fillMaxWidth().horizontalScroll(themeScroll), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            st.themes.forEach { th ->
                val p = paletteOf(th, dark)
                val on = st.shownTheme == th
                Column(
                    Modifier
                        .width(112.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(C.card)
                        .border(if (on) 2.dp else 1.dp, if (on) C.accent else C.line, RoundedCornerShape(12.dp))
                        .clickable(role = Role.RadioButton) { st.changeTheme(th) }
                        .padding(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Box {
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .height(52.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .background(p.bg)
                                .padding(8.dp),
                            verticalArrangement = Arrangement.spacedBy(5.dp, Alignment.Bottom),
                        ) {
                            listOf(p.music to 0.7f, p.amb to 1f, p.evt to 0.45f).forEach { (c, f) ->
                                Box(Modifier.fillMaxWidth(f).height(6.dp).clip(RoundedCornerShape(3.dp)).background(c))
                            }
                        }
                        if (th.special) Medal(Modifier.align(Alignment.TopEnd).padding(5.dp))
                    }
                    T(th.label, weight = FontWeight.SemiBold, size = 14.sp, modifier = Modifier.padding(start = 2.dp), maxLines = 1)
                }
            }
        }
        if (st.themes.any { it.special }) {
            Muted(
                if (ThemeName.specialsOpen()) "Gold medal themes are limited editions. Choose one before 31 December 2026 and it stays yours on this phone for good."
                else "Gold medal themes are the limited editions you collected in 2026.",
                13,
            )
        }
        LaunchedEffect(Unit) {
            val i = st.themes.indexOf(st.shownTheme)
            if (i > 2) themeScroll.scrollTo(themeScroll.maxValue * i / (st.themes.size - 1).coerceAtLeast(1))
        }
        SetSection("Lettering")
        LetteringPick(st.lettering) { st.changeLettering(it) }
        SetSection("Appearance")
        Segmented(Appearance.values().map { it to it.label }, st.appearance) { st.changeAppearance(it) }

        SetSection("Troubadour name")
        TroubadourNameBlock(m)

        SetSection("Screen")
        SetRow("Lock landscape", "Off: Troubadour turns with the phone, upright too") {
            Toggle(st.landscape) { st.changeLandscape(it) }
        }
        SetRow("Keep screen awake", "While a story is open, so the screen stays on at the table") {
            Toggle(st.keepAwake) { st.changeKeepAwake(it) }
        }

        SetSection("Player interface")
        Muted("Hidden keeps the cards narrow. Simple adds two buttons that move the volume by 25 % steps, smoothly over 2 s. Full adds a slider. Each sound starts at the volume set in the story editor.", 13)
        val volModes = com.troubadour.app.settings.VolumeMode.values().map { it to it.label }
        SetRow("Music", null) { Segmented(volModes, st.volMusic) { st.changeVolMusic(it) } }
        SetRow("Ambiances", null) { Segmented(volModes, st.volAmbience) { st.changeVolAmbience(it) } }
        SetRow("Events", null) { Segmented(volModes, st.volEvents) { st.changeVolEvents(it) } }

        SetRow("Music and Soundbox in full screen", "They take the whole table, as two tabs: every music to add, and the effects, larger") {
            Toggle(st.musicFull) { st.changeMusicFull(it) }
        }
        SetSection("Playback")
        SetRow("Fade-in on Play", "Music and ambiances rise over this time when you start them; replays and events start at once") {
            Segmented(listOf(0 to "Off", 500 to "0.5 s", 1000 to "1 s", 2000 to "2 s", 4000 to "4 s"), st.fadeInMs) { st.changeFadeIn(it) }
        }
        SetRow("Fade-out on stop", null) {
            Segmented(listOf(0 to "Off", 500 to "0.5 s", 1000 to "1 s", 2000 to "2 s", 4000 to "4 s"), st.fadeMs) { st.changeFade(it) }
        }
        SetRow("Crossfade music tracks", "Starting a track fades out the one playing") {
            Toggle(st.crossfade) { st.changeCrossfade(it) }
        }
        SetRow("Even out the loudness", "Every music, ambiance and event sits at the level of its kind, so no sound jumps out or gets lost") {
            Toggle(st.evenLoudness) { st.changeEvenLoudness(it); m.table?.evenLoudnessChanged() }
        }
        SetRow("Intro and outro", "A story's intro is offered as it opens, its outro before you leave: its card joins the chapter open and plays once, and the outro fades every other sound out") {
            Toggle(st.introOutro) { st.changeIntroOutro(it) }
        }
        if (st.introOutro) SetRow("Autoplay", "The intro or outro plays when the ring of its card closes") {
            Toggle(st.ioAuto) { st.changeIoAuto(it) }
        }
        if (st.introOutro && st.ioAuto) SetRow("Plays after", null) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconBtn(BIcons.left, "Sooner", size = 34.dp, iconSize = 13.dp, enabled = st.ioWait > 2) { st.changeIoWait(st.ioWait - if (st.ioWait > 10) 2 else 1) }
                T("${st.ioWait} s", weight = FontWeight.SemiBold, size = 16.sp, align = TextAlign.Center, modifier = Modifier.width(40.dp), maxLines = 1)
                IconBtn(BIcons.right, "Later", size = 34.dp, iconSize = 13.dp, enabled = st.ioWait < 30) { st.changeIoWait(st.ioWait + if (st.ioWait >= 10) 2 else 1) }
            }
        }
        SetRow("Silence between chapters", "Opening another chapter fades out the sounds of the previous one over 4 s") {
            Toggle(st.silenceChapters) { st.changeSilenceChapters(it) }
        }
        SetRow("Random sounds", "Events and ambiances set to random play again after a pause of 0.5 s to ${st.randomMax} s") {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconBtn(BIcons.left, "Shorter", size = 34.dp, iconSize = 13.dp, enabled = st.randomMax > 1) { st.changeRandomMax(st.randomMax - 1) }
                T("${st.randomMax} s", weight = FontWeight.SemiBold, size = 16.sp, align = TextAlign.Center, modifier = Modifier.width(40.dp), maxLines = 1)
                IconBtn(BIcons.right, "Longer", size = 34.dp, iconSize = 13.dp, enabled = st.randomMax < com.troubadour.app.data.Sound.RANDOM_TOP) { st.changeRandomMax(st.randomMax + 1) }
            }
        }
        SetRow("Living ambiances", "Each ambiance drifts up to 10 above or below its volume, now and then, so it feels alive") {
            Toggle(st.lifeEvents) { st.changeLifeEvents(it) }
        }
        SetRow("Drift every", "A new volume about every ${st.lifeEvery} s") {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                IconBtn(BIcons.left, "Shorter", size = 34.dp, iconSize = 13.dp, enabled = st.lifeEvents && st.lifeEvery > 2) { st.changeLifeEvery(st.lifeEvery - if (st.lifeEvery > 10) 2 else 1) }
                T("${st.lifeEvery} s", weight = FontWeight.SemiBold, size = 16.sp, align = TextAlign.Center, modifier = Modifier.width(40.dp), maxLines = 1)
                IconBtn(BIcons.right, "Longer", size = 34.dp, iconSize = 13.dp, enabled = st.lifeEvents && st.lifeEvery < 30) { st.changeLifeEvery(st.lifeEvery + if (st.lifeEvery >= 10) 2 else 1) }
            }
        }
        Muted("The sounds keep playing with the screen off or Troubadour in the background.", 13)

        SetSection("Storage")
        var bytes by remember { mutableLongStateOf(-1L) }
        val stories by Library.stories.collectAsState()
        LaunchedEffect(stories) { bytes = withContext(Dispatchers.IO) { Library.totalBytes() } }
        T(
            if (bytes < 0) "Checking…" else "${formatSize(bytes)} of sounds in ${plural(stories.size, "story", "stories")} and the shared soundbox.",
            size = 15.sp,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("Export every story") { m.exportAll() }
            Btn("Erase everything", kind = BtnKind.DANGER) { m.wipeAll() }
        }
        Muted("Your stories live on this phone only. Export them now and then as .troubadour files: it is your backup, and the way to share a story with another troubadour.", 13)
        val packs by Library.packs.collectAsState()
        if (packs.isNotEmpty()) {
            Muted("Sound packs on this phone, offered in every row's picker:", 13)
            packs.groupBy { it.packId }.forEach { (id, ss) ->
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    T("${ss.first().packTitle}, ${plural(ss.size, "sound")}, ${formatSize(ss.sumOf { it.sound.size })}", size = 14.sp, maxLines = 1, modifier = Modifier.weight(1f))
                    Btn("Remove", kind = BtnKind.DANGER) { m.removePack(id) }
                }
            }
        }

        SetSection("La Troupe")
        Muted("Troubadour Ballade gives you control over time: it plays in your phone's browser. Troubadour Map gives you control over space: it runs on a computer, an iPhone or an iPad.", 13)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("Troubadour Ballade") { m.openLink("${TroubadourIO.SITE}troubadour-ballade/") }
            Btn("Troubadour Map") { m.openLink("${TroubadourIO.SITE}troubadour-map/") }
        }

        SetSection("About")
        val version = remember {
            runCatching { context.packageManager.getPackageInfo(context.packageName, 0).versionName }.getOrNull().orEmpty()
        }
        Muted("Troubadour for Android, version ${com.troubadour.app.data.Updater.current}.", 14)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("Check for updates", kind = BtnKind.PRIMARY) { m.checkForUpdate(manual = true) }
            Btn("Troubadour page") { m.openLink(TroubadourIO.SITE) }
            Btn("Engine test") { m.goEngineTest() }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Btn("The Recueil") { m.openLink("${TroubadourIO.SITE}troupe/recueil.html") }
            Btn("Discord", kind = BtnKind.PRIMARY) { m.openLink(TroubadourIO.DISCORD) }
        }
        Muted("Join the troubadours on Discord: share your tales, ask for sounds, tell us what Troubadour should do next.", 13)
    }
}

/** The troubadour name: Forgotten Troubadour, or the name registered with a GitHub account. Same wording as the web and iPhone editions. */
@Composable
private fun TroubadourNameBlock(m: AppModel) {
    val st = m.settings
    val clipboard = LocalClipboardManager.current
    LaunchedEffect(Unit) { m.checkGitHub() }
    val flow = m.ghFlow
    val registered = st.ghToken.isNotBlank() && st.ghName.isNotBlank()
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Title(st.troubadourName, 24)
        val (tag, on) = when {
            registered -> "REGISTERED" to true
            else -> "SIGNS YOUR STORIES" to false
        }
        Box(
            Modifier
                .clip(RoundedCornerShape(999.dp))
                .border(1.dp, if (on) C.accent.copy(alpha = 0.6f) else C.line, RoundedCornerShape(999.dp))
                .padding(horizontal = 9.dp, vertical = 2.dp),
        ) { T(tag, color = if (on) C.accent else C.muted, size = 11.sp, weight = FontWeight.SemiBold, maxLines = 1) }
    }
    when {
        m.ghOpen == false -> {
            Muted("Every story exported here is signed Forgotten Troubadour.", 14)
            Muted("Connecting a GitHub account to register your own troubadour name opens soon.", 13)
        }
        registered -> {
            Muted("Your troubadour name, registered to the GitHub account @${st.ghLogin}. It signs every story you export from this phone, and only you can sign tales with it in the Recueil.", 14)
            Btn("Disconnect GitHub") { m.disconnectGitHub() }
            Muted("Disconnecting signs your next stories Forgotten Troubadour on this phone. Your name stays yours: connect again to sign with it.", 13)
        }
        st.ghToken.isNotBlank() -> {
            var draft by remember { mutableStateOf("") }
            Muted("Connected to GitHub as @${st.ghLogin}. Choose your troubadour name: until you register it, your stories stay signed Forgotten Troubadour.", 14)
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Field(draft, { draft = it }, Modifier.weight(1f), placeholder = "Your troubadour name", max = 40, onDone = { m.registerBard(draft) })
                Btn(if (m.ghBusy) "Registering" else "Register", kind = BtnKind.PRIMARY, enabled = !m.ghBusy) { m.registerBard(draft) }
            }
            m.ghError?.let { T(it, color = C.evt, size = 14.sp) }
            Muted("A troubadour name is registered once and for all: you cannot change it later, and no other troubadour can ever take it. 2 to 40 characters: letters, digits, spaces, apostrophes and hyphens.", 13)
            Btn("Disconnect GitHub") { m.disconnectGitHub() }
        }
        flow != null -> {
            Muted("On GitHub, sign in if asked, then enter this code:", 14)
            Box(
                Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(C.card)
                    .border(1.dp, C.line, RoundedCornerShape(12.dp))
                    .padding(horizontal = 16.dp, vertical = 8.dp),
            ) { T(flow.code, size = 28.sp, weight = FontWeight.SemiBold, style = TextStyle(fontFamily = MonoFont, fontSize = 28.sp, letterSpacing = 4.sp)) }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Btn("Open GitHub", kind = BtnKind.PRIMARY) {
                    clipboard.setText(AnnotatedString(flow.code))
                    m.openGitHubCode()
                }
                Btn("Copy the code") {
                    clipboard.setText(AnnotatedString(flow.code))
                    m.toast("Code copied.")
                }
                Btn("Cancel") { m.cancelGitHub() }
            }
            T(flow.error ?: "Waiting for GitHub. Come back to Troubadour once the code is entered.", color = if (flow.error != null) C.evt else C.muted, size = 14.sp)
        }
        else -> {
            Muted("Every story you export is signed Forgotten Troubadour. To sign with your own troubadour name, connect a GitHub account: it proves the name is yours, so no one else can sign a tale with it in the Recueil.", 14)
            Btn(if (m.ghBusy) "Connecting" else "Connect with GitHub", kind = BtnKind.PRIMARY, enabled = !m.ghBusy) { m.connectGitHub() }
            m.ghError?.let { T(it, color = C.evt, size = 14.sp) }
            Muted("Optional and free. Troubadour only reads your public GitHub username: no email, no access to your repositories. You can disconnect at any time.", 13)
        }
    }
}

/** The glowing gold medal of the limited edition themes. */
@Composable
private fun Medal(modifier: Modifier = Modifier) {
    val glow = androidx.compose.animation.core.rememberInfiniteTransition(label = "medal")
    val a by glow.animateFloat(
        0.45f, 0.95f,
        androidx.compose.animation.core.infiniteRepeatable(androidx.compose.animation.core.tween(1200), androidx.compose.animation.core.RepeatMode.Reverse),
        label = "glow",
    )
    Box(modifier.size(22.dp), contentAlignment = Alignment.Center) {
        Box(Modifier.size(22.dp).clip(androidx.compose.foundation.shape.CircleShape).background(Color(0xFFF6C945).copy(alpha = a * 0.5f)))
        Box(
            Modifier
                .size(17.dp)
                .clip(androidx.compose.foundation.shape.CircleShape)
                .background(Brush.radialGradient(listOf(Color(0xFFFFF4C2), Color(0xFFF6C945), Color(0xFFB8860B))))
                .border(1.dp, Color(0xFF8A6410), androidx.compose.foundation.shape.CircleShape),
            contentAlignment = Alignment.Center,
        ) { T("★", color = Color(0xFF7A5408), size = 10.sp, weight = FontWeight.Bold, maxLines = 1) }
    }
}

@Composable
private fun SetSection(title: String) {
    Box(Modifier.fillMaxWidth().padding(top = 8.dp).height(1.dp).background(C.line))
    T(title.uppercase(), color = C.muted, size = 13.sp, weight = FontWeight.SemiBold, maxLines = 1)
}

@Composable
private fun SetRow(title: String, sub: String?, control: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Column(Modifier.weight(1f)) {
            T(title, size = 16.sp, weight = FontWeight.Medium, maxLines = 1)
            if (sub != null) T(sub, color = C.muted, size = 13.sp)
        }
        control()
    }
}

// ---------------------------------------------------------------------- questions, work in progress

@Composable
private fun AskDialog(m: AppModel, a: Ask) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.5f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { m.answer(a, null) },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier
                .widthIn(max = 460.dp)
                .fillMaxWidth(0.9f)
                .clip(RoundedCornerShape(18.dp))
                .background(C.bar)
                .border(1.dp, C.line, RoundedCornerShape(18.dp))
                .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { }
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Title(a.title, 24, maxLines = 3)
            if (!a.text.isNullOrBlank()) T(a.text, color = C.muted, size = 15.sp)
            if (a.input != null) {
                Field(
                    a.field, { a.field = it }, Modifier.fillMaxWidth(), placeholder = a.input.placeholder, max = a.input.max,
                    onDone = { m.answer(a, a.buttons.last().value) },
                )
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.End)) {
                a.buttons.forEach { b -> Btn(b.label, kind = b.kind) { m.answer(a, b.value) } }
            }
        }
    }
}

@Composable
private fun BusyVeil(b: Busy) {
    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black.copy(alpha = 0.55f))
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { },
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier
                .width(380.dp)
                .clip(RoundedCornerShape(18.dp))
                .background(C.bar)
                .border(1.dp, C.line, RoundedCornerShape(18.dp))
                .padding(22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Eq(height = 26.dp)
            Title(b.title, 24, maxLines = 2, align = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            if (b.step.isNotBlank()) T(b.step, color = C.muted, size = 14.sp, maxLines = 2, align = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            b.fraction?.let { f ->
                Box(Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)).background(C.line)) {
                    Box(Modifier.fillMaxWidth(f.coerceIn(0f, 1f)).height(6.dp).background(C.accent))
                }
            }
        }
    }
}

// ---------------------------------------------------------------------- opening

/** Opening: gold climbs the letters of Troubadour and a glint sweeps them, then the word settles in the theme's ink. */
/** The two letterings, each shown in its own titles: Taverne (Grenze Troubadour) and Runes (Tektur). */
@Composable
private fun LetteringPick(current: String, onPick: (String) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
        listOf("taverne" to "Taverne: medieval titles, easy to read", "runes" to "Runes: carved titles, a game of runes").forEach { (id, note) ->
            val on = current == id
            val shape = RoundedCornerShape(12.dp)
            Column(
                Modifier
                    .weight(1f)
                    .clip(shape)
                    .background(C.card)
                    .border(if (on) 2.dp else 1.dp, if (on) C.accent else C.line, shape)
                    .clickable(role = Role.RadioButton) { onPick(id) }
                    .padding(horizontal = 14.dp, vertical = 10.dp),
            ) {
                T("Troubadour", size = 24.sp, weight = FontWeight.Bold, style = TextStyle(fontFamily = if (id == "runes") RunesFont else TaverneFont, fontWeight = FontWeight.Bold, fontSize = 24.sp), maxLines = 1)
                T(note, color = C.muted, size = 13.sp)
            }
        }
    }
}

@Composable
fun Splash(onDone: () -> Unit) {
    val t = remember { Animatable(0f) }
    val out = remember { Animatable(1f) }
    LaunchedEffect(Unit) {
        t.animateTo(1f, tween(2200, easing = LinearEasing))
        out.animateTo(0f, tween(420))
        onDone()
    }
    val gold = listOf(Color(0xFF8C6106), Color(0xFFFBBA2A), Color(0xFFFFF1C8), Color(0xFFF9AD0A), Color(0xFF8C6106))
    val ink = C.text
    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .alpha(out.value)
            .background(C.bg)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { onDone() },
        contentAlignment = Alignment.Center,
    ) {
        // Small and quiet, as the web apps' openings: the word at 45 % of the short side of the screen, between 150
        // and 240 dp wide, whatever the orientation.
        val wordWidth = (minOf(maxWidth, maxHeight) * 0.45f).coerceIn(150.dp, 240.dp)
        val p = t.value
        val settle = ((p - 0.6f) / 0.4f).coerceIn(0f, 1f)
        val sweep = p * 2.2f - 0.6f
        val outline = TroubadourWord.of(Lettering.id)
        val word = remember(outline) { PathParser().parsePathString(outline.path).toPath() }
        // Brush in the coordinates of the outlines (font units).
        val brush = Brush.linearGradient(
            colors = gold.map { lerp(it, ink, settle) },
            start = Offset(outline.width * (sweep - 0.5f), 0f),
            end = Offset(outline.width * (sweep + 0.5f), outline.height),
        )
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Canvas(
                Modifier
                    .width(wordWidth)
                    .aspectRatio(outline.width / outline.height)
                    .alpha((p * 4f).coerceAtMost(1f))
                    .semantics { contentDescription = "Troubadour" }
            ) {
                val k = size.width / outline.width
                withTransform({ scale(k, k, pivot = Offset.Zero) }) { drawPath(word, brush) }
            }
            Spacer(Modifier.height(10.dp))
            Eq(Modifier.alpha(settle), height = 14.dp)
        }
    }
}
