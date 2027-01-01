// The panel: log in, browse, add. After Effects itself is reached through jsx/host.jsx
(() => {
const STORE = 'https://michaelfilmsx.com', VERSION = '1.2.0';
const $ = id => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
const P = { back: 'M19 12H5M11 6l-6 6 6 6', out: 'M12 4v8M7 7a7 7 0 1 0 10 0', go: 'M5 12h14M13 6l6 6-6 6', play: 'M8 5l11 7-11 7z', stop: 'M7 6v12M17 6v12', plus: 'M12 5v14M5 12h14', folder: 'M3.500 18.500v-13h6l2 2.500h9v10.500z', right: 'M9 6l6 6-6 6', link: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5' };
const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', P[n]); s.append(p); return s; };
const mem = { get: k => { try { return JSON.parse(localStorage.getItem('mf-' + k)); } catch { return null; } }, set: (k, v) => { try { v == null ? localStorage.removeItem('mf-' + k) : localStorage.setItem('mf-' + k, JSON.stringify(v)); } catch {} } };
let quiet; const say = t => { const s = $('say'); clearTimeout(quiet); s.textContent = t; s.classList.add('on'); quiet = setTimeout(() => s.classList.remove('on'), 3600); };
$('back').append(icon('back')); $('out').append(icon('out'));

// ---- After Effects and this computer
const adobe = window.__adobe_cep__, need = window.cep_node?.require || window.require, fs = need?.('fs');
const text = x => JSON.stringify(String(x)).replace(/[\u007f-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const ae = (fn, file, name) => new Promise((ok, no) => { if (!adobe) return no(new Error('Open this inside After Effects.')); adobe.evalScript(`mfPanel.${fn}(${text(file.replace(/\\/g, '/'))},${text(name)})`, r => { const [a, ...b] = String(r).split('|'); a === 'ok' ? ok(b.join('|')) : no(new Error(b.join('|') || 'After Effects did not answer.')); }); });
const visit = url => { if (!/^https:\/\//.test(url)) return; window.cep?.util ? window.cep.util.openURLInDefaultBrowser(url) : window.open(url, '_blank', 'noopener'); };
// ---- the store
async function ask(url, body) {
  const t = mem.get('token'), r = await fetch(STORE + '/panel/api/' + url, { method: body ? 'POST' : 'GET', headers: { ...(t && { Authorization: 'Bearer ' + t }), ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) }).catch(() => { throw new Error("The store can't be reached. Check your internet."); });
  if (r.ok) return r; const d = await r.json().catch(() => ({})); if (r.status === 401 && t) { mem.set('token', null); door(); } throw new Error(d.error || 'That did not work. Try again.');
}

// ---- the packs on this computer. Each pack remembers its folder, and the panel only ever reads from it
const KIND = { ffx: 'look', aep: 'project', aet: 'project', wav: 'sound', mp3: 'sound', aif: 'sound', aiff: 'sound', m4a: 'sound', mp4: 'overlay', mov: 'overlay', png: 'overlay', jpg: 'overlay', jpeg: 'overlay' };
const PIC = /^(png|jpe?g|webp|gif|mp4)$/, where = () => mem.get('where') || {}, found = new Map();
const url = f => 'file://' + (/^[A-Za-z]:/.test(f) ? '/' : '') + f.split('/').map((x, i) => i === 0 && /^[A-Za-z]:$/.test(x) ? x : encodeURIComponent(x)).join('/');
async function scan(id) {
  const root = where()[id]; if (!root || !fs) { found.delete(id); return; }
  const all = []; let zips = 0;
  const walk = async (d, dirs) => { if (dirs.length > 12) return; for (const e of await fs.promises.readdir(d, { withFileTypes: true })) { if (/^(\.|__MACOSX$)/.test(e.name) || all.length > 8000) continue; const f = d + '/' + e.name; if (e.isDirectory()) { await walk(f, [...dirs, e.name]).catch(() => {}); continue; } if (!e.isFile()) continue; const ext = (/\.([^.]+)$/.exec(e.name)?.[1] || '').toLowerCase(); if (/^(zip|rar|7z)$/.test(ext)) zips++; all.push({ file: f, name: ext ? e.name.slice(0, -ext.length - 1) : e.name, ext, dirs, kind: KIND[ext] || '' }); } };
  try { await walk(root, []); } catch { found.set(id, { items: [], gone: true }); return; }
  // a picture or short clip named like a preset is its preview, wherever it is in the pack
  const pics = new Map(), taken = new Set(); for (const x of all) if (PIC.test(x.ext)) pics.set(x.name.toLowerCase(), x);
  for (const x of all) if (['look', 'project', 'sound'].includes(x.kind)) { const n = x.name.toLowerCase(), q = pics.get(n) || pics.get(n + '_preview') || pics.get(n + ' preview'); if (q) { x.pic = q; taken.add(q); } }
  const items = all.filter(x => x.kind && !taken.has(x) && !(x.kind === 'overlay' && x.dirs.some(d => /^(previews?|thumbnails?|thumbs|tutorials?)$/i.test(d))));
  // folders that everything is inside of are skipped, so a pack doesn't open on one lonely folder
  let top = items[0]?.dirs.length || 0; for (const x of items) { let i = 0; while (i < top && x.dirs[i] === items[0].dirs[i]) i++; top = i; }
  for (const x of items) x.dir = x.dirs.slice(top).join('/'); items.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })); found.set(id, { items, zips });
}
const itemsIn = p => found.get(p.id)?.items || [], print = () => JSON.stringify([...found].map(([k, v]) => [k, v.gone, v.items.map(x => x.file)]));
async function choose(pack) {
  const c = window.cep?.fs; if (!c || !fs) return say('Open this inside After Effects.');
  const r = (c.showOpenDialogEx || c.showOpenDialog).call(c, false, true, 'Choose the folder with ' + pack.title, where()[pack.id] || '', []); let f = r?.data?.[0]; if (!f) return;
  if (/^file:/.test(f)) f = decodeURIComponent(f.replace(/^file:\/\//, '')); f = f.replace(/\\/g, '/').replace(/^\/([A-Za-z]:)/, '$1').replace(/(.)\/+$/, '$1');
  mem.set('where', { ...where(), [pack.id]: f }); dir = ''; await scan(pack.id); const g = found.get(pack.id); if (!g?.items.length) say(g?.zips ? 'That folder still has a zip in it. Unzip it first.' : 'Nothing to use in that folder. Try another one.'); draw();
}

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
async function add(box, pack, x) { if (box.classList.contains('busy')) return; box.classList.add('busy'); try { say(await ae(VERB[x.kind], x.file, x.name)); } catch (e) { say(e.message); } box.classList.remove('busy'); }
const hue = n => { let h = 0; for (const c of n) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function tile(pack, x) {
  const b = el('button', 'tile'), p = el('div', 'pic'); b.title = 'Add ' + x.name; p.style.setProperty('--a', `hsl(${hue(x.name)} 22% 24%)`); p.style.setProperty('--b', `hsl(${(hue(x.name) + 50) % 360} 25% 9%)`); b.append(p, el('b', '', x.name)); b.onclick = () => add(b, pack, x);
  const q = x.pic || (x.kind === 'overlay' && x.ext !== 'mov' ? x : null); if (q) { b.show = () => { const m = el(q.ext === 'mp4' ? 'video' : 'img'); if (q.ext === 'mp4') { m.muted = m.loop = true; m.preload = 'metadata'; b.onmouseenter = () => m.play().catch(() => {}); b.onmouseleave = () => m.pause(); } else m.alt = ''; m.onerror = () => m.remove(); m.src = url(q.file); p.append(m); }; watch.observe(b); } return b;
}
function row(pack, x) {
  const r = el('div', 'row'), n = el('div', 'name'), a = el('button', 'round'), h = el('button', 'round'); n.append(el('b', '', x.name), el('small', '', $('find').value.trim() ? [pack.title, x.dir].filter(Boolean).join(' / ') : x.ext.toUpperCase())); a.append(icon('plus')); a.title = 'Add at the playhead'; a.setAttribute('aria-label', 'Add ' + x.name); a.onclick = () => add(r, pack, x); h.append(icon('play')); h.title = 'Listen'; h.setAttribute('aria-label', 'Listen to ' + x.name);
  const off = () => { h.classList.remove('on'); h.replaceChildren(icon('play')); }; h.onclick = async () => { const mine = playing?.h === h; audio.pause(); playing?.off(); playing = null; if (mine) return; playing = { h, off }; h.classList.add('on'); h.replaceChildren(icon('stop')); try { audio.src = url(x.file); audio.onended = () => { off(); playing = null; }; await audio.play(); } catch (e) { if (playing?.h === h) { off(); playing = null; say("This sound can't play here, but you can still add it."); } } };
  if (/^aif/.test(x.ext)) h.hidden = true; r.append(h, n, a); return r;
}
const inside = (x, d) => !d || x.dir === d || (x.dir || '').startsWith(d + '/');
const groups = (pack, items, bare) => { const out = []; for (const [k, name] of NAMES) { const l = items.filter(x => x[0].kind === k); if (!l.length) continue; const box = el('div', k === 'sound' ? 'list' : 'tiles'); box.append(...l.slice(0, 600).map(([x, p]) => k === 'sound' ? row(p, x) : tile(p, x))); if (!bare || new Set(items.map(x => x[0].kind)).size > 1) out.push(el('h2', 'sub', name)); out.push(box); } return out; };
// the folders right inside this one, in the same order File Explorer uses
const walk = d => { dir = d; $('find').value = ''; draw(); scrollTo(0, 0); };
function foldersIn(pack) { const n = new Map(); for (const x of itemsIn(pack)) if (inside(x, dir) && (x.dir || '') !== dir) { const f = x.dir.slice(dir ? dir.length + 1 : 0).split('/')[0]; n.set(f, (n.get(f) || 0) + 1); } const box = el('div', 'folders'); box.append(...[...n].sort((a, b) => a[0].localeCompare(b[0], 'en', { numeric: true })).map(([f, c]) => { const b = el('button', 'folder'); b.append(icon('folder'), el('b', '', f), el('small', '', c), icon('right')); b.onclick = () => walk(dir ? dir + '/' + f : f); return b; })); return n.size ? [box] : []; }
function trail(pack) { if (!dir) return []; const t = el('div', 'trail'), parts = dir.split('/'), go = (name, d) => { const b = el('button', '', name); b.onclick = () => walk(d); t.append(b, el('span', '', '/')); }; go(pack.title, ''); parts.slice(0, -1).forEach((p, i) => go(p, parts.slice(0, i + 1).join('/'))); return [t]; }
const cover = (p, seen) => { const b = el('button', 'pack' + (p.own ? '' : ' buy')), w = el('div', 'pic'); if (p.cover) { const i = el('img'); i.src = p.cover; i.alt = ''; w.append(i); } const n = itemsIn(p).length, s = el('small', '', p.own ? n ? `${n} item${n === 1 ? '' : 's'}` : 'Choose folder' : p.price ? '$' + (Number.isInteger(p.price) ? p.price : p.price.toFixed(2)) : 'Free'); if (!p.own && p.was) s.append(el('s', '', '$' + p.was)); b.append(w, el('b', '', p.title), s); if (p.own && seen && seen[p.id] !== p.version) b.append(el('span', 'new', seen[p.id] ? 'Updated' : 'New')); b.onclick = () => { if (!p.own) return visit(p.url); open_ = p.id; dir = ''; $('find').value = ''; draw(); scrollTo(0, 0); }; return b; };
function draw() {
  if (!lib) return; const q = $('find').value.trim().toLowerCase(), pack = lib.packs.find(p => p.id === open_ && p.own), m = $('main'), mine = lib.packs.filter(p => p.own); audio.pause(); playing = null; $('back').hidden = !pack && !q; if (pack && dir && !itemsIn(pack).some(x => inside(x, dir))) dir = ''; let out = [];
  if (q) { const l = (pack ? [pack] : mine).flatMap(p => itemsIn(p).filter(x => !pack || inside(x, dir)).map(x => [x, p])).filter(([x, p]) => `${x.name} ${x.dir || ''} ${p.title}`.toLowerCase().includes(q)); out = l.length ? groups(null, l) : [el('p', 'empty', 'Nothing called that.')]; }
  else if (pack) {
    const seen = mem.get('seen') || {}, newer = seen[pack.id] && seen[pack.id] !== pack.version, has = found.get(pack.id), all = itemsIn(pack), b = (t, i, fn) => { const x = el('button', 'go', t); x.append(icon(i)); x.onclick = fn; return x; }, down = t => b(t, 'link', () => { const k = mem.get('seen') || {}; k[pack.id] = pack.version; mem.set('seen', k); visit(pack.page); }), two = (...l) => { const d = el('div', 'two'); d.append(...l); return d; }; if (!newer) { seen[pack.id] = pack.version; mem.set('seen', seen); }
    if (!all.length) out = [el('h2', '', pack.title), el('p', 'tip', has?.gone ? "Its folder isn't there any more. Choose where it is now." : 'Download it and unzip it, then choose the folder. You only do this once.'), two(b('Choose folder', 'folder', () => choose(pack)), down('Download'))];
    else { const here = all.filter(x => (x.dir || '') === dir); out = [...trail(pack), el('h2', '', dir ? dir.split('/').pop() : pack.title), ...(newer && !dir ? [el('p', 'tip', 'There is a newer version. Download it, then choose its folder.'), two(down('Download'), b('Choose folder', 'folder', () => choose(pack)))] : []), ...(here.some(x => x.kind === 'look') ? [el('p', 'tip', 'Select layers first, or it goes on an adjustment layer.')] : []), ...foldersIn(pack), ...groups(pack, here.map(x => [x, pack]), true), ...(dir || newer ? [] : [two(b('Change folder', 'folder', () => choose(pack)))])]; }
  }
  else { const seen = mem.get('seen'); if (!seen) mem.set('seen', Object.fromEntries(mine.map(p => [p.id, p.version]))); const a = el('div', 'packs'), b = el('div', 'packs'), more = lib.packs.filter(p => !p.own); a.append(...mine.map(p => cover(p, seen))); b.append(...more.map(p => cover(p))); if (lib.newest && lib.newest !== VERSION) { const g = el('button', 'go', 'A newer panel is out'); g.append(icon('link')); g.onclick = () => visit(STORE + '/panel'); out.push(g); } out.push(el('h2', '', 'Your packs'), mine.length ? a : el('p', 'empty', 'Nothing here yet.')); if (more.length) out.push(el('h2', 'sub', 'More from the store'), b); }
  m.replaceChildren(...out);
}
$('back').onclick = () => { if ($('find').value) $('find').value = ''; else if (dir) dir = dir.split('/').slice(0, -1).join('/'); else open_ = ''; draw(); scrollTo(0, 0); }; let typing; $('find').oninput = () => { clearTimeout(typing); typing = setTimeout(draw, 140); };
let got = 0; const look = async () => { await Promise.all((lib?.packs || []).filter(p => p.own).map(p => scan(p.id))); };
// files added to or taken out of a folder show up when you come back to the panel
const again = async () => { const was = print(); await look(); if (lib && print() !== was && !document.querySelector('.busy') && !playing) draw(); };
async function load(loud) { if (!mem.get('token')) return; try { const d = await (await ask('library')).json(), was = JSON.stringify(lib); got = Date.now(); mem.set('library', d); lib = d; await look(); if (JSON.stringify(d) !== was && !document.querySelector('.busy') && !playing) draw(); } catch (e) { if (loud && mem.get('token')) { say(e.message); if (!lib) $('main').replaceChildren(el('p', 'empty', e.message)); } } }
function start() { $('door').hidden = true; $('app').hidden = false; lib = mem.get('library'); lib ? look().then(draw) : $('main').replaceChildren(el('p', 'empty', 'Getting your packs')); load(true); }
addEventListener('focus', () => { again(); if (Date.now() - got > 6e4) load(); }); setInterval(() => load(), 10 * 6e4);
mem.get('token') ? start() : door();
})();
