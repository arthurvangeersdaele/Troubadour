// Builds the index of known sounds read by the Sound finder (docs/sound-finder/known/).
// The page itself does the work, in a headless browser: it gathers every kit and searches the common words, listens
// to what it finds, and this script writes down what it heard. A phone then skips fetching and decoding those sounds,
// and a kit opens from its sounds gathered here.
//   node tools/sound-index/build.mjs [--quick]
// Needs Playwright with Chromium. Run every week by .github/workflows/sound-index.yml.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require('playwright')); } catch (_) { ({ chromium } = await import('/opt/npm-tools/node_modules/playwright/index.mjs')); }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOCS = path.join(ROOT, 'docs');
const OUT = path.join(DOCS, 'sound-finder', 'known');
const QUICK = process.argv.includes('--quick');
// Past this time no new kit or word starts, so the index is always written before the workflow's limit.
const T0 = Date.now(), BUDGET = (+(process.argv.find(a => a.startsWith('--minutes=')) || '').slice(10) || 80) * 60000;
const late = () => Date.now() - T0 > BUDGET;
const N = 64;
const KIT_KEEP = 12;            // candidates kept per kit slot
const KIT_HEAR = 8;             // of them, heard here
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Numbers kept to 4 significant digits: the index is read by phones.
const round = (k, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(4) : v;
const keyOf = u => { let h = 2166136261; for (let i = 0; i < u.length; i++) { h ^= u.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % N).toString(16); };

// A small static server for docs/.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((q, r) => {
  const p = path.join(DOCS, decodeURIComponent(q.url.split('?')[0]));
  if (!p.startsWith(DOCS) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r);
}).listen(0);
const PORT = server.address().port;

// What was known before: kept unless heard again (or made by an older listener).
const old = {};
for (let i = 0; i < N; i++) { try { Object.assign(old, JSON.parse(fs.readFileSync(path.join(OUT, i.toString(16) + '.json'), 'utf8'))); } catch (_) {} }

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, ignoreHTTPSErrors: process.argv.some(a => a.startsWith('--mock=')) })).newPage();
page.on('pageerror', e => console.log('page error:', e.message));
// Tests only: --mock=file.mjs answers the libraries with fixtures.
const mock = process.argv.find(a => a.startsWith('--mock='));
if (mock) await (await import(path.resolve(mock.slice(7)))).default(page);
await page.goto(`http://localhost:${PORT}/sound-finder/index.html?indexer=1`);
await page.waitForFunction(() => window.__idx, null, { timeout: 30000 });
const AN_V = await page.evaluate(() => __idx.AN_V);

const heard = {}, kits = {};
// What the page knows of every sound it met: what it heard, or why it could not.
async function collect(extra) {
  const got = await page.evaluate(x => {
    const out = {}, items = [...(__idx.st.items || [])];
    if (__idx.st.kit) for (const sl of __idx.st.kit.slots) items.push(...(sl.cands || []));
    for (const it of items) {
      if (!it.url || it.blobKey || !it.an) continue;
      if (it.an.state === 'ok') {
        // Slim: what the list, the kits and the player read. Rate by ear listens again for its full measures.
        const { state, F, q, ...a } = it.an;
        if (F) { const f = {}; for (const k of ['lvl', 'harm', 'low', 'mod4', 'pulse', 'tonAct', 'tonRun', 'sing', 'held', 'act']) if (F[k] != null) f[k] = F[k]; a.F = a.pv == null ? F : f; }
        if (q) a.q = { health: q.health, healthAmb: q.healthAmb, gateFail: q.gateFail, fit: q.fit, H: q.H, M: q.M, A: q.A, E: q.E, facts: q.facts && { cutoff: q.facts.cutoff, part: q.facts.part }, pack: q.pack };
        a.ix = 1; out[it.url] = { a };
      }
      else if (it.an.state === 'err' && it.bad && /does not let|HTTP 40[34]|HTTP 410|no audio file/i.test(it.an.msg || '')) out[it.url] = { x: it.an.msg };
    }
    return out;
  }, extra);
  Object.assign(heard, got);
  return Object.keys(got).length;
}
async function waitIdle(max) {
  const t0 = Date.now(); let calm = 0;
  while (Date.now() - t0 < max) { await sleep(1000); calm = (await page.evaluate(() => __idx.idle())) ? calm + 1 : 0; if (calm >= 3) return true; }
  return false;
}

const { kitList, words } = await page.evaluate(() => ({
  kitList: __idx.KITS.map(k => ({ id: k.id, more: Object.values(__idx.KIT_MORE[k.id] || {}).flat() })),
  words: __idx.SYN.map(g => g[0]),
}));

// 1. Every kit, as a game master opens it.
for (const k of QUICK ? kitList.slice(0, 2) : kitList) {
  if (late()) { console.log('out of time: kits stop here'); break; }
  const t0 = Date.now();
  await page.evaluate(id => __idx.openKit(id), k.id).catch(e => console.log('kit', k.id, e.message));
  await page.waitForFunction(() => __idx.st.kit && __idx.st.kit.slots.every(s => s.state !== 'run'), null, { timeout: 60000 }).catch(() => {});
  await page.evaluate(n => { for (const sl of __idx.st.kit.slots) __idx.queueAnalyse((sl.cands || []).slice(0, n)); }, KIT_HEAR);
  await waitIdle(150000);
  const n = await collect();
  const slots = await page.evaluate(n => __idx.st.kit.slots.map(sl => [sl.q, (sl.cands || []).filter(c => !c.bad).slice(0, n).map(c => {
    const o = {}; for (const [key, v] of Object.entries(c)) if (/^(uid|title|origTitle|creator|via|lic|url|page|dur|ext|cat|kw|src|type|lazy|lid|size)$/.test(key) && v != null && v !== '') o[key] = typeof v === 'string' ? v.slice(0, 400) : v;
    return o;
  })]), KIT_KEEP);
  for (const [q, list] of slots) if (list.length) kits[k.id + '|' + q] = list;
  console.log(`kit ${k.id}: ${slots.length} slots, ${n} sounds heard, ${Math.round((Date.now() - t0) / 1000)} s`);
  await page.evaluate(() => __idx.closeKit());
}

// 2. The common words of the search (the first word of each synonym group).
for (const w of QUICK ? words.slice(0, 2) : words) {
  if (late()) { console.log('out of time: words stop here'); break; }
  const t0 = Date.now();
  await page.evaluate(q => __idx.search(q), w);
  let last = -1, still = 0;
  for (let i = 0; i < 30 && still < 3; i++) { await sleep(1000); const n = await page.evaluate(() => (__idx.st.items || []).length); still = n === last ? still + 1 : 0; last = n; }
  await page.evaluate(() => __idx.queueAnalyse(__idx.st.items || []));
  await waitIdle(180000);
  const n = await collect();
  console.log(`search "${w}": ${last} results, ${n} known, ${Math.round((Date.now() - t0) / 1000)} s`);
}
// 3. Rate by ear's answers from everyone (counts.mjs): each sound is heard here, with the page's own code, so the
//    marks carry what stage2.py learns from (F, pc), as Arthur's own do.
const COMM = path.join(ROOT, 'tools/listener-training/marks/community');
for (const f of fs.existsSync(COMM) ? fs.readdirSync(COMM).filter(f => f.endsWith('.json')) : []) {
  if (late()) break;
  const file = path.join(COMM, f), marks = JSON.parse(fs.readFileSync(file, 'utf8'));
  const todo = Object.entries(marks).filter(([, m]) => !m.F).map(([u, m]) => ({ uid: 'c:' + u, url: u, title: m.title || '', dur: m.dur, kw: m.tags || '', src: 'community' }));
  if (!todo.length) continue;
  await page.evaluate(items => { window.__comm = items; __idx.queueAnalyse(items); }, todo);
  await waitIdle(Math.min(600000, 20000 + todo.length * 8000));
  const got = await page.evaluate(() => window.__comm.map(it => [it.url, it.an && it.an.state === 'ok' ? { F: it.an.F, pc: it.an.pc || null, p: it.an.p || null, auto: it.an.type, pageBlend: it.an.blend || null } : null]));
  let n = 0; for (const [u, a] of got) if (a && a.F) { Object.assign(marks[u], a); n++; }
  fs.writeFileSync(file, JSON.stringify(marks, null, 1));
  console.log(`community marks ${f}: ${n} of ${todo.length} heard`);
}
await browser.close(); server.close();

// Write: what was heard now, then what was known before and is still current.
const all = {};
// A refusal that may pass (429: too many requests from GitHub) is never kept: the phone tries for itself.
for (const [u, r] of Object.entries(old)) if ((r.x && /does not let|HTTP 40[34]|HTTP 410|no audio file/i.test(r.x)) || (r.a && r.a.v === AN_V)) all[u] = r;
for (const [u, r] of Object.entries(heard)) all[u] = { ...(old[u] && old[u].c ? { c: old[u].c } : {}), ...r };
// What everyone kept and reported (counts.mjs) stays with each sound, heard or not.
for (const [u, c] of Object.entries((() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/sound-index/crowd.json'), 'utf8')); } catch (_) { return {}; } })())) all[u] = { ...(all[u] || {}), c };
const shards = Array.from({ length: N }, () => ({}));
for (const u of Object.keys(all).sort()) shards[parseInt(keyOf(u), 16)][u] = all[u];
fs.mkdirSync(OUT, { recursive: true });
shards.forEach((s, i) => fs.writeFileSync(path.join(OUT, i.toString(16) + '.json'), JSON.stringify(s, round)));
// One file per kit (kit-tavern.json): opening a kit reads its own sounds only.
const byKit = {};
for (const [k, list] of Object.entries(kits)) { const [id, q] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)]; (byKit[id] = byKit[id] || {})[q] = list; }
for (const [id, slots] of Object.entries(byKit)) {
  const f = path.join(OUT, `kit-${id}.json`);
  let prev = {}; try { prev = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) {}
  fs.writeFileSync(f, JSON.stringify({ ...prev, ...slots }, round));
}
const bytes = fs.readdirSync(OUT).reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0);
console.log(`index: ${Object.keys(all).length} sounds (${Object.keys(heard).length} heard now), ${Object.keys(kits).length} kit slots, ${Math.round(bytes / 1024)} KB`);
