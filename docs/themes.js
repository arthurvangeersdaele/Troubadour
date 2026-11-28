/* Troubadour themes, shared by the web player, Troubadour for iPhone and the Compagnie pages.
 *
 * Four everyday themes, plus six limited editions offered until 31 December 2026. Choosing a limited
 * edition before then collects it on this device ('troubadour.themes'), and a collected theme stays for good.
 * From 1 January 2027, the limited editions nobody collected here are no longer offered.
 * The same rule lives in the Android app (settings/AppSettings.kt). Colours: play/style.css.
 */
(function (global) {
  'use strict';
  const KEY = 'troubadour.themes';
  const END = new Date(2027, 0, 1); // local midnight, the night of 31 December 2026
  const THEMES = [
    { id: 'obsidian', label: 'Obsidian' },
    { id: 'parchment', label: 'Parchment' },
    { id: 'blood', label: 'Blood' },
    { id: 'divination', label: 'Divination' },
    { id: 'pumpkin', label: 'Pumpkin', special: true },
    { id: 'santa', label: 'Santa', special: true },
    { id: 'pride', label: 'Pride', special: true },
    { id: 'dragonfire', label: 'Dragonfire', special: true },
    { id: 'abyss', label: 'Abyss', special: true },
    { id: 'excalibur', label: 'Excalibur', special: true },
  ];

  function collected() {
    try { return (JSON.parse(localStorage.getItem(KEY) || '{}').collected) || []; } catch (e) { return []; }
  }
  const open = () => new Date() < END;
  const has = (id) => collected().includes(id);

  /** Marks a limited edition as kept on this device (only while it is offered). */
  function collect(id) {
    const t = THEMES.find((x) => x.id === id);
    if (!t || !t.special || has(id) || !open()) return;
    try { localStorage.setItem(KEY, JSON.stringify({ collected: collected().concat(id) })); } catch (e) { /* private mode */ }
  }

  /** The themes to show in Settings, with { special, collected }. */
  function list() {
    const o = open();
    return THEMES.filter((t) => !t.special || o || has(t.id)).map((t) => Object.assign({}, t, { collected: !!t.special && has(t.id) }));
  }

  /** The theme to apply: a limited edition no longer offered here falls back to Obsidian. */
  function resolve(id) {
    return list().some((t) => t.id === id) ? id : 'obsidian';
  }

  const NOTE_OPEN = 'Gold medal themes are limited editions. Choose one before 31 December 2026 and it stays yours on this device for good.';
  const NOTE_AFTER = 'Gold medal themes are the limited editions you collected in 2026.';
  function note() { return open() ? NOTE_OPEN : (list().some((t) => t.special) ? NOTE_AFTER : ''); }

  /* ---------- Lettering: Taverne (the default) or Runes, the same in every app (shared/fonts.css) ---------- */
  const LETTER_KEY = 'troubadour.lettering';
  const LETTERINGS = [
    { id: 'taverne', label: 'Taverne', font: "'Grenze Troubadour'", note: 'Medieval titles, easy to read' },
    { id: 'runes', label: 'Runes', font: "'Tektur'", note: 'Carved titles, a game of runes' },
  ];
  function lettering() { try { const v = localStorage.getItem(LETTER_KEY); return LETTERINGS.some((l) => l.id === v) ? v : 'taverne'; } catch (e) { return 'taverne'; } }
  function applyLettering(v) {
    const root = document.documentElement;
    if ((v || lettering()) === 'runes') root.dataset.letter = 'runes'; else delete root.dataset.letter;
  }
  function setLettering(v) {
    try { localStorage.setItem(LETTER_KEY, v); } catch (e) { /* private mode */ }
    applyLettering(v);
    try { window.dispatchEvent(new CustomEvent('troubadour-lettering', { detail: v })); } catch (e) { /* old browser */ }
  }
  applyLettering();
  // Changed in another tab or app of the site: followed here.
  try { window.addEventListener('storage', (e) => { if (e.key === LETTER_KEY) { applyLettering(); try { window.dispatchEvent(new CustomEvent('troubadour-lettering', { detail: lettering() })); } catch (x) { /* */ } } }); } catch (e) { /* */ }
  /** The Lettering choice, under the themes of a Settings page (made once, kept up to date). */
  function renderLettering(after) {
    if (!after || !after.parentNode) return;
    let wrap = after.parentNode.querySelector('.lettering');
    if (!wrap) {
      const h = document.createElement('p');
      h.className = 'lettering-h';
      h.textContent = 'Lettering';
      wrap = document.createElement('div');
      wrap.className = 'lettering';
      wrap.setAttribute('role', 'radiogroup');
      wrap.setAttribute('aria-label', 'Lettering');
      LETTERINGS.forEach((l) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.dataset.v = l.id;
        const big = document.createElement('b');
        big.textContent = 'Troubadour';
        big.style.fontFamily = l.font;
        const small = document.createElement('small');
        small.textContent = `${l.label}: ${l.note}`;
        b.append(big, small);
        b.addEventListener('click', () => { setLettering(l.id); paint(); });
        wrap.append(b);
      });
      after.after(h, wrap);
    }
    const paint = () => wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.v === lettering())));
    paint();
  }

  /** Paints the theme buttons into `box` (a .themes row), each with its swatch. `onPick(id)` saves the choice. */
  function render(box, current, onPick) {
    box.textContent = '';
    list().forEach((t) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `theme${t.special ? ' special' : ''}`;
      b.setAttribute('role', 'radio');
      b.dataset.v = t.id;
      b.setAttribute('aria-checked', String(t.id === current));
      if (t.special) b.title = t.collected ? `${t.label}: limited edition, collected` : `${t.label}: limited edition until 31 December 2026`;
      const sw = document.createElement('div');
      sw.className = 'swatch';
      sw.dataset.theme = t.id;
      sw.dataset.mode = document.documentElement.dataset.mode || 'dark';
      sw.style.background = 'var(--bg)';
      ['--music', '--amb', '--evt'].forEach((c, n) => {
        const i = document.createElement('i');
        i.style.background = `var(${c})`;
        i.style.width = `${[70, 100, 45][n]}%`;
        sw.append(i);
      });
      if (t.special) {
        const m = document.createElement('span');
        m.className = 'medal';
        m.setAttribute('aria-hidden', 'true');
        sw.append(m);
      }
      const name = document.createElement('span');
      name.textContent = t.label;
      b.append(sw, name);
      b.addEventListener('click', () => { collect(t.id); onPick(t.id); });
      box.append(b);
    });
    let n = box.parentNode && box.parentNode.querySelector('.theme-note');
    const text = note();
    if (text) {
      if (!n) { n = document.createElement('p'); n.className = 'theme-note'; box.after(n); }
      n.textContent = text;
    } else if (n) n.remove();
    renderLettering(box.parentNode.querySelector('.theme-note') || box);
    const on = box.querySelector('[aria-checked="true"]');
    if (on && on.scrollIntoView && box.scrollWidth > box.clientWidth) {
      box.scrollLeft = Math.max(0, on.offsetLeft - box.clientWidth / 2 + on.clientWidth / 2);
    }
  }

  // Collect the theme already in use (chosen before this file existed).
  try { const s = JSON.parse(localStorage.getItem('troubadour.settings') || '{}'); if (s.theme) collect(s.theme); } catch (e) { /* none */ }

  global.TroubadourThemes = { THEMES, END, list, resolve, collect, render, note, open, lettering, setLettering, applyLettering, LETTERINGS };
})(window);
