// The phone app at /admin/app: login, Face ID, notifications and the numbers behind it. The screens are in phone.html
const express = require('express'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const push = require('web-push'), fido = require('@simplewebauthn/server');

module.exports = (app, s) => {
  // phone.json: the notification keys, the phones that get them, Face ID keys, and your goal. Kept out of backups because the keys are private
  const FILE = s.data('phone.json'), INBOX = s.data('messages.json'), SPOTS = s.data('spots.json');
  const put = (file, x) => { fs.writeFileSync(file + '.tmp', JSON.stringify(x), { mode: 0o600 }); fs.renameSync(file + '.tmp', file); };
  const read = (file, or) => { try { return JSON.parse(fs.readFileSync(file)); } catch { return or; } };
  let me = { phones: [], faces: [], told: null, goal: 0, seen: 0, recap: '', ...read(FILE, {}) }, inbox = read(INBOX, []), spots = read(SPOTS, []);
  const keep = () => put(FILE, me), keepInbox = () => put(INBOX, inbox), keepSpots = () => put(SPOTS, spots);
  if (!me.vapid) { me.vapid = push.generateVAPIDKeys(); keep(); }
  const home = new URL(s.BASE_URL), site = home.hostname.replace(/^www\./, ''), origins = home.hostname === 'localhost' ? [home.origin] : [`https://${site}`, `https://www.${site}`];
  // Apple turns away senders without a real contact address
  push.setVapidDetails(s.CONTACT_EMAIL ? 'mailto:' + s.CONTACT_EMAIL : home.protocol === 'https:' ? home.origin : 'mailto:owner@example.com', me.vapid.publicKey, me.vapid.privateKey);

  // ---- notifications
  const KINDS = { sale: true, review: true, message: true, signup: false, recap: true };
  const waiting = () => inbox.filter(m => !m.read).length + s.reviews().filter(r => r.state === 'new').length + (me.fresh || 0);
  async function tell(kind, title, body, go, only) {
    const to = me.phones.filter(p => (!only || p.id === only) && (kind === 'test' || (p.want?.[kind] ?? KINDS[kind])));
    let ok = 0;
    await Promise.all(to.map(async p => {
      try { await push.sendNotification(p.sub, JSON.stringify({ title, body, go, badge: waiting(), tag: kind + ':' + crypto.randomBytes(4).toString('hex') }), { TTL: 86400, urgency: 'high', timeout: 15000 }); ok++; p.fails = 0; }
      catch (e) {
        // gone means the app was deleted from that phone
        if (e.statusCode === 404 || e.statusCode === 410) me.phones = me.phones.filter(x => x !== p); else { p.fails = (p.fails || 0) + 1; console.error('Notification:', e.statusCode || '', String(e.body || e.message).slice(0, 200)); }
      }
    }));
    keep(); return ok;
  }
  const cash = (c, cur = 'usd') => (c / 100).toLocaleString('en-US', { style: 'currency', currency: cur.toUpperCase() });
  const names = l => l.length > 2 ? `${l[0]} and ${l.length - 1} more` : l.join(' and ');
  // each order is announced once. The first time, everything already there counts as announced
  async function sold(x) {
    if (!me.told || me.told[x.id]) return;
    me.told[x.id] = Date.now(); me.fresh = (me.fresh || 0) + 1; keep(); s.forgetSales(); s.saw({ do: 'sale', what: names(x.items.map(i => i.title)), land: x.land || '', money: x.total, currency: x.currency });
    let today = ''; try { const list = (await s.sales(2)).filter(o => s.dayOf(o.at) === s.dayOf(Date.now())); if (list.length > 1) today = ` ${cash(list.reduce((n, o) => n + o.total - o.refunded, 0), x.currency)} from ${list.length} sales today.`; } catch {}
    await tell('sale', 'You sold ' + names(x.items.map(i => i.title)), cash(x.total, x.currency) + '.' + today, 'sales/' + x.id);
  }
  let looking = false, watched = 0;
  async function lookForSales() {
    if (!s.stripe || looking || !(me.phones.length || me.told || watched)) return; looking = true;
    try {
      const list = await s.sales(2, true);
      if (!me.told) { me.told = Object.fromEntries(list.map(o => [o.id, Date.now()])); keep(); }
      else { for (const o of list) if (!me.told[o.id]) await sold(o); const old = Date.now() - 6 * 864e5; for (const k in me.told) if (me.told[k] < old) delete me.told[k]; }
    } catch (e) { console.error('Looking for sales:', e.message); } finally { looking = false; }
  }
  setTimeout(lookForSales, 6000); setInterval(lookForSales, 60e3);
  // the day in one line, at 9 in the evening Eastern
  const hourOf = t => +new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' });
  async function recap() {
    const day = s.dayOf(Date.now()); if (!me.phones.length || me.recap === day || hourOf(Date.now()) < 21) return;
    me.recap = day; keep();
    const list = s.stripe ? (await s.sales(2).catch(() => [])).filter(o => s.dayOf(o.at) === day) : [], v = s.stats().days[day]?.v || 0;
    await tell('recap', list.length ? `${cash(list.reduce((n, o) => n + o.total - o.refunded, 0))} today` : 'No sales today', `${list.length === 1 ? '1 sale' : list.length + ' sales'}, ${v === 1 ? '1 visitor' : v + ' visitors'}.`, 'today');
  }
  setInterval(() => recap().catch(e => console.error('Recap:', e.message)), 5 * 60e3);

  // ---- open to anyone: the empty app, its icon, and the ways to log in. No numbers in any of these
  const file = (url, name, type) => app.get(url, (req, res) => res.type(type).sendFile(path.join(__dirname, name), { cacheControl: false }));
  file('/admin/app', 'phone.html', 'html'); file('/admin/app/icon.png', 'phone-icon.png', 'png');
  app.get('/admin/app/manifest.json', (req, res) => res.type('application/manifest+json').send(JSON.stringify({ id: '/admin/app', name: 'MF Admin', short_name: 'MF Admin', start_url: '/admin/app', scope: '/admin', display: 'standalone', orientation: 'portrait', background_color: '#000000', theme_color: '#000000', icons: [{ src: '/admin/app/icon.png', sizes: '512x512', type: 'image/png' }] })));
  app.get('/admin/app/sw.js', (req, res) => res.type('js').set('Service-Worker-Allowed', '/admin/app').send(`
const SHELL='shell-1';
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(clients.claim()));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.mode!=='navigate'||u.pathname!=='/admin/app')return;
 e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();e.waitUntil(caches.open(SHELL).then(k=>k.put('/admin/app',c)))}return r}).catch(()=>caches.match('/admin/app')))});
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch{}e.waitUntil((async()=>{await self.registration.showNotification(d.title||'MF Admin',{body:d.body||'',tag:d.tag,icon:'/admin/app/icon.png',data:{go:d.go||'today'}});if(d.badge&&self.navigator.setAppBadge)await self.navigator.setAppBadge(d.badge).catch(()=>{});for(const c of await clients.matchAll({type:'window'}))c.postMessage({news:true})})())});
self.addEventListener('notificationclick',e=>{e.notification.close();const go=e.notification.data?.go||'today';e.waitUntil((async()=>{const c=(await clients.matchAll({type:'window',includeUncontrolled:true})).find(c=>new URL(c.url).pathname==='/admin/app');if(c){c.postMessage({go});return c.focus()}return clients.openWindow('/admin/app#'+go)})())});`));
  const json = express.json({ limit: '60kb' });
  app.post('/admin/app/login', json, async (req, res) => {
    const r = await s.tryLogin(req, res, String(req.body?.password || ''));
    res.status(r === 'ok' ? 200 : 401).json(r === 'ok' ? { ok: true } : { error: r === 'wait' ? 'Too many tries. Wait 15 minutes.' : "That's not it. Try again." });
  });
  // Face ID. Each question is used once and is only good for 5 minutes. A new admin password makes every saved face stop working
  const asks = new Map(), ask = (kind, challenge) => { for (const [k, a] of asks) if (a.at < Date.now() - 3e5) asks.delete(k); if (asks.size > 500) asks.clear(); const id = crypto.randomUUID(); asks.set(id, { kind, challenge, at: Date.now() }); return id; };
  const answer = (id, kind) => { const a = asks.get(String(id)); asks.delete(String(id)); return a?.kind === kind && a.at > Date.now() - 3e5 ? a.challenge : null; };
  const era = s.hash('faces:' + s.PASSWORD).toString('hex').slice(0, 24), faces = () => me.faces.filter(f => f.era === era);
  app.get('/admin/app/face', async (req, res) => {
    if (!faces().length) return res.json({ none: true });
    const o = await fido.generateAuthenticationOptions({ rpID: site, userVerification: 'required', allowCredentials: faces().map(f => ({ id: f.id, transports: f.transports })) });
    res.json({ ask: ask('in', o.challenge), options: o });
  });
  app.post('/admin/app/face', json, async (req, res) => {
    const no = () => res.status(401).json({ error: 'Face ID did not work. Use your password.' });
    const f = faces().find(f => f.id === req.body?.reply?.id), challenge = answer(req.body?.ask, 'in');
    if (!f || !challenge) return no();
    try {
      const r = await fido.verifyAuthenticationResponse({ response: req.body.reply, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: site, requireUserVerification: true, credential: { id: f.id, publicKey: new Uint8Array(Buffer.from(f.key, 'base64')), counter: f.counter, transports: f.transports } });
      if (!r.verified) return no();
      f.counter = r.authenticationInfo.newCounter; f.used = Date.now(); keep(); s.letIn(req, res); res.json({ ok: true });
    } catch (e) { console.error('Face ID:', e.message); no(); }
  });

  // ---- everything below is behind the admin login
  s.gate();
  const api = express.Router(); app.use('/admin/app/api', api); api.use(json);
  api.get('/me', (req, res) => { const x = s.settings(); res.json({ globe: s.globe(), studio: mark, brand: x.brand, colors: [x.color1, x.color2, x.color3], key: me.vapid.publicKey, kinds: KINDS, goal: me.goal, phones: me.phones.map(({ id, name, at, want, fails, sub }) => ({ id, name, at, want: { ...KINDS, ...want }, fails, end: s.hash(sub.endpoint).toString('hex') })), faces: faces().map(({ id, name, at, used }) => ({ id, name, at, used })), canMail: s.canMail, stripe: !!s.stripe }); });
  const nameOf = req => { const u = req.get('user-agent') || ''; return /iphone/i.test(u) ? 'iPhone' : /ipad/i.test(u) ? 'iPad' : /android/i.test(u) ? 'Android' : /windows/i.test(u) ? 'Windows' : /mac/i.test(u) ? 'Mac' : 'Device'; };
  // only the big browsers' own notification services, so this can't be pointed at anything else
  const PUSH = /^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//;
  api.post('/phones', async (req, res) => {
    const sub = req.body?.sub; if (!PUSH.test(sub?.endpoint || '') || !sub.keys?.p256dh || !sub.keys?.auth) return res.status(400).json({ error: 'This device could not be added.' });
    let p = me.phones.find(p => p.sub.endpoint === sub.endpoint); const first = !p;
    if (!p) { me.phones = me.phones.slice(-9); me.phones.push(p = { id: crypto.randomUUID(), name: nameOf(req), at: Date.now(), want: {} }); }
    p.sub = { endpoint: sub.endpoint, keys: { p256dh: String(sub.keys.p256dh), auth: String(sub.keys.auth) } }; keep(); if (first) lookForSales(); res.json({ id: p.id });
  });
  api.put('/phones/:id', (req, res) => { const p = me.phones.find(p => p.id === req.params.id); if (!p) return res.status(404).json({ error: 'That device is gone.' }); for (const k in KINDS) if (typeof req.body?.[k] === 'boolean') p.want[k] = req.body[k]; keep(); res.json({ ok: true }); });
  api.delete('/phones/:id', (req, res) => { me.phones = me.phones.filter(p => p.id !== req.params.id); keep(); res.json({ ok: true }); });
  api.post('/phones/:id/test', async (req, res) => { const n = await tell('test', 'It works', 'This is what a sale will look like.', 'today', req.params.id); n ? res.json({ ok: true }) : res.status(500).json({ error: 'The notification did not go through. Turn them off and on again.' }); });
  api.get('/face', async (req, res) => {
    const o = await fido.generateRegistrationOptions({ rpName: s.settings().brand + ' Admin', rpID: site, userName: 'admin', userDisplayName: s.settings().brand, userID: new Uint8Array(s.hash('owner:' + site).subarray(0, 16)), attestationType: 'none', excludeCredentials: faces().map(f => ({ id: f.id, transports: f.transports })), authenticatorSelection: { residentKey: 'preferred', userVerification: 'required', authenticatorAttachment: 'platform' } });
    res.json({ ask: ask('new', o.challenge), options: o });
  });
  api.post('/face', async (req, res) => {
    const challenge = answer(req.body?.ask, 'new'); if (!challenge) return res.status(400).json({ error: 'That took too long. Try again.' });
    try {
      const r = await fido.verifyRegistrationResponse({ response: req.body.reply, expectedChallenge: challenge, expectedOrigin: origins, expectedRPID: site, requireUserVerification: true });
      if (!r.verified) throw new Error('not verified'); const c = r.registrationInfo.credential;
      me.faces = [...faces(), { id: c.id, key: Buffer.from(c.publicKey).toString('base64'), counter: c.counter, transports: c.transports, name: nameOf(req), at: Date.now(), era }]; keep(); res.json({ ok: true });
    } catch (e) { console.error('Adding Face ID:', e.message); res.status(400).json({ error: 'Face ID could not be added. Try again.' }); }
  });
  api.delete('/face/:id', (req, res) => { me.faces = me.faces.filter(f => f.id !== req.params.id); keep(); res.json({ ok: true }); });
  api.put('/goal', (req, res) => { me.goal = Math.min(1e6, Math.max(0, Math.round(Number(req.body?.goal)) || 0)); keep(); res.json({ goal: me.goal }); });
  api.post('/seen', (req, res) => { me.fresh = 0; keep(); res.json({ badge: waiting() }); });

  // ---- the numbers
  const step = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
  const net = o => o.total - o.refunded, sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
  const range = (first, last) => { const out = []; for (let d = first; d <= last && out.length < 4000; d = step(d, 1)) out.push(d); return out; };
  const title = id => s.products().find(p => p.id === id)?.title || 'Deleted product';
  // Stripe's normal US rate. The real fee can be a bit higher for foreign cards
  const fee = o => o.total ? Math.round(o.total * .029) + 30 : 0;
  const orders = async days => s.stripe ? (await s.sales(days)).filter(o => o.currency === 'usd') : [];
  const free = (from, to) => s.leads().filter(l => { const d = s.dayOf(l.at); return d >= from && d <= to; }).length;

  api.get('/today', async (req, res) => {
    const today = s.dayOf(Date.now()), yest = step(today, -1), hour = hourOf(Date.now()); let list = [], down = '';
    // a year back covers this month, the best day and the last sales in one go
    try { list = (await orders(400)).map(o => ({ ...o, day: s.dayOf(o.at) })); } catch (e) { console.error('App, sales:', e.message); down = 'Stripe did not answer, so sales are missing.'; }
    const on = d => list.filter(o => o.day === d), hours = l => { const h = Array(24).fill(0); for (const o of l) h[hourOf(o.at)] += net(o); return h; }, a = on(today), b = on(yest), d = s.stats().days, month = today.slice(0, 7), days = {};
    for (const o of list) days[o.day] = (days[o.day] || 0) + net(o);
    const best = Object.entries(days).sort((x, y) => y[1] - x[1])[0], week = list.filter(o => o.day > step(today, -7)), before = list.filter(o => o.day <= step(today, -7) && o.day > step(today, -14)), sale = s.settings().sale;
    res.json({
      at: Date.now(), hour, day: today, down,
      money: sum(a, net), orders: a.length, was: sum(b, net), wasNow: sum(b.filter(o => hourOf(o.at) <= hour), net), hours: hours(a), hoursWas: hours(b),
      visitors: d[today]?.v || 0, visitorsWas: d[yest]?.v || 0, checkouts: d[today]?.c || 0, pages: d[today]?.n || 0,
      month: sum(list.filter(o => o.day.startsWith(month)), net), monthDay: +today.slice(8), monthDays: new Date(+today.slice(0, 4), +today.slice(5, 7), 0).getDate(), goal: me.goal,
      week: sum(week, net), weekWas: sum(before, net), best: best && best[1] > 0 ? { day: best[0], money: best[1] } : null,
      latest: list.slice(0, 4).map(row), live: s.live(), 
      todo: { reviews: s.reviews().filter(r => r.state === 'new').length, messages: inbox.filter(m => !m.read).length, sale: sale?.on && sale.ends > Date.now() ? sale.ends : 0, backup: s.stats().backup || 0 }
    });
  });
  api.get('/live', (req, res) => res.json(s.live()));
  // the live world: how many are here now and from where, everyone from today, and today's money
  api.get('/world', async (req, res) => {
    if (!watched) { watched = Date.now(); lookForSales(); }
    const day = s.dayOf(Date.now()), d = s.stats().days[day] || {}; let list = [];
    try { list = (await orders(2)).filter(o => s.dayOf(o.at) === day); } catch {}
    const sold = {}; for (const o of list) if (o.land) sold[o.land] = (sold[o.land] || 0) + 1;
    res.json({ at: Date.now(), ...s.live(), today: d.g || {}, visitors: d.v || 0, sold, orders: list.length, money: sum(list, net) });
  });

  // ---- shoot mode: spots saved while filming. They stay private until one is put on the Places page
  const okSpot = b => Math.abs(b?.lat) <= 90 && Math.abs(b?.lng) <= 180 && typeof b.lat === 'number' && typeof b.lng === 'number';
  const naming = new Set();
  // spots saved without signal get their name later
  async function nameSpots() {
    for (const x of spots.filter(x => !x.name && (x.tries || 0) < 5 && !naming.has(x.id)).slice(0, 5)) {
      naming.add(x.id); try { const n = await s.spotName(x.lat, x.lng); if (!x.name) x.name = n; } catch (e) { console.error('Naming a spot:', e.message); } x.tries = (x.tries || 0) + 1; naming.delete(x.id); keepSpots();
    }
  }
  api.get('/spots', async (req, res) => { await Promise.race([nameSpots(), new Promise(r => setTimeout(r, 2500))]); res.json({ spots: [...spots].sort((a, b) => b.at - a.at), places: s.places().map(p => ({ id: p.id, name: p.name, when: p.when, lat: p.lat, lng: p.lng, clips: p.clips.length, pic: p.clips.find(c => c.poster)?.poster || '' })) }); });
  api.post('/spots', async (req, res) => {
    const b = req.body || {}; if (!okSpot(b)) return res.status(400).json({ error: 'The location did not come through. Try again.' });
    // the same spot sent twice, after a bad connection, is saved once
    const id = /^[0-9a-f-]{36}$/.test(b.id) ? b.id : crypto.randomUUID(); let x = spots.find(x => x.id === id);
    if (!x) { if (spots.length >= 1000) return res.status(400).json({ error: '1000 spots is the most. Delete some first.' }); const at = Number(b.at); spots.push(x = { id, lat: b.lat, lng: b.lng, far: Math.round(Number(b.far)) || 0, at: at > 0 && at <= Date.now() + 6e4 ? at : Date.now(), name: '', note: String(b.note || '').trim().slice(0, 300) }); keepSpots(); }
    await Promise.race([nameSpots(), new Promise(r => setTimeout(r, 4000))]); res.json({ spot: x });
  });
  api.put('/spots/:id', (req, res) => { const x = spots.find(x => x.id === req.params.id), b = req.body || {}; if (!x) return res.status(404).json({ error: 'That spot is gone.' }); if (typeof b.name === 'string') x.name = b.name.trim().slice(0, 60); if (typeof b.note === 'string') x.note = b.note.trim().slice(0, 300); if (typeof b.place === 'string') x.place = b.place.slice(0, 40); keepSpots(); res.json({ spot: x }); });
  api.delete('/spots/:id', (req, res) => { spots = spots.filter(x => x.id !== req.params.id); keepSpots(); res.json({ ok: true }); });

  // ---- promo maker: everything about one pack that can go in the video
  api.get('/promo/:id', (req, res) => {
    const p = s.find(req.params.id), x = s.settings(); if (!p) return res.status(404).json({ error: 'That product was not found.' }); const now = s.priced(p);
    res.json({ title: p.title, free: !!p.free, price: now.price, was: now.was || '', covers: p.covers, before: p.before || '', after: p.after || '', sounds: (p.sounds || []).map(({ src, name, d, w }) => ({ src, name, d, w })), films: s.films().filter(f => f.clip && f.products.includes(p.id)).map(f => ({ title: f.title, clip: f.clip, ratio: f.ratio, at: f.at?.[p.id]?.[0] || 0 })), brand: x.brand, site, colors: [x.color1, x.color2, x.color3] });
  });
  const STUDIO = path.join(__dirname, 'studio.js'), mark = s.hash(fs.readFileSync(STUDIO)).toString('hex').slice(0, 10);
  api.get('/studio.js', (req, res) => res.type('js').set('Cache-Control', 'private, max-age=31536000').sendFile(STUDIO, { cacheControl: false }));
  let bank = null;
  api.get('/bank', async (req, res) => {
    if (!s.stripe) return res.json({});
    if (bank && bank.at > Date.now() - 3e5) return res.json(bank);
    try {
      const b = await s.stripe.balance.retrieve(), usd = l => sum((l || []).filter(x => x.currency === 'usd'), x => x.amount), p = (await s.stripe.payouts.list({ limit: 1 })).data[0];
      bank = { at: Date.now(), ready: usd(b.available), soon: usd(b.pending), payout: p && { money: p.amount, on: p.arrival_date * 1000, state: p.status } }; res.json(bank);
    } catch (e) { console.error('App, balance:', e.message); res.json({}); }
  });
  const row = o => ({ id: o.id, at: o.at, email: o.email, name: o.name, total: o.total, refunded: o.refunded, currency: o.currency, items: o.items.map(i => i.title) });

  api.get('/numbers', async (req, res) => {
    const days = [7, 30, 90, 365, 0].includes(+req.query.days) ? +req.query.days : 30, today = s.dayOf(Date.now()), all = s.stats().days; let list = [], down = '';
    try { list = (await orders(days ? days * 2 + 2 : 0)).map(o => ({ ...o, day: s.dayOf(o.at) })); } catch (e) { console.error('App, sales:', e.message); down = 'Stripe did not answer, so sales are missing.'; }
    const firstEver = [Object.keys(all).sort()[0], list.at(-1)?.day].filter(Boolean).sort()[0] || today, first = days ? step(today, 1 - days) : firstEver, prev = step(first, -(days || 1));
    const now = list.filter(o => o.day >= first), old = days ? list.filter(o => o.day >= prev && o.day < first) : [];
    const add = (from, to) => { const t = { v: 0, n: 0, c: 0, o: 0, p: {}, r: {}, g: {}, u: {}, w: {}, h: Array(24).fill(0) }; for (const k in all) if (k >= from && k <= to) { const d = all[k]; for (const x of 'vnco') t[x] += d[x] || 0; for (const x of 'prguw') for (const y in d[x] || {}) t[x][y] = (t[x][y] || 0) + d[x][y]; d.h?.forEach((n, i) => t.h[i] += n); } return t; };
    const A = add(first, today), B = days ? add(prev, step(first, -1)) : null, tot = (l, t) => ({ money: sum(l, net), orders: l.length, visitors: t.v, pages: t.n, checkouts: t.c, average: l.length ? Math.round(sum(l, o => o.total) / l.length) : 0, rate: t.v ? l.length / t.v * 100 : 0 });
    // one order's money is split over its packs by their normal price
    const packs = {}; for (const o of now) { const w = o.items.map(i => Number(s.products().find(p => p.id === i.id)?.price) || 1), W = sum(w, x => x); o.items.forEach((i, k) => { const p = packs[i.id] ??= { id: i.id, sold: 0, money: 0 }; p.sold++; p.money += net(o) * w[k] / W; }); }
    for (const id in A.p) (packs[id] ??= { id, sold: 0, money: 0 }).views = A.p[id];
    const people = {}; for (const o of list) if (o.email) (people[o.email.toLowerCase()] ??= []).push(o); const buyers = new Set(now.map(o => o.email.toLowerCase()).filter(Boolean)), back = [...buyers].filter(e => people[e].length > 1).length;
    const week = Array.from({ length: 7 }, () => 0), hour = Array(24).fill(0); for (const o of now) { week[new Date(o.day + 'T12:00:00Z').getUTCDay()] += net(o); hour[hourOf(o.at)]++; }
    let axis = range(first, today), per = {}; for (const o of now) { const x = per[o.day] ??= { m: 0, o: 0 }; x.m += net(o); x.o++; }
    let line = axis.map(d => ({ d, m: per[d]?.m || 0, o: per[d]?.o || 0, v: all[d]?.v || 0 })), oldLine = null;
    if (days) { const q = {}; for (const o of old) { const x = q[o.day] ??= { m: 0, o: 0 }; x.m += net(o); x.o++; } oldLine = range(prev, step(first, -1)).map(d => ({ d, m: q[d]?.m || 0, o: q[d]?.o || 0, v: all[d]?.v || 0 })); }
    const peak = line.reduce((a, b) => b.m > a.m ? b : a, { m: 0 });
    // long stretches are shown per week or month, so the line stays readable
    const size = axis.length > 500 ? 30 : axis.length > 120 ? 7 : 1, group = l => { if (size === 1 || !l) return l; const out = []; for (let i = l.length; i > 0; i -= size) { const c = l.slice(Math.max(0, i - size), i); out.unshift({ d: c[0].d, to: c.at(-1).d, m: sum(c, x => x.m), o: sum(c, x => x.o), v: sum(c, x => x.v) }); } return out; };
    const top = (o, n = 8) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n), known = Object.keys(all).sort()[0];
    res.json({ at: Date.now(), days, down, size, line: group(line), old: group(oldLine), now: tot(now, A), was: B && (old.length || B.v) ? { ...tot(old, B), whole: !known || known <= prev } : null,
      refunds: sum(now, o => o.refunded), fees: sum(now, fee), free: free(first, today), funnel: [A.v, A.o, A.c, now.length], funnelFull: !range(first, today).some(d => all[d] && all[d].o == null),
      packs: Object.values(packs).map(p => ({ ...p, title: title(p.id), cover: s.products().find(x => x.id === p.id)?.covers?.[0] || '', money: Math.round(p.money), views: p.views || 0 })).sort((a, b) => b.money - a.money || b.views - a.views).slice(0, 30),
      from: top(A.r, 10), lands: top(A.g, 10), devices: top(A.u, 5), screens: top(A.w, 6), hours: A.h, buyHours: hour, week, buyers: buyers.size, back, peak: peak.m ? { d: peak.d, m: peak.m } : null, since: known || '' });
  });

  // ---- products: the two things you change most, without opening the full editor
  api.get('/products', async (req, res) => {
    const from = step(s.dayOf(Date.now()), -29), views = {}, sold = {}; for (const [k, d] of Object.entries(s.stats().days)) if (k >= from) for (const id in d.p) views[id] = (views[id] || 0) + d.p[id];
    try { for (const o of await orders(31)) if (s.dayOf(o.at) >= from) for (const i of o.items) sold[i.id] = (sold[i.id] || 0) + 1; } catch {}
    const x = s.settings(); res.json({ products: s.products().filter(p => !p.deleted).map(p => ({ id: p.id, title: p.title, price: p.price, was: p.was, free: !!p.free, vis: p.vis, drop: p.drop > Date.now() ? p.drop : 0, cover: p.covers[0] || '', views: views[p.id] || 0, sold: sold[p.id] || 0, now: s.priced(p).price })), sale: { on: false, ends: 0, prices: {}, ...x.sale, live: s.saleOn() } });
  });
  api.put('/products/:id', (req, res) => {
    const p = s.find(req.params.id), { price, vis } = req.body || {}; if (!p) return res.status(404).json({ error: 'That product was not found.' });
    if (price != null && !p.free) { const n = Math.round(Number(price) * 100) / 100; if (!(n >= .5 && n <= 10000)) return res.status(400).json({ error: 'The price has to be at least $0.50.' }); p.price = n.toFixed(2); if (Number(p.was) <= n) p.was = ''; }
    if (['Visible', 'Invisible', 'Unlisted'].includes(vis)) p.vis = vis;
    s.save(); res.json({ ok: true, price: p.price, was: p.was, vis: p.vis });
  });

  // ---- messages from the contact form
  api.get('/inbox', (req, res) => res.json({ messages: [...inbox].sort((a, b) => b.at - a.at), canMail: s.canMail }));
  api.put('/inbox/:id', (req, res) => { const m = inbox.find(m => m.id === req.params.id); if (m) { m.read = req.body?.read !== false; keepInbox(); } res.json({ ok: true }); });
  api.delete('/inbox/:id', (req, res) => { inbox = inbox.filter(m => m.id !== req.params.id); keepInbox(); res.json({ ok: true }); });
  api.post('/inbox/:id/reply', async (req, res) => {
    const m = inbox.find(m => m.id === req.params.id), text = String(req.body?.text || '').trim().slice(0, 8000);
    if (!m) return res.status(404).json({ error: 'That message was not found.' }); if (!text) return res.status(400).json({ error: 'Write something first.' }); if (!s.canMail) return res.status(503).json({ error: 'Email is not set up yet.' });
    try { await s.mail({ to: [m.email], reply_to: s.CONTACT_EMAIL, subject: 'Re: your message to ' + s.settings().brand, text: `${text}\n\n${s.settings().brand}\n\n\nYou wrote:\n${m.text.split('\n').map(l => '> ' + l).join('\n')}` }); m.read = true; (m.replies ??= []).push({ at: Date.now(), text }); keepInbox(); res.json({ ok: true, at: Date.now() }); }
    catch (e) { console.error('Reply:', e.message); res.status(500).json({ error: 'The email could not be sent. Try again in a minute.' }); }
  });
  api.use((req, res) => res.status(404).json({ error: 'Not found.' }));

  return {
    sold: o => sold({ id: o.s.id, total: o.s.amount_total || 0, currency: o.s.currency || 'usd', items: o.items, land: o.s.customer_details?.address?.country }).catch(e => console.error('App, sale:', e.message)),
    message: m => { inbox.push({ id: crypto.randomUUID(), at: Date.now(), read: false, ...m }); inbox = inbox.slice(-500); keepInbox(); tell('message', 'Message from ' + m.name, m.text.replace(/\s+/g, ' ').slice(0, 140), 'inbox/' + inbox.at(-1).id).catch(() => {}); },
    review: (r, p) => tell('review', `${r.stars} star${r.stars === 1 ? '' : 's'} for ${p.title}`, (r.text || 'No text, just stars.').replace(/\s+/g, ' ').slice(0, 140), 'inbox/reviews').catch(() => {}),
    signup: p => tell('signup', 'New email', 'Someone got ' + p.title + ' for free.', 'today').catch(() => {}),
    spots: () => spots, restoreSpots: l => { const ids = new Set(spots.map(x => x.id)); spots = [...spots, ...l.filter(x => x && typeof x.id === 'string' && okSpot(x) && !ids.has(x.id)).map(x => ({ id: x.id, lat: x.lat, lng: x.lng, far: Number(x.far) || 0, at: Number(x.at) || 0, name: String(x.name || ''), note: String(x.note || ''), ...(x.place && { place: String(x.place) }) }))].slice(-1000); keepSpots(); },
    messages: () => inbox, restore: l => { const ids = new Set(inbox.map(m => m.id)); inbox = [...inbox, ...l.filter(m => m && typeof m.id === 'string' && typeof m.text === 'string' && typeof m.email === 'string' && !ids.has(m.id))].slice(-500); keepInbox(); }
  };
};
