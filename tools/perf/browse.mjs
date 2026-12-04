// Plays the search results one after the other, 10 s each, like a game master looking for one sound, and logs the
// memory of the browser's processes. Real libraries, real files.
//   node tools/perf/browse.mjs --browser=webkit --q=rain --n=40 --secs=10
// Run by .github/workflows/perf-browse.yml (WebKit is the engine of Safari on iPhone).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch (_) { return require('/opt/npm-tools/node_modules/playwright'); } })();
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BROWSER = arg('browser', 'webkit'), Q = arg('q', 'rain'), N = +arg('n', 40), SECS = +arg('secs', 10);
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs');

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const p = path.join(DOCS, decodeURIComponent(q.url.split('?')[0]));
  if (!p.startsWith(DOCS) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r);
}).listen(0);

// Every process of the browser: total resident memory, and the biggest one (the page's).
const PAT = BROWSER === 'webkit' ? 'WebKit|pw_run|MiniBrowser' : 'chrom';
// Memory in use on the machine (MemTotal - MemAvailable), whatever the browser's processes are called.
const used = () => { const m = Object.fromEntries(fs.readFileSync('/proc/meminfo', 'utf8').split('\n').filter(Boolean).map(l => { const [k, v] = l.split(':'); return [k, parseInt(v)]; })); return Math.round((m.MemTotal - m.MemAvailable) / 1024); };
const USED0 = used();
function mem() {
  try {
    const rows = execSync(`ps -eo rss,comm,args | grep -E '${PAT}' | grep -v grep`).toString().trim().split('\n').map(l => { const m = l.trim().match(/^(\d+)\s+(\S+)/); return m ? { kb: +m[1], name: m[2] } : null; }).filter(Boolean);
    const top = rows.sort((a, b) => b.kb - a.kb)[0] || { kb: 0, name: '' };
    return { machine: used() - USED0, total: Math.round(rows.reduce((s, r) => s + r.kb, 0) / 1024), top: Math.round(top.kb / 1024), topName: top.name };
  } catch (_) { return { machine: used() - USED0, total: 0, top: 0, topName: '' }; }
}

const browser = await pw[BROWSER].launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: BROWSER !== 'firefox' });
const page = await ctx.newPage();
let crashed = false;
page.on('crash', () => { crashed = true; console.log('THE PAGE CRASHED'); });
page.on('pageerror', e => console.log('page error:', e.message));
await page.goto(`http://localhost:${server.address().port}/sound-finder/index.html`);
await page.fill('#q', Q); await page.press('#q', 'Enter');
await page.waitForSelector('#list .card', { timeout: 60000 });
await page.waitForTimeout(5000);
console.log(`${BROWSER}, "${Q}", ${N} sounds, ${SECS} s each. Start:`, JSON.stringify(mem()));

const played = new Set(); let peak = 0;
for (let i = 0; i < N && !crashed; i++) {
  // The first card not played yet (the list may reorder as sounds are heard), as a person scrolling down.
  const t = await page.evaluate(seen => {
    for (const c of document.querySelectorAll('#list .card')) {
      const id = c.dataset.u;
      if (seen.includes(id)) continue;
      const b = c.querySelector('[data-a=play]'); if (!b) continue;
      c.scrollIntoView({ block: 'center' }); b.click(); return id;
    }
    const m = document.querySelector('#more'); if (m) m.click(); return null;
  }, [...played]).catch(() => null);
  if (!t) { await page.waitForTimeout(4000); continue; }
  played.add(t);
  for (let s = 0; s < SECS; s++) { await page.waitForTimeout(1000); peak = Math.max(peak, mem().machine); }
  if ((i + 1) % 5 === 0) {
    const st = await page.evaluate(() => ({ heap: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null, cards: document.querySelectorAll('#list .card').length, on: document.querySelector('.card.on')?.dataset.u || null })).catch(() => ({}));
    console.log(`after ${i + 1}:`, JSON.stringify({ ...mem(), ...st }));
  }
}
console.log('peak machine MB (above the start)', peak, crashed ? 'CRASHED' : '');
console.log(execSync("ps -eo rss,comm --sort=-rss | head -8").toString());
await browser.close(); server.close();
