// The Places page: a globe to spin, with a light on every place filmed. Only loaded when someone opens the page
(() => {
const css = document.createElement('style');
css.textContent = `#places{position:relative;height:100vh;height:100svh;min-height:480px;margin:-80px calc(50% - 50vw) -100px;overscroll-behavior:none;overflow:hidden;user-select:none;-webkit-user-select:none}
#places canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;cursor:grab;opacity:0;transition:opacity 1.6s}#places.on canvas{opacity:1}#places canvas:active{cursor:grabbing}#places.deep canvas{touch-action:none}#places.open canvas{cursor:zoom-out}
#places h1{position:absolute;left:0;right:0;top:calc(92px + 1vh);margin:0;text-align:center;font-size:clamp(44px,7vw,96px);letter-spacing:-.06em;pointer-events:none;transition:opacity .7s,translate 1.2s var(--slow)}#places:is(.open,.deep) h1{opacity:0;translate:0 -30px}
.pin{position:absolute;left:0;top:0;width:0;height:0;transition:opacity .5s;z-index:1}.pin::before{content:"";position:absolute;inset:-20px}.pin i{position:absolute;left:-5px;top:-5px;width:10px;height:10px;border-radius:50%;background:#fff;box-shadow:0 0 18px 4px #ffffff8c;transition:scale .5s var(--slow)}.pin i::after{content:"";position:absolute;inset:0;border-radius:50%;border:1px solid #fff;animation:ping 3.2s cubic-bezier(.2,.6,.3,1) infinite}@keyframes ping{from{scale:1;opacity:.8}to{scale:4.6;opacity:0}}
.pin span{position:absolute;left:16px;top:-14px;line-height:28px;white-space:nowrap;font-weight:500;font-size:15px;letter-spacing:-.01em;text-shadow:0 1px 14px #000,0 0 4px #000;transition:opacity .45s}.pin.left span{left:auto;right:16px}.pin.mute span{opacity:0;pointer-events:none}.pin:hover{z-index:3}.pin:hover i{scale:1.5}.pin:hover span{opacity:1}.pin:focus-visible{outline:0}.pin:focus-visible i{outline:2px solid #fff;outline-offset:5px}
.pin i{font-style:normal;display:grid;place-items:center;color:#000;font-size:0;font-weight:600;letter-spacing:-.02em;transition:scale .5s var(--slow),width .5s var(--slow),height .5s var(--slow),left .5s var(--slow),top .5s var(--slow)}.pin.many i{width:26px;height:26px;left:-13px;top:-13px;font-size:13px}.pin.many:hover i{scale:1.2}.pin.many span{left:22px}.pin.many.left span{left:auto;right:22px}.pin.many i::after{animation-duration:4.4s}.pin.off{pointer-events:none}.pin::after{content:"";position:absolute;left:0;top:0;height:1px;width:var(--d,0);rotate:var(--a,0deg);transform-origin:0 0;background:#ffffff59;pointer-events:none}
#places.open .pin:not(.here){opacity:.28!important}#places.open .pin:not(.here) span{opacity:0;pointer-events:none}#places.open .pin.many:not(.here){opacity:0!important;pointer-events:none}
#stops{position:absolute;left:0;right:0;bottom:calc(26px + env(safe-area-inset-bottom,0px));display:flex;justify-content:safe center;gap:8px;padding:4px 20px;overflow-x:auto;scrollbar-width:none;z-index:4}#stops::-webkit-scrollbar{display:none}
#stops button{flex:none;padding:9px 18px;border-radius:99px;border:1px solid var(--line);background:#0a0a0c99;backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);color:#c9c9cf;font-weight:500;transition:background .5s,color .5s,border-color .5s}@media(hover:hover){#stops button:hover{color:#fff;border-color:#ffffff70}}#stops button[aria-current]{background:#fff;color:#000;border-color:#fff}
#spot{position:absolute;z-index:3;opacity:0;translate:0 30px;pointer-events:none;transition:opacity .5s,translate .9s var(--slow);display:flex;flex-direction:column}#spot.up{opacity:1;translate:0 0;pointer-events:auto;transition:opacity 1.1s,translate 1.3s var(--slow)}
#spot::before{content:"";position:absolute;inset:-70px -90px;z-index:-1;pointer-events:none;background:radial-gradient(closest-side,#000000bf 40%,#0000)}
#spot header{all:unset;display:flex;align-items:flex-end;gap:16px;margin-bottom:18px}#spot h2{margin:0;font-size:clamp(34px,4.6vw,66px);font-weight:600;letter-spacing:-.055em;line-height:1;overflow-wrap:anywhere}#spot header p{margin:8px 0 0;color:var(--mute)}#spot header div{flex:1;min-width:0}
#spot .reel{position:relative;border-radius:16px;overflow:hidden;background:#0b0b0d;box-shadow:0 40px 110px -10px #000;cursor:pointer;touch-action:pan-y;user-select:none;-webkit-user-select:none}#spot .reel :is(img,video){position:absolute;inset:0;width:100%;height:100%;object-fit:contain;transition:opacity .8s;-webkit-user-drag:none}#spot video{opacity:0}#spot video.go{opacity:1}
#spot .wall{display:flex;flex-wrap:wrap;align-content:flex-start;box-sizing:border-box}#spot .wall.long{overflow-y:auto;overscroll-behavior:contain;padding-right:12px;scrollbar-width:thin;scrollbar-color:#ffffff45 #0000;-webkit-mask:linear-gradient(#000 calc(100% - 46px),#0003);mask:linear-gradient(#000 calc(100% - 46px),#0003)}#spot .wall button{position:relative;flex:none;border-radius:10px;overflow:hidden;background:#ffffff12;transition:box-shadow .3s}#spot .wall img{width:100%;height:100%;object-fit:contain;display:block;opacity:0;transition:opacity .6s,scale .8s var(--slow)}#spot .wall img.in{opacity:1}#spot .wall svg{position:absolute;right:8px;bottom:8px;width:15px;height:15px;fill:#fff;stroke:#fff;filter:drop-shadow(0 0 5px #000)}#spot .wall button:focus-visible{outline:2px solid #fff;outline-offset:2px}@media(hover:hover){#spot .wall button:hover{box-shadow:0 0 0 2px #fff}}
#spot .turn{display:flex;align-items:center;justify-content:center;gap:14px;width:var(--bw,100%);margin-top:10px}#spot .turn .round{width:42px;height:42px}#spot .turn .flip1 svg{rotate:180deg}#spot .turn>button:not(.round){min-width:84px;height:42px;font-weight:500;font-variant-numeric:tabular-nums;text-align:center}
#spot .big{position:absolute;inset:0;display:grid;place-items:center;opacity:0;pointer-events:none;transition:opacity .4s}#spot .halt .big{opacity:1}#spot .big svg{width:62px;height:62px;padding:19px;border-radius:50%;background:#0007;backdrop-filter:blur(10px);fill:#fff}
#spot .hear2{position:absolute;right:12px;bottom:12px;z-index:2;background:#0007}#spot .bars{display:flex;gap:6px;margin-top:14px}#spot .bars button{flex:1;max-width:80px;height:24px}#spot .bars button::before{content:"";display:block;height:3px;border-radius:3px;background:#ffffff3d;transition:background .4s}#spot .bars [aria-current]::before{background:#fff}
@media(max-width:899px){.pin span{font-size:14px}#spot header{margin-bottom:12px}#places h1{top:88px}#spot header p{margin-top:4px}}
@media(prefers-reduced-motion:reduce){.pin i::after{animation:none}#spot,#places h1{translate:none!important}}`;
document.head.append(css);

const RAD = Math.PI / 180, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
let world; // the outlines, fetched once
const load = () => world ??= fetch('/globe.bin?v=2').then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => {
  const [dots, coast, lands, soft] = new Uint32Array(b, 0, 4), lens = new Uint16Array(b, 16, coast + lands + soft), pts = new Int16Array(b, 16 + lens.length * 2);
  // lines as pairs of points, so everything is drawn in one go
  const pair = (from, to, at) => { const out = []; for (let i = from; i < to; i++) { for (let k = 0; k < lens[i] - 1; k++) out.push(pts[at * 2], pts[at * 2 + 1], pts[++at * 2], pts[at * 2 + 1]); at++; } return [new Int16Array(out), at]; };
  const [a, at] = pair(0, coast, dots), [l, at2] = pair(coast, coast + lands, at), [c] = pair(coast + lands, lens.length, at2); return { dots: pts.slice(0, dots * 2), coast: a, lands: l, soft: c };
}).catch(e => { world = null; throw e; });

function painter(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true }); if (!gl) return null;
  const make = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); gl.attachShader(p, x); } gl.bindAttribLocation(p, 0, 'q'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('globe'); const u = {}; for (const n of ['view', 'size', 'ball', 'look', 'dot']) u[n] = gl.getUniformLocation(p, n); return { p, u }; };
  const place = `attribute vec2 q;uniform vec2 view,size;uniform vec3 ball;uniform float dot;varying float z;
void main(){vec2 r=radians(vec2(q.x/180.,q.y/360.));float l=r.x-view.x,cy=cos(r.y);vec3 p=vec3(cy*sin(l),sin(r.y),cy*cos(l));p=vec3(p.x,p.y*cos(view.y)-p.z*sin(view.y),p.y*sin(view.y)+p.z*cos(view.y));z=p.z;
vec2 s=ball.xy+p.xy*ball.z*vec2(1.,-1.);gl_Position=vec4(s/size*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);gl_PointSize=dot*(.55+.45*max(z,0.));}`;
  const dots = make(place, `precision mediump float;varying float z;uniform vec4 look;void main(){float d=length(gl_PointCoord-.5);float a=smoothstep(.5,.32,d)*smoothstep(0.,.55,z)*look.a;gl_FragColor=vec4(look.rgb*a,a);}`);
  const line = make(place, `precision mediump float;varying float z;uniform vec4 look;void main(){float a=smoothstep(0.,.45,z)*look.a;gl_FragColor=vec4(look.rgb*a,a);}`);
  const ball = make(`attribute vec2 q;void main(){gl_Position=vec4(q,0.,1.);}`, `precision highp float;uniform vec2 size;uniform vec3 ball;
void main(){vec2 p=vec2(gl_FragCoord.x-ball.x,gl_FragCoord.y-(size.y-ball.y))/ball.z;float d=length(p);vec3 ice=vec3(.72,.84,1.);float side=.55+.45*dot(normalize(p+vec2(1e-4)),normalize(vec2(-.55,.83)));
float px=1.5/ball.z,inside=smoothstep(1.+px,1.-px,d);float nz=sqrt(max(0.,1.-d*d));float lit=max(0.,dot(vec3(p,nz),normalize(vec3(-.5,.65,.6))));float rim=pow(1.-nz,3.2)*side;
vec3 c=vec3(.012,.015,.022)+vec3(.05,.06,.08)*lit+ice*rim*.42;float halo=exp(-max(0.,d-1.)*11.)*.34*side*side;float a=mix(halo,.94,inside);gl_FragColor=vec4(mix(ice*halo,c,inside),a);}`);
  const buf = d => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); return b; };
  const quad = buf(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); let land;
  gl.enableVertexAttribArray(0); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return {
    add(w) { land = { dots: buf(w.dots), nd: w.dots.length / 2, coast: buf(w.coast), nc: w.coast.length / 2, lands: buf(w.lands), nl: w.lands.length / 2, soft: buf(w.soft), ns: w.soft.length / 2 }; },
    free() { gl.getExtension('WEBGL_lose_context')?.loseContext(); },
    draw(v, W, H, dpr, near) {
      gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      const use = (g, b, type, look, dot) => { gl.useProgram(g.p); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.vertexAttribPointer(0, 2, type, false, 0, 0); gl.uniform2f(g.u.size, W * dpr, H * dpr); gl.uniform3f(g.u.ball, v.x * dpr, v.y * dpr, v.r * dpr); gl.uniform2f(g.u.view, v.lng * RAD, v.lat * RAD); if (look) gl.uniform4f(g.u.look, ...look); gl.uniform1f(g.u.dot, (dot || 1) * dpr); };
      use(ball, quad, gl.FLOAT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); if (!land) return;
      use(line, land.soft, gl.SHORT, [.75, .85, 1, .03 + .3 * near]); gl.drawArrays(gl.LINES, 0, land.ns);
      use(line, land.lands, gl.SHORT, [.8, .88, 1, .08 + .34 * near]); gl.drawArrays(gl.LINES, 0, land.nl);
      use(line, land.coast, gl.SHORT, [.82, .9, 1, .13 + .5 * near]); gl.drawArrays(gl.LINES, 0, land.nc);
      use(dots, land.dots, gl.SHORT, [.86, .92, 1, .62 - .3 * near], clamp(v.r * .0085, 1.7, 3.6)); gl.drawArrays(gl.POINTS, 0, land.nd);
    }
  };
}

window.MFGlobe = { painter, load }; // the app's live world draws with the same globe
window.placesPage = list => {
  const box = el('section'), cv = el('canvas'), h1 = el('h1', '', 'Places'), stops = el('div'), spot = el('div'); box.id = 'places'; stops.id = 'stops'; spot.id = 'spot'; cv.setAttribute('aria-hidden', 'true'); spot.setAttribute('role', 'group');
  let paint = null; try { paint = painter(cv); } catch (e) { console.error(e); }
  let W = 0, H = 0, dpr = 1, here = -1, fly = null, spin = 0, drag = null, dirty = true, was = 0, video = null, showing = 0, over = false, loud = false, sorted = 0, aim = 0, spotX = 0, spotY = 0, rolled = 0;
  const v = { lng: list[0].lng + 55, lat: 24, r: 1, x: 0, y: 0 }, wide = () => W >= 900 && W > H;
  const rest = () => ({ r: Math.min(W * .43, H * .345), x: W / 2, y: H * (wide() ? .545 : .5) });
  const close = () => wide() ? { r: Math.min(W, H) * 1.5, x: W * .235, y: H * .5 } : { r: Math.min(W, H) * 1.35, x: W / 2, y: Math.max(150, H * .245) };

  const pins = list.map((p, i) => { const b = el('button', 'pin'); b.append(el('i'), el('span', '', p.name)); b.type = 'button'; b.setAttribute('aria-label', p.name); b.tabIndex = -1; b.onclick = () => b.group?.length > 1 ? into(b.group) : open(i); b.onpointerenter = e => { if (e.pointerType === 'mouse') over = true; }; b.onpointerleave = () => over = false; return b; });
  const tabs = list.map((p, i) => { const b = el('button', '', p.name); b.type = 'button'; b.onclick = () => here === i ? leave() : open(i); return b; });
  stops.append(...tabs); box.append(cv, h1, ...pins, spot, stops);

  // ---- places close together share one light until there is room for each. Zooming in or clicking splits them
  const DEEP = 24, ROOM = 30, vec = p => { const a = p.lat * RAD, b = p.lng * RAD, c = Math.cos(a); return [c * Math.sin(b), Math.sin(a), c * Math.cos(b)]; }, off = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), unit = a => { const n = Math.hypot(...a) || 1; return a.map(x => x / n); };
  const own = list.map(vec); let split = 0, fan = null, first = true; pins.forEach((b, i) => { b.u = own[i]; b.goal = own[i]; b.a = 1; b.fx = b.fy = b.tx = b.ty = 0; });
  const called = g => { const last = g.map(i => list[i].name.split(',').pop().trim()); if (list[g[0]].name.includes(',') && last.every(x => x === last[0])) return last[0]; const n = list[g[0]].name; return n.length < 23 ? `${n} and ${g.length - 1} more` : g.length + ' places'; };
  function gather() {
    split = v.r; const near = ROOM / v.r; let all = [];
    list.forEach((_, i) => { if (i === here || fan?.m.includes(i)) { all.push({ m: [i], c: own[i], alone: true }); return; } const g = all.find(g => !g.alone && off(g.c, own[i]) < near); if (g) { g.m.push(i); g.c = unit(g.m.reduce((s, k) => s.map((x, j) => x + own[k][j]), [0, 0, 0])); } else all.push({ m: [i], c: own[i] }); });
    for (let again = true; again;) { again = false; for (let i = 0; i < all.length && !again; i++) for (let j = i + 1; j < all.length; j++) if (!all[i].alone && !all[j].alone && off(all[i].c, all[j].c) < near) { const g = all[i]; g.m = [...g.m, ...all[j].m].sort((a, b) => a - b); g.c = unit(g.m.reduce((s, k) => s.map((x, q) => x + own[k][q]), [0, 0, 0])); all.splice(j, 1); again = true; break; } }
    for (const g of all) for (const i of g.m) { const b = pins[i], n = g.m.length, lead = i === g.m[0], text = n > 1 && lead ? called(g.m) : list[i].name; b.group = g.m; b.goal = fan?.m.includes(i) ? fan.c : g.c; b.on = lead; b.classList.toggle('many', n > 1 && lead); b.classList.toggle('off', !lead); b.firstChild.textContent = n > 1 && lead ? n : ''; if (b.lastChild.textContent !== text) b.lastChild.textContent = text; b.setAttribute('aria-label', n > 1 && lead ? `${text}, ${n} places` : text); }
    sorted = 0; dirty = true;
  }
  function into(g) {
    const c = unit(g.reduce((s, k) => s.map((x, j) => x + own[k][j]), [0, 0, 0])), far = Math.max(...g.map(i => off(c, own[i]))), low = rest().r, most = low * DEEP, at = { lat: Math.asin(c[1]) / RAD, lng: Math.atan2(c[0], c[2]) / RAD, x: rest().x, y: rest().y }; fan = null;
    // too close together for any zoom: get near, then open them up around the spot
    if (far * 2 * most < ROOM * 1.6) { go({ ...at, r: clamp(v.r, low * 7, most) }, v.r > low * 6 ? 700 : 1900); fly.then = () => spread(g, c); }
    else go({ ...at, r: clamp(.3 * Math.min(W, H) / far, Math.min(most, v.r * 1.8), most) }, 1700);
  }
  function spread(g, c) { fan = { m: g, c, r: v.r }; let n = 0, ring = 0; while (n < g.length) { const d = 62 + ring * 44, fits = Math.min(g.length - n, Math.floor(d * 6.28 / 46)); for (let k = 0; k < fits; k++) { const a = -Math.PI / 2 + (k + .5 * (ring % 2)) / fits * 6.283, b = pins[g[n++]]; b.tx = Math.cos(a) * d; b.ty = Math.sin(a) * d; } ring++; } gather(); }
  function fold() { if (!fan) return; for (const i of fan.m) pins[i].tx = pins[i].ty = 0; fan = null; gather(); }

  function go(to, ms) {
    aim = 0;
    let dl = (to.lng ?? v.lng) - v.lng; dl = ((dl + 180) % 360 + 360) % 360 - 180; const from = { ...v }, far = Math.hypot(dl, (to.lat ?? v.lat) - v.lat);
    fly = { from, to: { ...to, lng: v.lng + dl, lat: to.lat ?? v.lat }, t0: 0, ms: calm ? 1 : ms, dip: here >= 0 && from.r > rest().r * 1.3 ? Math.min(.55, far / 90) : 0 }; spin = 0; dirty = true;
  }
  function quiet() { clearTimeout(showing); if (video) { video.pause(); video.removeAttribute('src'); video.load(); video = null; } }
  function open(i) {
    const p = list[i]; if (i === here) return; quiet(); here = i; fold(); gather(); box.classList.add('open'); spot.classList.remove('up');
    pins.forEach((b, k) => b.classList.toggle('here', k === i)); tabs.forEach((b, k) => k === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')); stops.scrollTo({ left: tabs[i].offsetLeft - W / 2 + tabs[i].offsetWidth / 2, behavior: calm ? 'instant' : 'smooth' });
    go({ lng: p.lng, lat: p.lat, ...close() }, 2600); if (p.clips[0]?.poster) glow(pic(small(p.clips[0].poster, 640))); history.replaceState(history.state, '', '/places#' + p.id.slice(0, 8));
    shown = -1; showing = setTimeout(() => show(p), calm ? 50 : 1750);
  }
  function leave() {
    if (here < 0) return; quiet(); const b = tabs[here]; here = -1; gather(); box.classList.remove('open'); spot.classList.remove('up'); pins.forEach(b => b.classList.remove('here')); tabs.forEach(b => b.removeAttribute('aria-current'));
    go({ lat: clamp(v.lat, -35, 35), ...rest() }, 2000); history.replaceState(history.state, '', '/places'); if (spot.contains(document.activeElement)) b.focus({ preventScroll: true });
  }
  // one thing keeps its own shape and a modest size. Several are laid out as a wall of small ones that scrolls inside itself
  const small = (src, w) => /^\/uploads\/[\w.-]+\.(jpe?g|png|webp)$/i.test(src) ? `/img/${w}/${src.slice(9)}.webp` : src;
  let shown = -1; const many = () => here >= 0 && list[here].clips.length > 1, width = () => wide() ? Math.min(W * .47, 760) : W - 32, space = () => { const top = (spot.firstChild?.offsetHeight || 72) + 18; return wide() ? H - 210 - top : H - Math.max(290, H * .39) - 96 - top; };
  function wall(g, w, most) {
    const gap = wide() ? 8 : 6, tiles = [...g.children], shapes = tiles.map(t => +t.dataset.shape), low = wide() ? 104 : 86; let rows, tall;
    for (let t = wide() ? 210 : 150; ; t -= 8) {
      rows = []; let row = [], sum = 0; shapes.forEach((a, i) => { row.push(i); sum += a; if (sum * t + gap * (row.length - 1) >= w) { rows.push([row, (w - gap * (row.length - 1)) / sum]); row = []; sum = 0; } }); if (row.length) rows.push([row, Math.min(t * 1.12, (w - gap * (row.length - 1)) / sum)]);
      tall = rows.reduce((n, r) => n + r[1] + gap, -gap); if (tall <= most || t <= low) break;
    }
    for (const [row, h] of rows) for (const i of row) { tiles[i].style.width = Math.floor(shapes[i] * h * 10) / 10 - .1 + 'px'; tiles[i].style.height = h + 'px'; }
    g.style.gap = gap + 'px'; const fits = tall <= most + 1; g.classList.toggle('long', !fits); g.style.width = w + (fits ? 0 : 12) + 'px'; g.style.height = fits ? 'auto' : most + 'px'; return Math.min(tall, most);
  }
  function lay() {
    if (here < 0 || !spot.firstChild) return; const w = width(), body = spot.querySelector('.media'), g = body?.querySelector('.wall'), reel = body?.querySelector('.reel'); if (!g && !reel) return; spot.style.width = w + 'px'; let tall;
    if (g) tall = wall(g, w, space()); else { const a = +reel.dataset.shape, most = Math.min(space() - (many() ? 52 : 0), wide() ? H * .6 : 1e4), bw = Math.max(120, Math.min(w, most * a)); reel.style.width = bw + 'px'; reel.style.height = bw / a + 'px'; body.style.setProperty('--bw', bw + 'px'); tall = bw / a + (many() ? 52 : 0); }
    const all = spot.firstChild.offsetHeight + 18 + tall; spot.style.left = (wide() ? W * .475 : 16) + 'px'; spot.style.top = (wide() ? Math.max(96, (H - all) / 2 - 8) : Math.max(290, H * .39)) + 'px';
  }
  function show(p) {
    const head = el('header'), t = el('div'), x = iconBtn('round', 'x', 'Back to the globe'), body = el('div', 'media'); t.append(el('h2', '', p.name)); const many1 = p.clips.length > 1, n = p.clips.filter(c => c.photo).length, v1 = p.clips.length - n, count = [n && `${n} photo${n === 1 ? '' : 's'}`, v1 && `${v1} clip${v1 === 1 ? '' : 's'}`].filter(Boolean).join(', '), sub = [p.when, many1 && count].filter(Boolean).join(' / '); if (sub) t.append(el('p', '', sub));
    x.onclick = () => shown >= 0 && many() ? grid(p, shown) : leave(); head.append(t, x); spot.replaceChildren(head, body); spot.setAttribute('aria-label', p.name); many1 ? grid(p) : view(p, 0); spot.classList.add('up');
  }
  function grid(p, from) {
    quiet(); shown = -1; const g = el('div', 'wall'); spot.querySelector('header .round')?.setAttribute('aria-label', 'Back to the globe');
    p.clips.forEach((c, k) => { const b = el('button'), i = el('img'); b.type = 'button'; b.dataset.shape = c.ratio || 16 / 9; b.setAttribute('aria-label', `${c.photo ? 'Photo' : 'Clip'} ${k + 1} of ${p.clips.length}`); if (c.poster) { i.src = small(c.poster, 640); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.onload = () => { i.classList.add('in'); if (!c.ratio) { c.ratio = i.naturalWidth / i.naturalHeight; b.dataset.shape = c.ratio; lay(); } }; b.append(i); } if (!c.photo) b.append(icon('play')); b.onclick = () => view(p, k, b); g.append(b); });
    spot.querySelector('.media').replaceChildren(g); lay(); if (from != null) { const b = g.children[from]; g.scrollTop = b.offsetTop - g.clientHeight / 2 + b.offsetHeight / 2; b.focus({ preventScroll: true }); }
  }
  function view(p, n, from) {
    quiet(); shown = n; const c = p.clips[n], body = spot.querySelector('.media'), was1 = from?.getBoundingClientRect(), reel = el('div', 'reel'), big = el('div', 'big'), total = p.clips.length, step = d => view(p, (n + d + total) % total); reel.dataset.shape = c.ratio || 16 / 9; big.append(icon('play'));
    if (c.poster) { const a = el('img'), b = el('img'); a.src = small(c.poster, 640); a.alt = c.photo ? `Photo from ${p.name}` : ''; reel.append(a); if (c.photo) { b.src = small(c.src, 2000); b.alt = ''; reel.append(b); } }
    let me = null; if (!c.photo) {
      const snd = iconBtn('round hear2', loud ? 'sound' : 'hush', loud ? 'Mute' : 'Sound on'); me = video = el('video');
      me.playsInline = true; me.muted = !loud; me.loop = true; me.src = c.src; me.preload = 'auto'; me.setAttribute('aria-label', `Clip from ${p.name}`);
      me.onplaying = () => { me.classList.add('go'); reel.classList.remove('halt'); }; me.onpause = () => { if (me === video && !me.ended) reel.classList.add('halt'); };
      me.onloadedmetadata = () => { if (me === video && me.videoWidth && !c.ratio) { reel.dataset.shape = c.ratio = me.videoWidth / me.videoHeight; lay(); } }; me.onerror = () => { if (me === video) reel.classList.add('halt'); };
      const sound = () => { snd.replaceChildren(icon(loud ? 'sound' : 'hush')); snd.title = loud ? 'Mute' : 'Sound on'; snd.setAttribute('aria-label', snd.title); };
      const play = () => me.play().catch(() => { if (me !== video) return; if (!me.muted) { me.muted = true; loud = false; sound(); me.play().catch(() => reel.classList.add('halt')); } else reel.classList.add('halt'); });
      snd.onclick = e => { e.stopPropagation(); loud = me.muted; me.muted = !loud; sound(); if (loud) play(); }; reel.onclick = () => { if (!swiped) me.paused ? play() : me.pause(); }; reel.append(me, big, snd); calm ? reel.classList.add('halt') : play();
    }
    // a swipe goes to the next one
    let sx = 0, sy = 0, swiped = false; reel.onpointerdown = e => { sx = e.clientX; sy = e.clientY; swiped = false; }; reel.onpointerup = e => { const dx = e.clientX - sx; if (total > 1 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(e.clientY - sy) * 1.3) { swiped = true; step(dx < 0 ? 1 : -1); } }; reel.ondragstart = e => e.preventDefault();
    body.replaceChildren(reel); if (total > 1) { const nav = el('div', 'turn'), a = iconBtn('round', 'back', 'Previous'), b = iconBtn('round', 'back', 'Next'), all = el('button', '', `${n + 1} of ${total}`); all.type = 'button'; all.title = 'See all'; all.onclick = () => grid(p, n); a.onclick = () => step(-1); b.onclick = () => step(1); b.classList.add('flip1'); nav.append(a, all, b); body.append(nav); spot.querySelector('header .round')?.setAttribute('aria-label', 'See all'); for (const d of [1, -1]) { const q = p.clips[(n + d + total) % total]; if (q.photo) new Image().src = small(q.src, 2000); } }
    lay(); if (was1 && !calm) { const r = reel.getBoundingClientRect(); reel.animate([{ transformOrigin: '0 0', transform: `translate(${was1.left - r.left}px,${was1.top - r.top}px) scale(${was1.width / r.width},${was1.height / r.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 620, easing: 'cubic-bezier(.16,.84,.3,1)' }); }
  }

  // scrolling zooms toward the mouse. All the way out, it goes back to scrolling the page
  const turn = (dl, da) => { v.lng += dl; v.lat = clamp(v.lat + da, -80, 80); if (fly) for (const k of [fly.from, fly.to]) { k.lng += dl; k.lat = clamp(k.lat + da, -80, 80); } dirty = true; };
  function zoom(by, x, y) {
    const low = rest().r, to = clamp((aim || v.r) * by, low, low * DEEP);
    // while a place is open, zooming far enough out goes back to the whole globe
    if (here >= 0 && by < 1 && to < close().r * .55) return leave();
    // zooming in next to a light goes to that light, so it does not slip off the screen
    if (here < 0 && by > 1) { let best = 70; const mx = x, my = y; for (const b of pins) if (b.on && b.z > .1 && !fan) { const d = Math.hypot(b.x - mx, b.y - my); if (d < best) { best = d; x = b.x; y = b.y; } } }
    if (here < 0) spin = 0; aim = to; spotX = x; spotY = y; dirty = true;
  }
  box.addEventListener('wheel', e => {
    if (stops.contains(e.target) || e.target.closest?.('.wall.long')) return; const out = e.deltaY > 0, t = e.timeStamp, resting = here < 0 && (aim || v.r) <= rest().r * 1.01;
    if (!e.ctrlKey && ((!out && scrollY > 2) || (out && resting && t - rolled > 350))) return;
    e.preventDefault(); rolled = t; if (fly || !e.deltaY || (out && resting)) return;
    const b = box.getBoundingClientRect(); zoom(Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode ? 400 : 1) * (e.ctrlKey ? .012 : .0022), -.4, .4)), e.clientX - b.left, e.clientY - b.top);
  }, { passive: false });
  // eases to the wanted size, keeping the spot under the mouse where it is
  function closer(dt) {
    const r = v.r, k = calm ? 1 : 1 - Math.exp(-dt * 9); let n = Math.exp(mix(Math.log(r), Math.log(aim), k)); if (Math.abs(n / aim - 1) < .001) n = aim;
    if (here < 0) {
      const x = (spotX - v.x) / r, y = (v.y - spotY) / r, q = 1 - x * x - y * y;
      if (q > .06) {
        // which spot on Earth that is, then a few small turns until it is back under the mouse
        const z = Math.sqrt(q), s = Math.sin(v.lat * RAD), c = Math.cos(v.lat * RAD), la = Math.asin(clamp(y * c + z * s, -1, 1)), lo = v.lng * RAD + Math.atan2(x, z * c - y * s);
        for (let i = 0; i < 5; i++) { const l = lo - v.lng * RAD, S = Math.sin(v.lat * RAD), C = Math.cos(v.lat * RAD), ex = spotX - v.x - Math.cos(la) * Math.sin(l) * n, ey = spotY - v.y + (Math.sin(la) * C - Math.cos(la) * Math.cos(l) * S) * n; turn(-ex / n / RAD / Math.max(.3, C), ey / n / RAD); }
      }
    }
    v.r = n; dirty = true; if (n === aim) aim = 0;
  }

  // names sit right or left of their light, and step aside when two would overlap
  function names() {
    const taken = [], order = pins.map((b, i) => i).filter(i => pins[i].z > .2 && pins[i].on).sort((a, b) => (b === here) - (a === here) || pins[b].z - pins[a].z), hit = r => r[0] < 6 || r[2] > W - 6 || taken.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    for (const i of order) taken.push([pins[i].x - 7, pins[i].y - 7, pins[i].x + 7, pins[i].y + 7]);
    for (const i of order) { const b = pins[i], w = b.lastChild.offsetWidth, g = b.group?.length > 1 ? 7 : 0, R = [b.x + 13 + g, b.y - 13, b.x + 18 + g + w, b.y + 13], L = [b.x - 18 - g - w, b.y - 13, b.x - 13 - g, b.y + 13], stay = b.classList.contains('left') ? [L, R] : [R, L], got = stay.find(r => !hit(r)); b.classList.toggle('mute', !got); if (got) { b.classList.toggle('left', got === L); taken.push(got); } }
  }
  function frame(t) {
    if (!box.isConnected) { quiet(); paint?.free(); removeEventListener('keydown', key); return; }
    requestAnimationFrame(frame); const dt = Math.min(.05, (t - was) / 1000); was = t; if (document.hidden) return;
    if (box.offsetWidth !== W || box.offsetHeight !== H) { W = box.offsetWidth; H = box.offsetHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; if (!fly) Object.assign(v, here < 0 ? rest() : close()); else if (fly.to.r) Object.assign(fly.to, here < 0 ? rest() : close()); lay(); dirty = true; }
    if (fly) {
      fly.t0 ||= t; const k = Math.min(1, (t - fly.t0) / fly.ms), e = ease(k), { from, to, dip } = fly; v.lng = mix(from.lng, to.lng, e); v.lat = mix(from.lat, to.lat, e); v.x = mix(from.x, to.x, e); v.y = mix(from.y, to.y, e); v.r = Math.exp(mix(Math.log(from.r), Math.log(to.r), e)) * (1 - dip * Math.sin(Math.PI * e)); dirty = true; if (k === 1) { const { then } = fly; fly = null; then?.(); }
    } else if (aim) closer(dt);
    else if (here < 0 && !drag) {
      // drifts by itself, and keeps rolling for a moment after a push
      spin *= Math.exp(-dt * 1.7); const own = calm || over || v.r > rest().r * 1.25 || stops.contains(document.activeElement) ? 0 : -3.4; if (Math.abs(spin) > 100 / v.r || own) { v.lng += (spin + own) * dt; dirty = true; }
    }
    if (fan && Math.abs(Math.log(v.r / fan.r)) > .16) fold(); if (!split || Math.abs(Math.log(v.r / split)) > .03) gather();
    // lights glide together and apart
    const ease1 = calm || first ? 1 : 1 - Math.exp(-dt * 8); first = false; for (const b of pins) { if (off(b.u, b.goal) * v.r > .15) { b.u = ease1 === 1 ? b.goal : unit(b.u.map((x, j) => mix(x, b.goal[j], ease1))); dirty = true; } else b.u = b.goal; for (const [k, to] of [['a', b.on ? 1 : 0], ['fx', b.tx], ['fy', b.ty]]) if (b[k] !== to) { b[k] = Math.abs(b[k] - to) < .01 ? to : mix(b[k], to, ease1); dirty = true; } }
    if (!dirty) return; dirty = false; box.classList.toggle('deep', here < 0 && v.r > rest().r * 1.05);
    const near = clamp((v.r / rest().r - 1.2) / 2, 0, 1), sl = Math.sin(v.lat * RAD), cl = Math.cos(v.lat * RAD); paint?.draw(v, W, H, dpr, near);
    const sg = Math.sin(v.lng * RAD), cg = Math.cos(v.lng * RAD); pins.forEach(b => { const [ux, y, uz] = b.u, x = ux * cg - uz * sg, z = ux * sg + uz * cg; b.z = y * sl + z * cl; b.x = v.x + x * v.r + b.fx; b.y = v.y - (y * cl - z * sl) * v.r + b.fy; const d = Math.hypot(b.fx, b.fy); if (d || b.d) { b.d = d; b.style.setProperty('--d', d.toFixed(1) + 'px'); b.style.setProperty('--a', (Math.atan2(-b.fy, -b.fx) / RAD).toFixed(1) + 'deg'); } b.style.transform = `translate(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px)`; const o = clamp((b.z - .06) * 5, 0, 1) * b.a; b.style.opacity = o; b.style.visibility = o && b.x > -20 && b.x < W + 20 ? '' : 'hidden'; });
    if (t - sorted > 160 || !fly) { sorted = t; names(); }
  }

  // two fingers do the same on a phone
  const fingers = new Map(), gap = () => { const [a, b] = [...fingers.values()]; return { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  cv.onpointerdown = e => { if (e.button) return; if (e.pointerType === 'touch') { fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (fingers.size > 1) { drag = null; spin = 0; return; } } drag = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp, far: 0 }; spin = 0; if (here < 0) aim = 0; };
  cv.onpointermove = e => { if (fingers.has(e.pointerId)) { const two = fingers.size === 2, a = two && gap(); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (two) { if (fly) return; const b = gap(), o = box.getBoundingClientRect(); zoom(b.d / a.d, b.x - o.left, b.y - o.top); return; } } if (!drag || e.pointerId !== drag.id) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y, ms = Math.max(8, e.timeStamp - drag.at); drag.far += Math.hypot(dx, dy); if (drag.far > 5 && !drag.held) { drag.held = true; try { cv.setPointerCapture(e.pointerId); } catch {} } drag.x = e.clientX; drag.y = e.clientY; drag.at = e.timeStamp; if (here >= 0) return; const k = 57.3 / v.r; turn(-dx * k / Math.max(.35, Math.cos(v.lat * RAD)), dy * k); spin = mix(spin, -dx * k / ms * 1000, .5); dirty = true; };
  cv.onpointerup = cv.onpointercancel = e => { fingers.delete(e.pointerId); if (!drag) return; const tap = drag.far < 6 && e.type === 'pointerup', slow = e.timeStamp - drag.at > 90; drag = null; if (slow) spin = 0; spin = clamp(spin, -260, 260); if (tap && here >= 0) leave(); else if (tap) fold(); };
  const key = e => { if (document.body.classList.contains('open') || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey) return; if (e.key === 'Escape') { if (shown >= 0 && many()) grid(list[here], shown); else if (fan) fold(); else if (here < 0 && !fly) { spotX = v.x; spotY = v.y; aim = rest().r; } else leave(); } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = list.length, d = e.key === 'ArrowRight' ? 1 : -1; if (shown >= 0 && many()) { const c = list[here].clips.length; return view(list[here], (shown + d + c) % c); } open(here < 0 ? (d > 0 ? 0 : n - 1) : (here + d + n) % n); } };
  addEventListener('keydown', key);

  load().then(w => { paint?.add(w); dirty = true; }).catch(() => {}).then(() => box.classList.add('on'));
  requestAnimationFrame(t => {
    was = t; W = box.offsetWidth; H = box.offsetHeight; dpr = Math.min(2, devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; const r = rest(); Object.assign(v, r, { r: r.r * .72 }); const at = location.hash.slice(1), i = at ? list.findIndex(p => p.id.startsWith(at)) : -1;
    // turns to where most of the places are
    let x = 0, y = 0, z = 0; for (const p of list) { const c = Math.cos(p.lat * RAD); x += c * Math.sin(p.lng * RAD); y += Math.sin(p.lat * RAD); z += c * Math.cos(p.lng * RAD); }
    if (i >= 0) open(i); else go({ lng: Math.atan2(x, z) / RAD, lat: clamp(Math.atan2(y, Math.hypot(x, z)) / RAD * .75, -40, 40), ...r }, 2600);
    frame(t);
  });
  return box;
};
})();
