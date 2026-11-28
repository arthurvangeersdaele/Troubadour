/* Troubadour Map: reads and writes .troubadour-map files, and the geometry of hearing.
 * Spec: TROUBADOUR_MAP_FORMAT.md at the repo root.
 *
 * A .troubadour-map file is a .troubadour file with one more entry: map.json, the world (its places,
 * their walls and elements). story.json and the audio stay exactly as in the .troubadour it was made from.
 *
 * Needs ../troupe/troubadour-format.js (window.Troubadour) for the ZIP reader and writer.
 */
(function (global) {
  'use strict';

  const B = global.Troubadour;
  const MAP_VERSION = 1;
  const ZONES = ['music', 'ambience', 'events'];
  const PLAYS = ['once', 'twice', 'loop', 'random', 'after'];
  const STAMPS = ['lake', 'mountains', 'hill', 'forest', 'tree', 'swamp', 'rocks', 'fire', 'tower', 'ruins', 'cave', 'stairs', 'door', 'bridge', 'tent', 'well', 'altar', 'grave'];
  const W = 2000, H = 1250;

  const now = () => new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const shortId = () => Math.random().toString(36).slice(2, 9);

  /** A sound's own longest random pause and loop blend, wherever Troubadour keeps them. */
  const own = (s, k) => (s[k] ?? (s.extra && s.extra[k]));
  /** Every sound of a story: { name, file, zone, chapter (index, or -1 for the soundbox), loop, volume, randomMax, blend } */
  function soundsOf(story) {
    const out = [];
    const one = (s, zone, chapter) => ({ name: s.name, file: s.file, zone, chapter, loop: s.loop, volume: s.volume, randomMax: own(s, 'randomMax'), blend: own(s, 'blend') });
    (story.chapters || []).forEach((c, i) => ZONES.forEach((z) => (c[z] || []).forEach((s) => out.push(one(s, z, i)))));
    (story.soundbox || []).forEach((s) => out.push(one(s, 'soundbox', -1)));
    return out;
  }

  /* ---------- Cleaning ---------- */

  function cleanCard(c) {
    const out = Object.assign({}, c);
    out.name = String(c.name || 'Sound').slice(0, 120);
    out.file = String(c.file || '');
    out.zone = ['music', 'ambience', 'events', 'soundbox'].includes(c.zone) ? c.zone : 'events';
    out.play = PLAYS.includes(c.play) ? c.play : 'loop';
    out.autoplay = true; // every card starts with its map (kept in the file for older readers)
    // Random cards, as in Troubadour: they play again after a pause of 0.5 s to their own longest pause
    // (randomMax, 1 to 30 s), or to the one of the settings. Older files gave a gapMax: it becomes that longest pause.
    const rm = Number(c.randomMax ?? c.gapMax);
    if (rm >= 1) out.randomMax = Math.round(Math.min(30, rm)); else delete out.randomMax;
    delete out.gapMin; delete out.gapMax;
    // Blend: a forever loop crosses over between two rounds over this many seconds (from the .troubadour sound).
    const bl = Number(c.blend);
    if (bl > 0) out.blend = r1(Math.min(30, bl)); else delete out.blend;
    out.volume = r2(num(c.volume, 0.75, 0, 1));
    return out;
  }

  const pt = (p, w, h) => [Math.round(num(p && p[0], 0, -w, 2 * w)), Math.round(num(p && p[1], 0, -h, 2 * h))];

  function cleanShape(s, w, h) {
    if (s && s.type === 'stamp') {
      const out = Object.assign({}, s);
      out.stamp = String(s.stamp || 'lake');
      out.x = Math.round(num(s.x, w / 2, -w, 2 * w));
      out.y = Math.round(num(s.y, h / 2, -h, 2 * h));
      out.size = Math.round(num(s.size, 160, 10, 4000));
      out.rotation = Math.round(num(s.rotation, 0, -360, 360));
      return out;
    }
    const pts = Array.isArray(s && s.points) ? s.points.map((p) => pt(p, w, h)) : [];
    if (!pts.length) return null;
    return Object.assign({}, s, { type: 'path', closed: !!(s && s.closed) && pts.length > 2, points: pts });
  }

  /* ---------- The reach of a drawing: four distances beyond its edge, joined by quarters of ellipses ---------- */
  const SIDES = ['front', 'back', 'left', 'right'];
  /** The four distances of an element's reach (its single radius for each, for a drawn shape or an older file). */
  function reachSides(el) {
    const r = el.radius || 0;
    if (el.reach && el.shape && el.shape.type === 'stamp') return { front: el.reach.front, back: el.reach.back, left: el.reach.left, right: el.reach.right };
    return { front: r, back: r, left: r, right: r };
  }
  /** Gives an element its four distances (a drawing only); its radius keeps the widest. */
  function setReach(el, sides) {
    if (!el.shape || el.shape.type !== 'stamp') { el.radius = Math.round(Math.max(...SIDES.map((k) => sides[k] || 0))); return; }
    el.reach = {};
    SIDES.forEach((k) => { el.reach[k] = Math.max(0, Math.min(4000, Math.round(sides[k] || 0))); });
    el.radius = Math.max(...SIDES.map((k) => el.reach[k]));
  }
  /** Grows or shrinks every distance of an element's reach. */
  function scaleReach(el, f) {
    if (el.reach && el.shape && el.shape.type === 'stamp') { const s = reachSides(el); SIDES.forEach((k) => { s[k] = s[k] * f; }); setReach(el, s); }
    else el.radius = Math.round((el.radius || 0) * f);
  }
  /** The reach of an element toward p (beyond its edge): along an axis, the distance of that side; between two,
   *  a quarter of ellipse joins them. A drawn shape has one radius all round. */
  function reachToward(el, p) {
    const sh = el.shape;
    if (!el.reach || sh.type !== 'stamp') return el.radius || 0;
    const a = (-(sh.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    const vx = p[0] - sh.x, vy = p[1] - sh.y;
    const lx = vx * co - vy * si, ly = vx * si + vy * co, len = Math.hypot(lx, ly);
    const R = el.reach;
    if (len < 1e-6) return Math.max(R.front, R.back, R.left, R.right);
    const dx = lx / len, dy = ly / len;
    const rx = Math.max(0.5, dx >= 0 ? R.right : R.left), ry = Math.max(0.5, dy >= 0 ? R.back : R.front);
    return 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
  }
  /** The outline of a drawing's reach, n points round it (in map units). */
  function reachOutline(el, n = 96) {
    const sh = el.shape, r0 = sh.size / 2, a = ((sh.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    const R = reachSides(el), out = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, dx = Math.cos(t), dy = Math.sin(t);
      const rx = Math.max(0.5, dx >= 0 ? R.right : R.left), ry = Math.max(0.5, dy >= 0 ? R.back : R.front);
      const rr = r0 + 1 / Math.sqrt((dx / rx) ** 2 + (dy / ry) ** 2);
      const lx = dx * rr, ly = dy * rr;
      out.push([sh.x + lx * co - ly * si, sh.y + lx * si + ly * co]);
    }
    return out;
  }
  /** Where the handle of a side stands (map units): on its axis, at the edge of the reach. */
  function reachHandleAt(el, side) {
    const sh = el.shape, R = reachSides(el), r0 = sh.size / 2;
    const dir = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] }[side];
    const d = r0 + R[side], a = ((sh.rotation || 0) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    const lx = dir[0] * d, ly = dir[1] * d;
    return [sh.x + lx * co - ly * si, sh.y + lx * si + ly * co];
  }
  /** The axis of a side on the map (a unit vector). */
  function sideAxis(el, side) {
    const dir = { front: [0, -1], back: [0, 1], left: [-1, 0], right: [1, 0] }[side];
    const a = (((el.shape.rotation || 0)) * Math.PI) / 180, co = Math.cos(a), si = Math.sin(a);
    return [dir[0] * co - dir[1] * si, dir[0] * si + dir[1] * co];
  }

  function cleanElement(e, w, h) {
    const shape = cleanShape(e && e.shape, w, h);
    if (!shape) return null;
    const out = Object.assign({}, e);
    out.id = String(e.id || shortId());
    out.title = String(e.title || '').slice(0, 80);
    out.shape = shape;
    out.radius = Math.round(num(e.radius, 200, 0, 4000));
    // A drawing's reach, side by side (front: up the map as it stands, then back, left, right), beyond its edge.
    if (e.reach && typeof e.reach === 'object' && shape.type === 'stamp') {
      out.reach = {};
      SIDES.forEach((k) => { out.reach[k] = Math.round(num(e.reach[k], out.radius, 0, 4000)); });
      out.radius = Math.max(...SIDES.map((k) => out.reach[k]));
    } else delete out.reach;
    out.cards = (e.cards || []).map(cleanCard);
    out.link = e.link ? String(e.link) : null;
    return out;
  }

  function cleanPlace(p, i) {
    const out = Object.assign({}, p);
    out.id = String(p.id || `place-${i + 1}`);
    out.title = String(p.title || `Map ${i + 1}`).slice(0, 80);
    out.width = Math.round(num(p.width, W, 400, 8000));
    out.height = Math.round(num(p.height, H, 400, 8000));
    if (['grid', 'grass', 'dirt', 'empty'].includes(p.ground)) out.ground = p.ground; else delete out.ground;
    out.player = pt(p.player || [out.width / 2, out.height / 2], out.width, out.height);
    // No music for a whole map: a music belongs to the world, and is laid on a place (or is its intro or outro).
    out.general = (p.general || []).map(cleanCard).filter((c) => c.zone !== 'music');
    out.walls = (p.walls || []).map((w) => Object.assign({}, w, { points: (w.points || []).map((q) => pt(q, out.width, out.height)) })).filter((w) => w.points.length >= 2);
    out.elements = (p.elements || []).map((e) => cleanElement(e, out.width, out.height)).filter(Boolean);
    // The in portals: where the party arrives by a way of another map ({ from: that map, el: its way, at }).
    out.ins = (Array.isArray(p.ins) ? p.ins : []).filter((i) => i && i.from && i.el).map((i) => ({ from: String(i.from), el: String(i.el), at: pt(i.at, out.width, out.height) }));
    // Groups of places: one name, and sound cards heard in the reach of every place of the group.
    const groups = (Array.isArray(p.groups) ? p.groups : []).filter((g) => g && g.id).map((g) => ({ id: String(g.id), title: String(g.title || 'Group').slice(0, 80), cards: (g.cards || []).map(cleanCard).filter((c) => c.zone !== 'soundbox') }));
    // A place may stand in several groups (e.groups); an older file kept one (e.group).
    out.elements.forEach((e) => {
      const ids = (Array.isArray(e.groups) ? e.groups : []).concat(e.group ? [e.group] : []).map(String);
      delete e.group;
      if (ids.length) e.groups = [...new Set(ids)]; else delete e.groups;
    });
    const used = new Set(out.elements.flatMap((e) => e.groups || []));
    out.groups = groups.filter((g) => used.has(g.id));
    const gids = new Set(out.groups.map((g) => g.id));
    out.elements.forEach((e) => { if (e.groups) { e.groups = e.groups.filter((id) => gids.has(id)); if (!e.groups.length) delete e.groups; } });
    return out;
  }

  /* ---------- Groups: a larger place made of several, its cards heard in the reach of each of them ---------- */
  const groupEls = new WeakMap();
  /** The element standing for a group (its cards, its members), for hearing and playing: the same object each time. */
  function groupElement(place, g) {
    let ge = groupEls.get(g);
    if (!ge) { ge = { id: `grp:${g.id}`, title: g.title, cards: g.cards, groupOf: g, radius: 0, shape: { type: 'group', members: [] } }; groupEls.set(g, ge); }
    ge.title = g.title; ge.cards = g.cards;
    ge.shape.members = membersOf(place, g.id);
    ge.radius = Math.max(0, ...ge.shape.members.map((m) => m.radius || 0));
    return ge;
  }
  /** Every card of a map: its own (the whole map), its places', its groups'. */
  function placeCards(p) {
    return (p.general || []).concat(...(p.elements || []).map((e) => e.cards || []), ...(p.groups || []).map((g) => g.cards || []));
  }
  /** The group of an element (or null). */
  const inGroup = (e, id) => !!(e && Array.isArray(e.groups) && e.groups.includes(id));
  const membersOf = (place, id) => place.elements.filter((e) => inGroup(e, id));
  /** The groups of an element (first: the one a click on it takes). */
  const groupsOf = (place, e) => (e && Array.isArray(e.groups) ? e.groups.map((id) => (place.groups || []).find((g) => g.id === id)).filter(Boolean) : []);
  const groupOf = (place, e) => groupsOf(place, e)[0] || null;
  function joinGroup(e, id) { e.groups = [...new Set((e.groups || []).concat(id))]; }
  function leaveGroup(e, id) { if (!e.groups) return; e.groups = e.groups.filter((x) => x !== id); if (!e.groups.length) delete e.groups; }

  /** Every way (an out portal: an element leading to another map) has its in portal on that map, where the party
   *  arrives. The ones missing are laid beside the way leading back, else in the middle; the ones whose way is gone
   *  go. Returns whether anything changed. */
  function syncPortals(world) {
    let changed = false;
    const byId = new Map(world.places.map((p) => [p.id, p]));
    const want = new Map(world.places.map((p) => [p.id, []]));
    world.places.forEach((p) => p.elements.forEach((e) => { if (e.link && byId.has(e.link) && e.link !== p.id) want.get(e.link).push({ from: p.id, el: e.id }); }));
    world.places.forEach((dest) => {
      const old = Array.isArray(dest.ins) ? dest.ins : [];
      const made = [];
      const list = want.get(dest.id).map((w) => {
        const had = old.find((i) => i.from === w.from && i.el === w.el);
        if (had) return had;
        changed = true;
        // Never on top of another in portal: a step aside, round and round.
        let at = arrivalBeside(dest, w.from);
        const unit = Math.max(dest.width, dest.height) * 0.07;
        const taken = () => old.concat(made).some((i) => Math.hypot(i.at[0] - at[0], i.at[1] - at[1]) < unit);
        const at0 = at.slice();
        for (let k = 1; k < 24 && taken(); k++) { const a = k * 1.05, r = unit * 1.3 * Math.ceil(k / 6); at = at0.slice(); at = [Math.round(Math.max(20, Math.min(dest.width - 20, at[0] + Math.cos(a) * r))), Math.round(Math.max(20, Math.min(dest.height - 20, at[1] + Math.sin(a) * r)))]; }
        const inn = { from: w.from, el: w.el, at };
        made.push(inn);
        return inn;
      });
      if (list.length !== old.length) changed = true;
      dest.ins = list;
    });
    return changed;
  }
  /** Beside the way leading back to `from`, on the side of the middle of the map, never on its sign; else the middle. */
  function arrivalBeside(dest, from) {
    const mid = [dest.width / 2, dest.height / 2];
    const back = dest.elements.find((e) => e.link === from);
    if (!back) return [Math.round(mid[0]), Math.round(mid[1])];
    const b = bounds(back.shape), c = centre(back.shape);
    let dx = mid[0] - c[0], dy = mid[1] - c[1];
    const d = Math.hypot(dx, dy) || 1;
    dx /= d; dy /= d;
    const half = Math.hypot(b[2] - b[0], b[3] - b[1]) / 2;
    const gap = half + Math.max(80, Math.min(dest.width, dest.height) * 0.08);
    return [Math.round(Math.max(20, Math.min(dest.width - 20, c[0] + dx * gap))), Math.round(Math.max(20, Math.min(dest.height - 20, c[1] + dy * gap)))];
  }
  /** The colours of the portals: when a map has several in portals, each pair (the way and its in) has its own. */
  const PORTAL_COLOURS = ['#9d7bff', '#4cc3e0', '#ff7aa8', '#8fd14f', '#ff9f43', '#6c8cff', '#e0e04c', '#c96bff'];
  function portalColour(world, destId, from, el) {
    const dest = world.places.find((p) => p.id === destId);
    if (!dest || !dest.ins || dest.ins.length < 2) return null;
    const i = dest.ins.findIndex((x) => x.from === from && x.el === el);
    return i < 0 ? null : PORTAL_COLOURS[i % PORTAL_COLOURS.length];
  }

  const FILL_KEYS = ['water', 'leaf', 'stone', 'ground', 'fire', 'ambience', 'events', 'soundbox', 'music', 'hole'];
  const colourOk = (c) => FILL_KEYS.includes(c) || /^#[0-9a-f]{6}$/i.test(String(c));
  const unit = (v) => Math.round(Math.max(0, Math.min(1, Number(v) || 0)) * 1000) / 1000;
  function cleanStamp(st) {
    if (!st || typeof st.id !== 'string' || !st.id) return null;
    return {
      id: st.id.slice(0, 40), name: String(st.name || 'Place').slice(0, 40), v: Number(st.v) || 0,
      // A line: its points (older places), or { w: its width, p: its points }.
      strokes: (st.strokes || []).map((sk) => (Array.isArray(sk) ? { w: 0.022, p: sk } : sk && Array.isArray(sk.p) ? sk : null)).filter(Boolean)
        .map((sk) => ({ w: Math.round(Math.max(0.004, Math.min(0.08, Number(sk.w) || 0.022)) * 1000) / 1000, p: sk.p.filter(Array.isArray).map((q) => [unit(q[0]), unit(q[1])]) })).filter((sk) => sk.p.length).slice(0, 600),
      fills: (st.fills || []).filter((f) => f && colourOk(f.c)).map((f) => ({ x: unit(f.x), y: unit(f.y), c: f.c })).slice(0, 200),
      // Colour laid with the brush, under the lines: { c, w, p }.
      paint: (st.paint || []).filter((sk) => sk && colourOk(sk.c) && Array.isArray(sk.p)).map((sk) => ({ c: sk.c, w: Math.round(Math.max(0.01, Math.min(0.2, Number(sk.w) || 0.06)) * 1000) / 1000, p: sk.p.filter(Array.isArray).map((q) => [unit(q[0]), unit(q[1])]) })).filter((sk) => sk.p.length).slice(0, 600),
    };
  }

  /** Brings a world in line with its story: ids unique, links to places that exist, cards on sounds the archive holds. */
  function normalize(world, files) {
    const out = Object.assign({}, world);
    out.wallLoss = r2(num(world.wallLoss, 0.7, 0, 1));
    out.soundbox = (world.soundbox || []).map(cleanCard).filter((c) => !files || files.has(c.file)).map((c) => Object.assign(c, { play: 'once' }));
    // Places drawn by the troubadour, laid like the drawings of the library (TROUBADOUR_MAP_FORMAT.md, "stamps").
    if (Array.isArray(world.stamps)) out.stamps = world.stamps.map(cleanStamp).filter(Boolean);
    // The world's musics, behind the Music button at the table (absent from older worlds: made from the story then).
    if (world.musicLoops === 1) out.musicLoops = 1;
    if (Array.isArray(world.music)) out.music = world.music.map(cleanCard).filter((c) => !files || files.has(c.file)).map((c) => Object.assign(c, { zone: 'music' }));
    // The intro and the outro: the file of a music of the world, played once as the world opens at the table, and
    // before going back to the worlds.
    ['intro', 'outro'].forEach((k) => { if (typeof world[k] === 'string' && world[k] && (!files || files.has(world[k]))) out[k] = world[k]; else delete out[k]; });
    const seen = new Set();
    out.places = (world.places || []).map(cleanPlace).map((p) => {
      while (seen.has(p.id)) p.id = `${p.id}-${shortId()}`;
      seen.add(p.id);
      return p;
    });
    if (!out.places.length) out.places = [newPlace('The first map')];
    const ids = new Set(out.places.map((p) => p.id));
    const keep = (c) => !files || files.has(c.file);
    out.places.forEach((p) => {
      p.general = p.general.filter(keep);
      const eids = new Set();
      p.elements.forEach((e) => {
        while (eids.has(e.id)) e.id = `${e.id}-${shortId()}`;
        eids.add(e.id);
        e.cards = e.cards.filter(keep);
        if (e.link && !ids.has(e.link)) e.link = null;
      });
      (p.groups || []).forEach((g) => { g.cards = g.cards.filter(keep); });
    });
    syncPortals(out);
    return out;
  }

  function newPlace(title, id) {
    return { id: id || `place-${shortId()}`, title: title || 'New map', width: W, height: H, player: [W / 2, Math.round(H * 0.72)], general: [], walls: [], elements: [] };
  }

  /** A card made from a sound of the story, ready to be heard on the map: music and ambiances loop,
   *  events and soundbox effects come back at random; all start with the place. */
  function card(sound, opts = {}) {
    // Musics play after one another (Troubadour's "play after": a playlist); ambiances loop; events come back at random.
    const play = sound.zone === 'events' || sound.zone === 'soundbox' ? 'random' : sound.zone === 'music' ? 'after' : 'loop';
    return cleanCard(Object.assign({ name: sound.name, file: sound.file, zone: sound.zone, play, autoplay: true, volume: typeof sound.volume === 'number' ? sound.volume : 0.75, randomMax: sound.randomMax, blend: sound.blend }, opts));
  }

  function worldOf(story, places, bard) {
    return normalize({
      format: 'troubadour-map', version: MAP_VERSION, id: B.uuid(), story: story.id || null, revision: 0,
      bard: bard || B.FORGOTTEN, created: now(), wallLoss: 0.7, places,
    });
  }

  /** A first world from a plain .troubadour: one empty place per chapter. Its sounds wait in the sound list,
   *  nothing is laid on the map yet. */
  function defaultWorld(story, bard) {
    const chs = (story.chapters || []).filter((c) => c.map !== true);
    const w = worldOf(story, chs.length ? chs.map((c, i) => newPlace(c.title || `Chapter ${i + 1}`, `place-${i + 1}`)) : [newPlace('The first map', 'place-1')], bard);
    // The story's soundbox becomes the world's: one-shot sounds at hand on every map.
    w.soundbox = (story.soundbox || []).map((x) => card(Object.assign({ zone: 'soundbox' }, x), { play: 'once' }));
    return w;
  }

  /** The chapter of story.json that holds the sounds added in Troubadour Map (made when first needed). */
  const OWN = 'Map sounds';
  function ownChapter(story) {
    let c = (story.chapters || []).find((x) => x.title === OWN && x.map === true);
    if (!c) { c = { title: OWN, map: true, music: [], ambience: [], events: [] }; story.chapters = (story.chapters || []).concat(c); }
    return c;
  }

  /** A blank world: a story with no sound yet, and one empty place. */
  function blankStory(title, bard) {
    const stamp = now();
    const story = { format: 'troubadour', version: 2, id: B.uuid(), revision: 0, bard: bard || B.FORGOTTEN, title: title || 'New world', description: '', created: stamp, generator: 'Troubadour Map (web)', chapters: [], soundbox: [] };
    ownChapter(story);
    return story;
  }
  function blankWorld(story, bard) { return worldOf(story, [newPlace('The first map', 'place-1')], bard); }

  /* ---------- Geometry of hearing ---------- */

  /** Nearest point to p on the segment a-b, and its squared distance. */
  function nearestOnSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const q = [a[0] + t * dx, a[1] + t * dy];
    return { q, d2: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 };
  }

  function inside(p, pts) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
    }
    return c;
  }

  /** How far p is from an element, and the nearest point of it: { d, q } (d 0 and q p when p is inside). */
  function reach(p, shape) {
    if (shape.type === 'stamp') {
      const r = shape.size / 2;
      const dx = p[0] - shape.x, dy = p[1] - shape.y;
      const dist = Math.hypot(dx, dy);
      if (dist <= r) return { d: 0, q: p };
      return { d: dist - r, q: [shape.x + (dx / dist) * r, shape.y + (dy / dist) * r] };
    }
    const pts = shape.points;
    if (pts.length === 1) return { d: Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]), q: pts[0] };
    if (shape.closed && inside(p, pts)) return { d: 0, q: p };
    let best = { q: pts[0], d2: Infinity };
    const n = shape.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < n; i++) {
      const r = nearestOnSegment(p, pts[i], pts[(i + 1) % pts.length]);
      if (r.d2 < best.d2) best = r;
    }
    return { d: Math.sqrt(best.d2), q: best.q };
  }

  /** Does the line p1-p2 cross the wall segment p3-p4? The wall segment counts its start point but not its end,
   *  so a line through the joint of two wall segments crosses one wall, not two (and never slips through). */
  function crosses(p1, p2, p3, p4) {
    const o = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    const d1 = o(p3, p4, p1), d2 = o(p3, p4, p2), d3 = o(p1, p2, p3), d4 = o(p1, p2, p4);
    if (d1 * d2 >= 0) return false;
    return d3 * d4 < 0 || (d3 === 0 && d4 !== 0);
  }

  /** How many wall segments stand between a and b. */
  function wallsBetween(a, b, walls) {
    let n = 0;
    walls.forEach((w) => { for (let i = 0; i < w.points.length - 1; i++) if (crosses(a, b, w.points[i], w.points[i + 1])) n += 1; });
    return n;
  }

  /** How deep the middle of a shape lies: the largest distance from a point inside it to its outline
   *  (half the size of a stamp, 0 for a line). Worked out on a grid, kept until the shape changes. */
  const depths = new WeakMap();
  function depth(shape) {
    if (shape.type === 'stamp') return shape.size / 2;
    if (!shape.closed || shape.points.length < 3) return 0;
    const key = shape.points.join(';');
    const hit = depths.get(shape);
    if (hit && hit.key === key) return hit.d;
    const b = bounds(shape), n = 28;
    let best = 0;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
      const q = [b[0] + ((b[2] - b[0]) * i) / n, b[1] + ((b[3] - b[1]) * j) / n];
      if (!inside(q, shape.points)) continue;
      let d2 = Infinity;
      for (let k = 0; k < shape.points.length; k++) d2 = Math.min(d2, nearestOnSegment(q, shape.points[k], shape.points[(k + 1) % shape.points.length]).d2);
      best = Math.max(best, Math.sqrt(d2));
    }
    depths.set(shape, { key, d: best });
    return best;
  }

  /** How far inside a shape p is (0 outside it, or on a line). */
  function inDepth(p, shape) {
    if (shape.type === 'stamp') return Math.max(0, shape.size / 2 - Math.hypot(p[0] - shape.x, p[1] - shape.y));
    if (!shape.closed || shape.points.length < 3 || !inside(p, shape.points)) return 0;
    let d2 = Infinity;
    for (let k = 0; k < shape.points.length; k++) d2 = Math.min(d2, nearestOnSegment(p, shape.points[k], shape.points[(k + 1) % shape.points.length]).d2);
    return Math.sqrt(d2);
  }

  /** The share of an element's sound heard at p: { gain (0 to 1), d, walls }.
   *  100 % at its middle (the deepest point of an area, the centre of a drawing, the line itself), falling in a
   *  straight line to 0 % at the edge of its reach (its outline grown by its radius). Then each wall on the way
   *  from p to the element takes its share. */
  function hearing(p, el, walls, wallLoss) {
    // A group: heard as its member heard most.
    if (el.shape.type === 'group') {
      let best = { gain: 0, d: Infinity, walls: 0 };
      el.shape.members.forEach((m) => { const h = hearing(p, m, walls, wallLoss); if (h.gain > best.gain || (h.gain === best.gain && h.d < best.d)) best = h; });
      return best;
    }
    const { d, q } = reach(p, el.shape);
    const rad = reachToward(el, p);
    if (d > 0 && d >= rad) return { gain: 0, d, walls: 0 };
    const deep = depth(el.shape);
    const span = rad + deep;
    const near = span > 0 ? (d > 0 ? rad - d : rad + Math.min(deep, inDepth(p, el.shape))) / span : 1;
    const n = d > 0 ? wallsBetween(p, q, walls) : 0;
    return { gain: Math.max(0, Math.min(1, near)) * Math.pow(1 - wallLoss, n), d, walls: n };
  }

  /** The state of a place's sounds for the party at p (the statechart of 261118_troubadour_unifier.md, 4.3):
   *  'heard' within its reach (gain from distance and walls), 'preroll' within one and a half times its reach plus
   *  80 (a resting loop already runs, silent, so it never has to start late), else 'asleep'. */
  const PREROLL = 1.5, PREROLL_PAD = 80;
  function placeState(p, el, walls, wallLoss) {
    const h = hearing(p, el, walls, wallLoss);
    if (h.gain > 0) return { state: 'heard', gain: h.gain };
    if (el.shape.type === 'group') return { state: el.shape.members.some((m) => placeState(p, m, walls, wallLoss).state === 'preroll') ? 'preroll' : 'asleep', gain: 0 };
    const wideEl = Object.assign({}, el, { radius: el.radius * PREROLL + PREROLL_PAD });
    if (el.reach) { wideEl.reach = {}; SIDES.forEach((k) => { wideEl.reach[k] = el.reach[k] * PREROLL + PREROLL_PAD; }); }
    const wide = hearing(p, wideEl, [], 0).gain > 0;
    return { state: wide ? 'preroll' : 'asleep', gain: 0 };
  }

  /** Bounding box of a shape: [x0, y0, x1, y1]. */
  function bounds(shape) {
    if (shape.type === 'group') {
      const bs = shape.members.map((m) => bounds(m.shape));
      if (!bs.length) return [0, 0, 0, 0];
      return [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];
    }
    if (shape.type === 'stamp') { const r = shape.size / 2; return [shape.x - r, shape.y - r, shape.x + r, shape.y + r]; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    shape.points.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); });
    return [x0, y0, x1, y1];
  }
  function centre(shape) {
    if (shape.type === 'stamp') return [shape.x, shape.y];
    const b = bounds(shape);
    return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  }

  /** A hand-drawn line made lighter: Ramer-Douglas-Peucker, keeping points further than `eps` from the line. */
  function simplify(pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length);
    keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [a, b] = stack.pop();
      let best = -1, bd = 0;
      for (let i = a + 1; i < b; i++) {
        const d = nearestOnSegment(pts[i], pts[a], pts[b]).d2;
        if (d > bd) { bd = d; best = i; }
      }
      if (best > 0 && bd > eps * eps) { keep[best] = 1; stack.push([a, best], [best, b]); }
    }
    return pts.filter((_, i) => keep[i]).map((p) => [Math.round(p[0]), Math.round(p[1])]);
  }

  /* ---------- Reading ---------- */

  /** Reads a .troubadour or a .troubadour-map. Resolves with { story, world (null for a plain .troubadour), files: Map(path => Blob) }. */
  async function read(file, onProgress) {
    const zip = await B.readZip(file);
    if (!zip.has('story.json')) throw new Error('This file has no story.json: it is not a Troubadour story.');
    const story = JSON.parse(await (await zip.get('story.json')()).text());
    if (story.format !== 'troubadour' && story.format !== 'bardic') throw new Error('story.json is not a Troubadour story.');
    if (story.version !== 1 && story.version !== 2) throw new Error(`This story uses format version ${story.version}, which Troubadour Map does not know yet.`);
    if (story.version === 1) story.bard = story.bard || story.author || B.FORGOTTEN;
    let world = null;
    if (zip.has('map.json')) {
      world = JSON.parse(await (await zip.get('map.json')()).text());
      if (world.format !== 'troubadour-map') throw new Error('map.json is not a Troubadour Map.');
      if (world.version !== MAP_VERSION) throw new Error(`This world uses version ${world.version}, which this Troubadour Map does not know yet. Update the app.`);
    }
    const fromMap = world ? (world.places || []).flatMap((p) => placeCards(p).map((c) => c.file)).concat((world.soundbox || []).map((c) => c.file), (world.music || []).map((c) => c.file)) : [];
    const paths = [...new Set(soundsOf(story).map((s) => s.file).concat(fromMap))].filter((p) => p && zip.has(p));
    const files = new Map();
    let n = 0;
    for (const p of paths) {
      const blob = await zip.get(p)();
      const type = /\.ogg$/i.test(p) ? 'audio/ogg' : /\.m4a$/i.test(p) ? 'audio/mp4' : /\.wav$/i.test(p) ? 'audio/wav' : 'audio/mpeg';
      files.set(p, new Blob([blob], { type }));
      n += 1;
      if (onProgress) onProgress(n, paths.length);
    }
    return { story, world, files };
  }

  /* ---------- Writing ---------- */

  function yymmdd(d = new Date()) {
    return `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  }

  /** Forges the next revision of the world. Resolves with { blob, world, fileName }. */
  async function pack(story, world, files, bard, onProgress, generator) {
    const stamp = now();
    const out = Object.assign({}, world, {
      format: 'troubadour-map',
      version: MAP_VERSION,
      id: world.id || B.uuid(),
      story: story.id || null,
      revision: (world.revision || 0) + 1,
      bard: (bard || B.FORGOTTEN).trim(),
      created: world.created || stamp,
      forged: stamp,
      generator: generator || 'Troubadour Map (web)',
    });
    const entries = [
      { name: 'story.json', data: new TextEncoder().encode(JSON.stringify(story, null, 2) + '\n') },
      { name: 'map.json', data: new TextEncoder().encode(JSON.stringify(out, null, 2) + '\n') },
    ];
    [...files.keys()].sort().forEach((p) => entries.push({ name: p, data: files.get(p) }));
    const blob = await B.writeZip(entries, onProgress);
    return { blob, world: out, fileName: `${yymmdd()}_${B.slug(story.title, 'world')}.troubadour-map` };
  }

  /** The story alone, as a plain .troubadour. */
  async function packTroubadour(story, files, onProgress) {
    const used = new Set(soundsOf(story).map((s) => s.file));
    const entries = [{ name: 'story.json', data: new TextEncoder().encode(JSON.stringify(story, null, 2) + '\n') }];
    [...files.keys()].filter((p) => used.has(p)).sort().forEach((p) => entries.push({ name: p, data: files.get(p) }));
    const blob = await B.writeZip(entries, onProgress);
    return { blob, fileName: `${yymmdd()}_${B.slug(story.title, 'story')}.troubadour` };
  }

  global.TroubadourMap = {
    MAP_VERSION, ZONES, PLAYS, STAMPS, OWN, soundsOf, ownChapter, blankStory, blankWorld, cleanCard, cleanElement, cleanPlace, normalize, newPlace, syncPortals, portalColour, PORTAL_COLOURS, card, defaultWorld,
    groupElement, placeCards, groupOf, groupsOf, inGroup, membersOf, joinGroup, leaveGroup,
    reach, crosses, wallsBetween, hearing, SIDES, reachSides, setReach, scaleReach, reachToward, reachOutline, reachHandleAt, sideAxis, placeState, bounds, centre, simplify, inside, nearestOnSegment, shortId,
    read, pack, packTroubadour, yymmdd,
  };
})(typeof window !== 'undefined' ? window : globalThis);
