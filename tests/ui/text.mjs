/* Text audit over every platform: no text spills out of its box, no label (tag, chip, badge, button) breaks onto
 * two lines. Opens each page at phone, tablet and computer sizes, in both letterings, walks the main screens and
 * dialogs, and runs audit.js on each. Writes report.json and prints what it found. Exit 1 when anything is found.
 * Run: node tests/ui/text.mjs  (playwright from tests/ballade/node_modules). ONLY=name to run one scene. */
import { chromium } from '../ballade/node_modules/playwright/index.mjs';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import url from 'node:url';

const HERE = path.dirname(url.fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const AUDIT = fs.readFileSync(path.join(HERE, 'audit.js'), 'utf8');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0].split('#')[0]));
  if (fs.existsSync(p) && fs.statSync(p).isDirectory()) p = path.join(p, 'index.html');
  if (!fs.existsSync(p)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': T[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(0);
const base = `http://localhost:${server.address().port}/docs`;
const browser = await chromium.launch();
const ONLY = process.env.ONLY;
const report = [];
const errors = [];

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
async function open(vp, { lettering = 'taverne', iphone = false, standalone = false, pc = false } = {}) {
  const ctx = await browser.newContext({ viewport: vp, userAgent: iphone ? IPHONE_UA : undefined, hasTouch: iphone, isMobile: iphone, deviceScaleFactor: 1 });
  await ctx.addInitScript(([l, sa]) => {
    try { localStorage.setItem('troubadour.lettering', l); localStorage.setItem('troubadour.seenIntro', '1'); } catch (e) {}
    if (sa) { Object.defineProperty(navigator, 'standalone', { get: () => true }); }
  }, [lettering, standalone]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return p;
}
async function audit(p, scene) {
  await p.evaluate(() => document.fonts && document.fonts.ready);
  await p.waitForTimeout(150);
  const found = await p.evaluate(AUDIT);
  for (const f of found) report.push({ scene, ...f });
  if (found.length) console.log(`  ${scene}: ${found.length}`);
}
const tryClick = async (p, sel, wait = 500) => { const l = p.locator(sel).first(); if (await l.count() && await l.isVisible().catch(() => false)) { await l.click().catch(() => {}); await p.waitForTimeout(wait); return true; } return false; };

const SCENES = {};
const scene = (name, fn) => { SCENES[name] = fn; };

// ---------- Website ----------
const SITE = ['index.html', 'how-to-use/', 'tutorial/', '261015_troubadour_privacy.html', 'troupe/', 'troubadour-ballade/', 'troubadour-map/', 'discovery/', 'sound-finder/'];
for (const [w, h] of [[375, 740], [800, 900], [1366, 860]]) {
  scene(`site ${w}`, async (L) => {
    for (const s of SITE) {
      const p = await open({ width: w, height: h }, { lettering: L });
      const r = await p.goto(`${base}/${s}`).catch(() => null);
      if (!r || r.status() >= 400) { await p.context().close(); continue; }
      await p.waitForTimeout(1500);
      await tryClick(p, '.os-skip, .skip, [data-skip]');
      const H = await p.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < Math.min(H, 9000); y += h * 0.9) { await p.evaluate((y) => scrollTo(0, y), y); await p.waitForTimeout(250); await audit(p, `${s} ${w}`); }
      await p.context().close();
    }
  });
}

// ---------- La Troupe player (web, computer and tablet) ----------
for (const [w, h] of [[1280, 800], [1024, 700], [900, 500]]) {
  scene(`play ${w}`, async (L) => {
    const p = await open({ width: w, height: h }, { lettering: L });
    await p.goto(`${base}/play/index.html#/troubadour`); await p.waitForTimeout(1800);
    await tryClick(p, '.os-skip');
    await audit(p, `play library ${w}`);
    await p.setInputFiles('#troubadour-input', path.join(ROOT, 'docs/recueil/werewolf.troubadour')).catch(() => {});
    await p.waitForTimeout(2500);
    await audit(p, `play library+story ${w}`);
    if (await tryClick(p, 'button:has-text("Play"):visible', 2500)) {
      await tryClick(p, '.t-oneshot .os-skip');
      await audit(p, `play table ${w}`);
      if (await tryClick(p, '[data-action="settings"]:visible', 700)) { await audit(p, `play settings ${w}`); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
      if (await tryClick(p, '[data-action="soundbox"]:visible, button:has-text("Soundbox"):visible', 700)) await audit(p, `play soundbox ${w}`);
    }
    await p.context().close();
  });
}

// ---------- Troubadour for iPhone (Home Screen app) ----------
for (const [w, h] of [[844, 390], [667, 375], [932, 430]]) {
  scene(`ios ${w}`, async (L) => {
    const p = await open({ width: w, height: h }, { lettering: L, iphone: true, standalone: true });
    await p.goto(`${base}/ios/index.html`); await p.waitForTimeout(3500);
    await tryClick(p, '.os-skip, .splash');
    await p.waitForTimeout(800);
    await audit(p, `ios library ${w}`);
    for (const t of ['Discovery', 'Recueil', 'Soundbox']) if (await tryClick(p, `button:has-text("${t}"):visible`, 900)) { await audit(p, `ios ${t} ${w}`); await tryClick(p, '.ico[aria-label="Back"]:visible, button[aria-label="Back"]:visible, [data-action="back"]:visible', 600); await p.keyboard.press('Escape'); }
    if (await tryClick(p, '[data-action="settings"]:visible, button[aria-label="Settings"]:visible', 800)) { await audit(p, `ios settings ${w}`); await p.keyboard.press('Escape'); await p.waitForTimeout(300); }
    // A story in the library, then its table.
    await p.setInputFiles('#pick-troubadour', path.join(ROOT, 'docs/recueil/werewolf.troubadour')).catch(() => {});
    await p.waitForTimeout(6000);
    await audit(p, `ios library+story ${w}`);
    await p.screenshot({ path: `/tmp/ui_ios_${w}_${L}.png` });
    if (await tryClick(p, 'button:has-text("Play"):visible', 3000)) {
      await tryClick(p, '.os-skip', 1500);
      await audit(p, `ios table ${w}`);
      await p.screenshot({ path: `/tmp/ui_ios_table_${w}_${L}.png` });
      if (await tryClick(p, '[data-action="soundbox"]:visible', 800)) await audit(p, `ios soundbox ${w}`);
      if (await tryClick(p, '[data-action="story-info"]:visible', 800)) await audit(p, `ios story info ${w}`);
    }
    await p.context().close();
  });
}

// ---------- Ballade (iPhone portrait player, computer builder) ----------
for (const [w, h, iphone] of [[390, 844, true], [360, 740, true], [1280, 800, false]]) {
  scene(`ballade ${w}`, async (L) => {
    const p = await open({ width: w, height: h }, { lettering: L, iphone, standalone: iphone });
    await p.goto(`${base}/ballade/index.html`); await p.waitForTimeout(4500);
    await tryClick(p, '.os-skip, .splash');
    await audit(p, `ballade home ${w}`);
    await p.setInputFiles('#pick-file', path.join(ROOT, 'docs/discovery/ballades/261121_the-forest-adventure.troubadour-ballade')).catch(() => {});
    await p.waitForTimeout(6000);
    await audit(p, `ballade home+tale ${w}`);
    await p.screenshot({ path: `/tmp/ui_ballade_${w}_${L}.png` });
    if (await tryClick(p, '#flow-list [data-uid]:visible, #flow-list .story:visible, #flow-list .fcard:visible', 2500)) await audit(p, `ballade story ${w}`);
    if (await tryClick(p, 'button:has-text("Play"):visible, [data-action="play"]:visible', 2500)) {
      await audit(p, `ballade player ${w}`);
      if (await tryClick(p, '.bcard:visible, .card:visible', 800)) await audit(p, `ballade card panel ${w}`);
    }
    if (await tryClick(p, '[data-action="settings"]:visible, button[aria-label="Settings"]:visible', 800)) await audit(p, `ballade settings ${w}`);
    await p.context().close();
  });
}

// ---------- Map (iPhone landscape player, computer editor) ----------
for (const [w, h, iphone] of [[844, 390, true], [1440, 860, false], [1100, 700, false]]) {
  scene(`map ${w}`, async (L) => {
    const p = await open({ width: w, height: h }, { lettering: L, iphone, standalone: iphone });
    await p.goto(`${base}/map/index.html`); await p.waitForTimeout(2500);
    await tryClick(p, '.os-skip, .splash');
    await audit(p, `map library ${w}`);
    await p.setInputFiles('#pick-file', ROOT + '/docs/discovery/maps/261117_the_four_lands.troubadour-map').catch(() => {});
    let uid = null;
    for (let t = 0; t < 120 && !uid; t++) { uid = await p.evaluate(async () => { try { const l = await window.MapDB.list(); return l.length ? l[0].uid : null; } catch (e) { return null; } }); if (!uid) await p.waitForTimeout(500); }
    await audit(p, `map library+map ${w}`);
    if (uid) {
      if (!iphone) {
        await p.evaluate((u) => { location.hash = `#/edit/${u}/0`; }, uid); await p.waitForTimeout(3500);
        await audit(p, `map editor ${w}`);
        await p.mouse.click(Math.round(w * 0.67), Math.round(h * 0.67)); await p.waitForTimeout(500);
        await audit(p, `map editor selection ${w}`);
        if (await tryClick(p, '[data-tool="places"]:visible, button:has-text("Places"):visible', 700)) await audit(p, `map editor places ${w}`);
        if (await tryClick(p, '[data-action="settings"]:visible, .tb-settings:visible', 700)) { await audit(p, `map editor settings ${w}`); await p.keyboard.press('Escape'); }
      }
      await p.evaluate((u) => { location.hash = `#/play/${u}/0`; }, uid); await p.waitForTimeout(3500);
      await audit(p, `map player ${w}`);
    }
    await p.context().close();
  });
}

// ---------- Recueil and Story builder ----------
for (const [w, h] of [[1366, 860], [390, 800]]) {
  scene(`recueil ${w}`, async (L) => {
    const p = await open({ width: w, height: h }, { lettering: L });
    await p.goto(`${base}/troupe/#recueil`); await p.waitForTimeout(2500);
    await audit(p, `recueil ${w}`);
    if (await tryClick(p, '.tale:visible, .card:visible, article:visible', 1200)) await audit(p, `recueil tale ${w}`);
    await p.context().close();
  });
}
scene('builder', async (L) => {
  const p = await open({ width: 1366, height: 860 }, { lettering: L });
  await p.goto(`${base}/play/index.html#/troubadour`); await p.waitForTimeout(1800);
  await tryClick(p, '.os-skip');
  if (await tryClick(p, 'button:has-text("New story"):visible, button:has-text("Build"):visible, [data-action="new"]:visible', 1500)) await audit(p, 'builder new');
  await p.context().close();
});

for (const L of ['taverne', 'runes']) {
  for (const [name, fn] of Object.entries(SCENES)) {
    if (ONLY && !name.startsWith(ONLY)) continue;
    console.log(`${name} (${L})`);
    try { await fn(L); } catch (e) { console.log('  error', e.message.split('\n')[0]); }
  }
}
await browser.close(); server.close();
fs.writeFileSync(path.join(HERE, 'report.json'), JSON.stringify(report, null, 1));
const groups = {};
for (const r of report) { const k = `${r.kind} | ${r.where} | ${r.text}`; (groups[k] ||= []).push(r.scene); }
for (const [k, s] of Object.entries(groups)) console.log(k, '  <-', [...new Set(s)].slice(0, 3).join('; '));
console.log(`${Object.keys(groups).length} distinct, page errors: ${errors.length}`);
process.exit(Object.keys(groups).length ? 1 : 0);
