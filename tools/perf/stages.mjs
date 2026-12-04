// Where the web process's memory goes, stage by stage: the page alone, after a search, while sounds are heard,
// and once the visual effects (blur, animations, layers) are turned off.
//   node tools/perf/stages.mjs --browser=webkit --q=forest
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch (_) { return require('/opt/npm-tools/node_modules/playwright'); } })();
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BROWSER = arg('browser', 'webkit'), Q = arg('q', 'forest');
const DOCS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((q, r) => {
  const p = path.join(DOCS, decodeURIComponent(q.url.split('?')[0]));
  if (q.url === '/blank') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>blank</title>'); return; }
  if (!p.startsWith(DOCS) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r);
}).listen(0);
const PAT = BROWSER === 'webkit' ? 'WPEWebProcess' : 'type=renderer';
const rss = () => { try { return Math.round(+execSync(`ps -eo rss,args | grep -E '${PAT}' | grep -v grep | awk '{s+=$1} END {print s}'`).toString().trim() / 1024); } catch (_) { return 0; } };
const base = `http://localhost:${server.address().port}`;
const browser = await pw[BROWSER].launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })).newPage();
const log = async (what) => { const n = await page.evaluate(() => ({ nodes: document.getElementsByTagName('*').length, cards: document.querySelectorAll('.card').length })).catch(() => ({})); console.log(BROWSER, what.padEnd(44), String(rss()).padStart(5), 'MB', JSON.stringify(n)); };
await page.goto(base + '/blank'); await page.waitForTimeout(2000); await log('blank page');
await page.goto(base + '/sound-finder/index.html'); await page.waitForTimeout(6000); await log('Sound finder, nothing searched');
const noFx = '*,*::before,*::after{animation:none!important;transition:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;filter:none!important;will-change:auto!important;box-shadow:none!important}';
await page.addStyleTag({ content: noFx }); await page.waitForTimeout(3000); await log('  same, effects off');
await page.goto(base + '/sound-finder/index.html'); await page.waitForTimeout(4000);
await page.fill('#q', Q); await page.press('#q', 'Enter');
// For 25 s, every quarter second: each jump of the web process's memory, beside what the page was doing.
{ let last = rss(); const t0 = Date.now();
  while (Date.now() - t0 < 25000) {
    await page.waitForTimeout(250); const m = rss();
    if (m - last > 15) { const ev = await page.evaluate(() => (window.troubadourDiag?.ev || []).slice(-4).map(e => e.join(' ')).join(' | ')).catch(() => ''); console.log(`  +${m - last} MB -> ${m} MB at ${((Date.now() - t0) / 1000).toFixed(1)} s: ${ev}`); }
    last = m; } }
await log(`search "${Q}", 25 s`);
await page.waitForTimeout(30000); await log(`search "${Q}", 55 s`);
await page.addStyleTag({ content: noFx }); await page.waitForTimeout(4000); await log('  same, effects off');
await page.evaluate(() => { document.querySelector('#list').style.display = 'none'; }); await page.waitForTimeout(4000); await log('  same, result list hidden');
await page.evaluate(() => { document.body.style.display = 'none'; }); await page.waitForTimeout(4000); await log('  same, whole page hidden');
// The search again in a fresh page, the sound files refused: what the libraries' answers alone weigh.
const page2 = await (await browser.newContext({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true })).newPage();
const sizes = {};
page2.on('response', async r => { try { const u = new URL(r.url()); if (u.host.startsWith('localhost')) return; const b = await r.body().catch(() => null); const k = u.host + u.pathname.slice(0, 40); sizes[k] = (sizes[k] || 0) + (b ? b.length : 0); } catch (_) {} });
await page2.route(/\.(mp3|wav|ogg|oga|flac|m4a|aac|opus|webm|aiff?)(\?|$)/i, r => r.abort());
await page.close();
await page2.goto(base + '/blank'); await page2.waitForTimeout(2000); console.log(BROWSER, 'fresh blank page'.padEnd(44), String(rss()).padStart(5), 'MB');
await page2.goto(base + '/sound-finder/index.html'); await page2.waitForTimeout(4000); console.log(BROWSER, 'Sound finder again'.padEnd(44), String(rss()).padStart(5), 'MB');
await page2.fill('#q', Q); await page2.press('#q', 'Enter'); await page2.waitForTimeout(20000);
console.log(BROWSER, `search "${Q}", no sound file, 20 s`.padEnd(44), String(rss()).padStart(5), 'MB');
console.log('Biggest answers (KB):'); Object.entries(sizes).sort((a, b) => b[1] - a[1]).slice(0, 15).forEach(([k, v]) => console.log('  ', String(Math.round(v / 1024)).padStart(7), k));
await browser.close(); server.close();
