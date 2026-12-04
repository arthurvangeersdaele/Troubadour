// How much memory decoding costs in a browser engine, and whether it is given back: 40 decodes of the same
// 34 s of MP3, done three ways, the web process's memory logged after each 10.
//   node tools/perf/decode.mjs --browser=webkit --file=/tmp/head.mp3
import http from 'node:http';
import fs from 'node:fs';
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const pw = (() => { try { return require('playwright'); } catch (_) { return require('/opt/npm-tools/node_modules/playwright'); } })();
const arg = (k, d) => { const a = process.argv.find(x => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BROWSER = arg('browser', 'webkit'), FILE = arg('file', '/tmp/head.mp3');
const body = fs.readFileSync(FILE);
const server = http.createServer((q, r) => {
  if (q.url.startsWith('/a.mp3')) { r.writeHead(200, { 'content-type': 'audio/mpeg' }); r.end(body); return; }
  r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>t</title>');
}).listen(0);
const PAT = BROWSER === 'webkit' ? 'WPEWebProcess' : 'type=renderer';
const rss = () => { try { return Math.round(+execSync(`ps -eo rss,args | grep -E '${PAT}' | grep -v grep | awk '{s+=$1} END {print s}'`).toString().trim() / 1024); } catch (_) { return 0; } };

for (const mode of ['fetch-only', 'shared-context', 'new-context', 'shared+render16k']) {
  const browser = await pw[BROWSER].launch();
  const page = await (await browser.newContext()).newPage();
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForTimeout(1000);
  const out = [rss()];
  for (let k = 0; k < 4; k++) {
    await page.evaluate(async mode => {
      for (let i = 0; i < 10; i++) {
        const raw = await (await fetch('/a.mp3?' + Math.random())).arrayBuffer();
        if (mode === 'fetch-only') continue;
        const dc = mode === 'new-context' ? new OfflineAudioContext(1, 1, 44100) : (window.dc || (window.dc = new OfflineAudioContext(1, 1, 44100)));
        const ab = await dc.decodeAudioData(raw);
        if (mode === 'shared+render16k') {
          const off = new OfflineAudioContext(1, 16000 * 30, 16000), s = off.createBufferSource();
          s.buffer = ab; s.connect(off.destination); s.start(0, 2, 30);
          window.keep = (await off.startRendering()).getChannelData(0)[100];
        } else window.keep = ab.length;
      }
    }, mode);
    await page.waitForTimeout(2000);
    out.push(rss());
  }
  console.log(BROWSER, mode.padEnd(18), 'web process MB at start, then after 10/20/30/40 decodes:', out.join(' '));
  await browser.close();
}
server.close();
