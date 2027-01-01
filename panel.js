// The After Effects panel's side of the store: logging in with a code by email, and what a buyer owns.
// The panel itself is in the folder "panel". Nothing here is reachable without a login except asking for a code
const express = require('express'), crypto = require('crypto');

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
  const kept = new Map(); // remembered for 2 minutes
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

  // ---- the packs, and which are theirs. Only names, covers and links: the files are on the buyer's own computer and never come from here
  api.get('/library', async (req, res) => {
    let mine; try { mine = await owns(req.email); } catch (e) { console.error('Panel, orders:', e.message); return res.status(503).json({ error: 'Your orders could not be read right now. Try again in a minute.' }); }
    const packs = []; for (const p of s.products()) {
      const own = mine.get(p.id), has = mine.has(p.id); if (p.no_panel) continue; if (!has && (p.deleted || p.vis !== 'Visible' || !s.released(p))) continue;
      const now = s.priced(p), base = { id: p.id, title: p.title, cover: !p.deleted && p.covers[0] ? s.BASE_URL + p.covers[0] : '', own: has };
      if (!has) { packs.push({ ...base, price: p.free ? 0 : Number(now.price), was: Number(now.was) || 0, url: s.BASE_URL + '/?p=' + p.id }); continue; }
      packs.push({ ...base, page: s.BASE_URL + (own ? '/success?session_id=' + own : '/?p=' + p.id), version: crypto.createHash('sha1').update(p.files.map(f => f.stored).join()).digest('hex').slice(0, 10) });
    }
    res.json({ brand: s.settings().brand, email: req.email, store: s.BASE_URL, packs, newest: s.version() });
  });
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));
};
