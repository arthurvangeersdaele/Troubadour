/* Text audit, run inside a page: text that spills out of its box, and labels that break onto two lines.
 * Returns a list of { kind, where, text }. Used by tests/ui/text.mjs. */
(() => {
  const out = [];
  const seen = new Set();
  const vis = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    }
    return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
  };
  const where = (el) => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 4; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { s += '#' + e.id; parts.unshift(s); break; }
      const c = [...e.classList].slice(0, 2).join('.');
      if (c) s += '.' + c;
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  // Labels: short texts that must stay on one line.
  const LABEL_TAG = /^(BUTTON|KBD|SELECT)$/;
  const LABEL_CLASS = /(^|[-_])(btn|chip|chips|tag|tags|badge|pill|kbd|edition|medal|seg|tab|tabs|loop|kind|count)([-_]|$)/;
  const isLabelEl = (e) => LABEL_TAG.test(e.tagName) || ['button', 'tab'].includes(e.getAttribute('role')) ||
    [...e.classList].some((c) => LABEL_CLASS.test(c)) || (e.parentElement && [...e.parentElement.classList].some((c) => /(^|-)seg(-|$)/.test(c)));
  // A card-like button (several blocks inside: a name and a line about it) may run on several lines: only its own words count.
  const cardLike = (e) => [...e.children].filter((c) => /^(block|flex|grid)$/.test(getComputedStyle(c).display)).length >= 2;
  const isLabel = (el) => {
    for (let e = el, depth = 0; e && e !== document.body && depth < 4; e = e.parentElement, depth++) {
      if (isLabelEl(e)) return cardLike(e) && e !== el ? null : e;
    }
    return null;
  };

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const text = n.nodeValue.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const el = n.parentElement;
    if (!el || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|OPTION|TITLE|svg|text|tspan)$/i.test(el.tagName) || el.closest('svg')) continue;
    if (!vis(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
    if (!rects.length) continue;
    // 1. Spill: the text goes past the nearest box that draws something (or clips), unless that box rolls or cuts with an ellipsis.
    const tr = range.getBoundingClientRect();
    let box = el;
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { box = e; break; }
      if (cs.display !== 'inline' && cs.display !== 'contents') {
        const bg = cs.backgroundColor !== 'rgba(0, 0, 0, 0)' || cs.borderTopWidth !== '0px' || cs.borderLeftWidth !== '0px';
        if (bg) { box = e; break; }
      }
    }
    const br = box.getBoundingClientRect();
    const bcs = getComputedStyle(box);
    const ecs = getComputedStyle(el);
    const scrolls = /(auto|scroll)/.test(bcs.overflowX + bcs.overflowY);
    const ellipsis = (e) => { const c = getComputedStyle(e); return c.textOverflow === 'ellipsis' || (c.webkitLineClamp && c.webkitLineClamp !== 'none'); };
    let cut = false;
    for (let e = el; e && e !== box.parentElement; e = e.parentElement) if (ellipsis(e)) cut = true;
    const rolls = !!el.closest('[class*="roll"], [class*="marquee"], [data-roll], .rolling');
    const padL = parseFloat(bcs.borderLeftWidth), padR = parseFloat(bcs.borderRightWidth);
    // Up and down, the glyph box may pass a tight line height a little: only more than a third of a letter counts.
    const fs = parseFloat(ecs.fontSize) || 16;
    const over = tr.right - (br.right - padR) > 1.5 || (br.left + padL) - tr.left > 1.5 || tr.bottom - br.bottom > fs / 3 || br.top - tr.top > fs / 3;
    if (over && !scrolls && !cut && !rolls) {
      const key = 'spill|' + where(el) + '|' + text.slice(0, 40);
      if (!seen.has(key)) { seen.add(key); out.push({ kind: 'spill', where: where(el), text: text.slice(0, 60), box: where(box) }); }
    }
    // 2. Two lines in a label.
    const lab = isLabel(el);
    if (lab && rects.length > 0) {
      const tops = new Set(rects.map((r) => Math.round(r.top / 4)));
      const lines = [...range.getClientRects()].length > 1 && tops.size > 1;
      if (lines) {
        const key = 'wrap|' + where(el) + '|' + text.slice(0, 40);
        if (!seen.has(key)) { seen.add(key); out.push({ kind: 'wrap', where: where(lab), text: text.slice(0, 60) }); }
      }
    }
  }
  return out;
})();
