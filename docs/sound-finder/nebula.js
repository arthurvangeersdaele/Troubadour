/* Troubadour Sound finder: the nebula of places.
 *
 * A small 2D physics engine and the scene it drives.
 *
 *   Lines     Golden lines of life cross the nebula. Each is a cubic Bézier whose control points drift slowly
 *             (several sine waves, never in step), and carries 3 to 5 ghost lines that sway around it.
 *   Pinned    Some places live where two lines cross: each frame the crossing is found again and the place
 *             follows it (a kinematic body). Their ring opens where the two lines pass under it.
 *   Shapes    A body is its orb (a circle) and its name (a flat capsule under it), so names never overlap either.
 *   Free      The other places are dynamic bodies. Each is held by the gravity of its home (Newton's law,
 *             softened near the centre), pushed by every other body it touches (elastic impulses, the pinned
 *             ones having infinite mass), slowed by a light drag, and bounced by the edges of the box.
 *   Hand      Any place can be grabbed and thrown: while held it follows the finger on a stiff spring; let go,
 *             it keeps the finger's speed, bounces on the edges, then the gravity of its home brings it back.
 *             A press that does not move is a tap: it opens the place.
 *
 * Ellipse   On a wide box the world is an ellipse, like a field of view: its edge is the wall, homes are drawn into
 *             it (square to disc), and the nebula fades into the page around it.
 * The world is in CSS pixels of the box. Positions of lines and homes are given from 0 to 1 on a wide box;
 * a box taller than wide (a phone held upright) swaps x and y, so the same nebula stands up.
 * Fixed time step of 1/120 s; the loop sleeps when the box is hidden, off screen, or the page is in the
 * background. With reduced motion, nothing moves by itself: lines stay still and bodies only move by hand.
 */
(function () {
  'use strict';
  const TAU = Math.PI * 2, STEP = 1 / 120;

  /* ---------------- Vector helpers ---------------- */
  const bez = (p, t) => {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]];
  };
  function segCross(p1, p2, p3, p4) {
    const d = (p1[0] - p2[0]) * (p3[1] - p4[1]) - (p1[1] - p2[1]) * (p3[0] - p4[0]);
    if (!d) return null;
    const t = ((p1[0] - p3[0]) * (p3[1] - p4[1]) - (p1[1] - p3[1]) * (p3[0] - p4[0])) / d;
    const u = -((p1[0] - p2[0]) * (p1[1] - p3[1]) - (p1[1] - p2[1]) * (p1[0] - p3[0])) / d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]), t, u] : null;
  }
  // A seeded random, so the nebula is the same at each visit.
  function rng(seed) { return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  /* ---------------- The physics world ---------------- */
  class World {
    constructor(opts) {
      this.w = 1; this.h = 1;
      this.bodies = [];
      this.G = opts.G || 3.6e7;        // strength of a home's gravity (px³/s²): about 400 px/s² at 300 px
      this.soft = opts.soft || 90;     // softening radius: near home the pull is a soft spring, not a spike
      this.drag = opts.drag || 4;      // speed lost per second (1/s): a throw settles in about two seconds
      this.bounce = opts.bounce || .78;// restitution on edges and between bodies
      this.maxV = opts.maxV || 2600;
    }
    add(b) { this.bodies.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, r: 30, m: 1, pinned: false, held: false, hx: 0, hy: 0, tx: 0, ty: 0, parts: [{ ox: 0, oy: 0, h: 0, r: 30 }], ext: { l: 30, r: 30, t: 30, b: 30 } }, b)); return this.bodies[this.bodies.length - 1]; }
    step(dt) {
      const B = this.bodies;
      for (const b of B) {
        if (b.held) {                           // a stiff critically damped spring to the finger
          const k = 900, c = 2 * Math.sqrt(k);
          b.vx += (k * (b.hx - b.x) - c * b.vx) * dt; b.vy += (k * (b.hy - b.y) - c * b.vy) * dt;
        } else if (b.pinned) {                  // kinematic: glides to the crossing it lives on
          const nx = b.x + (b.tx - b.x) * Math.min(1, dt * 9), ny = b.y + (b.ty - b.y) * Math.min(1, dt * 9);
          b.vx = (nx - b.x) / dt; b.vy = (ny - b.y) / dt; b.x = nx; b.y = ny; continue;
        } else {                                // Newton: a = G·d / (|d|² + s²)^(3/2), towards home
          const dx = b.tx - b.x, dy = b.ty - b.y, q = dx * dx + dy * dy + this.soft * this.soft, f = this.G / (q * Math.sqrt(q));
          b.vx += dx * f * dt; b.vy += dy * f * dt;
          const k = Math.exp(-this.drag * dt); b.vx *= k; b.vy *= k;
        }
        const v = Math.hypot(b.vx, b.vy); if (v > this.maxV) { b.vx *= this.maxV / v; b.vy *= this.maxV / v; }
        b.x += b.vx * dt; b.y += b.vy * dt;
      }
      // Bodies touching: separate them, then exchange momentum along the normal of contact (pinned: infinite mass).
      for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
        const a = B[i], b = B[j], c = contact(a, b);
        if (!c) continue;
        const { nx, ny, over } = c;
        const ia = a.pinned && !a.held ? 0 : 1 / a.m, ib = b.pinned && !b.held ? 0 : 1 / b.m, it = ia + ib;
        if (!it) continue;
        a.x -= nx * over * ia / it; a.y -= ny * over * ia / it; b.x += nx * over * ib / it; b.y += ny * over * ib / it;
        const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (rv < 0) { const jn = -(1 + this.bounce) * rv / it; a.vx -= jn * ia * nx; a.vy -= jn * ia * ny; b.vx += jn * ib * nx; b.vy += jn * ib * ny; }
      }
      // The edges: an ellipse (wide boxes) or the box itself.
      if (this.ellipse) for (const b of B) {
        if (b.pinned && !b.held) continue;
        const cx = this.w / 2, cy = this.h / 2, a = cx - Math.max(b.ext.l, b.ext.r), c = cy - Math.max(b.ext.t, b.ext.b);
        const dx = b.x - cx, dy = b.y - cy, e = (dx * dx) / (a * a) + (dy * dy) / (c * c);
        if (e <= 1) continue;
        const k = 1 / Math.sqrt(e); b.x = cx + dx * k; b.y = cy + dy * k;       // back onto the wall
        let nx = dx / (a * a), ny = dy / (c * c); const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
        const vn = b.vx * nx + b.vy * ny; if (vn > 0) { b.vx -= (1 + this.bounce) * vn * nx; b.vy -= (1 + this.bounce) * vn * ny; }
      }
      else for (const b of B) {
        if (b.pinned && !b.held) continue;
        const L = b.ext.l, R = b.ext.r, T = b.ext.t, D = b.ext.b;
        if (b.x < L) { b.x = L; if (b.vx < 0) b.vx = -b.vx * this.bounce; }
        if (b.x > this.w - R) { b.x = this.w - R; if (b.vx > 0) b.vx = -b.vx * this.bounce; }
        if (b.y < T) { b.y = T; if (b.vy < 0) b.vy = -b.vy * this.bounce; }
        if (b.y > this.h - D) { b.y = this.h - D; if (b.vy > 0) b.vy = -b.vy * this.bounce; }
      }
    }
  }

  /* Shapes: each part is a horizontal segment of half length h with a radius r, at (ox, oy) from the body (a circle
     is a segment of length 0). The gap between two such parts is simple: along x, what is left after both half
     lengths; along y, the difference of heights. The deepest overlap of all pairs of parts is the contact. */
  function contact(a, b) {
    let best = null;
    for (const p of a.parts) for (const q of b.parts) {
      const ax = a.x + p.ox, ay = a.y + p.oy, bx = b.x + q.ox, by = b.y + q.oy;
      const dx = bx - ax, gx = Math.abs(dx) - p.h - q.h, vx = gx > 0 ? Math.sign(dx) * gx : 0, vy = by - ay;
      const d = Math.hypot(vx, vy), over = p.r + q.r - d;
      if (over <= 0 || (best && over <= best.over)) continue;
      const n = d > .001 ? [vx / d, vy / d] : (Math.abs(dx) > .001 ? [Math.sign(dx), 0] : [0, 1]);
      best = { nx: n[0], ny: n[1], over };
    }
    return best;
  }

  /* ---------------- Lines of life ---------------- */
  // A line: four control points (0..1) and, for each, three slow waves that make it breathe.
  function makeLine(ctrl, seed) {
    const r = rng(seed);
    return {
      ctrl, waves: ctrl.map(() => Array.from({ length: 3 }, () => ({ ax: (r() - .5) * .05, ay: (r() - .5) * .07, f: .03 + r() * .07, ph: r() * TAU }))),
      ghosts: Array.from({ length: 3 + Math.floor(r() * 3) }, () => ({ off: (r() < .5 ? -1 : 1) * (5 + r() * 16), amp: 4 + r() * 10, f: .05 + r() * .12, ph: r() * TAU, k: 1 + Math.floor(r() * 3), alpha: .08 + r() * .14 })),
      pts: [], norms: []
    };
  }
  const N = 72; // samples along a line
  function sampleLine(L, t, w, h, swap, still) {
    const P = L.ctrl.map((c, i) => {
      let x = c[0], y = c[1];
      if (!still) for (const v of L.waves[i]) { x += v.ax * Math.sin(TAU * v.f * t + v.ph); y += v.ay * Math.sin(TAU * v.f * t + v.ph * 1.7); }
      return swap ? [y * w, x * h] : [x * w, y * h];
    });
    L.pts.length = 0; L.norms.length = 0;
    for (let i = 0; i <= N; i++) L.pts.push(bez(P, i / N));
    for (let i = 0; i <= N; i++) {
      const a = L.pts[Math.max(0, i - 1)], b = L.pts[Math.min(N, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1;
      L.norms.push([-dy / d, dx / d]);
    }
  }
  function crossings(A, B) {
    const out = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const c = segCross(A.pts[i], A.pts[i + 1], B.pts[j], B.pts[j + 1]);
      if (c) out.push({ x: c[0], y: c[1], ia: i, ib: j });
    }
    return out;
  }
  const angleAt = (L, i) => { const a = L.pts[i], b = L.pts[i + 1]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };

  /* ---------------- The scene ---------------- */
  function mount(box, opt) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const canvas = document.createElement('canvas'); canvas.className = 'neb-lines'; canvas.setAttribute('aria-hidden', 'true');
    const layer = document.createElement('div'); layer.className = 'neb-places'; layer.setAttribute('role', 'group'); layer.setAttribute('aria-label', opt.label || 'Places');
    box.append(canvas, layer);
    const ctx = canvas.getContext('2d');
    const world = new World({});
    const lines = opt.lines.map((c, i) => makeLine(c, 101 + i * 17));
    let W = 0, H = 0, swap = false, dpr = 1, col = {}, sel = null, t0 = performance.now() / 1000, acc = 0, last = 0, raf = 0, awake = true, visible = true;

    const els = opt.places.map(p => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'pl' + (p.pin ? ' pinned' : ''); b.dataset.kit = p.id;
      b.setAttribute('aria-label', p.title + (p.pin ? ', where two lines of life cross' : ''));
      b.innerHTML = `<span class="orb"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p.glyph}"/></svg></span><span class="lab">${p.short}</span>`;
      layer.append(b);
      return b;
    });
    const bodies = opt.places.map((p, i) => world.add({ id: p.id, pinned: !!p.pin, pin: p.pin, home: p.home, el: els[i], m: 1 }));

    // Theme colours may be written as light-dark(…): a probe element turns them into plain rgb for the canvas.
    const probe = document.createElement('i'); probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden'; box.append(probe);
    const resolve = (v, fb) => { probe.style.color = ''; probe.style.color = `var(${v})`; const c = getComputedStyle(probe).color; return c && c !== 'rgba(0, 0, 0, 0)' ? c : fb; };
    function readColours() { col = { gold: resolve('--gold', '#FFC23A'), hot: resolve('--gold-hot', '#FFDE8A') }; }
    function resize() {
      const r = box.getBoundingClientRect(); if (!r.width) return;
      const oldW = W, oldH = H;
      W = r.width; H = r.height; swap = H > W * 1.15; dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      world.w = W; world.h = H; world.ellipse = !swap && W >= 640; box.classList.toggle('ellipse', world.ellipse);
      const small = W < 640, orb = small ? 23 : 26, labY = small ? 36 : 40, labR = small ? 10 : 11;
      world.G = small ? 1.6e7 : 3.6e7; world.soft = small ? 70 : 90;
      for (const b of bodies) {
        const hw = (b.el.querySelector('.lab').offsetWidth || 60) / 2;
        b.r = orb + 8; b.ring = orb + 9;
        b.parts = [{ ox: 0, oy: 0, h: 0, r: orb + 8 }, { ox: 0, oy: labY, h: Math.max(0, hw - labR + 2), r: labR + 3 }];
        b.ext = { l: Math.max(orb + 6, hw + 4), r: Math.max(orb + 6, hw + 4), t: orb + 6, b: labY + labR + 4 };
        let [hx, hy] = swap ? [b.home[1], b.home[0]] : b.home;
        if (world.ellipse) {   // square to disc, then a little inside the wall
          const u = 2 * hx - 1, v = 2 * hy - 1, k = .84;
          hx = .5 + k * u * Math.sqrt(1 - v * v / 2) / 2; hy = .5 + k * v * Math.sqrt(1 - u * u / 2) / 2;
        }
        b.tx = hx * W; b.ty = hy * H;
        if (!oldW) { b.x = b.tx; b.y = b.ty; } else { b.x *= W / oldW; b.y *= H / oldH; }
      }
      readColours(); frame(true);
    }

    // Pinned places: the crossing of their two lines nearest to where they are.
    function track(first) {
      for (const b of bodies) {
        if (!b.pinned) continue;
        const cs = crossings(lines[b.pin[0]], lines[b.pin[1]]);
        if (!cs.length) continue;
        const near = cs.reduce((m, c) => { const d = (c.x - (first ? b.tx : b.x)) ** 2 + (c.y - (first ? b.ty : b.y)) ** 2; return d < m.d ? { c, d } : m; }, { c: cs[0], d: Infinity }).c;
        b.tx = near.x; b.ty = near.y; b.cross = near;
        if (first) { b.x = near.x; b.y = near.y; }
      }
    }

    function draw() {
      for (const b of bodies) b.el.style.transform = `translate(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px)`;
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const t = now();
      for (const L of lines) {
        // ghosts first, swaying around their line
        for (const g of L.ghosts) {
          ctx.beginPath();
          for (let i = 0; i <= N; i++) {
            const s = i / N, o = g.off + (reduce ? 0 : g.amp * Math.sin(TAU * (g.f * t + g.k * s) + g.ph)) * Math.sin(Math.PI * s);
            const x = L.pts[i][0] + L.norms[i][0] * o, y = L.pts[i][1] + L.norms[i][1] * o;
            i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
          ctx.strokeStyle = col.gold; ctx.globalAlpha = g.alpha; ctx.lineWidth = .8; ctx.stroke();
        }
        ctx.beginPath(); L.pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.strokeStyle = col.gold; ctx.globalAlpha = .1; ctx.lineWidth = 10; ctx.stroke();
        ctx.globalAlpha = .7; ctx.lineWidth = 1.6; ctx.stroke();
      }
      // The collar of a pinned place: its ring opens where each line passes under it, a bright bead at each gap.
      for (const b of bodies) {
        if (!b.pinned || !b.cross) continue;
        const on = b.id === sel, R = b.ring, a1 = angleAt(lines[b.pin[0]], b.cross.ia), a2 = angleAt(lines[b.pin[1]], b.cross.ib);
        const gaps = [a1, a1 + Math.PI, a2, a2 + Math.PI].map(a => (a % TAU + TAU) % TAU).sort((x, y) => x - y), gap = .24;
        ctx.globalAlpha = on ? 1 : .85; ctx.strokeStyle = on ? col.hot : col.gold; ctx.lineWidth = on ? 2.4 : 1.6;
        for (let i = 0; i < 4; i++) {
          const s = gaps[i] + gap, e = (i < 3 ? gaps[i + 1] : gaps[0] + TAU) - gap;
          if (e > s) { ctx.beginPath(); ctx.arc(b.x, b.y, R, s, e); ctx.stroke(); }
        }
        ctx.fillStyle = col.hot;
        for (const a of gaps) { ctx.beginPath(); ctx.arc(b.x + Math.cos(a) * R, b.y + Math.sin(a) * R, on ? 2.6 : 2, 0, TAU); ctx.fill(); }
      }
      ctx.globalAlpha = 1;
    }

    const now = () => reduce ? 0 : performance.now() / 1000 - t0;
    function frame(force) {
      const t = now();
      for (const L of lines) sampleLine(L, t, W, H, swap, reduce);
      if (force) track(!bodies.some(b => b.cross));
      else track(false);
      draw();
    }
    function loop(ms) {
      raf = 0; if (!awake || !visible || !W) return;
      const dt = last ? Math.min(.05, (ms - last) / 1000) : STEP; last = ms; acc += dt;
      for (const L of lines) sampleLine(L, now(), W, H, swap, reduce);
      track(false);
      while (acc >= STEP) { world.step(STEP); acc -= STEP; }
      draw();
      // With reduced motion the loop runs only while something still moves.
      if (!reduce || bodies.some(b => b.held || Math.abs(b.vx) + Math.abs(b.vy) > 2 || Math.hypot(b.x - b.tx, b.y - b.ty) > 1)) raf = requestAnimationFrame(loop);
    }
    const wake = () => { if (!raf && awake && visible) { last = 0; raf = requestAnimationFrame(loop); } };

    /* ---------- Hand: grab, throw, or tap ---------- */
    let hand = null;
    layer.addEventListener('pointerdown', e => {
      const el = e.target.closest('.pl'); if (!el || e.button > 0) return;
      const b = bodies.find(x => x.el === el), r = box.getBoundingClientRect();
      hand = { b, id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, trail: [[e.clientX - r.left, e.clientY - r.top, e.timeStamp]] };
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    });
    layer.addEventListener('pointermove', e => {
      if (!hand || e.pointerId !== hand.id) return;
      const r = box.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (!hand.moved && Math.hypot(e.clientX - hand.x0, e.clientY - hand.y0) > 6) { hand.moved = true; hand.b.held = true; hand.b.el.classList.add('held'); }
      if (hand.moved) { hand.b.hx = x; hand.b.hy = y; hand.trail.push([x, y, e.timeStamp]); if (hand.trail.length > 6) hand.trail.shift(); e.preventDefault(); wake(); }
    });
    const release = e => {
      if (!hand || e.pointerId !== hand.id) return;
      const { b, moved, trail } = hand; hand = null;
      if (!moved) return; // a tap: the click opens the place
      b.held = false; b.el.classList.remove('held');
      const a = trail[0], z = trail[trail.length - 1], dt = Math.max(16, z[2] - a[2]) / 1000;
      b.vx = (z[0] - a[0]) / dt; b.vy = (z[1] - a[1]) / dt;
      // The click after a throw must not open the place.
      const kill = ev => { ev.stopPropagation(); ev.preventDefault(); };
      b.el.addEventListener('click', kill, { capture: true, once: true }); setTimeout(() => b.el.removeEventListener('click', kill, { capture: true }), 300);
      wake();
    };
    layer.addEventListener('pointerup', release); layer.addEventListener('pointercancel', release);
    layer.addEventListener('click', e => { const el = e.target.closest('.pl'); if (el) opt.onPick && opt.onPick(el.dataset.kit); });

    /* ---------- Sleep and wake ---------- */
    const onSize = () => { resize(); wake(); };
    const ro = window.ResizeObserver ? new ResizeObserver(onSize) : { observe() { addEventListener('resize', onSize); }, disconnect() { removeEventListener('resize', onSize); } }; ro.observe(box);
    const io = window.IntersectionObserver ? new IntersectionObserver(es => { visible = es.some(x => x.isIntersecting); wake(); }) : { observe() {}, disconnect() {} }; io.observe(box);
    const vis = () => { awake = !document.hidden; wake(); }; document.addEventListener('visibilitychange', vis);
    const theme = new MutationObserver(() => { readColours(); frame(); }); theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-mode'] });
    resize(); wake();

    return {
      select(id) { sel = id; els.forEach(e => e.classList.toggle('on', e.dataset.kit === id)); frame(); },
      focus(id) { const e = els.find(x => x.dataset.kit === id); e && e.focus({ preventScroll: true }); },
      wake, world, destroy() { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); theme.disconnect(); document.removeEventListener('visibilitychange', vis); canvas.remove(); layer.remove(); }
    };
  }

  window.Nebula = { mount, World };
})();
