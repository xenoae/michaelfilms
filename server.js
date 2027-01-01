const express = require('express'), multer = require('multer'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const sanitize = require('sanitize-html'), { marked } = require('marked');
let sharp; try { sharp = require('sharp'); } catch (e) { console.error('Link preview images are off:', e.message); }
const { STRIPE_SECRET_KEY, ADMIN_PASSWORD, BASE_URL = 'http://localhost:3000', PORT = 3000, RESEND_API_KEY, CONTACT_EMAIL, CONTACT_FROM = 'Michaelfilms <contact@michaelfilmsx.com>' } = process.env;
if (!ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD in .env');
const stripe = STRIPE_SECRET_KEY ? require('stripe')(STRIPE_SECRET_KEY) : null;
const dir = p => path.join(__dirname, p);
// on Railway the volume path is set for you; locally everything stays in this folder
const DATA = process.env.RAILWAY_VOLUME_MOUNT_PATH || __dirname;
const data = p => path.join(DATA, p);
for (const d of ['files', 'uploads']) fs.mkdirSync(data(d), { recursive: true });

const DB = data('products.json');
let products = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : [];
const save = () => { fs.writeFileSync(DB + '.tmp', JSON.stringify(products, null, 2)); fs.renameSync(DB + '.tmp', DB); };
const find = id => products.find(p => p.id === id && !p.deleted);
// every email goes through here, so the day's total is known. Resend's free plan stops at 100 a day, counted in UTC
const EMAILS_A_DAY = Number(process.env.EMAILS_A_DAY) || 100, MAILED = data('mailed.json');
let mailed = fs.existsSync(MAILED) ? JSON.parse(fs.readFileSync(MAILED)) : { day: '', n: 0 };
const mailedToday = () => mailed.day === new Date().toISOString().slice(0, 10) ? mailed.n : 0;
const countMail = (n = mailedToday() + 1) => { mailed = { day: new Date().toISOString().slice(0, 10), n }; fs.writeFileSync(MAILED, JSON.stringify(mailed)); };
const mail = async (body, key) => {
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', signal: AbortSignal.timeout(15000), headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json', ...(key && { 'Idempotency-Key': key }) }, body: JSON.stringify({ from: CONTACT_FROM, ...body }) });
  if (r.ok) return countMail();
  const why = await r.text();
  if (r.status === 429 && /quota/i.test(why)) countMail(EMAILS_A_DAY); // the day is used up, whatever our own count says
  throw Object.assign(new Error(`Resend ${r.status}: ${why}`), { busy: r.status === 429 });
};
// the films page. films.json holds { id, yt, clip, ratio, title, tall, poster, products }
const FILMS = data('films.json');
let films = fs.existsSync(FILMS) ? JSON.parse(fs.readFileSync(FILMS)) : [];
const saveFilms = () => { fs.writeFileSync(FILMS + '.tmp', JSON.stringify(films, null, 2)); fs.renameSync(FILMS + '.tmp', FILMS); };
// the places page. places.json holds { id, name, when, lat, lng, clips: [{ src, ratio, poster }] }
const PLACES = data('places.json');
let places = fs.existsSync(PLACES) ? JSON.parse(fs.readFileSync(PLACES)) : [];
const savePlaces = () => { fs.writeFileSync(PLACES + '.tmp', JSON.stringify(places, null, 2)); fs.renameSync(PLACES + '.tmp', PLACES); };
// descriptions are saved as cleaned-up HTML. Older ones are plain text with **stars** and get converted when shown
const COLOR = [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/, /^[a-z]+$/i];
const clean = html => sanitize(html, {
  allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'blockquote', 'a', 'img', 'iframe', 'hr', 'span', 'code', 'pre'],
  allowedAttributes: { a: ['href', 'target', 'rel'], img: ['src', 'alt'], iframe: ['src', 'allowfullscreen'], '*': ['style'], p: ['class'], h2: ['class'], h3: ['class'], h4: ['class'], blockquote: ['class'] },
  allowedClasses: { '*': ['ql-indent-*'] },
  allowedStyles: { '*': { color: COLOR, 'background-color': COLOR, 'text-align': [/^(left|center|right|justify)$/] } },
  allowedSchemes: ['http', 'https', 'mailto'], allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'],
  exclusiveFilter: f => f.tag === 'img' && !/^\/uploads\/[\w.-]+$/.test(f.attribs.src || ''),
  transformTags: { a: sanitize.simpleTransform('a', { target: '_blank', rel: 'noopener' }) }
}).trim();
const describe = d => !d || /^\s*</.test(d) ? clean(d || '') : clean(marked.parse(d.replace(/\r/g, ''), { breaks: true })).replace(/<\/(p|ul|ol|h[2-4])>\s*(?=<)/g, (m, t) => /^(p|ul|ol)$/.test(t) ? `</${t}><p></p>` : `</${t}>`).replace(/(<li>(?:(?!<\/li>).)*)<p><\/p>/gs, '$1');
const view = ({ files, sound_on, sounds, no_panel, ...p }) => ({ ...p, sounds: sound_on && sounds?.length ? sounds : undefined, desc: describe(p.desc), files: files.map(f => {
  let size = 0; try { size = fs.statSync(data('files/' + f.stored)).size; } catch {}
  return { ext: path.extname(f.name).slice(1).toUpperCase() || 'FILE', size };
}) });

const MEDIA = ['covers', 'before', 'after', 'hero', 'photo', 'glow_image', 'name_image', 'desc_image', 'p_before', 'p_after', 'f_poster', 'f_clip', 's_files', 'pl_clips', 'pl_posters'];
const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const GIF = ['covers', 'desc_image']; // these can also be animated GIFs
const VID = { 'video/mp4': '.mp4', 'video/webm': '.webm' };
const AUD = { 'audio/mpeg': '.mp3', 'audio/wav': '.wav', 'audio/mp4': '.m4a' }; // the admin page sends one of these three, going by the file's ending
const takeForm = multer({
  storage: multer.diskStorage({
    destination: (req, f, cb) => cb(null, data(MEDIA.includes(f.fieldname) ? 'uploads' : 'files')),
    filename: (req, f, cb) => cb(null, crypto.randomUUID() + (MEDIA.includes(f.fieldname) ? IMG[f.mimetype] || VID[f.mimetype] || AUD[f.mimetype] || '.gif' : ''))
  }),
  fileFilter: (req, f, cb) => cb(null, !MEDIA.includes(f.fieldname) || (f.fieldname === 's_files' && f.mimetype in AUD) || (f.mimetype in IMG && !['f_clip', 's_files', 'pl_clips'].includes(f.fieldname)) || (['f_clip', 'pl_clips'].includes(f.fieldname) && f.mimetype in VID) || (GIF.includes(f.fieldname) && f.mimetype === 'image/gif') || (f.fieldname === 'hero' && f.mimetype in VID)),
  limits: { fileSize: 5 * 1024 ** 3 }
}).fields([{ name: 'files', maxCount: 20 }, { name: 'covers', maxCount: 9 }, { name: 'before', maxCount: 1 }, { name: 'after', maxCount: 1 }, { name: 'hero', maxCount: 1 }, { name: 'photo', maxCount: 1 }, { name: 'glow_image', maxCount: 1 }, { name: 'name_image', maxCount: 1 }, { name: 'desc_image', maxCount: 1 }, { name: 'p_before', maxCount: 1 }, { name: 'p_after', maxCount: 1 }, { name: 'f_poster', maxCount: 1 }, { name: 'f_clip', maxCount: 1 }, { name: 's_files', maxCount: 40 }, { name: 'pl_clips', maxCount: 8 }, { name: 'pl_posters', maxCount: 8 }]);
// Cloudflare stops anything over 100 MB, so big files come in pieces first and wait in "pieces" until the form is saved
const PIECES = data('pieces'), IN_PIECES = { files: 20, s_files: 40, f_clip: 1, pl_clips: 8 }, PIECE_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
fs.mkdirSync(PIECES, { recursive: true });
const oldPieces = () => { for (const n of fs.readdirSync(PIECES)) try { if (Date.now() - fs.statSync(path.join(PIECES, n)).mtimeMs > 864e5) fs.unlinkSync(path.join(PIECES, n)); } catch {} };
oldPieces(); setInterval(oldPieces, 36e5);
// the finished pieces join the form as if they had been sent with it
function joinPieces(req) {
  let list; try { list = JSON.parse(req.body.pieces || '[]'); } catch { list = null; }
  if (!Array.isArray(list) || list.length > 69) throw new Error('pieces');
  const found = list.map(x => {
    const from = PIECE_ID.test(x?.id) && path.join(PIECES, x.id), type = String(x?.type || ''), kinds = x?.field === 's_files' ? AUD : VID;
    if (!from || !Object.hasOwn(IN_PIECES, x.field) || fs.statSync(from).size !== x.size || (x.field !== 'files' && !Object.hasOwn(kinds, type))) throw new Error('pieces');
    return { from, field: x.field, name: String(x.name || 'file').slice(0, 300), ext: x.field === 'files' ? '' : kinds[type], type, size: x.size };
  });
  if (new Set(found.map(x => x.from)).size !== found.length) throw new Error('pieces');
  req.files ??= {};
  for (const x of found) {
    const l = req.files[x.field] ??= []; if (l.length >= IN_PIECES[x.field]) throw new Error('pieces');
    const filename = crypto.randomUUID() + x.ext; fs.renameSync(x.from, data((x.field === 'files' ? 'files/' : 'uploads/') + filename));
    l.push({ fieldname: x.field, originalname: Buffer.from(x.name).toString('latin1'), mimetype: x.type, filename, size: x.size });
  }
}
const upload = (req, res, next) => takeForm(req, res, e => {
  if (e) return next(e);
  if (req.body?.pieces) try { joinPieces(req); } catch (e) { console.error('Pieces:', e.message); return res.status(400).json({ error: 'The upload did not finish. Save again.' }); }
  next();
});

// the admin sends the order as "old:2,new:0,..." so existing and new uploads can be mixed, moved and removed
const STATS = data('stats.json');
// visits per day: v visitors, n pages, c checkouts, o visitors who opened a product, p products opened, r where from, g country, u device, h hour, w which page. "seen" is only today's scrambled ids, and it is thrown away at midnight
let stats = fs.existsSync(STATS) ? JSON.parse(fs.readFileSync(STATS)) : { days: {}, day: '', salt: '', seen: [] }, seen = new Set(stats.seen), saving;
const saveStats = () => { saving = 0; fs.writeFileSync(STATS + '.tmp', JSON.stringify({ ...stats, seen: [...seen] })); fs.renameSync(STATS + '.tmp', STATS); };
process.on('SIGTERM', () => { if (saving) saveStats(); process.exit(0); });
const dayOf = t => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// who has been on the store in the last while, for the phone app. Only in memory, and with nothing that says who they are
const people = new Map(); let feed = [];
const live = () => { const now = Date.now(); for (const [k, x] of people) if (x.at < now - 3e5) people.delete(k); feed = feed.filter(x => x.at > now - 36e5).slice(-60); const lands = {}; for (const x of people.values()) if (x.land) lands[x.land] = (lands[x.land] || 0) + 1; return { now: people.size, lands, feed: [...feed].reverse().slice(0, 40) }; };
const kindOf = ua => /iphone|ipod/i.test(ua) ? 'iPhone' : /ipad|tablet/i.test(ua) ? 'Tablet' : /android/i.test(ua) ? /mobile/i.test(ua) ? 'Android' : 'Tablet' : 'Computer';
function count(req, kind, id, from, at) {
  const ua = req.get('user-agent') || '';
  if (!ua || /bot|crawl|spider|slurp|preview|facebookexternalhit|headlesschrome|curl|wget|python|monitor/i.test(ua)) return;
  const day = dayOf(Date.now());
  if (day !== stats.day) { stats.day = day; stats.salt = crypto.randomBytes(16).toString('hex'); seen = new Set(); }
  const d = stats.days[day] ??= { v: 0, n: 0, c: 0, p: {}, r: {} };
  d.o ??= 0; for (const x of 'guw') d[x] ??= {}; d.h ??= Array(24).fill(0);
  const land = /^[A-Z]{2}$/.test(req.get('cf-ipcountry') || '') ? req.get('cf-ipcountry') : '';
  if (kind === 'c') { d.c++; feed.push({ at: Date.now(), do: 'checkout', land, on: kindOf(ua) }); }
  else {
    d.n++;
    const who = crypto.createHash('sha256').update(stats.salt + (req.get('cf-connecting-ip') || req.ip) + ua).digest('hex').slice(0, 14), page = id ? 'pack' : at === '/films' ? 'films' : at === '/places' ? 'places' : 'home';
    if (people.size < 5000) people.set(who, { at: Date.now(), land }); if (feed.length > 200) feed = feed.slice(-60); feed.push({ at: Date.now(), do: page, what: id ? find(id)?.title : '', land, on: kindOf(ua) });
    if (seen.size < 1e5) {
      if (!seen.has(who)) {
        seen.add(who); d.v++; d.u[kindOf(ua)] = (d.u[kindOf(ua)] || 0) + 1; d.h[+new Date().toLocaleString('en-US', { timeZone: 'America/New_York', hour: 'numeric', hourCycle: 'h23' })]++; if (land) d.g[land] = (d.g[land] || 0) + 1;
        const app = /musical_ly|tiktok|bytedance/i.test(ua) ? 'TikTok' : /instagram/i.test(ua) ? 'Instagram' : '';
        const host = String(from || '').toLowerCase().replace(/^(www|m|l|lm|out)\./, ''), name = app || (/tiktok\.com$/.test(host) ? 'TikTok' : /instagram\.com$/.test(host) ? 'Instagram' : /(youtube\.com|youtu\.be)$/.test(host) ? 'YouTube' : /(^|\.)google\./.test(host) ? 'Google' : /^[a-z0-9.-]{3,60}$/.test(host) ? host : 'Direct or unknown');
        if (d.r[name] || Object.keys(d.r).length < 60) d.r[name] = (d.r[name] || 0) + 1;
      }
      if (!seen.has(who + page)) { seen.add(who + page); d.w[page] = (d.w[page] || 0) + 1; if (page === 'pack') d.o++; }
      if (id && !seen.has(who + id)) { seen.add(who + id); d.p[id] = (d.p[id] || 0) + 1; }
    }
  }
  saving ||= setTimeout(saveStats, 5000);
}
const arrange = (order, old, fresh) => typeof order !== 'string' ? (fresh.length ? fresh : old)
  : [...new Set(order.split(','))].map(x => { const [k, i] = x.split(':'); return (k === 'new' ? fresh : k === 'old' ? old : [])[i]; }).filter(Boolean);
// a drop is a product with a future release time (drop, in ms) and maybe early hours for past buyers
const released = p => !p.drop || Date.now() >= p.drop;
const dropOf = (req, p = {}) => {
  const at = Math.round(Number(req.body.drop)) || 0, early = Math.min(720, Math.max(0, Math.round(Number(req.body.early)) || 0));
  if (at > Date.now()) return { drop: at, early };
  return p.drop ? { drop: Math.min(p.drop, Date.now()), early: p.early || 0 } : { drop: 0, early: 0 }; // taken off the calendar means it is out now
};
const badSale = (was, price) => Number(was) > 0 && Number(was) <= Number(price) && 'The original price has to be higher than the price buyers pay now.';
// a product's own before and after: a new upload replaces, remove_ clears, otherwise it stays
const pair = (req, p = {}) => Object.fromEntries(['before', 'after'].map(k => [k, req.files?.['p_' + k] ? '/uploads/' + req.files['p_' + k][0].filename : req.body['remove_p_' + k] ? '' : p[k] || '']));
// sounds to listen to on the product page. Each has its name, length in seconds and the bars of its waveform. Switched off, they are kept but not shown
const soundsOf = (req, p = {}) => {
  const old = p.sounds || [], fresh = req.files?.s_files || [];
  let list; try { list = JSON.parse(req.body.sounds); } catch {}
  if (!Array.isArray(list)) return { sound_on: !!p.sound_on, sounds: old };
  const sounds = list.slice(0, 40).map(x => {
    const name = String(x?.name || '').trim().slice(0, 80) || 'Sound';
    if (Number.isInteger(x?.old)) return old[x.old] && { ...old[x.old], name };
    const f = fresh[x?.new];
    return f && { src: '/uploads/' + f.filename, name, d: Math.max(0, Math.round((Number(x.d) || 0) * 10) / 10), w: (Array.isArray(x.w) ? x.w : []).slice(0, 72).map(n => Math.min(100, Math.max(4, Math.round(Number(n)) || 4))) };
  }).filter(Boolean);
  return { sound_on: req.body.sound_on === '1' && !!sounds.length, sounds };
};
// switched off for things that aren't for After Effects, like Resolve presets
const panelOf = (req, p = {}) => ({ no_panel: req.body.panel_set ? req.body.panel_on !== '1' : !!p.no_panel });
const coversOf = req => (req.files?.covers || []).map(f => '/uploads/' + f.filename);
const filesOf = req => (req.files?.files || []).map(f => ({ stored: f.filename, name: Buffer.from(f.originalname, 'latin1').toString() }));

const app = express();
app.set('trust proxy', 1); // Railway sits in front, so this gives each visitor's own address
const hash = s => crypto.createHash('sha256').update(s).digest();
// a signed cookie, set after the admin password is accepted. It only decides whether the store shows the edit button, it never lets anyone in
const badge = until => until + '.' + crypto.createHmac('sha256', ADMIN_PASSWORD).update('owner' + until).digest('hex');
const isAdmin = req => {
  const v = /(?:^|; )owner=(\d+\.[0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1], until = Number(v?.split('.')[0]);
  return !!v && until > Date.now() && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(badge(until)));
};
// logging in to admin: a page on the site, then a signed cookie for 30 days. Changing ADMIN_PASSWORD logs every device out
const MONTH = 30 * 864e5;
const pass = until => until + '.' + crypto.createHmac('sha256', ADMIN_PASSWORD).update('admin-login:' + until).digest('hex');
const loggedIn = req => {
  const v = /(?:^|; )admin=(\d+\.[0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1], until = Number(v?.split('.')[0]);
  return !!v && until > Date.now() && crypto.timingSafeEqual(Buffer.from(v), Buffer.from(pass(until))) ? until : 0;
};
const cookieBase = req => ({ httpOnly: true, sameSite: 'lax', secure: req.secure });
// the edit-button cookie is shared between the plain and www. address, the login itself is not
const ownerBase = req => { const site = new URL(BASE_URL).hostname.replace(/^www\./, ''), ours = site.includes('.') && (req.hostname === site || req.hostname.endsWith('.' + site)); return { ...cookieBase(req), ...(ours && { domain: site }) }; };
const elsewhere = req => { const o = req.headers.origin; if (!o) return false; try { return new URL(o).host !== req.headers.host; } catch { return true; } };
const WAIT = 15 * 60e3, misses = new Map(); let allMisses = [];
app.use('/admin', (req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'X-Frame-Options': 'DENY', 'X-Robots-Tag': 'noindex' }); elsewhere(req) ? res.sendStatus(403) : next(); });
app.get('/admin/login', (req, res) => res.redirect('/admin'));
const letIn = (req, res) => res.cookie('admin', pass(Date.now() + MONTH), { ...cookieBase(req), maxAge: MONTH, path: '/admin' });
async function tryLogin(req, res, word) {
  const ip = req.get('cf-connecting-ip') || req.ip, now = Date.now(), mine = (misses.get(ip) || []).filter(t => now - t < WAIT);
  allMisses = allMisses.filter(t => now - t < WAIT);
  if (mine.length >= 8) return 'wait';
  if (!crypto.timingSafeEqual(hash(word), hash(ADMIN_PASSWORD))) {
    if (misses.size > 5000) misses.clear();
    misses.set(ip, [...mine, now]); allMisses.push(now);
    // guessing gets slow, more so when it comes from many places at once
    await new Promise(r => setTimeout(r, allMisses.length > 40 ? 5000 : 700));
    return 'wrong';
  }
  misses.delete(ip); letIn(req, res); return 'ok';
}
app.post('/admin/login', express.urlencoded({ extended: false, limit: '5kb' }), async (req, res) => { const r = await tryLogin(req, res, String(req.body?.password || '')); res.redirect(303, r === 'ok' ? '/admin' : '/admin?' + r); });
app.post('/admin/logout', (req, res) => { res.clearCookie('admin', { ...cookieBase(req), path: '/admin' }); res.clearCookie('owner', ownerBase(req)); res.redirect(303, '/'); });
// the phone app adds its login first, then calls this, so everything after it needs a login
const gate = () => app.use('/admin', (req, res, next) => {
  const until = loggedIn(req);
  if (!until) {
    if (req.path === '/' && req.method === 'GET') return res.send(loginPage('wait' in req.query ? 'Too many tries. Wait 15 minutes.' : 'wrong' in req.query ? "That's not it. Try again." : ''));
    if (req.method === 'GET' && (req.headers.accept || '').includes('text/html')) return res.redirect('/admin');
    return res.status(401).json({ error: "You're logged out. Open admin in a new tab, log in, then save again here." });
  }
  // stays logged in as long as it gets used
  if (until - Date.now() < MONTH - 864e5) res.cookie('admin', pass(Date.now() + MONTH), { ...cookieBase(req), maxAge: MONTH, path: '/admin' });
  res.cookie('owner', badge(Date.now() + MONTH), { ...ownerBase(req), maxAge: MONTH });
  next();
});
const phone = require('./phone')(app, { stripe, data, hash, PASSWORD: ADMIN_PASSWORD, BASE_URL, CONTACT_EMAIL, canMail: !!(RESEND_API_KEY && CONTACT_EMAIL), dayOf, find, save, tryLogin, letIn, gate, live, mail: x => mail(x), sales: (...a) => sales(...a), forgetSales: () => { salesCache = {}; }, priced: p => priced(p), saleOn: () => saleOn(), settings: () => settings, stats: () => stats, products: () => products, reviews: () => reviews, leads: () => leads, films: () => films, places: () => places, globe: () => GLOBE, saw: x => feed.push({ at: Date.now(), on: '', ...x }), spotName: (...a) => spotName(...a) });
const loginPage = say => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#000000"><title>Log in, ${esc(settings.brand)}</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>:root{color-scheme:dark}*{box-sizing:border-box}html{background:#000}body{margin:0;min-height:100dvh;display:flex;flex-direction:column;color:#f4f4f5;font:16px/1.6 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
body::before{content:"";position:fixed;inset:-20%;z-index:-2;opacity:.42;filter:blur(100px) saturate(1.5);background:radial-gradient(circle at 18% 25%,${settings.color1},#0000 58%),radial-gradient(circle at 85% 35%,${settings.color2},#0000 58%),radial-gradient(circle at 50% 95%,${settings.color3},#0000 62%);animation:glow 2.4s ease backwards}
body::after{content:"";position:fixed;inset:0;z-index:-1;pointer-events:none;opacity:.09;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence baseFrequency='.9'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")}
header{padding:calc(22px + env(safe-area-inset-top,0px)) max(4vw,20px) 22px}header a{color:inherit;font-weight:600;font-size:18px;letter-spacing:-.03em;text-decoration:none}
main{flex:1;display:grid;grid-template-columns:minmax(0,1fr);align-content:center;justify-items:center;width:100%;padding:10px 20px 18vh}
h1{margin:0 0 34px;font-size:clamp(36px,13.4vw,150px);font-weight:600;letter-spacing:-.065em;line-height:.95;text-align:center;animation:up 1.3s cubic-bezier(.16,.84,.3,1) backwards}
form{width:min(420px,100%);animation:up 1.3s .16s cubic-bezier(.16,.84,.3,1) backwards}form.no .box{border-color:#ff8a80;animation:no .45s ease}
.box{display:flex;align-items:center;gap:4px;height:66px;padding:0 7px 0 24px;border:1px solid #ffffff2e;border-radius:99px;background:#0b0b0d99;backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);transition:border-color .4s}.box:focus-within{border-color:#fff}
.box input{flex:1;min-width:0;height:100%;border:0;outline:0;background:none;color:#fff;font:inherit;font-size:18px;letter-spacing:.01em}.box input::placeholder{color:#a3a3ab}.box input:-webkit-autofill{-webkit-text-fill-color:#fff;caret-color:#fff;transition:background-color 99999s}
button{flex:none;display:grid;place-items:center;width:52px;height:52px;padding:0;border:0;border-radius:50%;cursor:pointer;color:inherit;background:none;transition:background .4s,color .4s,opacity .4s}button svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}#eye{width:44px;color:#a3a3ab}#eye[aria-pressed=true]{color:#fff}.go{background:#fff;color:#000}.go:disabled{opacity:.6;cursor:wait}@media(hover:hover){#eye:hover{color:#fff}.go:hover{background:#d9d9dd}}:focus-visible{outline:2px solid #fff;outline-offset:3px}.box input:focus-visible{outline:0}
.who{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}.note{min-height:26px;margin:14px 0 0;text-align:center;color:#ffb4ab}
@keyframes up{from{opacity:0;translate:0 26px;filter:blur(10px)}}@keyframes glow{from{opacity:0}}@keyframes no{25%{translate:-7px}50%{translate:6px}75%{translate:-3px}}@media(prefers-reduced-motion:reduce){*,::before{animation:none!important}}</style></head>
<body><header><a href="/">${esc(settings.brand)}</a></header><main><h1>Welcome back</h1>
<form id="login" method="post" action="/admin/login"${say ? ' class="no"' : ''}><div class="who"><label for="username">Username</label><input id="username" name="username" type="text" autocomplete="username" value="${esc(settings.brand.toLowerCase().replace(/\s+/g, ''))}" readonly tabindex="-1"></div>
<div class="box"><input id="password" name="password" type="password" autocomplete="current-password" placeholder="Password" aria-label="Password" aria-describedby="note" required autofocus autocapitalize="off" spellcheck="false"><button type="button" id="eye" aria-label="Show password" title="Show password" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/></svg></button><button class="go" aria-label="Log in" title="Log in"><svg viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button></div>
<p class="note" id="note" role="alert">${say}</p></form></main>
<script>const f=document.getElementById('login'),p=document.getElementById('password'),e=document.getElementById('eye');
e.onclick=()=>{const on=p.type==='password';p.type=on?'text':'password';e.setAttribute('aria-pressed',on);e.title=on?'Hide password':'Show password';e.setAttribute('aria-label',e.title);p.focus()};
// goes back to the page that was asked for, like admin#sales/reviews
f.onsubmit=()=>{p.type='password';f.action='/admin/login'+location.hash;f.querySelector('.go').disabled=true};addEventListener('pageshow',()=>f.querySelector('.go').disabled=false);if(location.search)history.replaceState(null,'','/admin'+location.hash)</script></body></html>`;
app.get('/admin', (req, res) => res.sendFile(dir('admin.html')));
// one piece of a big file. "at" is where it goes. If part of it already arrived, the answer says where to go on from
const writing = new Set();
app.post('/admin/api/piece/:id', (req, res) => {
  const { id } = req.params, at = Number(req.query.at), file = path.join(PIECES, id), length = Number(req.headers['content-length']);
  if (!PIECE_ID.test(id) || !Number.isInteger(at) || at < 0) return res.sendStatus(400);
  if (!(length > 0 && length <= 60e6) || at + length > 5 * 1024 ** 3) return res.status(413).json({ error: 'That file is too big.' });
  const size = () => { try { return fs.statSync(file).size; } catch { return 0; } };
  if (writing.has(id)) return res.status(409).json({ busy: true, size: size() });
  if (size() !== at) return res.status(409).json({ size: size() });
  writing.add(id); const out = fs.createWriteStream(file, { flags: 'a' });
  require('stream').pipeline(req, out, e => { writing.delete(id); if (e) { console.error('Piece:', e.message); if (!res.headersSent && !res.destroyed) res.status(500).json({ error: e.code === 'ENOSPC' ? 'The server is out of space. Make the volume bigger in Railway.' : 'That piece did not arrive.', full: e.code === 'ENOSPC' }); } else res.json({ size: size() }); });
});
// the description editor, loaded only by the admin page
for (const f of ['quill/dist/quill.js', 'quill/dist/quill.snow.css', 'marked/lib/marked.umd.js'])
  app.get('/admin/lib/' + path.basename(f), (req, res) => res.sendFile(dir('node_modules/' + f)));
// makes and converts videos on the phone, for the app
app.get('/admin/lib/video.js', (req, res) => res.type('js').sendFile(dir('node_modules/mediabunny/dist/bundles/mediabunny.min.cjs'), { maxAge: '30d' }));
app.get('/admin/lib/video-sound.js', (req, res) => res.type('js').sendFile(dir('node_modules/@mediabunny/aac-encoder/dist/bundles/mediabunny-aac-encoder.min.js'), { maxAge: '30d' }));
app.post('/admin/api/image', upload, (req, res) => {
  const f = req.files?.desc_image?.[0];
  f ? res.json({ url: '/uploads/' + f.filename }) : res.status(400).json({ error: 'Use a JPG, PNG, WebP or GIF.' });
});
app.get('/admin/api/products', (req, res) => res.json(products.filter(p => !p.deleted).map(p => {
  const v = view(p); return { ...v, no_panel: !!p.no_panel, sound_on: !!p.sound_on, sounds: p.sounds || [], files: v.files.map((f, i) => ({ ...f, name: p.files[i].name })) };
})));
app.post('/admin/api/products', upload, (req, res) => {
  const { title, desc = '', video = '', vis } = req.body, free = req.body.free === '1', price = free ? 0 : req.body.price, was = free ? 0 : req.body.was;
  const files = arrange(req.body.file_order, [], filesOf(req));
  if (!title || !(free || Number(price) >= 0.5) || !files.length) return res.status(400).json({ error: 'Title, a file and a price of at least $0.50 are required.' });
  if (badSale(was, price)) return res.status(400).json({ error: badSale(was, price) });
  products.push({
    id: crypto.randomUUID(), free, title, price: Number(price).toFixed(2), was: Number(was) > Number(price) ? Number(was).toFixed(2) : '', desc: clean(desc), video, ...dropOf(req),
    vis: ['Visible', 'Invisible', 'Unlisted'].includes(vis) ? vis : 'Invisible',
    covers: arrange(req.body.cover_order, [], coversOf(req)).slice(0, 9), ...pair(req), ...soundsOf(req), ...panelOf(req),
    files
  });
  save(); res.json({ ok: true });
});
app.put('/admin/api/order', express.json(), (req, res) => {
  const ids = [].concat(req.body?.ids || []), at = p => { const i = ids.indexOf(p.id); return i < 0 ? ids.length : i; };
  products.sort((a, b) => at(a) - at(b));
  save(); res.json({ ok: true });
});
app.put('/admin/api/products/:id', upload, (req, res) => {
  const p = find(req.params.id), { title, desc = '', video = '', vis } = req.body, free = req.body.free === '1', price = free ? 0 : req.body.price, was = free ? 0 : req.body.was;
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const before = inUse();
  if (!title || !(free || Number(price) >= 0.5)) return res.status(400).json({ error: 'Title and a price of at least $0.50 are required.' });
  const files = arrange(req.body.file_order, p.files, filesOf(req));
  if (!files.length) return res.status(400).json({ error: 'Keep or add at least one product file.' });
  if (badSale(was, price)) return res.status(400).json({ error: badSale(was, price) });
  Object.assign(p, { files, covers: arrange(req.body.cover_order, p.covers, coversOf(req)).slice(0, 9), ...pair(req, p), ...soundsOf(req, p), ...panelOf(req, p), free, title, price: Number(price).toFixed(2), was: Number(was) > Number(price) ? Number(was).toFixed(2) : '', desc: clean(desc), video, ...dropOf(req, p) });
  if (['Visible', 'Invisible', 'Unlisted'].includes(vis)) p.vis = vis;
  save(); tidy(before); res.json({ ok: true });
});

const SET = data('settings.json');
let settings = { brand: 'Michaelfilms', headline: '', sub: '', heading: '', before: '', after: '', hero: '', stills: [], photo: '/about.jpg', wipe_text: 'With Michaelfilms color', link_days: '30', max_downloads: '10', review_days: '7', bundle_min: '2', bundle_pct: '10', all_pct: '30', up_id: 'auto', up_pct: '40', address: '', policy: `## License

When you buy something here, you can:

- Use it in your own videos and in paid work for clients
- Use it on as many projects as you like
- Change it to fit your look

You can't:

- Resell, share or give away the files, changed or not
- Include them in another pack, free or paid
- Claim them as your own

You're buying a license to use the files. I still own them.

## Refunds

These are digital files, so they can't be returned and sales are usually final. I'll fix it or refund you if:

- A file is broken and I can't get it working for you
- What you got isn't what the listing described
- You were charged twice by mistake

Message me within 14 days of buying and include the email you paid with.

Please check the requirements in the listing before you buy, including your editing software and any plugins it needs.

If the law where you live gives you other rights, you still have them.

## Privacy

Payments go through Stripe, so I never see your card. I keep the email you use to send you your files, and to ask you once for a review. Buying something doesn't sign you up for anything. If you get a free preset or sign up for a drop, I'll also email you about new releases, and you can unsubscribe any time.

Visits are counted without cookies, and I don't store your IP address. Some films are hosted by other sites, like YouTube or Catbox, and their own privacy policies cover those.`,
  contact_title: 'Say hi', contact_text: 'Questions about a preset, an order or working together. I read every message.',
  glow_mode: 'colors', product_glow: 'cover', name_mode: 'cover', glow_image: '', name_image: '', color1: '#7f9ca3', color2: '#2f5e3a', color3: '#1f4257',
  about: `I'm Michael, a photographer and filmmaker living in Pennsylvania.

These days I shoot on a Sony A7C II, and I absolutely love it. I take it everywhere I can, for photos and for video. Quiet landscapes, busy city streets, whatever the light is doing that day.

Video is where most of my focus is now. A photo holds one moment, but motion lets me tell the whole story, and I like shaping that story as much as I like filming it. Editing has always been my thing. I spent four years making edits on TikTok before I owned a camera, and color is still my favorite part.

I started in December 2025 with a Canon R50 and a kit lens, walking around places like New York City. Trips to Alaska and Hawaii that summer are what made me want to film.

The presets here come straight out of my own edits. They're what I use on my own work, and I hope they help you find a look you love too.`,
  instagram: 'https://www.instagram.com/michaelfilmsx/', tiktok: 'https://www.tiktok.com/@prim.vfx', youtube: 'https://www.youtube.com/@michaelfilmss',
  spotify: 'https://open.spotify.com/user/e0p1bfmoz85zy7pvzzcfoj1da', gear: 'https://www.amazon.com/shop/prim.vfx' };
if (fs.existsSync(SET)) {
  const saved = JSON.parse(fs.readFileSync(SET));
  // the first draft of the about text gives way to the current one; anything edited in admin is kept
  if (/^I'm Michael, and I live in Pennsylvania\.\s+I edited on TikTok for four years before photography\.[^]*Editing has always been my thing\.\s*$/.test(saved.about || '')) delete saved.about;
  // the first policy text had no privacy part. Untouched copies get the new one, edited ones are kept
  if (saved.policy && saved.policy.replace(/\r/g, '').trim() === settings.policy.split('\n\n## Privacy')[0].trim()) delete saved.policy;
  if (saved.policy) saved.policy = saved.policy.replace('I only send news if you ask for it, and you can unsubscribe any time.', () => "Buying something doesn't sign you up for anything. If you get a free preset or sign up for a drop, I'll also email you about new releases, and you can unsubscribe any time.");
  if (saved.policy) saved.policy = saved.policy.replace('I keep the email you use to send you your files. ', () => 'I keep the email you use to send you your files, and to ask you once for a review. ');
  if (saved.policy) saved.policy = saved.policy.replace(/(Visits are counted without cookies, and I don't store your IP address\.)(?: Films play through YouTube in its privacy mode, and Google's privacy policy covers those\.| Some films play through YouTube(?: or Instagram, and their own privacy policies cover those|, and Google's privacy policy covers those)\.)?(?! Some films)/, (m, t) => t + ' Some films are hosted by other sites, like YouTube or Catbox, and their own privacy policies cover those.');
  if (saved.policy) saved.policy = saved.policy.replace("If you get a free preset, I'll also email you about new releases,", () => "If you get a free preset or sign up for a drop, I'll also email you about new releases,");
  settings = { ...settings, ...saved };
}
// every uploaded file the site still needs. Deleted products keep their preset files so past buyers can download, but not their covers
const inUse = () => new Set([
  ...['before', 'after', 'hero', 'photo', 'glow_image', 'name_image'].map(k => settings[k]), ...settings.stills, /* no longer shown, but the photos are not deleted */ ...films.flatMap(f => [f.poster, f.clip]), ...places.flatMap(p => p.clips.flatMap(c => [c.src, c.poster])),
  ...products.flatMap(p => [...(p.deleted ? [] : [...p.covers, p.before, p.after, ...(p.sounds || []).map(s => s.src), ...(p.desc || '').match(/\/uploads\/[\w.-]+/g) || []]), ...p.files.map(f => '/files/' + f.stored)])
].filter(x => /^\/(uploads|files)\/[\w.-]+$/.test(x || '')));
const drop = x => fs.unlink(data(x.slice(1)), e => e && e.code !== 'ENOENT' && console.error(e.message));
// delete what was in use before a change and is not any more
const tidy = before => { const now = inUse(); for (const x of before) if (!now.has(x)) drop(x); };
// once at startup, clear leftovers from before. Skipped if either list is missing, and never touches anything under an hour old
if (fs.existsSync(DB) && fs.existsSync(SET)) {
  const now = inUse();
  for (const d of ['uploads', 'files']) for (const n of fs.readdirSync(data(d)))
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}(\.\w+)*$/.test(n) && !now.has(`/${d}/${n}`) && Date.now() - fs.statSync(data(`${d}/${n}`)).mtimeMs > 36e5) drop(`/${d}/${n}`);
}
app.get('/api/settings', (req, res) => res.set('Cache-Control', 'private, no-store').json({ ...settings, globe: GLOBE, sale: saleOn() ? { ends: settings.sale.ends } : undefined, stills: undefined, address: undefined, up_id: upsell()?.id || '', up_pick: settings.up_id, contact: !!(RESEND_API_KEY && CONTACT_EMAIL), admin: isAdmin(req) }));

// contact form: emails you, with the visitor as the reply address
const sent = new Map(); let today = '', messages = 0;
app.post('/api/contact', express.json({ limit: '30kb' }), async (req, res) => {
  const { name, email, message, website, order: about } = req.body || {};
  if (website) return res.json({ ok: true }); // hidden field, only bots fill it in
  const who = String(name || '').replace(/\s+/g, ' ').trim(), from = String(email || '').trim(), text = String(message || '').trim();
  if (!who || who.length > 80) return res.status(400).json({ error: 'Add your name.' });
  if (from.length > 200 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(from)) return res.status(400).json({ error: 'That email address does not look right.' });
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  if (text.length > 5000) return res.status(400).json({ error: 'Keep the message under 5000 characters.' });
  if (!RESEND_API_KEY || !CONTACT_EMAIL) return res.status(503).json({ error: 'The contact form is not set up yet.' });
  // at most 5 an hour from one visitor and 30 a day overall, so nobody can flood the inbox
  const ip = req.get('cf-connecting-ip') || req.ip, now = Date.now(), day = new Date().toDateString(), mine = (sent.get(ip) || []).filter(t => now - t < 36e5);
  if (day !== today) { today = day; messages = 0; sent.clear(); }
  if (mine.length >= 5 || messages >= 30) return res.status(429).json({ error: 'Too many messages right now. Try again later.' });
  sent.set(ip, [...mine, now]); messages++;
  try {
    await mail({ to: [CONTACT_EMAIL], reply_to: from, subject: `Message from ${who}`, text: `${text}\n\n${who}\n${from}\n\nSent from your website. Hit reply to answer ${who}.${/^(cs|free)_\w{1,200}$/.test(about) ? `\n\nThey wrote from this download page: ${BASE_URL}/success?session_id=${about}` : ''}` });
    phone.message({ name: who, email: from, text, order: /^(cs|free)_\w{1,200}$/.test(about) ? about : '' });
    res.json({ ok: true });
  } catch (e) { console.error('Contact form:', e.message); res.status(500).json({ error: 'Your message could not be sent. Try again in a minute.' }); }
});
app.put('/admin/api/settings', upload, (req, res) => {
  const before = inUse();
  for (const k of ['brand', 'headline', 'sub', 'heading', 'wipe_text', 'contact_title', 'contact_text', 'policy', 'about', 'instagram', 'tiktok', 'youtube', 'spotify', 'gear']) if (typeof req.body[k] === 'string') settings[k] = req.body[k];
  for (const k of ['before', 'after', 'hero', 'photo', 'glow_image', 'name_image']) {
    if (req.files?.[k]) settings[k] = '/uploads/' + req.files[k][0].filename;
    else if (req.body['remove_' + k]) settings[k] = '';
  }
  for (const [k, ok] of Object.entries({ glow_mode: ['cover', 'colors', 'image', 'none'], product_glow: ['cover', 'home'], name_mode: ['cover', 'colors', 'image', 'white'] }))
    if (ok.includes(req.body[k])) settings[k] = req.body[k];
  // numbers typed in admin: [lowest, highest, decimals]
  for (const [k, [low, high, dec]] of Object.entries({ bundle_pct: [0, 90, 1], all_pct: [0, 90, 1], up_pct: [0, 90, 1], bundle_min: [2, 50, 0], link_days: [0, 3650, 0], review_days: [0, 60, 0], max_downloads: [1, 1000, 0] })) {
    const raw = String(req.body[k] ?? '').trim(), n = Number(raw);
    if (raw && n >= low && n <= high && Number(n.toFixed(dec)) === n) settings[k] = String(n);
  }
  if (typeof req.body.up_id === 'string' && (['auto', 'off'].includes(req.body.up_id) || find(req.body.up_id))) settings.up_id = req.body.up_id;
  if (typeof req.body.address === 'string') settings.address = req.body.address.replace(/\r/g, '').trim().slice(0, 300);
  for (const k of ['color1', 'color2', 'color3']) if (/^#[0-9a-f]{6}$/i.test(req.body[k])) settings[k] = req.body[k];
  fs.writeFileSync(SET, JSON.stringify(settings, null, 2));
  tidy(before);
  res.json(settings);
});

// soft delete, so past buyers keep their downloads
app.delete('/admin/api/products/:id', (req, res) => { const p = find(req.params.id); if (p) { const before = inUse(); p.deleted = true; save(); tidy(before); } res.json({ ok: true }); });

// a sale keeps the real price on the product and lays the sale price over it until the end time, so it stops by itself
const saleOn = () => !!settings.sale?.on && settings.sale.ends > Date.now();
const priced = p => { const s = p && !p.free && saleOn() ? Number(settings.sale.prices?.[p.id]) : 0; return s >= .5 && s < p.price ? { ...p, price: s.toFixed(2), was: p.price } : p; };
const onSale = () => products.filter(p => !p.deleted && p.vis === 'Visible' && released(p)).map(priced);
app.get('/admin/api/sale', (req, res) => res.json({ on: false, ends: 0, prices: {}, ...settings.sale, live: saleOn() }));
app.put('/admin/api/sale', express.json(), (req, res) => {
  const b = req.body || {}, on = b.on === true, ends = Number(b.ends), prices = {};
  for (const [id, v] of Object.entries(b.prices || {})) {
    const p = find(id), n = Math.round(Number(v) * 100) / 100; if (!p || p.free || v === '' || v == null) continue;
    if (!(n >= .5 && n < p.price)) { if (on) return res.status(400).json({ error: `${p.title} is $${p.price}, so its sale price has to be lower than that and at least $0.50.`, id }); continue; }
    prices[id] = n;
  }
  if (on && !Object.keys(prices).length) return res.status(400).json({ error: 'Give at least one pack a sale price.' });
  if (on && !(ends > Date.now() + 6e4)) return res.status(400).json({ error: 'Pick an end time that is still ahead.' });
  if (on && ends > Date.now() + 60 * 864e5) return res.status(400).json({ error: 'A sale can run for 60 days at most.' });
  settings.sale = { on, ends: ends > 0 ? ends : 0, prices };
  fs.writeFileSync(SET, JSON.stringify(settings, null, 2)); res.json({ ...settings.sale, live: saleOn() });
});
const soon = p => ({ ...view(priced(p)), wait: p.drop - Date.now(), files: undefined });
app.get('/api/products', (req, res) => res.json(onSale().map(view)));
app.get('/api/drops', (req, res) => res.set('Cache-Control', 'no-store').json(products.filter(p => !p.deleted && p.vis === 'Visible' && !released(p)).sort((a, b) => a.drop - b.drop).map(soon)));
app.get('/api/products/:id', (req, res) => {
  const p = find(req.params.id);
  if (!p || p.vis === 'Invisible') return res.status(404).json({});
  if (!released(p)) return res.set('Cache-Control', 'no-store').json({ ...soon(p), open: hasEarly(p, req.query.early), reviews: [] });
  res.json({ ...view(priced(p)), reviews: reviews.filter(x => x.product === p.id && x.state === 'on').sort((a, b) => b.at - a.at).map(({ name, stars, text, at }) => ({ name, stars, text, at })) });
});

// ---- films: a direct link to a video file (Catbox or anywhere else), a YouTube link, or an upload
const YT = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/))([\w-]{11})(?![\w-])/;
const BADLINK = 'Paste a link to the video file, like https://files.catbox.moe/abc123.mp4, or a YouTube link.';
const direct = link => { try { const u = new URL(String(link || '').trim()); return u.protocol === 'https:' && !u.username && /\.(mp4|webm)$/i.test(u.pathname) && u.href.length < 500 ? u.href : ''; } catch { return ''; } };
const catbox = link => /^https:\/\/files\.catbox\.moe\//.test(link);
// what visitors see: films that have something to play
const playable = () => films.filter(f => f.yt || f.clip);
// the shape of each film's picture, so the page can show it whole without jumping when it loads
const shapes = new Map();
async function shapeOf(f) {
  if (!sharp || !f.poster) return 0;
  if (!shapes.has(f.poster)) try {
    const m = await sharp(data(f.poster.slice(1))).metadata(), turned = m.orientation >= 5;
    shapes.set(f.poster, turned ? [m.height, m.width] : [m.width, m.height]);
  } catch { return 0; }
  const [w, h] = shapes.get(f.poster);
  // YouTube's own thumbnails have bars baked in when the shape differs, so those keep being trimmed
  if (f.yt && (['640x480', '480x360'].includes(w + 'x' + h) || (f.tall && w === 1280 && h === 720))) return 0;
  return Math.round(w / h * 1e4) / 1e4;
}
app.get('/api/films', async (req, res) => res.json(await Promise.all(playable().map(async f => ({ ...f, pic: await shapeOf(f), products: f.products.filter(id => find(id)?.vis === 'Visible') })))));
// asks YouTube for the title and shape. Private, deleted and no-embedding videos are caught here, before they end up as a black box on the site
async function lookUp(link) {
  const yt = YT.exec(link || '')?.[1], short = /\/shorts\//.test(link || '');
  if (/litter/.test(link || '') && /catbox\.moe/.test(link)) return { error: 'That is a Litterbox link, and those get deleted after a few days. Upload it on catbox.moe instead.' };
  if (!yt) {
    const clip = direct(link);
    if (!clip) return { error: BADLINK };
    if (catbox(clip)) try {
      const r = await fetch(clip, { method: 'HEAD', signal: AbortSignal.timeout(8000) });
      if (r.status === 404 || r.status === 410) return { error: "Catbox can't find that file. Check the link." };
    } catch (e) { console.error('Catbox:', e.message); }
    return { clip, title: '' };
  }
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(short ? 'https://www.youtube.com/shorts/' + yt : 'https://www.youtube.com/watch?v=' + yt)}`, { signal: AbortSignal.timeout(8000) });
    if (r.status === 401 || r.status === 403) return { error: "YouTube won't let that video play on other sites. Make it Public or Unlisted, and turn on Allow embedding." };
    if (r.status === 400 || r.status === 404) return { error: "YouTube can't find that video. Check the link." };
    if (r.ok) { const j = await r.json(); return { yt, title: String(j.title || '').slice(0, 120), tall: short || j.height > j.width }; }
  } catch (e) { console.error('YouTube:', e.message); }
  return { yt, title: '', tall: short }; // YouTube did not answer, so the title is typed by hand
}
// keeps a copy of the thumbnail here, so nothing loads from YouTube until a film plays
async function thumb(yt) {
  for (const size of ['maxresdefault', 'sddefault', 'hqdefault']) try {
    const r = await fetch(`https://i.ytimg.com/vi/${yt}/${size}.jpg`, { signal: AbortSignal.timeout(8000) });
    if (!r.ok || !/^image\/jpeg/.test(r.headers.get('content-type') || '')) continue;
    const name = crypto.randomUUID() + '.jpg';
    fs.writeFileSync(data('uploads/' + name), Buffer.from(await r.arrayBuffer()));
    return '/uploads/' + name;
  } catch (e) { console.error('Thumbnail:', e.message); }
  return '';
}
// lets the admin page read a Catbox video through this server, just enough to take a picture from it
app.get('/admin/api/peek', async (req, res) => {
  const clip = direct(req.query.link), stop = new AbortController();
  if (!catbox(clip)) return res.sendStatus(400);
  res.on('close', () => stop.abort());
  try {
    const r = await fetch(clip, { signal: stop.signal, headers: req.headers.range ? { Range: req.headers.range } : {} });
    if (!r.ok || !r.body) return res.status(500).json({ status: r.status });
    res.status(r.status);
    for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers.get(h)) res.set(h, r.headers.get(h));
    const body = require('stream').Readable.fromWeb(r.body);
    body.on('error', () => res.destroy()); body.pipe(res);
  } catch (e) { if (!res.headersSent) res.sendStatus(500); }
});
app.get('/admin/api/youtube', async (req, res) => { const v = await lookUp(req.query.link); res.status(v.error ? 400 : 200).json(v); });
async function saveFilm(req, res) {
  const old = films.find(f => f.id === req.params.id), mine = req.files?.f_poster?.[0], file = req.files?.f_clip?.[0];
  const no = (error, code = 400) => { for (const x of [mine, file]) if (x) drop('/uploads/' + x.filename); res.status(code).json({ error }); };
  if (req.params.id && !old) return no('That film was not found.', 404);
  const link = String(req.body.link || '').trim(), yt = YT.exec(link)?.[1] || '', far = yt ? '' : direct(link), title = String(req.body.title || '').trim().slice(0, 120);
  const clip = file ? '/uploads/' + file.filename : far || (!req.body.remove_f_clip && old?.clip?.startsWith('/') ? old.clip : '');
  if (link && !yt && !far) return no(BADLINK);
  if (!yt && !clip) return no('Paste a link or add the video.');
  if (!title) return no('Add a title.');
  if (!old && films.length >= 100) return no('100 films is the most.');
  const v = !link || (yt ? yt === old?.yt : far === old?.clip) ? {} : await lookUp(link);
  if (v.error) return no(v.error);
  const keep = old?.poster && !req.body.remove_f_poster && (!yt || yt === old.yt), poster = mine ? '/uploads/' + mine.filename : keep ? old.poster : yt ? await thumb(yt) : '';
  if (!poster) return no(yt ? 'YouTube has no picture for that video yet. Add one yourself, or try again in a few minutes.' : 'Add a picture to show before it plays.');
  const before = inUse(), shape = Number(req.body.ratio), ratio = clip && shape >= .3 && shape <= 4 ? shape : 0;
  // when each preset's tag slides in, in seconds. None means it is spread out by itself
  let marks; try { marks = JSON.parse(req.body.at); } catch {}
  const at = marks && typeof marks === 'object' ? Object.fromEntries(Object.entries(marks).filter(([id, t]) => find(id) && Array.isArray(t)).map(([id, t]) => [id, [...new Set(t.map(Number).filter(n => n >= 0 && n < 36000))].sort((a, b) => a - b).slice(0, 6)]).filter(([, t]) => t.length)) : old?.at || {};
  const f = { id: old?.id || crypto.randomUUID(), at, yt, clip, ratio, title, tall: ratio ? ratio < 1 : req.body.shape === 'tall', poster, products: [].concat(req.body.products || []).filter(id => find(id)) };
  films = old ? films.map(x => x.id === f.id ? f : x) : [f, ...films];
  saveFilms(); tidy(before); res.json({ ok: true });
}
app.get('/admin/api/films', (req, res) => res.json(films));
app.post('/admin/api/films', upload, saveFilm);
app.put('/admin/api/films/order', express.json(), (req, res) => {
  const ids = [].concat(req.body?.ids || []), at = f => { const i = ids.indexOf(f.id); return i < 0 ? ids.length : i; };
  films.sort((a, b) => at(a) - at(b)); saveFilms(); res.json({ ok: true });
});
app.put('/admin/api/films/:id', upload, saveFilm);
app.delete('/admin/api/films/:id', (req, res) => { const before = inUse(); films = films.filter(f => f.id !== req.params.id); saveFilms(); tidy(before); res.json({ ok: true }); });

// ---- places: a globe with a light on every spot filmed, and the clips from there
app.get('/api/places', (req, res) => res.json(places));
app.get('/admin/api/places', (req, res) => res.json(places));
// finds a spot by name on OpenStreetMap. Their rules ask for a name to reach us by and at most one search a second
let asking1 = Promise.resolve();
const myTurn = async () => { const turn = asking1; let done; asking1 = new Promise(r => done = r); await turn; setTimeout(done, 1100); };
// the other way around: what a spot saved in the app is called
async function spotName(lat, lng) {
  await myTurn();
  const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=en&lat=${lat}&lon=${lng}`, { signal: AbortSignal.timeout(9000), headers: { 'User-Agent': `${settings.brand} store (${BASE_URL})` } });
  if (!r.ok) throw new Error('status ' + r.status);
  const x = await r.json(), a = x.address || {}, near = a.city || a.town || a.village || a.hamlet || a.municipality || a.suburb || a.county || '', far = a.country_code === 'us' ? a.state : a.country;
  return ([...new Set([near, far].filter(Boolean))].join(', ') || String(x.display_name || '')).slice(0, 60);
}
app.get('/admin/api/where', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120); if (!q) return res.json([]);
  await myTurn();
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=en&q=' + encodeURIComponent(q), { signal: AbortSignal.timeout(9000), headers: { 'User-Agent': `${settings.brand} store (${BASE_URL})` } });
    if (!r.ok) throw new Error('status ' + r.status);
    res.json((await r.json()).map(x => ({ name: String(x.display_name), lat: Number(x.lat), lng: Number(x.lon) })).filter(x => isFinite(x.lat) && isFinite(x.lng)));
  } catch (e) { console.error('Places search:', e.message); res.status(500).json({ error: "The search didn't answer. Try again, or paste the numbers from Google Maps, like 61.21, -149.89." }); }
});
function savePlace(req, res) {
  const old = places.find(p => p.id === req.params.id), clipFiles = req.files?.pl_clips || [], pics = req.files?.pl_posters || [];
  const no = (error, code = 400) => { for (const x of [...clipFiles, ...pics]) drop('/uploads/' + x.filename); res.status(code).json({ error }); };
  if (req.params.id && !old) return no('That place was not found.', 404);
  const name = String(req.body.name || '').trim().slice(0, 60), when = String(req.body.when || '').trim().slice(0, 60), num = x => String(x ?? '').trim() === '' ? NaN : Number(x), lat = num(req.body.lat), lng = num(req.body.lng);
  if (!name) return no('Add a name.');
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return no('Find where it is first.');
  if (!old && places.length >= 100) return no('100 places is the most.');
  let list; try { list = JSON.parse(req.body.clips); } catch {} if (!Array.isArray(list)) list = [];
  const clips = list.slice(0, 8).map(c => {
    if (Number.isInteger(c?.old)) return old?.clips[c.old];
    const f = clipFiles[c?.file], src = f ? '/uploads/' + f.filename : direct(c?.link), ratio = Number(c?.ratio), pic = pics[c?.pic];
    return src && { src, ratio: ratio >= .3 && ratio <= 4 ? ratio : 0, poster: pic ? '/uploads/' + pic.filename : '' };
  }).filter(Boolean);
  if (!clips.length) return no('Add at least one clip.');
  const before = inUse(), p = { id: old?.id || crypto.randomUUID(), name, when, lat, lng, clips };
  places = old ? places.map(x => x.id === p.id ? p : x) : [...places, p];
  savePlaces(); tidy(before); res.json({ ok: true, id: p.id });
}
app.post('/admin/api/places', upload, savePlace);
app.put('/admin/api/places/order', express.json(), (req, res) => {
  const ids = [].concat(req.body?.ids || []), at = p => { const i = ids.indexOf(p.id); return i < 0 ? ids.length : i; };
  places.sort((a, b) => at(a) - at(b)); savePlaces(); res.json({ ok: true });
});
app.put('/admin/api/places/:id', upload, savePlace);
app.delete('/admin/api/places/:id', (req, res) => { const before = inUse(); places = places.filter(p => p.id !== req.params.id); savePlaces(); tidy(before); res.json({ ok: true }); });

// the pack offered in the cart: the one picked in admin, or the cheapest one
const upsell = () => {
  if (settings.up_id === 'off') return null;
  const list = onSale().filter(p => !p.free);
  return settings.up_id === 'auto' ? (list.length > 1 ? [...list].sort((a, b) => a.price - b.price)[0] : null) : list.find(p => p.id === settings.up_id) || null;
};
/* what a cart costs, in cents per item. The store page has the same function, so what people see is what Stripe charges.
   Discounts never add up: each pack gets its best one, and the everything price only counts when it is the cheapest */
function quote(items, all, deal) {
  const base = items.map(p => Math.round(p.price * 100)), n = items.length, sum = a => a.reduce((x, y) => x + y, 0);
  const off = n >= deal.min ? deal.pct : 0;
  let cents = base.map((c, i) => Math.max(50, Math.min(Math.round(c * (100 - off) / 100), n > 1 && items[i].id === deal.up ? Math.round(c * (100 - deal.upPct) / 100) : c))), kind = off ? 'bundle' : '';
  const part = items.map(p => all.some(a => a.id === p.id)), whole = sum(base.filter((_, i) => part[i]));
  if (deal.allPct && all.length > 1 && all.every(a => items.some(p => p.id === a.id))) {
    const raw = Math.round(whole * (100 - deal.allPct) / 100), price = raw >= 200 ? Math.floor(raw / 100) * 100 : raw;
    let left = price, last = part.lastIndexOf(true);
    const full = base.map((c, i) => { if (!part[i]) return cents[i]; const x = i === last ? left : Math.round(price * c / whole); left -= x; return x; });
    if (sum(full) < sum(cents)) { cents = full; kind = 'all'; }
  }
  return { cents, total: sum(cents), was: sum(base), kind };
}
const dealNow = () => ({ min: +settings.bundle_min, pct: +settings.bundle_pct, allPct: +settings.all_pct, up: upsell()?.id || '', upPct: +settings.up_pct });
// Stripe keeps at most 500 characters per note, so long orders are split over a few
const packIds = ids => Object.fromEntries(Array.from({ length: Math.ceil(ids.length / 12) }, (_, i) => ['products' + (i ? '_' + (i + 1) : ''), ids.slice(i * 12, i * 12 + 12).join(',')]));
const idsIn = m => Object.keys(m || {}).filter(k => /^products(_\d+)?$/.test(k)).sort((a, b) => a.length - b.length || (a < b ? -1 : 1)).flatMap(k => m[k].split(',')).filter(Boolean);

app.post('/api/checkout', express.json(), async (req, res) => {
  const items = [...new Set([].concat(req.body?.ids || []))].map(find).map(priced).filter(p => p && p.vis !== 'Invisible' && !p.free && (released(p) || hasEarly(p, req.body?.early)));
  if (!items.length || items.length > 50) return res.status(400).json({ error: 'Choose 1 to 50 available packs.' });
  if (!stripe) return res.status(503).json({ error: 'Payments not set up yet' });
  const q = quote(items, onSale().filter(p => !p.free), dealNow()), label = { all: 'Everything bundle', bundle: 'Bundle discount' }[q.kind] || 'Cart offer';
  if (!isAdmin(req)) count(req, 'c');
  try {
    const s = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: items.map((p, i) => ({ quantity: 1, price_data: { currency: 'usd', unit_amount: q.cents[i], product_data: { name: p.title, ...(q.cents[i] < Math.round(p.price * 100) && { description: `${label}, was $${p.price}` }) } } })),
      metadata: packIds(items.map(p => p.id)),
      allow_promotion_codes: true,
      ...(settings.policy && { custom_text: { submit: { message: `License and refund policy: ${BASE_URL}/policy` } } }),
      success_url: `${BASE_URL}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${BASE_URL}/?cart=1`
    });
    res.json({ url: s.url });
  } catch (e) { console.error(e.message); res.status(500).json({ error: 'Checkout failed. Try again.' }); }
});

// ---- download links. What each order has used is kept in orders.json: { off, from, emailed, tries, files: { product/file: times } }
const maxDownloads = () => Number(settings.max_downloads), ORDERS = data('orders.json');
let orders = fs.existsSync(ORDERS) ? JSON.parse(fs.readFileSync(ORDERS)) : {};
const saveOrders = () => { fs.writeFileSync(ORDERS + '.tmp', JSON.stringify(orders)); fs.renameSync(ORDERS + '.tmp', ORDERS); };
const note = (id, change) => { orders[id] = { ...orders[id], ...change }; saveOrders(); };
const refundedAll = s => { const c = s.payment_intent?.latest_charge; return !!c && c.amount_refunded > 0 && c.amount_refunded >= s.amount_total; };
const expired = s => { const days = Number(settings.link_days); return days > 0 && Date.now() > (orders[s.id]?.from || s.created * 1000) + days * 864e5; };
const linkState = s => orders[s.id]?.off ? 'off' : refundedAll(s) ? 'refunded' : expired(s) ? 'expired' : 'ok';
async function order(id) {
  if (/^free_\w+$/.test(id)) {
    const l = leads.find(l => 'free_' + l.token === id), p = l && products.find(p => p.id === l.product);
    if (!p) return null;
    const s = { id, created: l.at / 1000, amount_total: 0, customer_details: { email: l.email } };
    return { s, items: [p], free: true, lead: l, state: linkState(s) };
  }
  if (!stripe || !/^cs_\w+$/.test(id)) return null;
  try {
    const s = await stripe.checkout.sessions.retrieve(id, { expand: ['payment_intent.latest_charge'] });
    if (s.status !== 'complete' || s.payment_status === 'unpaid') return null;
    const ids = s.metadata?.products ? idsIn(s.metadata) : [s.metadata?.product], items = products.filter(p => ids.includes(p.id));
    return items.length ? { s, items, state: linkState(s) } : null;
  } catch { return null; }
}
const quiet = res => res.set({ 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store' });

async function emailLink(o, once) {
  await mail({ to: [o.s.customer_details.email], ...(CONTACT_EMAIL && { reply_to: CONTACT_EMAIL }), subject: 'Your download from ' + settings.brand,
      text: `Hi,\n\n${o.free ? 'Here is your free download' : 'Thanks for your order. Here is your download page'} for ${o.items.map(p => p.title).join(', ')}:\n\n${BASE_URL}/success?session_id=${o.s.id}\n\n${Number(settings.link_days) ? `The link works for ${settings.link_days} day${+settings.link_days === 1 ? '' : 's'}. ` : ''}It's only for you, so please don't share it. If anything isn't working, reply to this email.\n\n${settings.brand}${o.free && o.lead.news ? `\n\nYou'll also hear from me about new releases. Unsubscribe any time: ${BASE_URL}/unsubscribe?t=${o.lead.token}` : ''}` }, once && 'download/' + o.s.id);
}
// every paid order gets its link once, even if the buyer closes the tab before it loads
const sending = new Set();
async function autoEmail(o) {
  const id = o.s.id, done = orders[id] || {};
  if (!RESEND_API_KEY || !o.s.customer_details?.email || o.state !== 'ok' || done.emailed || done.tries >= 5 || sending.has(id)) return;
  sending.add(id);
  try { await emailLink(o, true); note(id, { emailed: Date.now() }); }
  catch (e) { note(id, { tries: (done.tries || 0) + 1 }); console.error('Download email:', e.message); }
  finally { sending.delete(id); }
}
async function checkOrders() {
  try {
    for await (const s of stripe.checkout.sessions.list({ limit: 100, status: 'complete', created: { gte: Math.floor(Date.now() / 1000) - 90000 } }))
      if (s.metadata?.products && !orders[s.id]?.emailed && !(orders[s.id]?.tries >= 5)) { const o = await order(s.id); if (o) await autoEmail(o); }
  } catch (e) { console.error('Checking orders:', e.message); }
}
// ---- free products: an email address gets the download. leads.json holds { token, email, product, at, news, sent, tries, day, asks }
const LEADS = data('leads.json');
let leads = fs.existsSync(LEADS) ? JSON.parse(fs.readFileSync(LEADS)) : [];
const saveLeads = () => { fs.writeFileSync(LEADS + '.tmp', JSON.stringify(leads)); fs.renameSync(LEADS + '.tmp', LEADS); };
// Resend's free plan sends 100 emails a day. Free downloads use up to 60 so buyers and messages always get through. The rest wait for tomorrow
const FREE_A_DAY = Number(process.env.FREE_EMAILS_A_DAY) || 60;
let freeDay = '', freeSent = 0;
async function sendLead(l) {
  const day = new Date().toDateString(), id = 'free_' + l.token;
  if (day !== freeDay) { freeDay = day; freeSent = 0; }
  if (!RESEND_API_KEY || l.sent || l.tries >= 5 || freeSent >= FREE_A_DAY || sending.has(id)) return !!l.sent;
  const o = await order(id);
  if (o?.state !== 'ok') return false;
  sending.add(id); freeSent++;
  try { await emailLink(o); l.sent = Date.now(); }
  catch (e) { l.tries++; console.error('Free download email:', e.message); }
  finally { sending.delete(id); saveLeads(); }
  return !!l.sent;
}
// people who signed up for a drop, or said yes on their download page. subs.json holds { token, email, at, news, product, gotEarly, gotOut, tries }
const SUBS = data('subs.json');
let subs = fs.existsSync(SUBS) ? JSON.parse(fs.readFileSync(SUBS)) : [];
const saveSubs = () => { fs.writeFileSync(SUBS + '.tmp', JSON.stringify(subs)); fs.renameSync(SUBS + '.tmp', SUBS); };
const LOOKS_OK = /^[a-z0-9][^\s@<>",;]*@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/;
const token = () => crypto.randomBytes(18).toString('hex');
// one entry per address, whichever list it came from
const newsList = () => { const m = new Map(); for (const x of [...leads, ...subs]) if (x.news && !m.has(x.email)) m.set(x.email, x); return m; };
const byToken = t => typeof t === 'string' && t.length > 20 ? leads.find(l => l.token === t) || subs.find(l => l.token === t) : null;
// a personal early link only opens the drop it was made for, and only inside the early window
const hasEarly = (p, t) => { const x = typeof t === 'string' && subs.find(x => x.token === t); return !!x && x.product === p.id && !!x.gotEarly && p.early > 0 && Date.now() >= p.drop - p.early * 36e5; };
let working = false;
setInterval(async () => { if (working) return; working = true; try { for (const l of leads.filter(l => !l.sent && l.tries < 5)) { if (freeSent >= FREE_A_DAY && freeDay === new Date().toDateString()) break; await sendLead(l); } } finally { working = false; } }, 60e3);
const asked = new Map();
app.post('/api/free', express.json({ limit: '5kb' }), async (req, res) => {
  const { id, email, news, website } = req.body || {}, p = find(id), who = String(email || '').trim().toLowerCase();
  if (website) return res.json({ ok: true });
  if (!p?.free || p.vis === 'Invisible' || !(released(p) || hasEarly(p, req.body?.early))) return res.status(404).json({ error: 'That one is not free right now.' });
  if (who.length > 200 || !/^[a-z0-9][^\s@<>",;]*@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(who)) return res.status(400).json({ error: 'That email address does not look right.' });
  if (!RESEND_API_KEY) return res.status(503).json({ error: 'Free downloads are not set up yet.' });
  const ip = req.get('cf-connecting-ip') || req.ip, now = Date.now(), mine = (asked.get(ip) || []).filter(t => now - t < 36e5), day = new Date().toDateString();
  let l = leads.find(l => l.email === who && l.product === p.id);
  if (mine.length >= 8 || (l && l.day === day && l.asks >= 3)) return res.status(429).json({ error: 'You have asked a few times already. Check your spam folder, or try again tomorrow.' });
  if (asked.size > 5000) asked.clear();
  asked.set(ip, [...mine, now]);
  if (!l) phone.signup(p);
  if (!l) leads.push(l = { token: crypto.randomBytes(18).toString('hex'), email: who, product: p.id, at: now, news: false });
  else note('free_' + l.token, { from: now, files: {} });
  if (news === true) for (const x of subs) if (x.email === who) x.news = true;
  Object.assign(l, { sent: 0, tries: 0, asks: l.day === day ? l.asks + 1 : 1, day });
  if (news === true) for (const x of leads) if (x.email === who) x.news = true;
  saveLeads(); saveSubs();
  res.json({ ok: true, queued: !await sendLead(l) });
});
app.post('/api/drop', express.json({ limit: '5kb' }), (req, res) => {
  const { id, email, website } = req.body || {}, p = find(id), who = String(email || '').trim().toLowerCase();
  if (website) return res.json({ ok: true });
  if (!p || p.vis === 'Invisible' || released(p)) return res.status(404).json({ error: "That drop is already out. Refresh the page." });
  if (who.length > 200 || !LOOKS_OK.test(who)) return res.status(400).json({ error: 'That email address does not look right.' });
  const ip = req.get('cf-connecting-ip') || req.ip, now = Date.now(), mine = (asked.get(ip) || []).filter(t => now - t < 36e5);
  if (mine.length >= 8 || subs.length > 50000) return res.status(429).json({ error: 'Too many tries. Try again later.' });
  if (asked.size > 5000) asked.clear();
  asked.set(ip, [...mine, now]);
  if (!subs.some(x => x.email === who && x.product === p.id)) subs.push({ token: token(), email: who, product: p.id, at: now, news: true });
  for (const x of subs) if (x.email === who) { x.news = true; delete x.off; }
  for (const x of leads) if (x.email === who) x.news = true;
  saveSubs(); saveLeads();
  res.json({ ok: true });
});
// the yes button on a download page
app.post('/api/news', express.json({ limit: '5kb' }), async (req, res) => {
  const o = await order(String(req.body?.session_id || '')), who = o?.s.customer_details?.email?.trim().toLowerCase();
  if (!who || o.state === 'off') return res.status(403).json({ error: 'That did not work.' });
  if (!subs.some(x => x.email === who)) subs.push({ token: token(), email: who, product: '', at: Date.now(), news: true });
  for (const x of [...subs, ...leads]) if (x.email === who) { x.news = true; delete x.off; }
  saveSubs(); saveLeads();
  res.json({ ok: true });
});
const simple = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><body style="background:#000;color:#f4f4f5;font:17px/1.6 Geist,system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;padding:24px"><div>${body}</div>`;
app.get('/unsubscribe', (req, res) => {
  const l = byToken(req.query.t);
  quiet(res).send(simple('Unsubscribe', l ? `<p>Stop getting news about new releases?</p><form method="post" action="/unsubscribe?t=${l.token}"><button style="font:inherit;font-weight:600;background:#fff;color:#000;border:0;border-radius:99px;padding:13px 26px;cursor:pointer">Unsubscribe</button></form>` : '<p>That link does not work anymore.</p>'));
});
app.post('/unsubscribe', (req, res) => {
  const l = byToken(req.query.t);
  if (l) { for (const x of leads) if (x.email === l.email) x.news = false; for (const x of subs) if (x.email === l.email) { x.news = false; x.off = true; } saveLeads(); saveSubs(); }
  quiet(res).send(simple('Unsubscribed', "<p>Done. You won't get news from me anymore.</p>"));
});
app.get('/admin/api/emails', (req, res) => { const name = id => products.find(p => p.id === id)?.title || 'Deleted product'; res.json([
  ...leads.map(({ token, email, product, at, news, sent, tries }) => ({ token, email, at, news, waiting: !sent && tries < 5, failed: !sent && tries >= 5, title: name(product) })),
  ...subs.map(({ token, email, product, at, news }) => ({ token, email, at, news, title: product ? 'Drop: ' + name(product) : 'Bought something, asked for news' }))].sort((a, b) => b.at - a.at)); });
app.get('/admin/api/emails.csv', (req, res) => res.attachment('michaelfilms-news-emails.csv').type('csv').send('email\n' + [...newsList().keys()].join('\n') + '\n'));
// people taken off the list are remembered as a scrambled code, so an old backup can't bring them back
const forgotten = email => crypto.createHash('sha256').update('forgot:' + String(email).toLowerCase()).digest('hex').slice(0, 32);
app.delete('/admin/api/emails/:token', (req, res) => { const l = byToken(req.params.token); if (l) { stats.forgot = [...new Set([...(stats.forgot || []), forgotten(l.email)])]; saveStats(); leads = leads.filter(x => x.email !== l.email); subs = subs.filter(x => x.email !== l.email); saveLeads(); saveSubs(); } res.json({ ok: true }); });

// ---- news and drop emails. news.json holds { id, subject, body, product, at, total, sent, failed, left: [email], stopped }
const NEWS = data('news.json');
let news = fs.existsSync(NEWS) ? JSON.parse(fs.readFileSync(NEWS)) : [];
const saveNews = () => { fs.writeFileSync(NEWS + '.tmp', JSON.stringify(news)); fs.renameSync(NEWS + '.tmp', NEWS); };
// what is kept back each day so orders, free presets and messages always get through
const KEEP = Math.min(40, Math.floor(EMAILS_A_DAY * .4)), room = keep => EMAILS_A_DAY - keep - mailedToday();
const when = t => new Date(t).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + ' ET';
// the look of a news email: plain and light, so it survives every mail app
function letter({ subject, body, button, link, picture, t }) {
  const off = `${BASE_URL}/unsubscribe?t=${t}`, words = clean(marked.parse(String(body || '').replace(/\r/g, ''), { breaks: true })).replace(/<img[^>]*>|<iframe[^>]*><\/iframe>/g, ''), a = e => e.replace(/<p>/g, '<p style="margin:0 0 16px">').replace(/<a /g, '<a style="color:#111" ');
  return { subject,
    headers: { 'List-Unsubscribe': `<${off}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    text: `${String(body || '').replace(/\*\*/g, '').trim()}\n${link ? `\n${button}: ${link}\n` : ''}\n--\n${settings.brand}\n${settings.address}\nUnsubscribe: ${off}`,
    html: `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#f3f3f4;padding:28px 12px;font-family:Geist,-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#161618"><div style="max-width:560px;margin:auto;background:#fff;border-radius:18px;overflow:hidden">${picture ? `<a href="${esc(link)}"><img src="${esc(picture)}" alt="" width="560" style="display:block;width:100%;height:auto;border:0"></a>` : ''}<div style="padding:30px 28px 32px;font-size:16px;line-height:1.6">${a(words)}${link ? `<a href="${esc(link)}" style="display:inline-block;margin-top:8px;background:#111;color:#fff;text-decoration:none;font-weight:600;border-radius:99px;padding:14px 28px">${esc(button)}</a>` : ''}</div></div><p style="max-width:560px;margin:20px auto 0;text-align:center;font-size:13px;line-height:1.6;color:#77777f">${esc(settings.brand)}<br>${esc(settings.address).replace(/\n/g, ', ')}<br><a href="${esc(off)}" style="color:#77777f">Unsubscribe</a></p></body></html>` };
}
const newsMail = (n, t) => {
  const p = n.product && find(n.product), ok = p && p.vis !== 'Invisible';
  return letter({ ...n, t, ...(ok && { link: `${BASE_URL}/?p=${p.id}`, button: released(p) ? (p.free ? 'Get it free' : 'See it') : 'See the drop', picture: p.covers[0] && `${BASE_URL}/preview/${p.id}.jpg?v=${path.basename(p.covers[0]).slice(0, 8)}` }) });
};
const post = (to, l, key) => mail({ to: [to], ...(CONTACT_EMAIL && { reply_to: CONTACT_EMAIL }), ...l }, key);
const pause = ms => new Promise(r => setTimeout(r, ms)), PACE = Number(process.env.EMAIL_PACE) || 600;
let posting = false;
// once a minute: first anything a drop owes people, then news, as far as today's room goes
async function postRound() {
  if (posting || !RESEND_API_KEY || !settings.address) return;
  posting = true;
  try {
    const now = Date.now(), due = [];
    for (const x of subs) {
      const p = x.product && !x.off && !(x.tries >= 4) && find(x.product);
      if (!p?.drop || p.vis === 'Invisible') continue;
      if (now >= p.drop) { if (!x.gotOut && now - p.drop < 7 * 864e5) due.push([x, p, 'out']); }
      else if (p.early && !x.gotEarly && !x.notBuyer && now >= p.drop - p.early * 36e5) due.push([x, p, 'early']);
    }
    if (due.length) {
      let bought = [];
      try { bought = stripe ? (await sales(0)).filter(o => !o.total || o.refunded < o.total) : []; } catch (e) { console.error('Drop emails:', e.message); if (due.some(d => d[2] === 'early')) return; }
      const owns = new Map(); for (const o of bought) { const e = o.email.toLowerCase(); owns.set(e, [...owns.get(e) || [], ...o.items.map(i => i.id)]); }
      for (const [x, p, kind] of due) {
        const has = owns.get(x.email);
        if (kind === 'early' && !has) { x.notBuyer = true; continue; }
        if (kind === 'out' && has?.includes(p.id)) { x.gotOut = Date.now(); continue; } // already got it early
        if (room(15) <= 0) break;
        const link = `${BASE_URL}/?p=${p.id}${kind === 'early' ? '&early=' + x.token : ''}`, picture = p.covers[0] && `${BASE_URL}/preview/${p.id}.jpg?v=${path.basename(p.covers[0]).slice(0, 8)}`;
        if (kind === 'early') x.gotEarly = Date.now(); // the link has to work the moment the email lands
        try {
          await post(x.email, kind === 'early'
            ? letter({ t: x.token, link, picture, button: "You're in early", subject: `${p.title}: you're in early`, body: `Hi,\n\nYou've bought from me before, so you can get **${p.title}** right now. It opens for everyone ${when(p.drop)}.\n\nThis link is just for you.` })
            : letter({ t: x.token, link, picture, button: p.free ? 'Get it free' : `Get it for $${priced(p).price}`, subject: `${p.title} is out`, body: `Hi,\n\nYou asked me to tell you when **${p.title}** drops. It's out now.` }), `drop/${kind}/${x.token}`);
          if (kind === 'out') x.gotOut = Date.now();
        } catch (e) { if (kind === 'early') delete x.gotEarly; if (!e.busy) x.tries = (x.tries || 0) + 1; console.error('Drop email:', e.message); if (e.busy) break; }
        saveSubs(); await pause(PACE);
      }
      saveSubs();
    }
    for (const n of news) {
      n.tries ??= {};
      while (!n.stopped && n.left.length && room(KEEP) > 0) {
        const to = n.left[0], x = newsList().get(to); // checked again right before sending, in case they left
        if (x) try { await post(to, newsMail(n, x.token), `news/${n.id}/${x.token}`); n.sent++; }
        catch (e) { console.error('News:', e.message); if (e.busy) { saveNews(); return; } n.tries[to] = (n.tries[to] || 0) + 1; if (n.tries[to] < 3) { n.left.push(n.left.shift()); saveNews(); await pause(PACE); if (n.left.every(m => n.tries[m])) return; continue; } n.failed++; }
        n.left.shift(); saveNews(); await pause(PACE);
      }
    }
  } catch (e) { console.error('Sending:', e.message); }
  finally { posting = false; }
}
setInterval(postRound, 60e3); setTimeout(postRound, 9000);
const newsFrom = b => ({ subject: String(b?.subject || '').replace(/\s+/g, ' ').trim().slice(0, 150), body: String(b?.body || '').trim().slice(0, 20000), product: find(b?.product) ? b.product : '' });
const newsOk = (n, res) => !RESEND_API_KEY ? res.status(503).json({ error: 'Email is not set up yet.' }) && 0 : !settings.address ? res.status(400).json({ error: 'Add your mailing address first. The law says it has to be in every news email.' }) && 0 : !n.subject ? res.status(400).json({ error: 'Add a subject.' }) && 0 : !n.body ? res.status(400).json({ error: 'Write something first.' }) && 0 : 1;
app.get('/admin/api/news', (req, res) => res.json({ address: settings.address, people: newsList().size, ready: !!RESEND_API_KEY, me: CONTACT_EMAIL || '', perDay: Math.max(0, EMAILS_A_DAY - KEEP), room: Math.max(0, room(KEEP)), waiting: subs.filter(x => { const p = x.product && find(x.product); return p && !released(p); }).length,
  news: news.map(({ id, subject, at, total, sent, failed, left, stopped }) => ({ id, subject, at, total, sent, failed, left: left.length, stopped: !!stopped })).sort((a, b) => b.at - a.at).slice(0, 50) }));
app.post('/admin/api/news/preview', express.json({ limit: '60kb' }), (req, res) => { const n = newsFrom(req.body); res.json({ html: newsMail({ ...n, body: n.body || 'Your message shows here.' }, 'preview').html }); });
app.post('/admin/api/news/test', express.json({ limit: '60kb' }), async (req, res) => {
  const n = newsFrom(req.body);
  if (!newsOk(n, res)) return;
  if (!CONTACT_EMAIL) return res.status(400).json({ error: 'CONTACT_EMAIL is not set in Railway.' });
  try { await post(CONTACT_EMAIL, newsMail({ ...n, subject: '[Test] ' + n.subject }, 'preview')); res.json({ ok: true, to: CONTACT_EMAIL }); }
  catch (e) { console.error('News test:', e.message); res.status(500).json({ error: 'The test could not be sent. Try again in a minute.' }); }
});
app.post('/admin/api/news', express.json({ limit: '60kb' }), (req, res) => {
  const n = newsFrom(req.body);
  if (!newsOk(n, res)) return;
  const left = [...newsList().keys()];
  if (!left.length) return res.status(400).json({ error: 'Nobody is on the news list yet.' });
  if (news.some(x => !x.stopped && x.left.length && x.subject === n.subject && x.body === n.body)) return res.status(400).json({ error: 'That one is already going out.' });
  news.push({ id: crypto.randomUUID(), ...n, at: Date.now(), total: left.length, sent: 0, failed: 0, left });
  saveNews(); res.json({ ok: true, total: left.length }); postRound();
});
app.post('/admin/api/news/:id/stop', (req, res) => { const n = news.find(n => n.id === req.params.id); if (n) { n.stopped = true; saveNews(); } res.json({ ok: true }); });

if (stripe && RESEND_API_KEY) { setTimeout(checkOrders, 5000); setInterval(checkOrders, 60e3); }

// ---- reviews, only from people who bought it. reviews.json holds { id, order, product, stars, name, text, at, state: new, on or off }
const REVIEWS = data('reviews.json');
let reviews = fs.existsSync(REVIEWS) ? JSON.parse(fs.readFileSync(REVIEWS)) : [];
const saveReviews = () => { fs.writeFileSync(REVIEWS + '.tmp', JSON.stringify(reviews)); fs.renameSync(REVIEWS + '.tmp', REVIEWS); };
const canReview = o => !!o && !o.free && (o.state === 'ok' || o.state === 'expired');
const reviewable = o => o.items.filter(p => !p.deleted);
// one email per order, a week or two after buying. At most 15 a day, so downloads and messages always get through
const ASKS_A_DAY = 15;
let askDay = '', asksSent = 0, asking = false;
async function askForReviews() {
  const days = Number(settings.review_days), now = Date.now() / 1000, day = new Date().toDateString();
  if (!days || asking) return;
  if (day !== askDay) { askDay = day; asksSent = 0; }
  asking = true;
  try {
    for await (const s of stripe.checkout.sessions.list({ limit: 100, status: 'complete', created: { gte: Math.floor(now - (days + 14) * 86400), lte: Math.floor(now - days * 86400) } })) {
      if (asksSent >= ASKS_A_DAY) break;
      const done = orders[s.id] || {};
      if (!s.metadata?.products || done.asked || done.askTries >= 3 || reviews.some(x => x.order === s.id)) continue;
      const o = await order(s.id), to = o?.s.customer_details?.email;
      if (!canReview(o) || !to || !reviewable(o).length) continue;
      asksSent++;
      try {
        await mail({ to: [to], ...(CONTACT_EMAIL && { reply_to: CONTACT_EMAIL }), subject: `How is ${reviewable(o)[0].title} working for you?`,
          text: `Hi,\n\nThanks again for getting ${reviewable(o).map(p => p.title).join(', ')}. If you've had a chance to use it, I'd like to hear what you honestly think. It takes about a minute:\n\n${BASE_URL}/review?session_id=${s.id}\n\nReviews show on the product page with whatever name you type in. If something isn't working, reply to this email and I'll help.\n\nThis is the only email I'll send about it.\n\n${settings.brand}` }, 'review/' + s.id);
        note(s.id, { asked: Date.now() });
      } catch (e) { note(s.id, { askTries: (done.askTries || 0) + 1 }); console.error('Review email:', e.message); }
    }
  } catch (e) { console.error('Asking for reviews:', e.message); }
  finally { asking = false; }
}
if (stripe && RESEND_API_KEY) { setTimeout(askForReviews, 20e3); setInterval(askForReviews, 36e5); }

app.post('/api/review', express.json({ limit: '10kb' }), async (req, res) => {
  const { session_id, product, stars, name, text } = req.body || {}, who = String(name || '').replace(/\s+/g, ' ').trim(), words = String(text || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  const o = await order(String(session_id || '')), p = canReview(o) && reviewable(o).find(x => x.id === product);
  if (!p) return res.status(403).json({ error: "This order can't be reviewed." });
  if (![1, 2, 3, 4, 5].includes(stars)) return res.status(400).json({ error: 'Pick 1 to 5 stars.' });
  if (!who || who.length > 40) return res.status(400).json({ error: 'Add a name, up to 40 characters.' });
  if (words.length > 1000) return res.status(400).json({ error: 'Keep it under 1000 characters.' });
  // sending again replaces their earlier one, and it has to be approved again
  const old = reviews.find(x => x.order === o.s.id && x.product === p.id);
  reviews = reviews.filter(x => x !== old);
  reviews.push({ id: old?.id || crypto.randomUUID(), order: o.s.id, product: p.id, stars, name: who, text: words, at: Date.now(), state: 'new', told: old?.told });
  saveReviews(); res.json({ ok: true });
  const mine = reviews.at(-1); phone.review(mine, p);
  if (RESEND_API_KEY && CONTACT_EMAIL && !mine.told) {
    mine.told = true; saveReviews();
    mail({ to: [CONTACT_EMAIL], subject: `New review: ${stars} of 5 for ${p.title}`, text: `${words || '(no text, just stars)'}\n\n${who}\n\nIt won't show on your store until you approve it:\n${BASE_URL}/admin#sales/reviews` }).catch(e => console.error('Review notice:', e.message));
  }
});
app.get('/admin/api/reviews', (req, res) => res.json({ days: settings.review_days, canEmail: !!(RESEND_API_KEY && stripe), reviews: reviews.map(({ id, product, stars, name, text, at, state }) => ({ id, stars, name, text, at, state, title: products.find(p => p.id === product)?.title || 'Deleted product' })).sort((a, b) => (b.state === 'new') - (a.state === 'new') || b.at - a.at) }));
app.put('/admin/api/reviews/:id', express.json(), (req, res) => {
  const x = reviews.find(x => x.id === req.params.id);
  if (!x || !['on', 'off'].includes(req.body?.state)) return res.status(404).json({ error: 'That review was not found.' });
  x.state = req.body.state; saveReviews(); res.json({ ok: true });
});
app.delete('/admin/api/reviews/:id', (req, res) => { reviews = reviews.filter(x => x.id !== req.params.id); saveReviews(); res.json({ ok: true }); });

// ---- the contact popup for the small pages (downloads, reviews, policy). Any link with data-contact opens it
const hasContact = !!(RESEND_API_KEY && CONTACT_EMAIL);
const contactPop = (about = '') => !hasContact ? '' : `<style>
#contact{box-sizing:border-box;width:min(520px,calc(100% - 24px));max-height:calc(100dvh - 24px);margin:auto;padding:30px;overflow:auto;overscroll-behavior:contain;color:#f4f4f5;font:15px/1.6 Geist,system-ui,sans-serif;text-align:left;background:#0b0b0df2;border:1px solid #ffffff24;border-radius:24px;box-shadow:0 50px 140px #000;opacity:0;translate:0 18px;transition:opacity .35s ease,translate .55s cubic-bezier(.16,.84,.3,1),overlay .35s allow-discrete,display .35s allow-discrete}
#contact *{box-sizing:border-box}#contact[open]{opacity:1;translate:0 0}#contact::backdrop{background:#000a;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);opacity:0;transition:opacity .35s,overlay .35s allow-discrete,display .35s allow-discrete}#contact[open]::backdrop{opacity:1}
@starting-style{#contact[open]{opacity:0;translate:0 18px}#contact[open]::backdrop{opacity:0}}
#contact svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}#contact button{font:inherit;cursor:pointer;display:grid;place-items:center;transition:background .4s,color .4s}#contact :focus-visible{outline:2px solid #fff;outline-offset:3px}
#contact .shut{position:absolute;top:20px;right:20px;width:48px;height:48px;padding:0;border-radius:50%;border:1px solid #ffffff24;background:#0006;color:inherit}#contact .shut:hover{background:#fff;color:#000}
#contact h2{color:#f4f4f5;font-size:38px;font-weight:600;letter-spacing:-.05em;line-height:1.1;margin:4px 60px 10px 0}#contact p{color:#c9c9cf;margin:0 0 24px}
#contact label{display:block;font-size:14px;color:#c9c9cf;margin-bottom:18px}#contact .two{display:grid;grid-template-columns:1fr 1fr;gap:16px}
#contact input,#contact textarea{display:block;width:100%;margin-top:7px;font:inherit;font-size:16px;color:#fff;background:#ffffff0d;border:1px solid #ffffff24;border-radius:12px;padding:13px 14px;resize:vertical;transition:border-color .4s,background .4s}#contact :is(input,textarea):focus{outline:0;border-color:#fff;background:#ffffff14}#contact [aria-invalid=true]{border-color:#ff8a80}
#contact .trap{position:absolute;left:-9999px}#contact .foot{display:flex;align-items:center;gap:16px;justify-content:space-between}#contact .note{margin:0;font-size:14px;color:#ff8a80}#contact .go{flex:none;width:58px;height:58px;padding:0;border:0;border-radius:99px;background:#fff;color:#000}#contact .go:hover{background:#d9d9dd}#contact .go:disabled{opacity:.6;cursor:wait}
#contact .done{display:none;justify-items:center;text-align:center;gap:14px;padding:40px 10px}#contact.sent .done{display:grid}#contact.sent form{display:none}#contact .done i{display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#fff;color:#000}#contact .done p{margin:0;overflow-wrap:anywhere}#contact small{color:#94949c;font-size:14px}
@media(max-width:560px){#contact{padding:22px}#contact .shut{top:14px;right:14px}#contact .two{grid-template-columns:1fr;gap:0}}@media(prefers-reduced-motion:reduce){#contact{translate:none!important}}</style>
<dialog id="contact" aria-labelledby="contact_title"><button type="button" class="shut" aria-label="Close" title="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button><h2 id="contact_title">${esc(settings.contact_title || 'Message me')}</h2>${settings.contact_text ? `<p>${esc(settings.contact_text)}</p>` : ''}
<form novalidate data-order="${esc(about)}"><div class="two"><label>Name<input name="name" autocomplete="name" maxlength="80" required></label><label>Email<input name="email" type="email" autocomplete="email" maxlength="200" required></label></div><label>Message<textarea name="message" rows="6" maxlength="5000" required></textarea></label><label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label><div class="foot"><p class="note" role="status"></p><button class="go" aria-label="Send message" title="Send message"><svg viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg></button></div></form>
<div class="done" role="status"><i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></i><p></p><small>Don't see my reply? Check your spam folder too.</small></div></dialog>
<script>(()=>{const d=document.getElementById('contact'),f=d.querySelector('form'),x=f.elements,n=d.querySelector('.note'),b=d.querySelector('.go'),shut=d.querySelector('.shut');let on;
const out=e=>{const r=d.getBoundingClientRect();return e.target===d&&!(e.clientX>=r.left&&e.clientX<=r.right&&e.clientY>=r.top&&e.clientY<=r.bottom)};
document.querySelectorAll('[data-contact]').forEach(a=>a.onclick=e=>{e.preventDefault();d.classList.remove('sent');n.textContent='';d.showModal();x.name.focus()});
shut.onclick=()=>d.close();d.onpointerdown=e=>{on=out(e)};d.onclick=e=>{if(on&&out(e))d.close()};
f.onsubmit=async e=>{e.preventDefault();n.textContent='';
for(const [k,t] of [['name','Add your name.'],['email','Add an email I can reply to.'],['message','Write a message first.']]){const i=x[k],bad=!i.value.trim()||!i.checkValidity();i.setAttribute('aria-invalid',bad);if(bad){n.textContent=t;i.focus();return}}
b.disabled=true;try{const r=await fetch('/api/contact',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...Object.fromEntries(new FormData(f)),order:f.dataset.order})}),j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw Error(j.error||'Your message could not be sent. Try again in a minute.');
d.querySelector('.done p').textContent="Sent. I'll reply to "+x.email.value.trim();d.classList.add('sent');f.reset();shut.focus()}catch(z){n.textContent=z instanceof TypeError?'You seem to be offline. Try again.':z.message}b.disabled=false}})()</script>`;

const esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
app.get('/success', async (req, res) => {
  quiet(res);
  const id = String(req.query.session_id || ''), o = await order(id), items = o?.items;
  if (o?.state === 'ok' && !o.free) { autoEmail(o); if (o.s.created * 1000 > Date.now() - 2 * 864e5) phone.sold(o); }
  const icon = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const why = !o ? "This download link doesn't work. Check that you copied all of it." : { off: 'This download link has been turned off.', refunded: 'This order was refunded, so its downloads are closed.', expired: 'This download link has expired.' }[o.state];
  const links = why ? '' : items.map(p => `<h2>${esc(p.title)}</h2>` + p.files.map((f, i) => `<a href="/download/${encodeURIComponent(id)}/${p.id}/${i}"><span>${esc(f.name)}</span>${icon('M12 4v11M7 11l5 5 5-5M5 20h14')}</a>`).join('')).join('');
  res.status(why ? 403 : 200).send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your downloads</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>body{margin:0;background:#000;color:#f4f4f5;font:15px/1.5 Geist,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}
main{width:min(440px,100% - 32px);text-align:center;padding:40px 0}i{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#fff;color:#000}
h2{font-size:15px;font-weight:500;margin:32px 0 12px}a{display:flex;justify-content:space-between;gap:12px;align-items:center;text-align:left;overflow-wrap:anywhere;color:inherit;text-decoration:none;border:1px solid #ffffff24;border-radius:14px;padding:16px 18px;margin-top:10px}
a:hover{background:#fff;color:#000}.help{display:inline-block;border:0;padding:10px 14px;margin-top:4px;text-decoration:underline;text-underline-offset:4px}.help:hover{background:none;color:#fff}.yes{display:block;margin:18px auto 0;font:inherit;font-weight:500;color:inherit;background:none;border:1px solid #ffffff30;border-radius:99px;padding:12px 22px;cursor:pointer;transition:background .4s,color .4s}.yes:not(:disabled):hover{background:#fff;color:#000}.yes:disabled{cursor:default;color:#94949c}svg{flex:none}p{color:#94949c;margin-top:32px}main>*{animation:in 1.3s cubic-bezier(.16,.84,.3,1) backwards}main>:nth-child(2){animation-delay:.25s}main>:nth-child(n+3){animation-delay:.45s}@keyframes in{from{opacity:0;translate:0 24px}}@media(prefers-reduced-motion:reduce){@keyframes in{from{opacity:0}}}</style>
<main><i>${icon(why ? 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3' : 'M5 12l5 5 9-10')}</i>${why ? `<h2>${why}</h2><a href="/${hasContact ? '?contact=1" data-contact><span>Message me for help' : '"><span>Back to the store'}</span>${icon('M9 5l7 7-7 7')}</a>` : `${links}<p>${o.free ? 'You can come back to this page from the email.' : RESEND_API_KEY ? 'This page is on its way to your email too. Check spam if you don\'t see it.' : 'Bookmark this page to download again.'}${Number(settings.link_days) ? ` The link works for ${settings.link_days} day${+settings.link_days === 1 ? '' : 's'}.` : ''}</p>${hasPanel ? '<a class="help" href="/panel">Use it right inside After Effects</a><br>' : ''}${hasContact ? '<a class="help" href="/?contact=1" data-contact>Need help? Message me</a>' : ''}${RESEND_API_KEY && o.s.customer_details?.email && !newsList().has(o.s.customer_details.email.trim().toLowerCase()) ? `<button id="yes" class="yes">Email me about new drops</button>` : ''}`}</main>${contactPop(/^(cs|free)_\w{1,200}$/.test(id) ? id : '')}${why ? '' : "<script>localStorage.removeItem('cart');const y=document.getElementById('yes');if(y)y.onclick=async()=>{y.disabled=true;try{const r=await fetch('/api/news',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_id:new URLSearchParams(location.search).get('session_id')})});if(!r.ok)throw 0;y.textContent=\"Done. You'll hear from me when something drops.\"}catch{y.disabled=false;y.textContent='That did not work. Try again'}}</script>"}`);
});
const STAR = '<svg viewBox="0 0 24 24"><path d="M12 2.6l2.9 6 6.5.9-4.7 4.6 1.1 6.5L12 17.5l-5.8 3.1 1.1-6.5L2.6 9.5l6.5-.9z"/></svg>';
app.get('/review', async (req, res) => {
  quiet(res);
  const id = String(req.query.session_id || ''), o = await order(id), ok = canReview(o) && reviewable(o).length;
  const forms = ok ? reviewable(o).map(p => {
    const mine = reviews.find(x => x.order === o.s.id && x.product === p.id);
    return `<form novalidate data-id="${p.id}"><h2>${esc(p.title)}</h2>${mine ? '<p class="was">You already sent one. Sending again replaces it.</p>' : ''}
<div class="stars" role="radiogroup" aria-label="Stars">${[1, 2, 3, 4, 5].map(n => `<label title="${n} of 5"><input type="radio" name="stars" value="${n}" aria-label="${n} of 5"${mine?.stars === n ? ' checked' : ''}>${STAR}</label>`).join('')}</div>
<label>Name to show<input name="name" maxlength="40" autocomplete="given-name" value="${esc(mine?.name || '')}"></label><label>What do you think? <small>optional</small><textarea name="text" rows="5" maxlength="1000">${esc(mine?.text || '')}</textarea></label>
<div class="foot"><p class="note" role="status"></p><button aria-label="Send review" title="Send review"><svg viewBox="0 0 24 24"><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z"/></svg></button></div>
<div class="done" role="status"><i><svg viewBox="0 0 24 24"><path d="M5 12l5 5 9-10"/></svg></i><p>Thank you. I read every one before it goes up.</p></div></form>`;
  }).join('') : `<p>This review link doesn't work.</p>${hasContact ? '<a class="help" href="/?contact=1" data-contact>Message me</a>' : ''}`;
  res.status(ok ? 200 : 403).send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>Leave a review</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#000;color:#f4f4f5;font:16px/1.6 Geist,system-ui,sans-serif}body::before{content:"";position:fixed;inset:-20%;z-index:-1;opacity:.3;filter:blur(100px) saturate(1.5);background:radial-gradient(circle at 18% 25%,${settings.color1},#0000 58%),radial-gradient(circle at 85% 35%,${settings.color2},#0000 58%),radial-gradient(circle at 50% 95%,${settings.color3},#0000 62%)}
header{padding:22px max(4vw,20px)}header a{color:inherit;font-weight:600;font-size:18px;letter-spacing:-.03em;text-decoration:none}main{max-width:520px;margin:auto;padding:5vh 16px 100px;animation:in 1.2s cubic-bezier(.16,.84,.3,1)}
h1{font-size:clamp(38px,8vw,60px);line-height:1;letter-spacing:-.055em;margin:0 0 34px}form{position:relative;padding:26px;border:1px solid #ffffff24;border-radius:24px;background:#0b0b0dc0;margin-top:16px}form h2{margin:0;font-size:22px;letter-spacing:-.03em;line-height:1.2;overflow-wrap:anywhere}.was{margin:6px 0 0;color:#94949c;font-size:14px}
svg{display:block;width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.stars{display:flex;margin:18px 0 22px -7px}.stars label{position:relative;padding:7px;cursor:pointer;color:#6d6d76;transition:color .3s,scale .3s}.stars svg{width:34px;height:34px;transition:fill .3s}.stars input{position:absolute;inset:0;opacity:0;margin:0;cursor:pointer}.stars label:has(:checked),.stars label:has(~label :checked){color:#fff}.stars label:has(:checked) svg,.stars label:has(~label :checked) svg{fill:currentColor}.stars label:has(:focus-visible){outline:2px solid #fff;border-radius:12px}@media(hover:hover){.stars label:hover,.stars label:has(~label:hover){color:#fff;scale:1.06}}
form>label{display:block;font-size:14px;color:#c9c9cf;margin-bottom:18px}small{color:#94949c;font-size:14px}form :is(input:not([type=radio]),textarea){display:block;width:100%;margin-top:7px;font:inherit;font-size:16px;color:#fff;background:#ffffff0d;border:1px solid #ffffff24;border-radius:12px;padding:13px 14px;resize:vertical;transition:border-color .4s,background .4s}form :is(input,textarea):focus{outline:0;border-color:#fff;background:#ffffff14}
.foot{display:flex;align-items:center;justify-content:space-between;gap:16px}.note{margin:0;font-size:14px;color:#ff8a80}form button{display:grid;place-items:center;flex:none;width:58px;height:58px;border:0;border-radius:50%;background:#fff;color:#000;cursor:pointer}form button:disabled{opacity:.6;cursor:wait}
.done{display:none;justify-items:center;text-align:center;gap:14px;padding:26px 0 10px;animation:in 1s}.done i{display:grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#fff;color:#000}.done p{margin:0;color:#c9c9cf}.sent>:not(h2,.done){display:none}.sent .done{display:grid}.sent h2{text-align:center}
.help{color:#fff;text-underline-offset:4px}@keyframes in{from{opacity:0;translate:0 20px}}@media(prefers-reduced-motion:reduce){main,.done{animation:none}}</style></head>
<body><header><a href="/">${esc(settings.brand)}</a></header><main><h1>${ok ? 'How was it?' : 'Hmm.'}</h1>${forms}</main>${contactPop(/^(cs|free)_\w{1,200}$/.test(id) ? id : '')}
<script>const session_id=new URLSearchParams(location.search).get('session_id');document.querySelectorAll('form[data-id]').forEach(f=>f.onsubmit=async e=>{e.preventDefault();const x=f.elements,n=f.querySelector('.note'),b=f.querySelector('button');n.textContent='';
if(!x.stars.value){n.textContent='Pick 1 to 5 stars.';return}if(!x.name.value.trim()){n.textContent='Add a name to show.';x.name.focus();return}b.disabled=true;
try{const r=await fetch('/api/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({session_id,product:f.dataset.id,stars:+x.stars.value,name:x.name.value,text:x.text.value})}),j=await r.json().catch(()=>({}));if(!r.ok||!j.ok)throw Error(j.error||'That did not send. Try again in a minute.');f.classList.add('sent')}
catch(z){n.textContent=z instanceof TypeError?'You seem to be offline. Try again.':z.message}b.disabled=false})</script></body></html>`);
});
const recent = new Map(); // a retry from the same place within 10 minutes is the same download
app.get('/download/:session/:product/:i', async (req, res) => {
  quiet(res);
  const { session, product, i } = req.params, page = '/success?session_id=' + encodeURIComponent(session), o = await order(session);
  const p = o?.items.find(x => x.id === product), f = p?.files[i];
  if (!f || o.state !== 'ok') return res.redirect(page);
  const file = data('files/' + f.stored);
  if (req.method === 'HEAD' || isAdmin(req)) return res.download(file, f.name);
  const key = product + '/' + i, who = [session, key, req.get('cf-connecting-ip') || req.ip].join(), used = orders[session]?.files?.[key] || 0;
  if (!(Date.now() - recent.get(who) < 6e5)) {
    if (used >= maxDownloads()) return res.status(403).type('html').send(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Download limit</title><link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet"><body style="margin:0;background:#000;color:#f4f4f5;font:17px/1.6 Geist,system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center;padding:24px"><p>This file has been downloaded ${maxDownloads()} times, which is the limit for one order.<br>${hasContact ? '<a style="color:#fff" href="/?contact=1" data-contact>Message me</a> if you need it again.' : ''}</p>${contactPop(session)}`);
    if (recent.size > 5000) recent.clear();
    recent.set(who, Date.now());
    note(session, { files: { ...orders[session]?.files, [key]: used + 1 } });
  }
  res.download(file, f.name);
});

// ---- sales, read straight from Stripe. Only orders made by this store count, even if the Stripe account has others
let salesCache = {};
async function sales(days, anew) {
  const key = String(days), hit = salesCache[key];
  if (hit && !anew && Date.now() - hit.at < 60e3) return hit.data;
  const out = []; let seen = 0;
  for await (const s of stripe.checkout.sessions.list({ limit: 100, status: 'complete', expand: ['data.payment_intent.latest_charge'], ...(days && { created: { gte: Math.floor(Date.now() / 1000) - days * 86400 } }) })) {
    if (++seen > 5000) break;
    const ids = idsIn(s.metadata);
    if (!ids.length || s.payment_status === 'unpaid') continue;
    const pi = s.payment_intent, items = ids.map(id => products.find(p => p.id === id));
    out.push({
      id: s.id, at: s.created * 1000, email: s.customer_details?.email || '', name: s.customer_details?.name || '', land: s.customer_details?.address?.country || '', currency: s.currency || 'usd',
      total: s.amount_total || 0, refunded: pi?.latest_charge?.amount_refunded || 0, test: !s.livemode,
      items: items.map((p, i) => ({ id: ids[i], title: p?.title || 'Deleted product' })),
      created: s.created, amount_total: s.amount_total || 0, payment_intent: pi?.latest_charge ? { latest_charge: { amount_refunded: pi.latest_charge.amount_refunded } } : null,
      link: `${BASE_URL}/success?session_id=${s.id}`, stripe: pi?.id ? `https://dashboard.stripe.com/${s.livemode ? '' : 'test/'}payments/${pi.id}` : ''
    });
  }
  salesCache[key] = { at: Date.now(), data: out };
  return out;
}
app.get('/admin/api/sales', async (req, res) => {
  if (!stripe) return res.status(503).json({ error: 'STRIPE_SECRET_KEY is not set in Railway.' });
  try { const list = (await sales(Math.max(0, parseInt(req.query.days) || 0))).map(({ created, amount_total, payment_intent, ...x }) => ({
    ...x, state: linkState({ id: x.id, created, amount_total, payment_intent }), emailed: orders[x.id]?.emailed || 0, downloads: Object.values(orders[x.id]?.files || {}).reduce((a, b) => a + b, 0), full: Object.values(orders[x.id]?.files || {}).some(n => n >= maxDownloads()) }));
    res.json({ sales: list, canEmail: !!RESEND_API_KEY, days: settings.link_days, max: maxDownloads() }); }
  catch (e) { console.error('Sales:', e.message); res.status(500).json({ error: 'Stripe did not answer. Try again in a minute.' }); }
});
// turn one order's link off or back on
app.put('/admin/api/sales/:id', express.json(), async (req, res) => {
  if (!await order(req.params.id)) return res.status(404).json({ error: 'That order was not found.' });
  note(req.params.id, { off: !!req.body?.off }); res.json({ ok: true });
});
// emails a buyer their download page, always to the address they paid with. It also gives them a fresh start: full time and full downloads
app.post('/admin/api/sales/:id/email', async (req, res) => {
  if (!RESEND_API_KEY || !stripe) return res.status(503).json({ error: 'Email is not set up yet.' });
  const o = await order(req.params.id);
  if (!o) return res.status(404).json({ error: 'That order has no downloads.' });
  if (o.state === 'off') return res.status(400).json({ error: 'Turn the link back on first.' });
  if (o.state === 'refunded') return res.status(400).json({ error: 'That order was refunded.' });
  if (!o.s.customer_details?.email) return res.status(400).json({ error: 'That order has no email address.' });
  try { await emailLink(o); note(o.s.id, { from: Date.now(), files: {}, emailed: Date.now() }); res.json({ ok: true, to: o.s.customer_details.email }); }
  catch (e) { console.error('Download email:', e.message); res.status(500).json({ error: 'The email could not be sent. Try again in a minute.' }); }
});

app.post('/api/hit', express.json({ limit: '2kb' }), (req, res) => {
  res.sendStatus(204);
  if (isAdmin(req)) return;
  const p = typeof req.body?.p === 'string' && find(req.body.p);
  count(req, 'v', p ? p.id : '', req.body?.from, req.body?.at);
});
app.get('/admin/api/stats', (req, res) => {
  const days = Math.max(0, parseInt(req.query.days) || 0), first = days ? dayOf(Date.now() - (days - 1) * 864e5) : '', sum = { v: 0, n: 0, c: 0, p: {}, r: {} };
  for (const [k, d] of Object.entries(stats.days)) if (k >= first) { for (const x of 'vnc') sum[x] += d[x]; for (const x of 'pr') for (const [a, n] of Object.entries(d[x])) sum[x][a] = (sum[x][a] || 0) + n; }
  const top = o => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 10);
  res.json({ visitors: sum.v, pages: sum.n, checkouts: sum.c, products: top(sum.p).map(([id, n]) => [products.find(p => p.id === id)?.title || 'Deleted product', n]), from: top(sum.r) });
});

// ---- license and refund policy
app.get('/policy', (req, res) => {
  if (!settings.policy) return res.redirect('/');
  res.send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>License and refunds, ${esc(settings.brand)}</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>body{margin:0;background:#000;color:#c9c9cf;font:17px/1.7 Geist,system-ui,sans-serif}body::before{content:"";position:fixed;inset:-20%;z-index:-1;opacity:.3;filter:blur(100px) saturate(1.5);background:radial-gradient(circle at 18% 25%,${settings.color1},#0000 58%),radial-gradient(circle at 85% 35%,${settings.color2},#0000 58%),radial-gradient(circle at 50% 95%,${settings.color3},#0000 62%)}
header{padding:22px max(4vw,20px)}header a{color:#f4f4f5;font-weight:600;font-size:18px;letter-spacing:-.03em;text-decoration:none}main{max-width:660px;margin:auto;padding:6vh 20px 120px;animation:in 1.2s cubic-bezier(.16,.84,.3,1)}
h1{color:#f4f4f5;font-size:clamp(40px,8vw,68px);line-height:1;letter-spacing:-.055em;margin:0 0 48px}h2,h3{color:#f4f4f5;font-size:28px;letter-spacing:-.04em;line-height:1.2;margin:56px 0 14px}h3{font-size:21px;margin-top:36px}p{margin:0 0 16px}p:empty{display:none}ul,ol{margin:0 0 20px;padding-left:1.3em}li{margin:6px 0}li::marker,strong,main a{color:#f4f4f5}
.back{display:inline-block;margin-top:40px;padding:13px 24px;border:1px solid #ffffff30;border-radius:99px;text-decoration:none}@keyframes in{from{opacity:0;translate:0 20px}}@media(prefers-reduced-motion:reduce){main{animation:none}}</style></head>
<body><header><a href="/">${esc(settings.brand)}</a></header><main><h1>License and refunds</h1>${describe(settings.policy)}<a class="back" href="/${hasContact ? '?contact=1" data-contact>Message me' : '">Back to the store'}</a></main>${contactPop()}</body></html>`);
});

// ---- link previews: what shows when a page is shared in a message or post
const previews = new Map(), seen1 = () => places.flatMap(p => p.clips).find(c => c.poster)?.poster;
app.get('/preview/:id.jpg', async (req, res) => {
  const p = req.params.id === 'home' ? products.find(p => !p.deleted && p.vis === 'Visible' && p.covers[0]) : find(req.params.id);
  if (p?.vis === 'Invisible') return res.sendStatus(404);
  const cover = req.params.id === 'films' ? playable()[0]?.poster : req.params.id === 'places' ? seen1() : p?.covers[0], src = cover ? data(cover.slice(1)) : dir('about.jpg');
  try {
    if (!sharp) return res.sendFile(src);
    if (!previews.has(src)) {
      if (previews.size > 60) previews.clear();
      // the whole cover, uncropped, over a blurred copy of itself
      const W = 1200, H = 630, back = await sharp(src).resize(W, H, { fit: 'cover' }).blur(38).modulate({ brightness: .55 }).flatten({ background: '#000' }).toBuffer();
      const front = await sharp(src).resize(W - 100, H - 60, { fit: 'inside' }).toBuffer();
      previews.set(src, await sharp(back).composite([{ input: front, gravity: 'centre' }]).jpeg({ quality: 84 }).toBuffer());
    }
    res.set('Cache-Control', 'public, max-age=86400').type('jpg').send(previews.get(src));
  } catch (e) { console.error('Preview:', e.message); res.sendFile(dir('about.jpg')); }
});
const plain = html => sanitize(html.replace(/<\/(p|li|h\d|blockquote)>/g, ' '), { allowedTags: [], allowedAttributes: {} }).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const shorten = t => t.length > 180 ? t.slice(0, 177).replace(/\s+\S*$/, '') + '...' : t;
const PAGE = fs.readFileSync(dir('index.html'), 'utf8');
function page(req, res) {
  const p = typeof req.query.p === 'string' && find(req.query.p), shown = p && p.vis !== 'Invisible' ? priced(p) : null;
  const reel = req.path === '/films', world = req.path === '/places', title = shown ? shown.title : reel ? 'Films by ' + settings.brand : world ? 'Places, ' + settings.brand : settings.brand, url = BASE_URL + (shown ? '/?p=' + shown.id : reel ? '/films' : world ? '/places' : '/');
  const about = shorten(shown && !released(shown) ? `Drops ${when(shown.drop)}. ${plain(describe(shown.desc))}`.trim() : shown ? `${shown.free ? 'Free' : '$' + shown.price}${shown.was ? ` (was $${shown.was})` : ''}. ${plain(describe(shown.desc))}`.trim() : reel ? 'My films, and the presets behind them.' : world ? `Spin the globe and see what I filmed in ${places.slice(0, 3).map(p => p.name).join(', ')}${places.length > 3 ? ' and more' : ''}.` : settings.headline || settings.sub || 'After Effects and DaVinci Resolve presets.');
  const cover = reel ? playable()[0].poster : world ? seen1() || '0' : shown?.covers[0] || products.find(p => !p.deleted && p.vis === 'Visible' && p.covers[0])?.covers[0] || '0', image = `${BASE_URL}/preview/${reel ? 'films' : world ? 'places' : shown ? shown.id : 'home'}.jpg?v=${path.basename(cover).slice(0, 8)}`;
  const tag = (k, v, a = 'property') => `<meta ${a}="${k}" content="${esc(String(v))}">`;
  res.set('Cache-Control', 'no-cache').type('html').send(PAGE.replace('<title>Michaelfilms</title>', () => [`<title>${esc(shown ? shown.title + ', ' + settings.brand : title)}</title>`,
    tag('description', about, 'name'), `<link rel="canonical" href="${esc(url)}">`, shown?.vis === 'Unlisted' ? tag('robots', 'noindex', 'name') : '', tag('theme-color', '#000000', 'name'),
    tag('og:site_name', settings.brand), tag('og:type', shown ? 'product' : 'website'), tag('og:title', title), tag('og:description', about), tag('og:url', url), tag('og:image', image), tag('og:image:width', 1200), tag('og:image:height', 630), tag('og:image:alt', title),
    shown ? tag('product:price:amount', shown.price) + tag('product:price:currency', 'USD') : '', tag('twitter:card', 'summary_large_image', 'name')].join('')));
}

// every upload gets a new random name, so a saved copy can never be out of date
app.use('/uploads', express.static(data('uploads'), { maxAge: '1y', immutable: true, index: false,
  // whole films are kept by browsers but not by Cloudflare, whose free plan isn't meant for storing video
  setHeaders: (res, file) => { if (/\.(mp4|webm)$/.test(file) && [...films.map(f => f.clip), ...places.flatMap(p => p.clips.map(c => c.src))].some(c => c && c.endsWith(path.basename(file)))) res.set('Cloudflare-CDN-Cache-Control', 'no-store'); } }));
for (const f of ['favicon.ico', 'icon.png']) app.get('/' + f, (req, res) => res.sendFile(dir(f), { maxAge: '1d' }));
app.get('/about.jpg', (req, res) => res.sendFile(dir('about.jpg'), { maxAge: '1d' }));
app.get(['/', '/index.html'], page);
// its address changes whenever the file does, because Cloudflare has browsers keep the old one for hours
const GLOBE = crypto.createHash('sha1').update(fs.readFileSync(dir('places.js'))).digest('hex').slice(0, 10);
app.get('/places.js', (req, res) => res.sendFile(dir('places.js'), { cacheControl: false, headers: { 'Cache-Control': 'no-cache' } }));
app.get('/globe.bin', (req, res) => res.type('application/octet-stream').sendFile(dir('globe.bin'), { maxAge: '30d' }));
app.get('/places', (req, res) => places.length ? page(req, res) : res.redirect('/'));
app.get('/films', (req, res) => playable().length ? page(req, res) : res.redirect('/'));
// ---- backup: everything on the volume as one zip, and the way back.
// Files go in as they are (photos, videos and presets don't get smaller), one at a time, so the size never matters for memory
const zlib = require('zlib'), { pipeline } = require('stream/promises');
const shelf = () => ({ products, settings, films, places, orders, leads, subs, reviews, news, messages: phone.messages(), spots: phone.spots(), stats: { ...stats, seen: [] } });
const mediaNow = () => [...new Set([...inUse(), ...settings.stills])].map(x => x.slice(1)).filter(n => { try { return fs.statSync(data(n)).isFile(); } catch {} }).map(n => ({ name: n, size: fs.statSync(data(n)).size }));
function zipOf(list) {
  const t = new Date(), time = t.getHours() << 11 | t.getMinutes() << 5 | t.getSeconds() >> 1, date = t.getFullYear() - 1980 << 9 | t.getMonth() + 1 << 5 | t.getDate(), BIG = 0xffffffff;
  let at = 0, dirs = 0;
  for (const e of list) { e.n = Buffer.from(e.name); e.at = at; e.wide = at >= BIG; at += 30 + e.n.length + e.size; dirs += 46 + e.n.length + (e.wide ? 12 : 0); }
  const start = at, wide = start + dirs >= BIG || list.length > 65534, length = start + dirs + 22 + (wide ? 76 : 0);
  const head = (e, sum) => { const b = Buffer.alloc(26); b.writeUInt16LE(20, 0); b.writeUInt16LE(0x800, 2); b.writeUInt16LE(time, 6); b.writeUInt16LE(date, 8); b.writeUInt32LE(sum, 10); b.writeUInt32LE(e.size, 14); b.writeUInt32LE(e.size, 18); b.writeUInt16LE(e.n.length, 22); return b; };
  async function* body() {
    const tail = [];
    for (const e of list) {
      let sum = 0;
      if (e.buf) sum = zlib.crc32(e.buf); else for await (const c of fs.createReadStream(data(e.name), { highWaterMark: 1 << 20 })) sum = zlib.crc32(c, sum);
      const h = head(e, sum); yield Buffer.concat([Buffer.from('PK\x03\x04'), h, e.n]);
      if (e.buf) yield e.buf; else yield* fs.createReadStream(data(e.name), { highWaterMark: 1 << 18 });
      const more = Buffer.alloc(14), x = Buffer.alloc(e.wide ? 12 : 0);
      if (e.wide) { x.writeUInt16LE(1, 0); x.writeUInt16LE(8, 2); x.writeBigUInt64LE(BigInt(e.at), 4); h.writeUInt16LE(45, 0); h.writeUInt16LE(12, 24); }
      more.writeUInt32LE(e.wide ? BIG : e.at, 10); tail.push(Buffer.from('PK\x01\x02'), Buffer.from([45, 0]), h, more, e.n, x);
    }
    yield Buffer.concat(tail);
    if (wide) { const w = Buffer.alloc(76); w.write('PK\x06\x06'); w.writeBigUInt64LE(44n, 4); w.writeUInt16LE(45, 12); w.writeUInt16LE(45, 14); w.writeBigUInt64LE(BigInt(list.length), 24); w.writeBigUInt64LE(BigInt(list.length), 32); w.writeBigUInt64LE(BigInt(dirs), 40); w.writeBigUInt64LE(BigInt(start), 48); w.write('PK\x06\x07', 56); w.writeBigUInt64LE(BigInt(start + dirs), 64); w.writeUInt32LE(1, 72); yield w; }
    const z = Buffer.alloc(22); z.write('PK\x05\x06'); const n = wide ? 65535 : list.length; z.writeUInt16LE(n, 8); z.writeUInt16LE(n, 10); z.writeUInt32LE(wide ? BIG : dirs, 12); z.writeUInt32LE(wide ? BIG : start, 16); yield z;
  }
  return { length, body };
}
app.get('/admin/api/backup', (req, res) => { const m = mediaNow(); res.json({ last: stats.backup || 0, files: m.length, size: m.reduce((n, f) => n + f.size, 0) }); });
app.get('/admin/backup.zip', async (req, res, next) => {
  const made = Date.now(), live = products.filter(p => !p.deleted), text = (name, x) => { const buf = Buffer.from(typeof x === 'string' ? x : JSON.stringify(x, null, 1)); return { name, buf, size: buf.length }; };
  const guide = ['Backup of ' + BASE_URL + ', ' + new Date(made).toLocaleString('en-US', { timeZone: 'America/New_York' }), '', 'To put it back: admin, Products, Backup, Restore. Pick this zip as it is.', 'It has your buyers\' emails in it, so keep it private.', '', 'What each product file is called in here:', ...live.flatMap(p => ['', p.title, ...p.files.map(f => '  files/' + f.stored + '  =  ' + f.name)])].join('\r\n');
  const { length, body } = zipOf([text('READ ME.txt', guide), text('backup.json', { made, version: 1 }), ...Object.entries(shelf()).map(([k, v]) => text(k + '.json', v)), ...mediaNow()]);
  res.set({ 'Content-Type': 'application/zip', 'Content-Length': length, 'Content-Disposition': `attachment; filename="michaelfilms-backup-${dayOf(made)}.zip"`, 'Cache-Control': 'no-store, no-transform' });
  if (req.method === 'HEAD') return res.end();
  try { await pipeline(body(), res); stats.backup = made; saveStats(); }
  catch (e) { if (e.code !== 'ERR_STREAM_PREMATURE_CLOSE') console.error('Backup stopped:', e.message); res.destroy(); }
});
// the way back: the admin page opens the zip itself, sends only the files that are missing here in pieces small enough for Cloudflare, then the lists
const MEDIA_NAME = /^(uploads\/[\w-]{8,60}\.(jpg|png|webp|gif|mp4|webm|mp3|wav|m4a)|files\/[\w-]{8,60})$/;
app.post('/admin/api/restore/missing', express.json({ limit: '5mb' }), (req, res) => res.json([].concat(req.body?.files || []).filter(f => MEDIA_NAME.test(f?.name)).filter(f => { try { return fs.statSync(data(f.name)).size !== f.size; } catch { return true; } }).map(f => f.name)));
app.put('/admin/api/restore/file', async (req, res) => {
  const name = String(req.query.name), at = Number(req.query.at), size = Number(req.query.size), part = MEDIA_NAME.test(name) && data(name + '.part');
  if (!part || !(at >= 0) || !(size >= 0)) return res.status(400).json({ error: 'That file is not from a backup.' });
  const has = fs.existsSync(part) ? fs.statSync(part).size : 0;
  if (at > has) return res.status(409).json({ error: 'A piece went missing. Try again.' });
  if (at) fs.truncateSync(part, at);
  await pipeline(req, fs.createWriteStream(part, { flags: at ? 'a' : 'w' }));
  if (fs.statSync(part).size >= size) { if (fs.statSync(part).size !== size) { fs.unlinkSync(part); return res.status(400).json({ error: 'A file came through damaged. Try again.' }); } fs.renameSync(part, data(name)); }
  res.json({ ok: true });
});
app.post('/admin/api/restore', express.json({ limit: '80mb' }), (req, res) => {
  const b = req.body || {}, list = x => Array.isArray(x) ? x.filter(y => y && typeof y === 'object') : [], obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : {};
  const good = list(b.products).filter(p => typeof p.id === 'string' && typeof p.title === 'string' && Array.isArray(p.covers) && Array.isArray(p.files) && p.files.every(f => /^[\w-]+$/.test(f?.stored) && typeof f.name === 'string'));
  if (!Array.isArray(b.products) || good.length !== b.products.length || !b.settings) return res.status(400).json({ error: 'That is not a backup from this store.' });
  // how things are right now, kept on the volume in case this was a mistake
  fs.writeFileSync(data('before-restore.json'), JSON.stringify(shelf()));
  // products, films and the home page go back to how they were. Whatever is newer stays: products hidden, and sales, emails and reviews as they are now
  const plus = (now, then, key) => { const ids = new Set(now.map(x => x[key])); return [...now, ...list(then).filter(x => !ids.has(x[key]))]; };
  const ids = new Set(good.map(p => p.id)), gone = new Set(stats.forgot || []);
  products = [...good, ...products.filter(p => !ids.has(p.id)).map(p => p.deleted ? p : { ...p, vis: 'Invisible' })];
  films = plus(list(b.films).map(f => ({ ...f, products: [].concat(f.products || []) })), films, 'id');
  places = plus(list(b.places).filter(p => typeof p.name === 'string' && isFinite(p.lat) && isFinite(p.lng) && Array.isArray(p.clips) && p.clips.length && p.clips.every(c => /^(\/uploads\/[\w.-]+|https:\/\/.+)$/.test(c?.src))), places, 'id');
  const s = obj(b.settings), was = settings;
  settings = { ...settings, ...s, stills: [].concat(s.stills || []) };
  for (const k of ['color1', 'color2', 'color3']) if (!/^#[0-9a-f]{6}$/i.test(settings[k])) settings[k] = was[k];
  orders = { ...obj(b.orders), ...orders };
  leads = plus(leads, b.leads, 'token').filter(x => !gone.has(forgotten(x.email)));
  subs = plus(subs, b.subs, 'token').filter(x => !gone.has(forgotten(x.email)));
  reviews = plus(reviews, b.reviews, 'id');
  // news that was halfway out when the backup was made must not start sending again
  news = plus(news, list(b.news).map(n => ({ ...n, left: [].concat(n.left || []), stopped: n.stopped || !!n.left?.length })), 'id');
  stats.days = { ...obj(b.stats?.days), ...stats.days };
  salesCache = {}; phone.restore(list(b.messages)); phone.restoreSpots(list(b.spots));
  save(); saveFilms(); savePlaces(); saveLeads(); saveSubs(); saveReviews(); saveNews(); saveStats(); saveOrders();
  fs.writeFileSync(SET, JSON.stringify(settings, null, 2));
  res.json({ ok: true });
});
// ---- the After Effects panel. Its page, and the links to it, show up once panel/Michaelfilms.zxp has been made
const ZXP = dir('panel/Michaelfilms.zxp'), hasPanel = fs.existsSync(ZXP), PANEL = (() => { try { return /ExtensionBundleVersion="([\d.]+)"/.exec(fs.readFileSync(dir('panel/Michaelfilms/CSXS/manifest.xml'), 'utf8'))[1]; } catch { return ''; } })();
require('./panel')(app, { stripe, data, PASSWORD: ADMIN_PASSWORD, BASE_URL, CONTACT_EMAIL, canMail: !!RESEND_API_KEY, LOOKS_OK, mail, mailsLeft: () => EMAILS_A_DAY - mailedToday(), sales, orders: () => orders, leads: () => leads, products: () => products, settings: () => settings, priced, released, version: () => hasPanel ? PANEL : '' });
app.get('/panel/Michaelfilms.zxp', (req, res) => hasPanel ? res.set('Cache-Control', 'no-cache').download(ZXP) : res.redirect('/'));
app.get('/panel', (req, res) => {
  if (!hasPanel) return res.redirect('/');
  res.set('Cache-Control', 'no-cache').send(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><title>After Effects panel, ${esc(settings.brand)}</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;background:#000;color:#c9c9cf;font:17px/1.6 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased}body::before{content:"";position:fixed;inset:-20%;z-index:-1;opacity:.42;filter:blur(100px) saturate(1.5);background:radial-gradient(circle at 18% 25%,${settings.color1},#0000 58%),radial-gradient(circle at 85% 35%,${settings.color2},#0000 58%),radial-gradient(circle at 50% 95%,${settings.color3},#0000 62%)}
header{padding:22px max(4vw,20px)}header a{color:#f4f4f5;font-weight:600;font-size:18px;letter-spacing:-.03em;text-decoration:none}main{max-width:720px;margin:auto;padding:9vh 20px 110px;animation:in 1.2s cubic-bezier(.16,.84,.3,1)}
h1{color:#f4f4f5;font-size:clamp(46px,10vw,96px);line-height:.96;letter-spacing:-.06em;margin:0 0 22px;text-wrap:balance}h1+p{font-size:20px;max-width:30em;margin:0 0 34px}.get{display:inline-flex;gap:12px;align-items:center;background:#fff;color:#000;font-weight:500;text-decoration:none;border-radius:99px;padding:17px 30px;font-size:18px}.get svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
h2{color:#f4f4f5;font-size:28px;letter-spacing:-.04em;margin:84px 0 6px}ol{list-style:none;margin:0;padding:0;counter-reset:a}li{counter-increment:a;display:flex;gap:20px;padding:20px 0;border-top:1px solid #ffffff1f}li:first-child{border:0}li::before{content:counter(a);color:#f4f4f5;font-weight:600;font-size:21px;line-height:1.35;width:16px;flex:none}main li a,.foot a{color:#fff;text-underline-offset:4px}.foot{margin-top:46px;color:#9a9aa3;font-size:15px}@keyframes in{from{opacity:0;translate:0 20px}}@media(prefers-reduced-motion:reduce){main{animation:none}}</style></head>
<body><header><a href="/">${esc(settings.brand)}</a></header><main><h1>Your packs, inside After Effects.</h1><p>Browse everything you bought and add it to your edit with one click. It's free with any pack.</p><a class="get" href="/panel/Michaelfilms.zxp" download><svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg>Download the panel</a>
<h2>Setting it up</h2><ol><li><span>Get the free <a href="https://aescripts.com/learn/zxp-installer/" target="_blank" rel="noopener">ZXP installer from aescripts</a> and open it.</span></li><li><span>Drag the panel file you downloaded onto it.</span></li><li><span>Restart After Effects, then open Window, Extensions, Michaelfilms.</span></li><li><span>Log in with the email you bought with. You get a code, no password.</span></li><li><span>Download your pack, unzip it, and choose its folder in the panel. You do this once per pack.</span></li></ol><p class="foot">Works in After Effects 2022 and newer, on Windows and Mac. ${hasContact ? '<a href="/?contact=1" data-contact>Message me</a> if anything gets stuck.' : ''}</p></main>${contactPop()}</body></html>`);
});
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong. Try again.' }); });
app.listen(PORT, () => console.log('http://localhost:' + PORT));