// The winter look: falling snow that settles on covers, cards and the big name. The store only loads this file while the switch in admin is on
(() => {
  const css = document.createElement('style');
  css.textContent = `body.winter{--mute:#a8b5c6}
.winter #glow i{filter:blur(100px) saturate(.95)}.winter #glow i.on{opacity:.3}
.winter #glow::after{content:"";position:absolute;inset:0;background:radial-gradient(circle at 24% 22%,#7fb4f238,#0000 46%),radial-gradient(circle at 78% 30%,#c4dcf82e,#0000 44%),linear-gradient(#0c1a2c5c,#0d1c2f8c)}
.winter :is(.tag,.pay){background:linear-gradient(#fff,#d5e6f8)}
#snowfall{position:fixed;left:0;top:0;width:100vw;height:100vh;height:100lvh;z-index:6;pointer-events:none}
#caps{position:absolute;left:0;top:0;right:0;height:0;z-index:2;overflow-x:clip;overflow-y:visible;pointer-events:none;transition:opacity .4s}.out #caps{opacity:0}
#caps canvas,#name canvas{position:absolute;left:0;top:0;pointer-events:none;max-width:none}
#bank{height:26px;margin-top:84px;pointer-events:none}`;
  document.head.append(css); document.body.classList.add('winter');
  const layer = document.createElement('div'), bank = document.createElement('div'); layer.id = 'caps'; bank.id = 'bank';
  layer.setAttribute('aria-hidden', 'true'); bank.setAttribute('aria-hidden', 'true'); document.body.append(bank, layer);

  const STEP = 3, PAD = 8, dpr = Math.min(2, devicePixelRatio || 1), caps = new Map(), kept = {};
  const rnd = (a, b) => a + Math.random() * (b - a), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  // soft random hills
  const hills = (n, size) => { const k = Math.ceil(n / size) + 3, p = Array.from({ length: k }, Math.random), o = Math.random(); return i => { const x = i / size + o, a = Math.floor(x), t = x - a, s = t * t * (3 - 2 * t); return p[a] * (1 - s) + p[a + 1] * s; }; };

  // how deep the snow gets on each kind of thing
  const DEPTH = [['.card img', 25], ['.product .frame', 31], ['.hear', 21], ['.screen', 25], ['.review', 18], ['.wipe', 25], ['#photo', 29], ['.drop .pic img', 26], ['.every', 26], ['#like img', 16], ['#bank', 74]];

  // one patch of snow. base is the edge it lies on, goal is how deep it can get there, h is how deep it is now
  function patch(w, base, goal, drip, tall, level) {
    const cv = document.createElement('canvas'), c = cv.getContext('2d'), H = Math.ceil(tall);
    cv.width = Math.ceil((w + PAD * 2) * dpr); cv.height = Math.ceil(H * dpr); cv.style.width = w + PAD * 2 + 'px'; cv.style.height = H + 'px';
    return { cv, c, w, H, base, goal, drip, h: goal.map(g => g * level), drawn: 0 };
  }
  function draw(p, up) {
    const { c, base, h, goal, drip } = p, n = h.length; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, p.w + PAD * 2, p.H);
    let i = 0;
    while (i < n) {
      if (!(h[i] > .35)) { i++; continue; }
      let j = i; while (j < n && h[j] > .35) j++;
      const X = k => PAD + k * STEP, top = k => up + base[k] - h[k], low = k => up + base[k] + drip[k] * Math.min(1, h[k] / (goal[k] || 1) * 1.3);
      let hi = 1e9, lo = 0; for (let k = i; k < j; k++) { hi = Math.min(hi, top(k)); lo = Math.max(lo, low(k)); }
      c.beginPath(); c.moveTo(X(i) - 1.5, up + base[i]);
      for (let k = i; k < j - 1; k++) c.quadraticCurveTo(X(k), top(k), (X(k) + X(k + 1)) / 2, (top(k) + top(k + 1)) / 2);
      c.quadraticCurveTo(X(j - 1), top(j - 1), X(j - 1) + 1.5, up + base[j - 1]);
      for (let k = j - 1; k > i; k--) c.quadraticCurveTo(X(k), low(k), (X(k) + X(k - 1)) / 2, (low(k) + low(k - 1)) / 2);
      c.closePath();
      const g = c.createLinearGradient(0, hi, 0, Math.max(lo, hi + 6)); g.addColorStop(0, '#fff'); g.addColorStop(.5, '#f1f7fe'); g.addColorStop(1, '#b3cae3');
      c.shadowColor = '#04101f80'; c.shadowBlur = 5 * dpr; c.shadowOffsetY = 2 * dpr; c.fillStyle = g; c.fill(); c.shadowColor = '#0000';
      i = j;
    }
  }
  function grow(p, dt) {
    const k = 1 - Math.exp(-dt / 20); let moved = 0;
    for (let i = 0; i < p.h.length; i++) { const d = (p.goal[i] - p.h[i]) * k; p.h[i] += d; moved += Math.abs(d); }
    p.drawn += moved / p.h.length;
  }
  const bump = (p, x, by) => { const at = Math.round(x / STEP); for (let i = -4; i <= 4; i++) { const k = at + i; if (p.goal[k] > 0) p.h[k] = Math.min(p.goal[k] * 1.12, p.h[k] + by * Math.exp(-i * i / 6)); } p.drawn += .05; };
  const level = p => { let a = 0, b = 0; for (let i = 0; i < p.h.length; i++) { a += p.h[i]; b += p.goal[i]; } return b ? Math.min(1, a / b) : 0; };

  const nameOf = e => e.id === 'bank' ? 'bank' : (e.currentSrc || e.querySelector?.('img')?.currentSrc || e.className) + '|' + Math.round(e.offsetWidth / 40);
  function cover(e, max, w) {
    const n = Math.floor(w / STEP) + 1, wide = e.id === 'bank', r = wide ? 0 : Math.min(40, parseFloat(getComputedStyle(e).borderTopLeftRadius) || 0), big = hills(n, wide ? 90 : 34), fine = hills(n, wide ? 26 : 12), low = hills(n, 9), base = [], goal = [], drip = [];
    for (let i = 0; i < n; i++) {
      const x = Math.min(i * STEP, w), d = Math.min(x, w - x), side = d < r ? r - Math.sqrt(Math.max(0, r * r - (r - d) ** 2)) : 0;
      // thins out toward the corners, and never hangs on the steep part of a round one
      const end = wide ? 1 : clamp((d - r * .22) / (max * 1.7), 0, 1);
      base.push(side); goal.push(max * (.42 + .4 * big(i) + .18 * fine(i)) * Math.sin(end * Math.PI / 2)); drip.push(wide ? 34 : (1 + 5 * low(i) ** 2) * end);
    }
    const p = patch(w, base, goal, drip, max * 1.25 + (wide ? 29 : r + 14), still ? 1 : kept[nameOf(e)] || 0);
    p.up = max * 1.15 + 3; return p;
  }

  const still = calm, born = performance.now();
  // which things on the page can carry snow right now
  function look() {
    const found = new Map(); for (const [q, max] of DEPTH) for (const e of document.querySelectorAll(q)) if (!found.has(e)) found.set(e, innerWidth < 760 ? max * .82 : max);
    for (const [e, k] of caps) if (!found.has(e) || !e.isConnected) { if (k.p) { kept[k.key] = level(k.p); k.p.cv.remove(); } caps.delete(e); }
    for (const [e, max] of found) if (!caps.has(e)) caps.set(e, { e, max, calm: 0, x: 0, y: 0, w: 0, r: null, p: null });
  }
  function follow(dt) {
    const sx = scrollX, sy = scrollY, H = innerHeight;
    for (const k of caps.values()) k.r = k.e.getBoundingClientRect();
    for (const k of caps.values()) {
      const { r, e } = k, x = r.left + sx, y = r.top + sy;
      if (!r.width) { if (k.p) k.p.cv.style.display = 'none'; k.calm = 0; continue; }
      const same = Math.abs(x - k.x) < .5 && Math.abs(y - k.y) < .5 && Math.abs(r.width - k.w) < .5; k.x = x; k.y = y; k.w = r.width; k.calm = same ? k.calm + dt : 0;
      const near = r.top > -90 && r.top < H + 90;
      // wait for a cover to load and finish sliding in before anything settles on it
      if (!k.p) { if (!near || k.calm < .5 || (e.tagName === 'IMG' && !e.complete)) continue; const v = e.closest('.rv'); if (v && getComputedStyle(v).opacity < .98) continue; k.key = nameOf(e); k.p = cover(e, k.max, r.width); k.pw = r.width; k.p.drawn = 1; layer.append(k.p.cv); }
      if (Math.abs(k.pw - r.width) > 1.5) { if (k.calm > .25) { kept[k.key] = level(k.p); k.p.cv.remove(); k.p = null; } else k.p.cv.style.display = 'none'; continue; }
      const cv = k.p.cv; if (cv.style.display) cv.style.display = '';
      const put = `translate(${(x - PAD).toFixed(2)}px,${(y - k.p.up).toFixed(2)}px)`; if (put !== k.put) cv.style.transform = k.put = put;
      if (!still) grow(k.p, dt);
      if (near && k.p.drawn > .12) { k.p.drawn = 0; draw(k.p, k.p.up); }
    }
  }

  // the big name: find the top edge of every letter and let snow lie where it is flat enough
  let name = null, nameW = 0;
  function letters() {
    const box = $('name'), s = box?.firstElementChild; if (!s || !s.textContent.trim()) return;
    const old = name ? level(name) : 0; name?.cv.remove(); name = null; nameW = box.offsetWidth; if (!nameW) return;
    const R = box.getBoundingClientRect(), k = R.width / nameW || 1, st = getComputedStyle(s), size = parseFloat(st.fontSize), max = clamp(size * .1, 5, 21), up = max * 1.2 + 4, h = box.offsetHeight;
    const cv = document.createElement('canvas'), c = cv.getContext('2d', { willReadFrequently: true }); cv.width = nameW; cv.height = h; c.font = `${st.fontWeight} ${size}px ${st.fontFamily}`; c.fillStyle = '#000';
    const text = s.firstChild, range = document.createRange(), rise = c.measureText('M').fontBoundingBoxAscent; if (!rise || text?.nodeType !== 3) return;
    for (let i = 0; i < text.length; i++) { range.setStart(text, i); range.setEnd(text, i + 1); const q = range.getBoundingClientRect(); if (q.width) c.fillText(text.data[i], (q.left - R.left) / k, (q.top - R.top) / k + rise); }
    const d = c.getImageData(0, 0, nameW, h).data, n = Math.floor((nameW - 1) / STEP) + 1, base = [], goal = [], drip = [], big = hills(n, 9), low = hills(n, 5);
    for (let i = 0; i < n; i++) { let y = 0; const x = i * STEP; while (y < h && d[(y * nameW + x) * 4 + 3] < 128) y++; base.push(y); }
    for (let i = 0; i < n; i++) {
      const y = base[i], lean = Math.max(Math.abs(y - (base[i - 1] ?? h)), Math.abs(y - (base[i + 1] ?? h))) / STEP;
      goal.push(y >= h ? 0 : max * (.6 + .4 * big(i)) * clamp(1.5 - lean, 0, 1)); drip.push(y >= h ? 0 : 1 + 2.5 * low(i));
    }
    // round the ends of each patch, so nothing stops like a wall
    const soft = goal.map((g, i) => g && Math.min(g, ((goal[i - 1] || 0) + g + (goal[i + 1] || 0)) / 3, ((goal[i - 2] || 0) + (goal[i - 1] || 0) + g + (goal[i + 1] || 0) + (goal[i + 2] || 0)) / 4.2));
    name = patch(nameW, base, soft, drip, h + up, still ? 1 : old); name.up = up; name.cv.style.transform = `translate(${-PAD}px,${-up}px)`; name.drawn = 1; name.cv.setAttribute('aria-hidden', 'true'); box.append(name.cv);
  }

  // falling snow
  const sky = document.createElement('canvas'), s = sky.getContext('2d'); sky.id = 'snowfall'; sky.setAttribute('aria-hidden', 'true');
  let W = 0, H = 0, flakes = [], dust = [], many = 0, sd = 1, lastY = scrollY, mx = -999, my = -999, mvx = 0;
  const dots = [0, .35, .8].map(blur => { const c = document.createElement('canvas'), x = c.getContext('2d'); c.width = c.height = 64; const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(Math.max(.05, .75 - blur * .8), blur ? '#ffffffb0' : '#fffffff2'); g.addColorStop(1, '#fff0'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return c; });
  const flake = (f = {}) => { const z = Math.random() ** 1.7, near = Math.random() < .05; return Object.assign(f, { z: near ? 1.5 : z, r: near ? rnd(5, 9) : .9 + z * 2.5, a: near ? .2 : .4 + z * .55, dot: near ? 2 : z > .55 ? 0 : 1, x: rnd(-60, W + 60), y: rnd(-60, -8), vy: near ? rnd(95, 130) : 26 + z * 52 + rnd(-6, 6), sway: rnd(.4, 1.3), go: rnd(0, 7), px: 0 }); };
  function size() {
    const h = sky.offsetHeight || innerHeight; if (W === innerWidth && H === h) return; W = innerWidth; H = h; sd = Math.min(W < 760 ? 2 : 1.5, dpr); sky.width = W * sd; sky.height = H * sd;
    many = Math.round(clamp(W * H / 5200, 75, 280)); while (flakes.length < many) { const f = flake(); f.y = rnd(-H, 0); flakes.push(f); } flakes.length = many;
  }
  function fall(t, dt) {
    const wind = 15 * Math.sin(t / 7300) + 9 * Math.sin(t / 2900 + 1), slid = scrollY - lastY; lastY = scrollY; mvx *= Math.exp(-dt * 4);
    s.setTransform(sd, 0, 0, sd, 0, 0); s.clearRect(0, 0, W, H);
    const lands = [...caps.values()].filter(k => k.p && k.r.width && k.r.top > 0 && k.r.top < H), film = document.querySelector('.screen.on')?.getBoundingClientRect();
    for (const f of flakes) {
      const y0 = f.y; f.px *= Math.exp(-dt * 1.6); const dx = f.x - mx, dy = f.y - my; if (dx * dx + dy * dy < 14400) f.px += mvx * dt * 1.4 * f.z;
      f.x += (wind * (.4 + f.z) + Math.sin(t / 1000 * f.sway + f.go) * 13 + f.px) * dt; f.y += f.vy * dt - clamp(slid, -200, 200) * f.z * .3;
      if (f.y > H + 12 || f.y < -H - 80) { flake(f); continue; } if (f.x < -70) f.x = W + 60; if (f.x > W + 70) f.x = -60;
      if (f.z > .3 && f.z < 1.2 && slid === 0) for (const k of lands) { const x = f.x - k.r.left; if (x < 0 || x > k.r.width) continue; const top = k.r.top - (k.p.h[Math.round(x / STEP)] || 0) + 2; if (y0 <= top && f.y > top) { bump(k.p, x, f.r * .5); flake(f); break; } }
      // never in front of a film that is playing
      if (film && f.x > film.left && f.x < film.right && f.y > film.top && f.y < film.bottom) continue;
      s.globalAlpha = f.a; s.drawImage(dots[f.dot], f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    dust = dust.filter(d => (d.life -= dt) > 0); for (const d of dust) { d.vy += 330 * dt; d.vx *= Math.exp(-dt * 1.5); d.x += d.vx * dt; d.y += d.vy * dt - slid; s.globalAlpha = Math.min(1, d.life * 1.8) * .9; s.drawImage(dots[1], d.x - d.r, d.y - d.r, d.r * 2, d.r * 2); }
    s.globalAlpha = 1;
  }
  // moving the mouse onto a cover shakes some of its snow loose
  addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; if (mx > -900) mvx = clamp(mvx + (e.clientX - mx) * 6, -420, 420); mx = e.clientX; my = e.clientY; }, { passive: true });
  document.addEventListener('pointerover', e => {
    if (e.pointerType !== 'mouse' || still) return; const box = e.target.closest?.('.card,.pic,#like a,.screen,.product .frame'); if (!box || box.contains(e.relatedTarget)) return;
    for (const k of caps.values()) if (k.p && k.r && (k.e === box || box.contains(k.e)) && level(k.p) > .12) {
      const p = k.p, loose = hills(p.h.length, 14); for (let i = 0; i < p.h.length; i++) { const drop = p.h[i] * clamp(loose(i) * 1.1 - .15, 0, .8); p.h[i] -= drop; if (drop > 1 && Math.random() < .3 && dust.length < 160) dust.push({ x: k.r.left + i * STEP, y: k.r.top - drop, vx: rnd(-26, 26), vy: rnd(-46, 12), r: rnd(1, 2.9), life: rnd(.7, 1.5) }); } p.drawn = 1;
    }
  });

  let was = 0, checked = 0, slow = 0;
  function frame(t) {
    requestAnimationFrame(frame); if (document.hidden) { was = t; return; }
    const real = (t - was) / 1000, dt = Math.min(.05, real); was = t;
    if (t - checked > 300) { checked = t; look(); size(); if (t - born > 3200 && $('name') && $('name').offsetWidth !== nameW) letters(); }
    follow(dt);
    if (name && !$('home').hidden && scrollY < innerHeight) { if (!still) grow(name, dt); if (name.drawn > .06) { name.drawn = 0; draw(name, name.up); } }
    if (!still) fall(t, dt);
    // a slow phone gets fewer flakes instead of a slow page
    if (real < .5 && (slow = clamp(slow + (real > .028 ? 1 : -1), 0, 90)) === 90 && flakes.length > 35) { slow = 0; flakes.length = Math.round(flakes.length * .7); }
  }
  if (!still) document.body.append(sky);
  size(); setTimeout(() => { nameW = 0; requestAnimationFrame(frame); }, still ? 0 : 900);
})();
