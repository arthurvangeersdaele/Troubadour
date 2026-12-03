/* Troubadour's Music panel, at the table of the web player and of Troubadour for iPhone, drawn after Map's (its
 * Music side panel: the music heard now on top, a search, then every music, a tap to play or pause).
 *
 *   const music = TroubadourMusic.panel(host)
 *
 * It lists the musics of the story on the table, then those of the music library: musics kept apart from any
 * story, ready on every table (as the shared soundbox is for effects). One music plays at a time: a tap on another
 * crossfades, as on a card. The panel opens beside the table, or over all of it (full screen, a setting kept).
 *
 * host = {
 *   root, button: the aside and its top-bar chip;
 *   entries(): [{ v: voice, group: 'This story' | 'Music library', where: chapter title or '' }];
 *   take(v): adds the music to the Music row of the chapter on screen (it does not start it);
 *   card(v): a card of the voice for the top of the panel (host.paint(v) keeps it alive);
 *   settings, save(): the app's settings (musicFull is kept there);
 *   onOpen(): closes what shares the side (the soundbox);
 *   empty: the line shown when there is no music at all.
 * } */
(function (global) {
  'use strict';
  const UI = global.TroubadourUI;
  const el = (t, c, x) => UI.el(t, c, x);
  const svg = (body, size = 18) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICON = {
    music: svg('<path d="M9 18V5.5l11-2.5v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>', 18),
    expand: svg('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', 18),
    collapse: svg('<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>', 18),
    close: UI.ICON.close,
    play: UI.ICON.play,
    pause: UI.ICON.pause,
  };
  const fold = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const clock = (s) => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

  function panel(host) {
    const root = host.root;
    root.classList.add('mus-panel');
    root.innerHTML = '';
    const head = el('div', 'sb-head');
    const h2 = el('h2', '', 'Music');
    const grow = el('span', 'grow');
    const full = el('button', 'ico small'); full.type = 'button';
    const close = el('button', 'ico small'); close.type = 'button'; close.innerHTML = ICON.close;
    close.title = 'Close'; close.setAttribute('aria-label', 'Close the music');
    head.append(h2, grow);
    if (host.add) {
      const add = el('button', 'ico small mus-add'); add.type = 'button';
      add.innerHTML = svg('<path d="M4 6a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z"/>', 18);
      add.title = 'Import musics into your library'; add.setAttribute('aria-label', add.title);
      add.addEventListener('click', () => host.add());
      head.append(add);
    }
    head.append(full, close);
    const now = el('div', 'mus-now');
    const qbox = el('div', 'mus-q');
    const q = el('input', 'snd-search');
    q.type = 'search'; q.placeholder = 'Search a music'; q.setAttribute('aria-label', 'Search a music');
    q.setAttribute('autocomplete', 'off'); q.setAttribute('enterkeyhint', 'search');
    qbox.append(q);
    const list = el('div', 'mus-list');
    root.append(head, now, qbox, list);
    host.button.innerHTML = `<span class="ic">${ICON.music}</span><span class="sb-label">Music</span>`;

    let rows = []; // { v, r, pb, sub, where }
    let shown;      // the voice on top
    const current = () => {
      const all = host.entries().map((e) => e.v);
      return all.find((v) => v.state === 'playing' || v.state === 'ending') || all.find((v) => v.state === 'paused') || null;
    };

    function paintFull() {
      const on = !!host.settings.musicFull;
      root.classList.toggle('full', on);
      full.innerHTML = on ? ICON.collapse : ICON.expand;
      full.title = on ? 'Back to the side panel' : 'Full screen';
      full.setAttribute('aria-label', full.title);
      full.setAttribute('aria-pressed', String(on));
    }
    full.addEventListener('click', () => { host.settings.musicFull = !host.settings.musicFull; host.save(); paintFull(); });
    close.addEventListener('click', () => setOpen(false));
    host.button.addEventListener('click', () => setOpen(root.hidden));
    q.addEventListener('input', render);

    function render() {
      list.textContent = '';
      rows = [];
      const words = fold(q.value).split(/\s+/).filter(Boolean);
      const entries = host.entries();
      if (!entries.length) { list.append(el('p', 'sb-empty', host.empty)); shown = undefined; paint(); return; }
      let group = null, any = false;
      entries.forEach((e) => {
        if (words.length && !words.every((k) => fold(`${e.v.sound.name} ${e.where}`).includes(k))) return;
        any = true;
        if (e.group !== group) { group = e.group; list.append(el('h4', 'pad-g', group)); }
        const r = el('div', 'snd z-music mus-row');
        r.setAttribute('role', 'button');
        r.tabIndex = 0;
        const pb = el('span', 'snd-play'); pb.innerHTML = ICON.music;
        const t = el('span', 'snd-t');
        const sub = el('small', '', e.where);
        t.append(el('b', '', e.v.sound.name), sub);
        r.append(pb, t);
        if (host.remove && e.group === 'Music library') {
          const x = el('button', 'mus-i'); x.type = 'button'; x.innerHTML = svg('<path d="M18 6L6 18M6 6l12 12"/>', 14);
          x.title = 'Take it out of your library'; x.setAttribute('aria-label', `Take ${e.v.sound.name} out of your library`);
          x.addEventListener('click', (ev) => { ev.stopPropagation(); host.remove(e.v); });
          r.append(x);
        }
        // + adds it to the Music row of this chapter, first, without starting it: it then plays from its card.
        const plus = el('button', 'mus-i mus-plus'); plus.type = 'button';
        plus.innerHTML = svg('<path d="M12 5v14M5 12h14"/>', 16);
        plus.title = 'Add to this chapter'; plus.setAttribute('aria-label', `Add ${e.v.sound.name} to this chapter`);
        r.append(plus);
        const go = () => { host.take(e.v); render(); };
        plus.addEventListener('click', (ev) => { ev.stopPropagation(); go(); });
        r.addEventListener('click', go);
        r.addEventListener('keydown', (ev) => { if (ev.target === r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); go(); } });
        rows.push({ v: e.v, r, pb, sub, where: e.where });
        list.append(r);
      });
      if (!any) list.append(el('p', 'sb-empty', 'No music with this name.'));
      shown = undefined;
      paint();
    }

    /** Called about 15 times a second by the table while the panel is open. */
    function paint() {
      if (root.hidden) return;
      const c = current();
      if (c !== shown) {
        shown = c;
        now.textContent = '';
        if (c) now.append(host.card(c));
        else now.append(el('p', 'mus-none', 'No music playing. + adds a music below to this chapter.'));
      }
      if (c) host.paint(c);
      rows.forEach((x) => {
        const v = x.v, st = v.state;
        const on = st === 'playing' || st === 'paused' || st === 'ending';
        x.r.classList.toggle('in', on);
        x.r.classList.toggle('busy', st === 'loading');
        x.pb.classList.toggle('wait', st === 'loading' && !!v.wanted);
        const d = v.el && isFinite(v.el.duration) ? v.el.duration : null;
        const txt = st === 'playing' ? 'Playing' : st === 'paused' ? 'Paused' : st === 'ending' ? 'Fading out' : st === 'error' ? 'Unavailable'
          : [x.where, d ? clock(d) : ''].filter(Boolean).join(', ');
        if (x.sub.textContent !== txt) x.sub.textContent = txt;
      });
    }

    function setOpen(open) {
      if (open && host.onOpen) host.onOpen();
      root.hidden = !open;
      host.button.setAttribute('aria-pressed', String(open));
      host.settings.musicOpen = open; host.save();
      if (open) { paintFull(); render(); }
      else { now.textContent = ''; shown = undefined; }
      if (host.onToggle) host.onToggle(open);
    }

    paintFull();
    return { setOpen, render, paint, isOpen: () => !root.hidden, current, reset: () => { q.value = ''; list.textContent = ''; now.textContent = ''; rows = []; shown = undefined; } };
  }

  /* The music library of a browser without its own storage of stories (the web player): one IndexedDB of its own,
   * { id, name, blob, size, duration? }. Troubadour for iPhone keeps its library with its stories (kv 'music'). */
  const store = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((ok, ko) => {
      if (!global.indexedDB) { ko(new Error('IndexedDB is not available')); return; }
      const r = indexedDB.open('troubadour-music', 1);
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('musics')) r.result.createObjectStore('musics', { keyPath: 'id' }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => { dbp = null; ko(r.error); };
    }));
    const tx = async (mode, fn) => { const db = await open(); return new Promise((ok, ko) => { const t = db.transaction('musics', mode); const out = fn(t.objectStore('musics')); t.oncomplete = () => ok(out && out.result !== undefined ? out.result : out); t.onerror = () => ko(t.error); t.onabort = () => ko(t.error || new Error('aborted')); }); };
    const id = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    return {
      list: async () => { const all = await tx('readonly', (st) => st.getAll()); return (all || []).sort((a, b) => a.at - b.at); },
      /** Audio files join the library; a sound pack gives its musics. Resolves with how many joined. */
      async add(files) {
        const T = global.Troubadour;
        const add = [];
        for (const f of files) {
          if (T && T.isAudio && T.isAudio(f)) add.push({ name: f.name.replace(/\.[a-z0-9]+$/i, ''), blob: f });
          else if (T && T.isPack && await T.isPack(f)) (await T.readPack(f)).sounds.filter((x) => x.kind === 'music').forEach((x) => add.push({ name: x.name, blob: x.blob, sound: x.sound }));
        }
        const at = Date.now();
        await tx('readwrite', (st) => add.forEach((x, i) => st.put({ id: id(), name: x.name, blob: x.blob, size: x.blob.size, sound: x.sound || null, at: at + i })));
        return add.length;
      },
      remove: (k) => tx('readwrite', (st) => st.delete(k)),
    };
  })();

  global.TroubadourMusic = { panel, store, ICON };
})(window);
