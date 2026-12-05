// Reads back what the Sound finder counted with GoatCounter (open source) since the last time, and writes it where
// the page and the listener's training read it:
//   tools/sound-index/crowd.json                     every sound's counts, kept (add, export, dl, cut) and reported,
//                                                    and the searches it was kept from (q)
//   tools/sound-index/searches.json                  the words searched: times, times with nothing found, the English
//   docs/sound-finder/known/<shard>.json, field c    the same, for the page (ranking, a type given by the reports)
//   tools/listener-training/marks/community/*.json   Rate by ear's answers from everyone, as marks stage2.py reads
//   docs/sound-finder/known/stats.json               a digest for the stats page (stats.html)
// Needs GOATCOUNTER_CODE (the site's code, as in https://CODE.goatcounter.com) and GOATCOUNTER_TOKEN (an API key
// with the "Export" permission), as repository secrets. Without them it says so and does nothing.
//   node tools/sound-index/counts.mjs
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CODE = process.env.GOATCOUNTER_CODE, TOKEN = process.env.GOATCOUNTER_TOKEN;
if (!CODE || !TOKEN) { console.log('GoatCounter is not set up (secrets GOATCOUNTER_CODE and GOATCOUNTER_TOKEN): nothing to read.'); process.exit(0); }
const API = process.env.GOATCOUNTER_API || `https://${CODE}.goatcounter.com/api/v0`;  // GOATCOUNTER_API: tests only
const H = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' };
const STATE = path.join(ROOT, 'tools/sound-index/counts-state.json');
const CROWD = path.join(ROOT, 'tools/sound-index/crowd.json');
const SEARCHES = path.join(ROOT, 'tools/sound-index/searches.json');
const KNOWN = path.join(ROOT, 'docs/sound-finder/known');
const COMM = path.join(ROOT, 'tools/listener-training/marks/community');
const N = 64;
const keyOf = u => { let h = 2166136261; for (let i = 0; i < u.length; i++) { h ^= u.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % N).toString(16); };
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return d; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// --check: what the API answers (to find why an export is refused), then stop.
if (process.argv.includes('--check')) {
  for (const [m, u, body] of [['GET', '/me'], ['GET', '/sites'], ['GET', '/paths?limit=5'], ['GET', '/stats/total'], ['GET', '/stats/hits?limit=3'], ['GET', '/stats/hits?start=2026-11-01T00:00:00Z&end=2026-12-31T23:59:59Z&limit=3'], ['GET', '/stats/hits?start=2026-11-01&end=2026-12-06&daily=true&limit=3'], ['GET', '/stats/hits?limit=100'], ['GET', '/stats/hits?limit=50&daily=true'], ['GET', `/stats/hits?start=2026-11-01&end=${new Date().toISOString().slice(0, 10)}&daily=true&limit=100`]]) {
    const r = await fetch(API + u, { method: m, headers: H, body }).catch(e => ({ status: 'fail ' + e.message, text: async () => '' }));
    console.log(m, u, r.status, (await r.text()).replace(/\s+/g, ' ').slice(0, 700).replace(new RegExp(TOKEN, 'g'), '***'));
  }
  console.log('API base host:', new URL(API).host.replace(/^[^.]+/, s => s.length + ' chars'));
  process.exit(0);
}
// 1. What GoatCounter counted, path by path (an event's name is its path): the statistics API when the key may read
//    them ("Read statistics"), with no limit and the counts per day; otherwise a CSV export (one an hour). From the
//    statistics everything is counted again from the start each time, so nothing can be counted twice.
const state = read(STATE, { lastHit: 0, seen: {} });
const today = new Date().toISOString().slice(0, 10);
async function fromStats() {
  const out = [], ids = [];
  for (let page = 0; page < 200; page++) {
    // The site counts in its own time zone: the end is two days ahead, so today's counts are always in.
    const end = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
    const q = new URLSearchParams({ start: '2026-11-01', end, daily: 'true', limit: '100' });
    if (page) await sleep(1200);  // GoatCounter limits how fast it is asked
    if (ids.length) q.set('exclude_paths', ids.join(','));
    const r = await fetch(`${API}/stats/hits?${q}`, { headers: H });
    if (!r.ok) { console.log('statistics:', r.status, (await r.text()).slice(0, 200)); return page ? out : null; }
    const d = await r.json(), hits = d.hits || [];
    for (const h of hits) {
      ids.push(h.path_id);
      const days = {}; for (const st of h.stats || []) { const n = st.daily ?? (st.hourly || []).reduce((a, b) => a + b, 0); if (n) days[String(st.day).slice(0, 10)] = n; }
      out.push({ p: h.path, title: h.title || '', n: h.count || Object.values(days).reduce((a, b) => a + b, 0) || 1, days });
    }
    if (!d.more || !hits.length) break;
  }
  return out;
}
async function fromExport() {
  const start = await fetch(`${API}/export`, { method: 'POST', headers: H, body: JSON.stringify({ format: 'csv', ...(state.lastHit ? { start_from_hit_id: state.lastHit } : {}) }) });
  if (!start.ok) { console.log('GoatCounter refused the export:', start.status, await start.text()); return null; }
  const ex = await start.json(); let info = ex;
  for (let i = 0; i < 60 && !info.finished_at; i++) { await sleep(5000); info = await (await fetch(`${API}/export/${ex.id}`, { headers: H })).json(); }
  if (!info.finished_at) { console.log('The export did not finish in 5 minutes.'); return null; }
  const dl = await fetch(`${API}/export/${ex.id}/download`, { headers: H });
  let buf = Buffer.from(await dl.arrayBuffer());
  console.log(`export ${ex.id}: ${info.num_rows ?? '?'} rows, last hit ${info.last_hit_id ?? '?'}, error ${info.error || 'none'}; download ${dl.status}, ${buf.length} bytes`);
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = zlib.gunzipSync(buf);
  const rows = parseCSV(buf.toString('utf8')), head = rows.shift() || [], col = re => head.findIndex(h => re.test(h));
  const cP = col(/path$/i), cT = col(/^title$/i), cB = col(/^bot$/i), cS = col(/session/i), cD = col(/^date$|created/i), seen = state.seen || {}, out = [];
  for (const r of rows) {
    if (cB >= 0 && r[cB] && r[cB] !== '0') continue;
    const k = (cS >= 0 ? r[cS] : '') + '|' + r[cP]; if (seen[k]) continue; seen[k] = 1;
    out.push({ p: r[cP] || '', title: r[cT] || '', n: 1, days: { [(r[cD] || today).slice(0, 10)]: 1 } });
  }
  if (info.last_hit_id) state.lastHit = info.last_hit_id;
  state.seen = Object.fromEntries(Object.entries(seen).slice(-50000));
  return out;
}
function parseCSV(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.length > 1);
}
let items = await fromStats(), full = !!items;
if (!items) items = await fromExport();
if (!items) process.exit(0);
console.log(`${items.length} paths read (${full ? 'statistics, counted again from the start' : 'export, since hit ' + state.lastHit})`);

// 2. What each path says: a sound kept, a report, a Rate by ear answer.
const crowd = full ? {} : read(CROWD, {});
if (full) state.daily = {};
const flagged = [];
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'`-]/g, ' ').replace(/\s+/g, ' ').trim();
const marks = {};
let nUse = 0, nRep = 0, nMark = 0, nQ = 0, nCrash = 0;
const crashes = [];
// What people search, by the words (norm): times, times with nothing found, the fewest sounds found, the English.
const searches = full ? {} : read(SEARCHES, {});
const before = JSON.stringify([read(CROWD, {}), read(STATE, {}).daily || {}, read(SEARCHES, {})]);
// The title's parts: " | " between them (since 5 Dec.); before, new lines, which GoatCounter turns into spaces.
function parts(title) {
  if (title.includes(' | ')) return title.split(' | ').map(x => x.trim());
  if (title.includes('\n')) return title.split('\n').map(x => x.trim());
  const url = (title.match(/^\S+/) || [''])[0], rest = title.slice(url.length).trim(), m = rest.match(/^(\d+(?:\.\d+)?)(?:\s+|$)(.*)$/);
  return m ? [url, m[1], m[2], ''] : [url, rest];
}
for (const { p, title: raw, n, days } of items) {
  const T = parts(raw), title = T.join('\n'), url = T[0];
  const tick = k => { for (const [day, v] of Object.entries(days)) { const d = (state.daily = state.daily || {})[day] = state.daily[day] || {}; d[k] = (d[k] || 0) + v; } };
  // A crash (since 5 Dec.): the page found, at its next start, that the one before had been killed.
  if (/^crash-/.test(p)) {
    const [dev, os, up, did, light, gate, plays, hears, cur, ev] = T, day = Object.keys(days).sort().pop() || today;
    for (let i = 0; i < n; i++) crashes.push({ day, dev: dev || '?', os: os || '', up: +up || 0, did: did || '', light: light === '1', gate: gate === '' || gate == null ? null : +gate, plays: +plays || 0, hears: +hears || 0, cur: cur || '', ev: ev || '' });
    nCrash += n; tick('crash'); continue;
  }
  // A search: the words, how many sounds came back, the English the page also searched (since 5 Dec.).
  if (/^q-/.test(p)) {
    const [w, res, en] = T, q = norm(w || ''); if (!q) continue;
    const e = searches[q] = searches[q] || { n: 0, zero: 0, res: null, en: '' };
    e.n += n; nQ += n; tick('q'); if (en) e.en = en;
    const r = Number(res); if (Number.isFinite(r)) { e.res = e.res == null ? r : Math.min(e.res, r); if (!r) e.zero += n; }
    continue;
  }
  if (!/^https?:\/\//.test(url)) continue;
  let m;
  if ((m = p.match(/^snd-(add|export|dl|cut)-/))) { const c = crowd[url] = crowd[url] || {}; c[m[1]] = (c[m[1]] || 0) + n; nUse += n; tick(m[1]);
    const [, t, src, fromQ] = T; if (t) c.t = t; if (src) c.s = src;
    // The search it was kept from: which sounds answer which words.
    const q = norm(fromQ || ''); if (q) { c.q = c.q || {}; c.q[q] = (c.q[q] || 0) + n; } }
  else if ((m = p.match(/^rep-([a-z]+)-/))) {
    const c = crowd[url] = crowd[url] || {}; c.rep = c.rep || {}; c.rep[m[1]] = (c.rep[m[1]] || 0) + n; nRep += n; tick('rep');
    if (title.split('\n')[2]) c.t = title.split('\n')[2];
    // "Does not belong in this search": kept per search, written as the page compares it (norm).
    const q = norm(title.split('\n')[1] || '');
    if (m[1] === 'offtopic' && q) { c.off = c.off || {}; c.off[q] = (c.off[q] || 0) + n; }
    if (m[1] === 'licence' || m[1] === 'illegal') flagged.push([m[1], url, q, title.split('\n')[2] || '']);
  }
  else if ((m = p.match(/^rbe-v(\d+)-(none|m\d+a\d+e\d+)-(\d+)-([a-z.0]+)-/))) {
    const [, v, bl, mark, why] = m, [, dur, t, tags] = title.split('\n');
    const blend = bl === 'none' ? null : { music: +bl.match(/m(\d+)/)[1] / 100, ambience: +bl.match(/a(\d+)/)[1] / 100, events: +bl.match(/e(\d+)/)[1] / 100 };
    const rowsOfB = blend ? Object.entries(blend).filter(([, x]) => x >= .3).sort((a, b) => b[1] - a[1]).map(([k]) => k) : ['none'];
    for (let i = 0; i < n; i++) (marks[url] = marks[url] || []).push({ v: +v, blend, rows: rowsOfB, row: rowsOfB.join('+'), mark: +mark, why: why === '0' ? [] : why.split('.'), dur: dur ? +dur : null, title: t || '', tags: tags || '', at: Object.keys(days).sort().pop() || '' });
    nMark += n; tick('rbe');
  }
}
const fresh = before !== JSON.stringify([crowd, state.daily || {}, searches]);
fs.writeFileSync(SEARCHES, JSON.stringify(searches));
if (fresh || !fs.existsSync(STATE)) fs.writeFileSync(STATE, JSON.stringify(state));
fs.writeFileSync(CROWD, JSON.stringify(crowd));

// 3. The counts go into the index, field c, for the page.
const shards = Array.from({ length: N }, (_, i) => read(path.join(KNOWN, i.toString(16) + '.json'), {}));
for (const [u, c] of Object.entries(crowd)) { const s = shards[parseInt(keyOf(u), 16)]; s[u] = { ...(s[u] || {}), c }; }
fs.mkdirSync(KNOWN, { recursive: true });
shards.forEach((s, i) => fs.writeFileSync(path.join(KNOWN, i.toString(16) + '.json'), JSON.stringify(s)));

// 4. Rate by ear from everyone: one mark per sound (the blends averaged, the middle mark), for stage2.py. The build
//    (build.mjs) then listens to each with the page's own code and adds what training needs (F, pc).
if (Object.keys(marks).length) {
  fs.mkdirSync(COMM, { recursive: true });
  const d = new Date(), name = full ? 'community_marks.json' : `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}_community_marks.json`;
  // From the statistics every answer is read again: the file is made again, keeping what the build heard (F, pc).
  const f = path.join(COMM, name), prev = read(f, {}), out = full ? {} : prev;
  for (const [u, list] of Object.entries(marks)) {
    const all = [...(full ? [] : out[u]?.answers || []), ...list], withB = all.filter(a => a.blend);
    if (full && prev[u]) { const { F, pc, p, auto, pageBlend } = prev[u]; out[u] = { F, pc, p, auto, pageBlend }; }
    const blend = withB.length ? Object.fromEntries(['music', 'ambience', 'events'].map(k => [k, +(withB.reduce((s, a) => s + a.blend[k], 0) / withB.length).toFixed(2)])) : null;
    const none = all.filter(a => !a.blend).length > all.length / 2;
    const rows_ = none ? ['none'] : Object.entries(blend).filter(([, x]) => x >= .3).sort((a, b) => b[1] - a[1]).map(([k]) => k);
    const ms = all.map(a => a.mark).sort((a, b) => a - b), last = all[all.length - 1];
    out[u] = { ...(out[u] || {}), row: rows_.join('+'), rows: rows_, blend: none ? null : blend, mix: rows_.length > 1, mark: ms[ms.length >> 1], why: [...new Set(all.flatMap(a => a.why))],
      title: last.title, tags: last.tags, dur: last.dur, n: all.length, answers: all, community: true };
  }
  fs.writeFileSync(f, JSON.stringify(out, null, 1));
}
// Sounds reported as not free or illegal: listed for Arthur to look at (the page hides them past three reports).
if (flagged.length) {
  const f = path.join(ROOT, 'tools/sound-index/flagged.md');
  const old = !full && fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '# Sounds reported as not free or illegal\n\nEach line: the reason, the sound, the search it came up in, its title. Check the original page; the page hides a sound reported three times or more, when reports outnumber the times it was kept.\n\n';
  fs.writeFileSync(f, old + flagged.map(([k, u, q, t]) => `- ${new Date().toISOString().slice(0, 10)}, ${k === 'licence' ? 'licence' : 'illegal'}: ${u}${t ? ` (${t})` : ''}${q ? `, search "${q}"` : ''}`).join('\n') + '\n');
}
// 5. A digest for the stats page (docs/sound-finder/stats.html): totals, days, the sounds kept most, the reports,
//    and Rate by ear from everyone (with the page's own hearing once the build has listened to them). Written only
//    when something new came, so the hourly run commits nothing on a quiet hour.
if (fresh || !fs.existsSync(path.join(KNOWN, 'stats.json'))) {
  const T = { add: 0, export: 0, dl: 0, cut: 0, rep: 0, rbe: 0, q: 0, crash: 0 };
  for (const d of Object.values(state.daily || {})) for (const k in T) T[k] += d[k] || 0;
  const uses = c => (c.add || 0) + (c.export || 0) + (c.dl || 0) + (c.cut || 0);
  const name = (u, c) => c.t || decodeURIComponent(u.split('/').pop().split('?')[0]).replace(/[-_]+/g, ' ').slice(0, 80);
  const top = Object.entries(crowd).filter(([, c]) => uses(c)).sort((a, b) => uses(b[1]) - uses(a[1])).slice(0, 40)
    .map(([u, c]) => ({ u, t: name(u, c), s: c.s || '', add: c.add || 0, export: c.export || 0, dl: c.dl || 0, cut: c.cut || 0 }));
  const reported = Object.entries(crowd).filter(([, c]) => c.rep).map(([u, c]) => ({ u, t: name(u, c), uses: uses(c), rep: c.rep, off: c.off || {} }))
    .sort((a, b) => Object.values(b.rep).reduce((x, y) => x + y, 0) - Object.values(a.rep).reduce((x, y) => x + y, 0)).slice(0, 80);
  const M = {}; for (const f of fs.existsSync(COMM) ? fs.readdirSync(COMM).filter(f => f.endsWith('.json')) : []) Object.assign(M, read(path.join(COMM, f), {}));
  const ms = Object.values(M), ROWK = { mus: 'music', amb: 'ambience', sfx: 'events' };
  const rb = { answers: ms.reduce((s, m) => s + (m.n || 1), 0), sounds: ms.length, rows: {}, marks: {}, why: {}, heard: 0, agree: 0, mix: 0 };
  for (const m of ms) {
    const k = m.rows && m.rows.length > 1 ? 'mixed' : (m.rows && m.rows[0]) || 'none'; rb.rows[k] = (rb.rows[k] || 0) + 1;
    if (m.row !== 'none') rb.marks[m.mark] = (rb.marks[m.mark] || 0) + 1;
    for (const w of m.why || []) rb.why[w] = (rb.why[w] || 0) + 1;
    if (m.auto && m.row !== 'none') { rb.heard++; if ((m.rows || []).includes(ROWK[m.auto])) rb.agree++; }
    if (m.blend && m.pageBlend) { rb.mix += ['music', 'ambience', 'events'].reduce((s, k) => s + Math.min(m.blend[k] || 0, m.pageBlend[k] || 0), 0); }
  }
  // The searches: the most typed (with the sounds kept from them), and those that found nothing.
  const keptFrom = {};
  for (const [u, c] of Object.entries(crowd)) for (const [q, k] of Object.entries(c.q || {})) (keptFrom[q] = keptFrom[q] || []).push({ u, t: name(u, c), n: k });
  const sq = Object.entries(searches).map(([q, e]) => ({ q, ...e, kept: (keptFrom[q] || []).sort((a, b) => b.n - a.n).slice(0, 3) }));
  const sr = { total: nQ, words: sq.length, zero: sq.filter(e => e.zero).length,
    top: [...sq].sort((a, b) => b.n - a.n).slice(0, 40), none: sq.filter(e => e.res === 0).sort((a, b) => b.n - a.n).slice(0, 40) };
  // The crashes: by device and by what the page was doing, the latest ones in detail.
  const by = k => crashes.reduce((m, c) => (m[c[k]] = (m[c[k]] || 0) + 1, m), {});
  const cr = { total: nCrash, dev: by('dev'), did: by('did'), light: crashes.filter(c => c.light).length,
    upMid: crashes.length ? crashes.map(c => c.up).sort((a, b) => a - b)[crashes.length >> 1] : null, last: crashes.slice().sort((a, b) => b.day.localeCompare(a.day)).slice(0, 25) };
  const out = { updated: new Date().toISOString(), totals: T, daily: state.daily || {}, sounds: Object.keys(crowd).length, top, reported, rb, searches: sr, crashes: cr };
  fs.writeFileSync(path.join(KNOWN, 'stats.json'), JSON.stringify(out));
}
console.log(`kept or downloaded: ${nUse}, reports: ${nRep}, Rate by ear answers: ${nMark}, searches: ${nQ}, crashes: ${nCrash}; ${Object.keys(crowd).length} sounds counted in all`);
