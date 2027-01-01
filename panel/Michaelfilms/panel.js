// The panel: log in, browse, add. After Effects itself is reached through jsx/host.jsx
(() => {
const STORE = 'https://michaelfilmsx.com', VERSION = '1.1.0';
const $ = id => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const P = { back: 'M19 12H5M11 6l-6 6 6 6', out: 'M12 4v8M7 7a7 7 0 1 0 10 0', go: 'M5 12h14M13 6l6 6-6 6', play: 'M8 5l11 7-11 7z', stop: 'M7 6v12M17 6v12', plus: 'M12 5v14M5 12h14', folder: 'M3.500 18.500v-13h6l2 2.500h9v10.500z', right: 'M9 6l6 6-6 6', link: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5' };
const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', P[n]); s.append(p); return s; };
const mem = { get: k => { try { return JSON.parse(localStorage.getItem('mf-' + k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('mf-' + k) : localStorage.setItem('mf-' + k, JSON.stringify(v)); } catch {} } };
let quiet; const say = t => { const s = $('say'); clearTimeout(quiet); s.textContent = t; s.classList.add('on'); quiet = setTimeout(() => s.classList.remove('on'), 3600); };
$('back').append(icon('back')); $('out').append(icon('out'));

// ---- After Effects and this computer
const adobe = window.__adobe_cep__, need = window.cep_node?.require || window.require, fs = need?.('fs'), path = need?.('path');
const text = x => JSON.stringify(String(x)).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const ae = (fn, file, name) => new Promise((ok, no) => { if (!adobe) return no(new Error('Open this inside After Effects.')); adobe.evalScript(`mfPanel.${fn}(${text(file.replace(/\\/g, '/'))},${text(name)})`, r => { const [a, ...b] = String(r).split('|'); a === 'ok' ? ok(b.join('|')) : no(new Error(b.join('|') || 'After Effects did not answer.')); }); });
const visit = url => { if (!/^https:\/\//.test(url)) return; window.cep?.util ? window.cep.util.openURLInDefaultBrowser(url) : window.open(url, '_blank', 'noopener'); };
const home = () => { let d = decodeURIComponent(adobe.getSystemPath('userData')).replace(/^file:\/\//, ''); if (/^\/[A-Za-z]:/.test(d)) d = d.slice(1); return path.join(d, 'Michaelfilms'); };
const safe = n => String(n).replace(/[^\p{L}\p{N} ._()-]/gu, '').replace(/^[. ]+|[. ]+$/g, '').slice(0, 80) || 'file';

// ---- the store
async function ask(url, body) {
  const t = mem.get('token'), r = await fetch(STORE + '/panel/api/' + url, { method: body ? 'POST' : 'GET', headers: { ...(t && { Authorization: 'Bearer ' + t }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) }).catch(() => { throw new Error("The store can't be reached. Check your internet."); });
  if (r.ok) return r; const d = await r.json().catch(() => ({})); if (r.status === 401 && t) { mem.set('token', null); door(); } throw new Error(d.error || 'That did not work. Try again.');
}
// downloads once and keeps it. The name only counts as done when the whole file is there
async function keep(pack, x, step) {
  const dir = path.join(home(), safe(pack.title) + ' ' + pack.id.slice(0, 6), x.id), to = path.join(dir, safe(x.name) + '.' + x.ext); try { if (fs.statSync(to).size === x.size) return to; } catch {}
  const r = await ask(`file/${pack.id}/${x.id}`), read = r.body.getReader(), part = to + '.part'; fs.mkdirSync(dir, { recursive: true }); const f = fs.openSync(part, 'w'); let n = 0;
  try { for (;;) { const { done, value } = await read.read(); if (done) break; fs.writeSync(f, value); n += value.length; step(n / x.size); } } catch { throw new Error('The download stopped. Try again.'); } finally { fs.closeSync(f); }
  if (n !== x.size) throw new Error('The download stopped. Try again.'); fs.renameSync(part, to); return to;
}
const blobs = new Map(); const blob = (pack, id) => { if (!blobs.has(id)) blobs.set(id, ask(`file/${pack.id}/${id}`).then(r => r.blob()).then(b => URL.createObjectURL(b)).catch(e => { blobs.delete(id); throw e; })); return blobs.get(id); };

// ---- logging in
function door(email) {
  $('app').hidden = true; const d = $('door'); d.hidden = false; const h = el('h1', '', email ? 'Check your email' : 'Your packs, right here.'), p = el('p', '', email ? `If ${email} bought something, a code is on its way.` : 'Log in with the email you bought with.'), f = el('form'), i = el('input'), b = el('button'), bad = el('p', '', ''); bad.id = 'bad'; bad.setAttribute('role', 'alert'); b.append(icon('go')); b.setAttribute('aria-label', 'Continue'); i.type = email ? 'text' : 'email'; i.placeholder = email ? '000000' : 'you@email.com'; i.setAttribute('aria-label', email ? 'Code' : 'Email'); if (email) { i.id = 'code'; i.maxLength = 7; } else i.value = mem.get('email') || ''; f.noValidate = true; f.append(i, b);
  f.onsubmit = async e => { e.preventDefault(); if (!i.value.trim()) return i.focus(); b.disabled = true; bad.textContent = ''; try { if (!email) { await ask('code', { email: i.value }); mem.set('email', i.value.trim()); return door(i.value.trim()); } const r = await (await ask('login', { email, code: i.value })).json(); mem.set('token', r.token); d.hidden = true; start(); } catch (x) { bad.textContent = x.message; } b.disabled = false; };
  d.replaceChildren(h, p, f, bad); if (email) { const o = el('button', '', 'Use another email'); o.id = 'other'; o.onclick = () => door(); d.append(o); } d.style.animation = 'none'; d.offsetHeight; d.style.animation = ''; i.focus();
}
$('out').onclick = () => { if ($('out').dataset.sure) { mem.set('token', null); mem.set('library', null); lib = null; open_ = dir = ''; door(); return; } $('out').dataset.sure = 1; say('Click again to log out.'); setTimeout(() => delete $('out').dataset.sure, 3600); };

// ---- browsing
let lib, open_ = '', dir = '', audio = new Audio(), playing; const VERB = { look: 'look', sound: 'sound', overlay: 'overlay', project: 'project' }, NAMES = [['look', 'Looks'], ['sound', 'Sounds'], ['overlay', 'Overlays'], ['project', 'Projects']];
const watch = new IntersectionObserver(l => { for (const x of l) if (x.isIntersecting) { watch.unobserve(x.target); x.target.show(); } }, { rootMargin: '200px' });
async function add(box, pack, x) { if (box.classList.contains('busy')) return; if (!fs) return say('Open this inside After Effects.'); box.classList.add('busy'); try { const f = await keep(pack, x, p => box.style.setProperty('--p', p)); say(await ae(VERB[x.kind], f, x.name)); } catch (e) { say(e.message); } box.classList.remove('busy'); box.style.removeProperty('--p'); }
const hue = n => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function tile(pack, x) {
  const b = el('button', 'tile'), p = el('div', 'pic'); b.title = 'Add ' + x.name; p.style.setProperty('--a', `hsl(${hue(x.name)} 22% 24%)`); p.style.setProperty('--b', `hsl(${(hue(x.name) + 50) % 360} 25% 9%)`); b.append(p, el('b', '', x.name)); b.onclick = () => add(b, pack, x);
  const id = x.pic || (x.kind === 'overlay' && x.size < 4e7 && x.ext !== 'mov' ? x.id : ''), type = x.pic ? x.picType : x.ext; if (id) { b.show = () => blob(pack, id).then(u => { const m = el(type === 'mp4' ? 'video' : 'img'); if (type === 'mp4') { m.muted = m.loop = true; b.onmouseenter = () => m.play().catch(() => {}); b.onmouseleave = () => m.pause(); } else m.alt = ''; m.src = u; p.append(m); }).catch(() => {}); watch.observe(b); } return b;
}
function row(pack, x) {
  const r = el('div', 'row'), n = el('div', 'name'), a = el('button', 'round'), h = el('button', 'round'); n.append(el('b', '', x.name), el('small', '', $('find').value.trim() ? [pack.title, x.dir].filter(Boolean).join(' / ') : x.ext.toUpperCase())); a.append(icon('plus')); a.title = 'Add at the playhead'; a.setAttribute('aria-label', 'Add ' + x.name); a.onclick = () => add(r, pack, x); h.append(icon('play')); h.title = 'Listen'; h.setAttribute('aria-label', 'Listen to ' + x.name);
  const off = () => { h.classList.remove('on'); h.replaceChildren(icon('play')); }; h.onclick = async () => { const mine = playing?.h === h; audio.pause(); playing?.off(); playing = null; if (mine) return; playing = { h, off }; h.classList.add('on'); h.replaceChildren(icon('stop')); try { const u = await blob(pack, x.id); if (playing?.h !== h) return; audio.src = u; audio.onended = () => { off(); playing = null; }; await audio.play(); } catch (e) { if (playing?.h === h) { off(); playing = null; say(e.name === 'Error' ? e.message : "This sound can't play here, but you can still add it."); } } };
  if (/^aif/.test(x.ext)) h.hidden = true; r.append(h, n, a); return r;
}
const inside = (x, d) => !d || x.dir === d || (x.dir || '').startsWith(d + '/');
const groups = (pack, items, bare) => { const out = []; for (const [k, name] of NAMES) { const l = items.filter(x => x[0].kind === k); if (!l.length) continue; const box = el('div', k === 'sound' ? 'list' : 'tiles'); box.append(...l.slice(0, 600).map(([x, p]) => k === 'sound' ? row(p, x) : tile(p, x))); if (!bare || new Set(items.map(x => x[0].kind)).size > 1) out.push(el('h2', 'sub', name)); out.push(box); } return out; };
// the folders right inside this one, in the same order File Explorer uses
const walk = d => { dir = d; $('find').value = ''; draw(); scrollTo(0, 0); };
function foldersIn(pack) { const n = new Map(); for (const x of pack.items) if (inside(x, dir) && (x.dir || '') !== dir) { const f = x.dir.slice(dir ? dir.length + 1 : 0).split('/')[0]; n.set(f, (n.get(f) || 0) + 1); } const box = el('div', 'folders'); box.append(...[...n].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([f, c]) => { const b = el('button', 'folder'); b.append(icon('folder'), el('b', '', f), el('small', '', c), icon('right')); b.onclick = () => walk(dir ? dir + '/' + f : f); return b; })); return n.size ? [box] : []; }
function trail(pack) { if (!dir) return []; const t = el('div', 'trail'), parts = dir.split('/'), go = (name, d) => { const b = el('button', '', name); b.onclick = () => walk(d); t.append(b, el('span', '', '/')); }; go(pack.title, ''); parts.slice(0, -1).forEach((p, i) => go(p, parts.slice(0, i + 1).join('/'))); return [t]; }
const cover = (p, seen) => { const b = el('button', 'pack' + (p.own ? '' : ' buy')), w = el('div', 'pic'); if (p.cover) { const i = el('img'); i.src = p.cover; i.alt = ''; w.append(i); } const s = el('small', '', p.own ? p.items.length ? `${p.items.length} item${p.items.length === 1 ? '' : 's'}` : 'Download page' : p.price ? '$' + (Number.isInteger(p.price) ? p.price : p.price.toFixed(2)) : 'Free'); if (!p.own && p.was) s.append(el('s', '', '$' + p.was)); b.append(w, el('b', '', p.title), s); if (p.own && seen && seen[p.id] !== p.version) b.append(el('span', 'new', seen[p.id] ? 'Updated' : 'New')); b.onclick = () => { if (!p.own) return visit(p.url); if (!p.items.length) return visit(p.page); open_ = p.id; dir = ''; $('find').value = ''; draw(); scrollTo(0, 0); }; return b; };
function draw() {
  if (!lib) return; const q = $('find').value.trim().toLowerCase(), pack = lib.packs.find(p => p.id === open_ && p.own), m = $('main'), mine = lib.packs.filter(p => p.own); audio.pause(); playing = null; $('back').hidden = !pack && !q; if (pack && dir && !pack.items.some(x => inside(x, dir))) dir = ''; let out = [];
  if (q) { const l = (pack ? [pack] : mine).flatMap(p => p.items.filter(x => !pack || inside(x, dir)).map(x => [x, p])).filter(([x, p]) => `${x.name} ${x.dir || ''} ${p.title}`.toLowerCase().includes(q)); out = l.length ? groups(null, l) : [el('p', 'empty', 'Nothing called that.')]; }
  else if (pack) { const seen = mem.get('seen') || {}; seen[pack.id] = pack.version; mem.set('seen', seen); const here = pack.items.filter(x => (x.dir || '') === dir); out = [...trail(pack), el('h2', '', dir ? dir.split('/').pop() : pack.title), ...(here.some(x => x.kind === 'look') ? [el('p', 'tip', 'Select layers first, or it goes on an adjustment layer.')] : []), ...foldersIn(pack), ...groups(pack, here.map(x => [x, pack]), true)]; }
  else { const seen = mem.get('seen'); if (!seen) mem.set('seen', Object.fromEntries(mine.map(p => [p.id, p.version]))); const a = el('div', 'packs'), b = el('div', 'packs'), more = lib.packs.filter(p => !p.own); a.append(...mine.map(p => cover(p, seen))); b.append(...more.map(p => cover(p))); if (lib.newest && lib.newest !== VERSION) { const g = el('button', 'go', 'A newer panel is out'); g.append(icon('link')); g.onclick = () => visit(STORE + '/panel'); out.push(g); } out.push(el('h2', '', 'Your packs'), mine.length ? a : el('p', 'empty', 'Nothing here yet.')); if (more.length) out.push(el('h2', 'sub', 'More from the store'), b); }
  m.replaceChildren(...out);
}
$('back').onclick = () => { if ($('find').value) $('find').value = ''; else if (dir) dir = dir.split('/').slice(0, -1).join('/'); else open_ = ''; draw(); scrollTo(0, 0); }; let typing; $('find').oninput = () => { clearTimeout(typing); typing = setTimeout(draw, 140); };
let got = 0; async function load(loud) { if (!mem.get('token')) return; try { const d = await (await ask('library')).json(), was = JSON.stringify(lib); got = Date.now(); mem.set('library', d); lib = d; if (JSON.stringify(d) !== was && !document.querySelector('.busy') && !playing) draw(); } catch (e) { if (loud && mem.get('token')) { say(e.message); if (!lib) $('main').replaceChildren(el('p', 'empty', e.message)); } } }
function start() { $('door').hidden = true; $('app').hidden = false; lib = mem.get('library'); lib ? draw() : $('main').replaceChildren(el('p', 'empty', 'Getting your packs')); load(true); }
addEventListener('focus', () => { if (Date.now() - got > 6e4) load(); }); setInterval(() => load(), 10 * 6e4);
mem.get('token') ? start() : door();
})();
