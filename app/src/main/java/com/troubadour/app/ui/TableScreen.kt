package com.troubadour.app.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.basicMarquee
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.troubadour.app.audio.Card
import com.troubadour.app.audio.NativeEngine
import com.troubadour.app.audio.Pad
import com.troubadour.app.audio.TableSession
import com.troubadour.app.troubadour.LoopMode
import com.troubadour.app.data.Zone
import com.troubadour.app.data.formatTime
import com.troubadour.app.settings.VolumeMode
import androidx.compose.material3.Text
import androidx.compose.ui.text.style.TextOverflow
import kotlinx.coroutines.delay

@Composable
fun TableScreen(m: AppModel) {
    val s = m.table ?: return
    val live = s.live
    val ch = s.story.chapters.getOrNull(s.chapterIndex)
    Box(Modifier.fillMaxSize().background(C.bg)) {
        Column(Modifier.fillMaxSize()) {
            Bar {
                IconBtn(BIcons.back, "Back") { m.askLeaveTable() }
                Column(Modifier.weight(1f)) {
                    Title(s.story.title, 20)
                    T("Chapter ${s.chapterIndex + 1}: ${ch?.title.orEmpty()}", color = C.muted, size = 13.sp, maxLines = 1)
                }
                MasterChip(m, s)
                // The Music panel (after Map's): the story's musics and the music library.
                val mOpen = m.settings.musicOpen
                // Music and Soundbox in full screen (a setting): the two chips join as two tabs.
                val tabs = m.settings.musicFull
                val musShape = if (tabs) RoundedCornerShape(topStart = 10.dp, bottomStart = 10.dp) else RoundedCornerShape(10.dp)
                val sbShape = if (tabs) RoundedCornerShape(topEnd = 10.dp, bottomEnd = 10.dp) else RoundedCornerShape(10.dp)
                Row(
                    Modifier
                        .height(40.dp)
                        .clip(musShape)
                        .background(if (mOpen) C.music else C.card)
                        .border(1.dp, C.music, musShape)
                        .clickable(role = Role.Button) { m.settings.changeMusicOpen(!mOpen) }
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(BIcons.music, null, tint = if (mOpen) C.onZ else C.music, modifier = Modifier.size(17.dp))
                    if (!narrow()) T("Music", color = if (mOpen) C.onZ else C.music, weight = FontWeight.SemiBold, maxLines = 1)
                }
                val open = m.settings.soundboxOpen
                Row(
                    Modifier
                        .then(if (tabs) Modifier.offset(x = (-9).dp) else Modifier)
                        .height(40.dp)
                        .clip(sbShape)
                        .background(if (open) C.accent else C.card)
                        .border(1.dp, C.accent, sbShape)
                        .clickable(role = Role.Button) { m.settings.changeSoundboxOpen(!open) }
                        .padding(horizontal = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Icon(BIcons.starFill, null, tint = if (open) C.onZ else C.accent, modifier = Modifier.size(16.dp))
                    if (!narrow()) T("Soundbox", color = if (open) C.onZ else C.accent, weight = FontWeight.SemiBold, maxLines = 1)
                }
                IconBtn(BIcons.gear, "Settings") { m.settingsOpen = true }
            }
            Row(Modifier.fillMaxSize()) {
                TableRail(s)
                Column(
                    Modifier.weight(1f).fillMaxHeight().padding(start = 8.dp, top = 6.dp, bottom = 6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    Zone.values().forEach { z ->
                        val cards = s.rowOf(s.chapterIndex, z)
                        Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            ZoneLabel(z.label, zoneColor(z))
                            if (cards.isEmpty()) {
                                Box(
                                    Modifier
                                        .weight(1f)
                                        .fillMaxHeight()
                                        .padding(end = 10.dp)
                                        .clip(RoundedCornerShape(12.dp))
                                        .border(1.dp, C.line, RoundedCornerShape(12.dp))
                                        .padding(14.dp),
                                    contentAlignment = Alignment.CenterStart,
                                ) { T(z.empty, color = C.muted, size = 14.sp) }
                            } else {
                                LazyRow(
                                    Modifier.fillMaxHeight(),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    contentPadding = PaddingValues(end = 10.dp),
                                ) {
                                    items(cards, key = { it.sound.uid }) { c -> PlayCard(m, s, c, zoneColor(z)) }
                                }
                            }
                        }
                    }
                }
            }
        }
        if (m.settings.soundboxOpen) {
            if (!m.settings.musicFull) Box(
                Modifier
                    .fillMaxSize()
                    .padding(top = 56.dp)
                    .background(Color.Black.copy(alpha = 0.35f))
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                        m.settings.changeSoundboxOpen(false)
                    }
            )
            Box(Modifier.fillMaxSize().padding(top = 56.dp), contentAlignment = Alignment.CenterEnd) {
                SoundboxDrawer(m, s)
            }
        }
        if (m.settings.musicOpen) {
            if (!m.settings.musicFull) Box(
                Modifier
                    .fillMaxSize()
                    .padding(top = 56.dp)
                    .background(Color.Black.copy(alpha = 0.35f))
                    .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) {
                        m.settings.changeMusicOpen(false)
                    }
            )
            Box(Modifier.fillMaxSize().padding(top = 56.dp), contentAlignment = Alignment.CenterEnd) {
                MusicDrawer(m, s)
            }
        }
        // The story's intro or outro, offered: the music card of Map's arrival.
        s.offer?.let { o -> Box(Modifier.fillMaxSize().padding(top = 12.dp), contentAlignment = Alignment.TopCenter) { OneShotCard(s, o) } }
    }
}

/** A round play button whose gold ring fills in 5 s (then the music plays), the music beside it, Skip or Leave now under them. */
@Composable
private fun OneShotCard(s: TableSession, o: TableSession.OneShotOffer) {
    var now by remember(o) { mutableStateOf(android.os.SystemClock.uptimeMillis()) }
    LaunchedEffect(o) { while (true) { now = android.os.SystemClock.uptimeMillis(); delay(40) } }
    val left = if (o.auto) (o.until - now).coerceAtLeast(0L) else o.waitMs
    val frac = if (o.auto) 1f - left / o.waitMs.toFloat() else 0f
    val shape = RoundedCornerShape(16.dp)
    Column(
        Modifier
            .width(330.dp)
            .clip(shape)
            .background(C.card)
            .border(1.dp, C.line, shape)
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(
                Modifier.size(64.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = "Play ${o.card.sound.name} now") { s.takeOffer() },
                contentAlignment = Alignment.Center,
            ) {
                val gold = C.music
                if (o.auto) androidx.compose.foundation.Canvas(Modifier.fillMaxSize()) {
                    val w = 5.dp.toPx()
                    val inset = w / 2 + 2.dp.toPx()
                    val sz = androidx.compose.ui.geometry.Size(size.width - 2 * inset, size.height - 2 * inset)
                    val tl = androidx.compose.ui.geometry.Offset(inset, inset)
                    drawArc(gold.copy(alpha = 0.22f), 0f, 360f, false, tl, sz, style = androidx.compose.ui.graphics.drawscope.Stroke(w))
                    drawArc(gold, -90f, 360f * frac.coerceIn(0f, 1f), false, tl, sz, style = androidx.compose.ui.graphics.drawscope.Stroke(w, cap = androidx.compose.ui.graphics.StrokeCap.Round))
                }
                Box(Modifier.size(if (o.auto) 46.dp else 56.dp).clip(CircleShape).background(C.music), contentAlignment = Alignment.Center) {
                    Icon(BIcons.play, null, tint = C.onZ, modifier = Modifier.size(20.dp))
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                T(if (o.kind == "intro") "INTRO" else "OUTRO", color = C.music, size = 12.sp, weight = FontWeight.SemiBold, maxLines = 1)
                Title(o.card.sound.name, 21)
                val secs = ((left + 999) / 1000).toInt()
                T(
                    if (!o.auto) (if (o.kind == "intro") "Play the intro?" else "Play the outro? The table closes when it ends")
                    else if (o.kind == "intro") "Plays in $secs s" else "Plays in $secs s, then the table closes",
                    color = C.muted, size = 13.sp, maxLines = 2,
                )
            }
        }
        Btn(if (o.kind == "intro") "Skip" else "Leave now", Modifier.fillMaxWidth(), height = 44.dp) { s.skipOffer() }
    }
}

@Composable
private fun MasterChip(m: AppModel, s: TableSession) {
    Row(
        Modifier
            .height(40.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(C.card)
            .border(1.dp, C.line, RoundedCornerShape(10.dp))
            .padding(horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        val resume = s.holding
        IconBtn(
            if (resume) BIcons.play else BIcons.pause, if (resume) "Resume all" else "Pause all",
            size = 32.dp, iconSize = 15.dp, background = Color.Transparent, border = Color.Transparent,
        ) { s.pauseAll() }
        IconBtn(BIcons.stop, "Fade out everything", size = 32.dp, iconSize = 13.dp, background = Color.Transparent, border = Color.Transparent) {
            s.stopAll()
        }
        if (!narrow()) T("Master", color = C.muted, size = 13.sp, modifier = Modifier.padding(start = 4.dp), maxLines = 1)
        TroubadourSlider(
            m.settings.master, { v -> m.settings.changeMaster(v); s.applyMaster() }, C.text,
            Modifier.width(if (narrow()) 72.dp else 112.dp), label = "Master volume",
        )
        T("${(m.settings.master * 100).toInt()}", weight = FontWeight.SemiBold, size = 14.sp, modifier = Modifier.width(28.dp), maxLines = 1)
    }
}

@Composable
private fun TableRail(s: TableSession) {
    LazyColumn(
        Modifier.width(if (narrow()) 112.dp else 160.dp).fillMaxHeight().background(C.bar),
        contentPadding = PaddingValues(8.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        item { T("CHAPTERS", color = C.muted, size = 12.sp, weight = FontWeight.SemiBold, modifier = Modifier.padding(6.dp), maxLines = 1) }
        itemsIndexed(s.story.chapters, key = { _, c -> c.uid }) { i, c ->
            val on = i == s.chapterIndex
            val playing = s.chapterPlaying(i)
            Row(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(10.dp))
                    .background(if (on) C.card else Color.Transparent)
                    .border(1.dp, if (on) C.line else Color.Transparent, RoundedCornerShape(10.dp))
                    .clickable(role = Role.Tab) { s.setChapter(i) }
                    .padding(horizontal = 8.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Title("${i + 1}", 18, color = C.accent)
                T(c.title, color = if (on) C.text else C.muted, size = 14.sp, weight = FontWeight.SemiBold, maxLines = 2, modifier = Modifier.weight(1f))
                if (playing) Box(Modifier.padding(top = 6.dp).size(8.dp).clip(CircleShape).background(C.amb))
            }
        }
    }
}

/**
 * A sound card at the table: name, time left and loop on top, play, fade out and volume below.
 * The progress is the card's bottom edge, so the controls keep their room on short screens.
 * The volume control follows the row's setting: hidden (narrowest card), simple (two buttons) or full (slider).
 * A name longer than the card rolls inside it.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun PlayCard(m: AppModel, s: TableSession, c: Card, z: Color, panel: Boolean = false) {
    val mode = when (c.zone) {
        Zone.MUSIC -> m.settings.volMusic
        Zone.AMBIENCE -> m.settings.volAmbience
        else -> m.settings.volEvents
    }
    val live = s.live
    val st = s.stateOf(c, live)
    val waiting = c.waiting
    val on = st == NativeEngine.PLAYING || st == NativeEngine.ENDING || st == NativeEngine.PAUSING || waiting
    val paused = st == NativeEngine.PAUSED
    val p = if (waiting) 0f else s.progressOf(c, live)
    val shape = RoundedCornerShape(12.dp)
    val loop = c.sound.loop
    BoxWithConstraints(
        Modifier
            .then(if (panel) Modifier.fillMaxWidth().height(104.dp) else Modifier.width(when (mode) { VolumeMode.HIDDEN -> 148.dp; VolumeMode.SIMPLE -> 196.dp; VolumeMode.FULL -> 220.dp }).fillMaxHeight())
            .clip(shape)
            .background(C.card)
            .border(1.dp, if (on) z else C.line, shape)
    ) {
        // Control size follows the card height: 24 to 38 dp, never more than the room left.
        val btn = (maxHeight - 40.dp).coerceIn(24.dp, 38.dp)
        Column(
            Modifier
                .fillMaxSize()
                .padding(start = 10.dp, end = 6.dp, top = 6.dp, bottom = 9.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            var info = ""
            var warn = false
            Row(Modifier.height(24.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(
                    c.sound.name, color = C.text, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, fontFamily = UiFont,
                    maxLines = 1, overflow = TextOverflow.Clip,
                    modifier = Modifier.weight(1f).basicMarquee(iterations = Int.MAX_VALUE, initialDelayMillis = 1500, repeatDelayMillis = 1500),
                )
                when {
                    c.failed -> info = "unavailable"
                    waiting -> info = "next ${formatTime(((c.nextAt - android.os.SystemClock.uptimeMillis()) / 1000.0).coerceAtLeast(0.0))}"
                    on || paused -> if (loop == LoopMode.INFINITE) info = "∞ loop" else {
                        s.remainingOf(c, live)?.let { r -> info = formatTime(r); warn = r <= 10.0 }
                    }
                    st == NativeEngine.LOADING -> info = "loading…"
                }
                if (info.isNotEmpty() && mode != VolumeMode.HIDDEN) T(info, color = if (warn) C.evt else C.muted, size = 12.sp, weight = if (warn) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
                LoopChip(loop, height = 22.dp) { s.setLoop(c, loop.next(allowRandom = c.zone != Zone.MUSIC, allowAfter = c.zone == Zone.MUSIC)) }
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                val playing = st == NativeEngine.PLAYING || waiting
                IconBtn(
                    if (playing) BIcons.pause else BIcons.play, if (playing) "Pause ${c.sound.name}" else "Play ${c.sound.name}",
                    size = btn, iconSize = 14.dp,
                    background = if (on) z else C.line, border = if (on) z else C.line, tint = if (on) C.onZ else C.text,
                    enabled = !c.failed,
                ) { s.toggle(c) }
                IconBtn(
                    BIcons.stop, "Fade out ${c.sound.name}", size = btn, iconSize = 12.dp,
                    background = Color.Transparent, enabled = on || paused,
                ) { s.end(c) }
                when (mode) {
                    VolumeMode.FULL -> Box(Modifier.weight(1f).height(btn)) {
                        TroubadourSlider(c.sound.volume, { v -> s.setVolume(c, v) }, z, Modifier.fillMaxSize(), label = "${c.sound.name} volume")
                        // Living ambiances: a discreet dot under the track marks the volume heard right now.
                        if (c.heard >= 0f) androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize()) {
                            val x = 10.dp + (maxWidth - 20.dp) * c.heard
                            Box(Modifier.align(Alignment.BottomStart).padding(start = x - 2.dp, bottom = 2.dp).size(4.dp).background(C.text, androidx.compose.foundation.shape.CircleShape))
                        }
                    }
                    VolumeMode.SIMPLE -> {
                        val small = (btn - 6.dp).coerceAtLeast(24.dp)
                        IconBtn(BIcons.volDown, "Lower ${c.sound.name}", size = small, iconSize = 15.dp, background = Color.Transparent) { s.stepVolume(c, -1) }
                        val shown = if (c.shownVolume >= 0f) c.shownVolume else c.sound.volume
                        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                            T("${(shown * 100).toInt()}", color = if (c.shownVolume >= 0f) z else C.muted, size = 12.sp, weight = FontWeight.SemiBold, align = androidx.compose.ui.text.style.TextAlign.Center, modifier = Modifier.fillMaxWidth(), maxLines = 1)
                            // Living ambiances: a small dot under the number leans left or right with the volume heard.
                            if (c.heard >= 0f) Box(Modifier.align(Alignment.BottomCenter).offset(x = ((c.heard - c.sound.volume) * 90f).dp, y = 6.dp).size(4.dp).background(z, androidx.compose.foundation.shape.CircleShape))
                        }
                        IconBtn(BIcons.volUp, "Raise ${c.sound.name}", size = small, iconSize = 15.dp, background = Color.Transparent) { s.stepVolume(c, 1) }
                    }
                    VolumeMode.HIDDEN -> if (info.isNotEmpty()) T(
                        info, color = if (warn) C.evt else C.muted, size = 12.sp, weight = if (warn) FontWeight.SemiBold else FontWeight.Normal,
                        maxLines = 1, align = androidx.compose.ui.text.style.TextAlign.End, modifier = Modifier.weight(1f),
                    )
                }
            }
        }
        // Progress as the bottom edge: green to red near the end, electric blue for an infinite loop.
        val shown = on || paused
        val fraction = when {
            !shown -> 0f
            p < 0f -> 1f
            else -> p.coerceIn(0f, 1f)
        }
        val color = if (p < 0f) C.blue else hsl(130f * (1f - fraction), 0.72f, 0.5f)
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth().height(4.dp).background(C.line.copy(alpha = 0.6f)))
        Box(Modifier.align(Alignment.BottomStart).fillMaxWidth(fraction).height(4.dp).background(color))
    }
}

/** The Music panel, drawn after Map's: a search, then the musics the chapter on screen does not hold (the other
 *  chapters', the music library's). + adds one first in the chapter's Music row, without playing it. Full screen
 *  covers the table. */
@Composable
private fun MusicDrawer(m: AppModel, s: TableSession) {
    val full = m.settings.musicFull
    var query by remember { mutableStateOf("") }
    val entries = remember(s, s.chapterIndex, s.guests) { s.musicEntries() }
    val q = query.trim().lowercase()
    val shown = entries.filter { (c, where) -> q.isEmpty() || q.split(' ').filter { it.isNotBlank() }.all { k -> "${c.sound.name} $where".lowercase().contains(k) } }
    Column(
        Modifier
            .then(if (full) Modifier.fillMaxSize() else Modifier.width(340.dp).fillMaxHeight())
            .background(C.bar)
            .border(1.dp, C.line)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { },
    ) {
        Row(Modifier.padding(start = 16.dp, end = 10.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Title("Music", 22, color = C.music, modifier = Modifier.weight(1f))
            IconBtn(BIcons.close, "Close the music", size = 34.dp, iconSize = 15.dp) { m.settings.changeMusicOpen(false) }
        }
        val listBlock: @Composable (Modifier) -> Unit = { mod ->
            Column(mod) {
                Field(query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp), placeholder = "Search a music")
                LazyColumn(
                    Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(start = 12.dp, end = 12.dp, top = 4.dp, bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (entries.isEmpty()) item {
                        T("No other music: add some to the other chapters in the editor, or to your music library.", color = C.muted, size = 14.sp,
                            modifier = Modifier.border(1.dp, C.line, RoundedCornerShape(12.dp)).padding(12.dp))
                    } else if (shown.isEmpty()) item { T("No music with this name.", color = C.muted, size = 14.sp, modifier = Modifier.padding(8.dp)) }
                    var last: String? = null
                    shown.forEach { (c, where) ->
                        val group = if (c.chapterIndex == TableSession.LIB) "Quickly add one of your musics" else "Other chapters"
                        if (group != last) {
                            last = group
                            item(key = "g-$group") {
                                // The library's line is plain words; the other chapters keep a section label.
                                if (c.chapterIndex == TableSession.LIB) T(group, color = C.muted, size = 14.sp, modifier = Modifier.padding(top = 10.dp), maxLines = 1)
                                else T(group.uppercase(), color = C.muted, size = 11.sp, weight = FontWeight.SemiBold, modifier = Modifier.padding(top = 6.dp), maxLines = 1)
                            }
                        }
                        item(key = "m-${c.sound.uid}-${c.chapterIndex}") { MusicRow(m, s, c, where) }
                    }
                }
            }
        }
        listBlock(Modifier.weight(1f).fillMaxWidth())
    }
}

@Composable
private fun MusicRow(m: AppModel, s: TableSession, c: Card, where: String) {
    val st = s.stateOf(c, s.live)
    val on = st == NativeEngine.PLAYING || st == NativeEngine.ENDING || st == NativeEngine.PAUSING || st == NativeEngine.PAUSED
    val sub = when (st) {
        NativeEngine.PLAYING, NativeEngine.PAUSING -> "Playing"
        NativeEngine.PAUSED -> "Paused"
        NativeEngine.ENDING -> "Fading out"
        else -> if (c.failed) "Unavailable" else where
    }
    val shape = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (on) C.music.copy(alpha = 0.12f) else C.card)
            .border(1.dp, if (on) C.music else C.line, shape)
            // + (or the row) adds it to the Music row of this chapter, first, without starting it.
            .clickable(role = Role.Button) { s.addGuest(c); m.toast("${c.sound.name}: added to this chapter's music.") }
            .padding(start = 6.dp, end = 10.dp, top = 6.dp, bottom = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(
            Modifier.size(36.dp).clip(CircleShape).background(if (on) C.music else C.bar).border(1.dp, if (on) C.music else C.line, CircleShape),
            contentAlignment = Alignment.Center,
        ) { Icon(BIcons.music, null, tint = if (on) C.onZ else C.music, modifier = Modifier.size(16.dp)) }
        Column(Modifier.weight(1f)) {
            T(c.sound.name, weight = FontWeight.SemiBold, size = 15.sp, maxLines = 1)
            if (sub.isNotEmpty()) T(sub, color = if (on) C.music else C.muted, size = 12.sp, maxLines = 1, weight = if (on) FontWeight.SemiBold else FontWeight.Normal)
        }
        Box(
            Modifier.size(34.dp).clip(RoundedCornerShape(10.dp)).border(1.dp, C.music.copy(alpha = 0.6f), RoundedCornerShape(10.dp))
                .clickable(role = Role.Button) { s.addGuest(c); m.toast("${c.sound.name}: added to this chapter's music.") },
            contentAlignment = Alignment.Center,
        ) { Icon(BIcons.plus, "Add to this chapter", tint = C.music, modifier = Modifier.size(16.dp)) }
    }
}

@Composable
private fun SoundboxDrawer(m: AppModel, s: TableSession) {
    val pins = m.settings.pins
    val ordered = s.pads.filter { it.sound.uid in pins }.sortedBy { pins.indexOf(it.sound.uid) } +
        s.pads.filter { it.sound.uid !in pins }
    Column(
        Modifier
            .then(if (m.settings.musicFull) Modifier.fillMaxSize() else Modifier.width(320.dp).fillMaxHeight())
            .background(C.bar)
            .border(1.dp, C.line)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { },
    ) {
        Row(Modifier.padding(start = 16.dp, end = 10.dp, top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Title("Soundbox", 22, color = C.accent, modifier = Modifier.weight(1f))
            IconBtn(BIcons.close, "Close soundbox", size = 34.dp, iconSize = 15.dp) { m.settings.changeSoundboxOpen(false) }
        }
        Row(Modifier.padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
            T("Volume", color = C.muted, size = 13.sp, maxLines = 1)
            TroubadourSlider(
                m.settings.soundboxVolume, { v -> m.settings.changeSoundboxVolume(v); s.applySoundboxVolume() }, C.accent,
                Modifier.weight(1f), label = "Soundbox volume",
            )
        }
        if (s.pads.isEmpty()) {
            T(
                "No effects yet. Add some to this story in the editor, or to your shared soundbox.",
                color = C.muted, size = 14.sp,
                modifier = Modifier
                    .padding(16.dp)
                    .border(1.dp, C.line, RoundedCornerShape(12.dp))
                    .padding(14.dp),
            )
        } else {
            LazyVerticalGrid(
                columns = if (m.settings.musicFull) GridCells.Adaptive(170.dp) else GridCells.Fixed(2),
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                var last: String? = null
                ordered.forEach { p ->
                    val group = when {
                        p.sound.uid in pins -> "Pinned"
                        p.own -> "This story"
                        else -> "Shared"
                    }
                    if (group != last) {
                        last = group
                        item(key = "g-$group", span = { GridItemSpan(maxLineSpan) }) {
                            T(group.uppercase(), color = C.muted, size = 11.sp, weight = FontWeight.SemiBold, modifier = Modifier.padding(top = 4.dp), maxLines = 1)
                        }
                    }
                    item(key = "p-${p.index}") { PadButton(m, s, p, p.sound.uid in pins) }
                }
            }
        }
        T("Tap to fire. ☆ pins an effect to the top.", color = C.muted, size = 12.sp, modifier = Modifier.padding(start = 16.dp, bottom = 10.dp))
    }
}

@Composable
private fun PadButton(m: AppModel, s: TableSession, p: Pad, pinned: Boolean) {
    var flash by remember { mutableStateOf(false) }
    LaunchedEffect(p.fired) {
        if (p.fired > 0) {
            flash = true
            delay(260)
            flash = false
        }
    }
    val bg by animateColorAsState(if (flash) C.accent.copy(alpha = 0.35f) else C.card, tween(if (flash) 40 else 400), label = "pad")
    val shape = RoundedCornerShape(12.dp)
    Box(Modifier.fillMaxWidth()) {
        Box(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 68.dp)
                .clip(shape)
                .background(bg)
                .border(1.dp, if (flash || pinned) C.accent else C.line, shape)
                .clickable(enabled = p.state == 1, role = Role.Button) { s.fire(p) }
                .padding(start = 10.dp, end = 28.dp, top = 8.dp, bottom = 8.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            T(
                when (p.state) { 0 -> "${p.sound.name}…"; 2 -> "${p.sound.name} (unavailable)"; else -> p.sound.name },
                color = if (p.state == 1) C.text else C.muted, weight = FontWeight.SemiBold, size = 14.sp, maxLines = 3,
            )
        }
        IconBtn(
            if (pinned) BIcons.starFill else BIcons.star, "Pin ${p.sound.name}", size = 30.dp, iconSize = 15.dp,
            background = Color.Transparent, border = Color.Transparent, tint = if (pinned) C.accent else C.muted,
            modifier = Modifier.align(Alignment.TopEnd),
        ) { m.settings.togglePin(p.sound.uid) }
    }
}

/** An upright phone (Lock landscape off): narrower rails and a compact top bar. */
@Composable
internal fun narrow(): Boolean = androidx.compose.ui.platform.LocalConfiguration.current.screenWidthDp < 600
