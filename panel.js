// The After Effects panel's side of the store: logging in with a code by email, what a buyer owns, and the files inside each pack.
// The panel itself is in the folder "panel". Nothing here is reachable without a login except asking for a code
const express = require('express'), fs = require('fs'), path = require('path'), crypto = require('crypto'), zip = require('yauzl');

module.exports = (app, s) => {
  const api = express.Router(); app.use('/panel/api', api);
  // the panel is a page on the buyer's own computer, so it asks from another origin. The login goes in a header and never in a cookie
  api.use((req, res, next) => { res.set({ 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Max-Age': '86400', 'Cache-Control': 'no-store' }); req.method === 'OPTIONS' ? res.sendStatus(204) : next(); });
  api.use(express.json({ limit: '3kb' }));
  const clean = x => String(x || '').trim().toLowerCase(), ipOf = req => req.get('cf-connecting-ip') || req.ip;
  const HOUR = 36e5, used = new Map(); // how often something was done lately, by name
  const often = (key, most, time) => { const now = Date.now(), l = (used.get(key) || []).filter(t => now - t < time); if (l.length >= most) return true; if (used.size > 20000) used.clear(); used.set(key, [...l, now]); return false; };

  // ---- what an email address owns. Refunded orders and links that were turned off don't count. An expired link does, since the license doesn't run out
  async function owned(email) {
    const mine = new Map();
    // your own address has every pack, so you can try the panel
    if (s.CONTACT_EMAIL && email === clean(s.CONTACT_EMAIL)) { for (const p of s.products()) if (!p.deleted) mine.set(p.id, ''); return mine; }
    for (const l of s.leads()) if (l.email === email && !s.orders()['free_' + l.token]?.off) mine.set(l.product, 'free_' + l.token);
    if (s.stripe) for (const o of await s.sales(0)) if (clean(o.email) === email && !(o.refunded > 0 && o.refunded >= o.total) && !s.orders()[o.id]?.off) for (const i of o.items) mine.set(i.id, o.id);
    return mine;
  }
  const kept = new Map(); // remembered for 2 minutes, because every file asks
  async function owns(email) { const k = kept.get(email); if (k && k.at > Date.now() - 12e4) return k.mine; const mine = await owned(email); if (kept.size > 2000) kept.clear(); kept.set(email, { at: Date.now(), mine }); return mine; }

  // ---- logging in. The answer is the same whether the address bought something or not
  const key = crypto.createHash('sha256').update('panel:' + s.PASSWORD).digest(), sign = x => crypto.createHmac('sha256', key).update(x).digest('base64url');
  const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
  const codes = new Map();
  async function sendCode(email) {
    if (often('mail:' + email, 3, HOUR) || !(await owns(email)).size) return;
    // the free email plan is small, so codes can never use up what orders need
    if (often('mail', 25, 24 * HOUR) || s.mailsLeft() < 15) return console.error('Panel: too many codes today, none sent.');
    const code = String(crypto.randomInt(1e6)).padStart(6, '0'); codes.set(email, { code: sign(email + code), until: Date.now() + 15 * 6e4, tries: 0 });
    await s.mail({ to: [email], ...(s.CONTACT_EMAIL && { reply_to: s.CONTACT_EMAIL }), subject: `${code} is your ${s.settings().brand} code`, text: `Your code for the After Effects panel:\n\n${code}\n\nIt works for 15 minutes. If you didn't ask for it, you can ignore this email.\n\n${s.settings().brand}` });
  }
  api.post('/code', (req, res) => {
    const email = clean(req.body?.email); if (email.length > 200 || !s.LOOKS_OK.test(email)) return res.status(400).json({ error: 'That email address does not look right.' });
    if (!s.canMail) return res.status(503).json({ error: 'Logging in is not set up yet.' });
    if (often('ask:' + ipOf(req), 6, HOUR)) return res.status(429).json({ error: 'You have asked a few times already. Try again in an hour.' });
    res.json({ ok: true }); sendCode(email).catch(e => console.error('Panel, code:', e.message));
  });
  api.post('/login', (req, res) => {
    const email = clean(req.body?.email), c = codes.get(email), no = () => res.status(401).json({ error: 'That code is not right, or it ran out. Check it, or ask for a new one.' });
    if (often('try:' + ipOf(req), 20, HOUR)) return res.status(429).json({ error: 'Too many tries. Wait an hour.' });
    if (!c || c.until < Date.now() || ++c.tries > 5) { codes.delete(email); return no(); }
    if (!same(c.code, sign(email + String(req.body?.code || '').replace(/\D/g, '')))) return no();
    codes.delete(email); const body = Buffer.from(JSON.stringify({ e: email, t: Date.now() + 180 * 864e5 })).toString('base64url'); res.json({ token: body + '.' + sign(body), email });
  });
  const who = req => { const [body, sig] = (/^Bearer (\S{20,600})$/.exec(req.get('authorization') || '')?.[1] || '').split('.'); if (!sig || !same(sig, sign(body))) return ''; try { const x = JSON.parse(Buffer.from(body, 'base64url')); return x.t > Date.now() ? x.e : ''; } catch { return ''; } };
  api.use((req, res, next) => { req.email = who(req); req.email ? next() : res.status(401).json({ error: 'Log in again.' }); });

  // ---- what is inside a pack: the files in its zips that After Effects can use
  const KIND = { ffx: 'look', aep: 'project', aet: 'project', wav: 'sound', mp3: 'sound', aif: 'sound', aiff: 'sound', m4a: 'sound', mp4: 'overlay', mov: 'overlay', png: 'overlay', jpg: 'overlay', jpeg: 'overlay' };
  const PIC = /\.(png|jpe?g|webp|gif|mp4)$/i, TYPE = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', aif: 'audio/aiff', aiff: 'audio/aiff' };
  const ext = n => path.posix.extname(n).slice(1).toLowerCase(), stem = n => path.posix.basename(n, path.posix.extname(n)), shelf = new Map();
  const inside = file => new Promise((ok, no) => zip.open(file, { lazyEntries: true, autoClose: true }, (e, z) => { if (e) return no(e); const out = []; z.on('entry', x => { if (!/\/$/.test(x.fileName) && !/(^|\/)(__MACOSX\/|\.)/.test(x.fileName) && !x.isEncrypted?.()) out.push({ name: x.fileName, size: x.uncompressedSize }); out.length < 5000 ? z.readEntry() : ok(out); }); z.on('end', () => ok(out)); z.on('error', no); z.readEntry(); }));
  async function look(f) {
    if (shelf.has(f.stored)) return shelf.get(f.stored);
    const file = s.data('files/' + f.stored); let all = [], inZip = ext(f.name) === 'zip';
    try { all = inZip ? await inside(file) : [{ name: f.name, size: (await fs.promises.stat(file)).size }]; } catch (e) { console.error('Panel, reading', f.name + ':', e.message); return []; }
    all = all.map(x => ({ ...x, id: crypto.createHash('sha1').update(f.stored + '\n' + x.name).digest('hex').slice(0, 16), kind: KIND[ext(x.name)] || '', stored: f.stored, inZip }));
    // a picture or short clip named like a preset, next to it or in a preview folder, is that preset's preview
    const pics = new Map(), taken = new Set(); for (const x of all) if (PIC.test(x.name)) pics.set(stem(x.name).toLowerCase(), x);
    for (const x of all) if (['look', 'project', 'sound'].includes(x.kind)) { const n = stem(x.name).toLowerCase(), p = pics.get(n) || pics.get(n + '_preview') || pics.get(n + ' preview'); if (p) { x.pic = p.id; taken.add(p); } }
    const out = all.map(x => taken.has(x) || /(^|\/)(previews?|thumbnails?|thumbs|tutorials?)\//i.test(x.name) && x.kind === 'overlay' ? { ...x, kind: '' } : x);
    shelf.set(f.stored, out); if (shelf.size > 400) shelf.delete(shelf.keys().next().value); return out;
  }
  // the folders a file is in, and how many of them everything in the pack is inside of. Those are skipped, so a pack doesn't open on one lonely folder
  const folders = x => x.name.split('/').slice(0, -1).filter(f => f && f !== '.');
  const shared = l => { if (!l.length) return 0; const a = folders(l[0]); let n = a.length; for (const x of l) { const b = folders(x); let i = 0; while (i < n && a[i] === b[i]) i++; n = i; } return n; };
  const itemsOf = async p => (await Promise.all(p.files.map(look))).flat();
  api.get('/library', async (req, res) => {
    let mine; try { mine = await owns(req.email); } catch (e) { console.error('Panel, orders:', e.message); return res.status(503).json({ error: 'Your orders could not be read right now. Try again in a minute.' }); }
    const packs = []; for (const p of s.products()) {
      const own = mine.get(p.id), has = mine.has(p.id); if (!has && (p.deleted || p.vis !== 'Visible' || !s.released(p))) continue;
      const now = s.priced(p), base = { id: p.id, title: p.title, cover: !p.deleted && p.covers[0] ? s.BASE_URL + p.covers[0] : '', own: has };
      if (!has) { packs.push({ ...base, price: p.free ? 0 : Number(now.price), was: Number(now.was) || 0, url: s.BASE_URL + '/?p=' + p.id }); continue; }
      const all = await itemsOf(p), top = shared(all.filter(x => x.kind)); packs.push({ ...base, page: s.BASE_URL + (own ? '/success?session_id=' + own : '/?p=' + p.id), version: crypto.createHash('sha1').update(p.files.map(f => f.stored).join()).digest('hex').slice(0, 10),
        items: all.filter(x => x.kind).map(x => ({ id: x.id, name: stem(x.name), ext: ext(x.name), kind: x.kind, group: path.posix.basename(path.posix.dirname(x.name)).replace(/^\.$/, ''), dir: folders(x).slice(top).join('/'), size: x.size, ...(x.pic && { pic: x.pic, picType: ext(all.find(y => y.id === x.pic).name) }) })).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })) });
    }
    res.json({ brand: s.settings().brand, email: req.email, store: s.BASE_URL, packs, newest: s.version() });
  });
  // one file out of a pack. Whether it is theirs is checked every time
  api.get('/file/:pack/:item', async (req, res) => {
    let mine; try { mine = await owns(req.email); } catch { return res.status(503).json({ error: 'Try again in a minute.' }); }
    const p = mine.has(req.params.pack) && s.products().find(p => p.id === req.params.pack), x = p && (await itemsOf(p)).find(x => x.id === req.params.item);
    if (!x) return res.status(404).json({ error: 'That file is not in your library any more.' });
    const file = s.data('files/' + x.stored), fail = e => { if (e && !res.headersSent) { console.error('Panel, file:', e.message); res.status(500).json({ error: 'That file could not be read.' }); } else res.destroy(); };
    res.type(TYPE[ext(x.name)] || 'application/octet-stream').set('X-Content-Type-Options', 'nosniff');
    if (!x.inZip) return res.sendFile(file, { cacheControl: false }, e => e && fail(e));
    zip.open(file, { lazyEntries: true, autoClose: false }, (e, z) => {
      if (e) return fail(e); let found = false; res.on('close', () => z.close());
      z.on('error', fail); z.on('end', () => found || fail(new Error('gone from the zip')));
      z.on('entry', y => { if (y.fileName !== x.name) return z.readEntry(); found = true; z.openReadStream(y, (e, r) => { if (e) return fail(e); res.set('Content-Length', String(y.uncompressedSize)); r.on('error', fail); r.pipe(res); }); }); z.readEntry();
    });
  });
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
};
