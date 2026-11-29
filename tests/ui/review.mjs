/* Charter review of every deployed page: links that lead nowhere, files that fail to load, script errors, inputs
 * under 16 px on phones (iOS zooms into them), long dashes or bullet signs in what is shown, banned words, gold
 * from before Ambre vif, and fonts other than the charter's. Run: node tests/ui/review.mjs */
import { chromium } from '../ballade/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg' };
const server = http.createServer((req, res) => {
  let p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(0);
const origin = `http://localhost:${server.address().port}`;
const base = `${origin}/docs`;
const PAGES = ['index.html', 'how-to-use/', '261015_troubadour_privacy.html', 'troupe/', 'troubadour-ballade/', 'troubadour-map/',
  'sound-finder/', 'play/index.html#/troubadour', 'ios/index.html', 'ballade/index.html', 'map/index.html', 'recueil/'];
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const FONTS = /Grenze Troubadour|Tektur|Atkinson Hyperlegible Next|Fira Code/;
const found = [];
const add = (page, kind, what) => { const k = `${page}|${kind}|${what}`; if (!found.some((f) => f.k === k)) found.push({ k, page, kind, what }); };
const browser = await chromium.launch();

for (const [vp, phone] of [[{ width: 1366, height: 860 }, false], [{ width: 390, height: 844 }, true], [{ width: 844, height: 390 }, true]]) {
  for (const pg of PAGES) {
    const ctx = await browser.newContext({ viewport: vp, userAgent: phone ? IPHONE_UA : undefined, isMobile: phone, hasTouch: phone });
    await ctx.addInitScript(() => { try { localStorage.setItem('troubadour.seenIntro', '1'); } catch (e) {} });
    const p = await ctx.newPage();
    const name = `${pg} ${vp.width}`;
    p.on('pageerror', (e) => add(name, 'script error', e.message.split('\n')[0]));
    p.on('response', (r) => { if (r.status() >= 400 && r.url().startsWith(origin)) add(name, 'missing file', r.url().replace(origin, '')); });
    const r = await p.goto(`${base}/${pg}`).catch(() => null);
    if (!r || r.status() >= 400) { add(name, 'page missing', pg); await ctx.close(); continue; }
    await p.waitForTimeout(3000);
    const res = await p.evaluate(({ phone }) => {
      const out = [];
      const shown = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
      // Inputs under 16 px on phones.
      if (phone) for (const el of document.querySelectorAll('input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=color]), textarea, select')) {
        if (!shown(el)) continue;
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs < 16) out.push(['input under 16 px', `${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}.${[...el.classList].join('.')} ${fs}px`]);
      }
      // Words shown (text and labels).
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let n; const texts = [];
      while ((n = walker.nextNode())) { const el = n.parentElement; if (!el || /SCRIPT|STYLE|NOSCRIPT/.test(el.tagName)) continue; texts.push(n.nodeValue); }
      for (const el of document.querySelectorAll('[title], [aria-label], [placeholder], [data-tip]')) texts.push(el.getAttribute('title') || '', el.getAttribute('aria-label') || '', el.getAttribute('placeholder') || '', el.getAttribute('data-tip') || '');
      const all = texts.join('\n');
      for (const m of all.matchAll(/.{0,30}[—•–].{0,30}/g)) out.push(['long dash or bullet', m[0].trim()]);
      for (const m of all.matchAll(/.{0,40}\b(rhythm\w*|forged?|forging)\b.{0,30}/gi)) out.push(['banned word', m[0].trim()]);
      for (const m of all.matchAll(/.{0,40}\bfree\b.{0,40}/gi)) out.push(['the word free', m[0].trim()]);
      // Colours and fonts actually drawn.
      const old = /rgb\(224, 168, 75\)|rgb\(179, 119, 20\)/;
      const fonts = new Set();
      for (const el of document.querySelectorAll('body *')) {
        if (!shown(el)) continue;
        const cs = getComputedStyle(el);
        for (const k of ['color', 'backgroundColor', 'borderTopColor', 'fill', 'stroke']) if (old.test(cs[k])) out.push(['old gold', `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 2).join('.')} ${k}`]);
        if ([...el.childNodes].some((c) => c.nodeType === 3 && c.nodeValue.trim())) fonts.add(cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
      }
      for (const f of fonts) out.push(['font', f]);
      // Links inside the site.
      const links = [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => h.startsWith(location.origin));
      return { out, links };
    }, { phone });
    for (const [k, w] of res.out) if (k !== 'font' || !FONTS.test(w)) add(name, k, w);
    for (const l of new Set(res.links)) {
      const u = l.split('#')[0];
      const rr = await fetch(u).catch(() => null);
      if (!rr || rr.status >= 400) add(name, 'link leads nowhere', u.replace(origin, ''));
    }
    await ctx.close();
  }
}
await browser.close(); server.close();
const by = {};
for (const f of found) (by[f.kind] ||= []).push(`${f.page}: ${f.what}`);
for (const [k, v] of Object.entries(by)) { console.log(`\n## ${k} (${v.length})`); [...new Set(v)].slice(0, 40).forEach((x) => console.log('  ' + x)); }
console.log(`\n${found.length} findings`);
