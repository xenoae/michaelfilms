const express = require('express'), multer = require('multer'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const sanitize = require('sanitize-html'), { marked } = require('marked');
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
const view = ({ files, ...p }) => ({ ...p, desc: describe(p.desc), files: files.map(f => {
  let size = 0; try { size = fs.statSync(data('files/' + f.stored)).size; } catch {}
  return { ext: path.extname(f.name).slice(1).toUpperCase() || 'FILE', size };
}) });

const MEDIA = ['covers', 'before', 'after', 'hero', 'stills', 'photo', 'glow_image', 'name_image', 'desc_image'];
const IMG = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const GIF = ['covers', 'desc_image']; // these can also be animated GIFs
const VID = { 'video/mp4': '.mp4', 'video/webm': '.webm' };
const upload = multer({
  storage: multer.diskStorage({
    destination: (req, f, cb) => cb(null, data(MEDIA.includes(f.fieldname) ? 'uploads' : 'files')),
    filename: (req, f, cb) => cb(null, crypto.randomUUID() + (MEDIA.includes(f.fieldname) ? IMG[f.mimetype] || VID[f.mimetype] || '.gif' : ''))
  }),
  fileFilter: (req, f, cb) => cb(null, !MEDIA.includes(f.fieldname) || f.mimetype in IMG || (GIF.includes(f.fieldname) && f.mimetype === 'image/gif') || (f.fieldname === 'hero' && f.mimetype in VID)),
  limits: { fileSize: 5 * 1024 ** 3 }
}).fields([{ name: 'files', maxCount: 20 }, { name: 'covers', maxCount: 9 }, { name: 'before', maxCount: 1 }, { name: 'after', maxCount: 1 }, { name: 'hero', maxCount: 1 }, { name: 'photo', maxCount: 1 }, { name: 'stills', maxCount: 20 }, { name: 'glow_image', maxCount: 1 }, { name: 'name_image', maxCount: 1 }, { name: 'desc_image', maxCount: 1 }]);

// the admin sends the order as "old:2,new:0,..." so existing and new uploads can be mixed, moved and removed
const arrange = (order, old, fresh) => typeof order !== 'string' ? (fresh.length ? fresh : old)
  : [...new Set(order.split(','))].map(x => { const [k, i] = x.split(':'); return (k === 'new' ? fresh : k === 'old' ? old : [])[i]; }).filter(Boolean);
const badSale = (was, price) => Number(was) > 0 && Number(was) <= Number(price) && 'The original price has to be higher than the price buyers pay now.';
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
app.use('/admin', (req, res, next) => {
  const pass = Buffer.from((req.headers.authorization || '').split(' ')[1] || '', 'base64').toString().split(':').slice(1).join(':');
  if (!crypto.timingSafeEqual(hash(pass), hash(ADMIN_PASSWORD)))
    return res.set('WWW-Authenticate', 'Basic realm="admin"').status(401).send('Login required');
  const o = req.headers.origin;
  if (o && new URL(o).host !== req.headers.host) return res.sendStatus(403);
  // always load admin fresh, and share the cookie between the plain and www. address
  const site = new URL(BASE_URL).hostname.replace(/^www\./, ''), ours = site.includes('.') && (req.hostname === site || req.hostname.endsWith('.' + site));
  res.set('Cache-Control', 'no-store');
  res.cookie('owner', badge(Date.now() + 30 * 864e5), { maxAge: 30 * 864e5, httpOnly: true, sameSite: 'lax', secure: req.secure, ...(ours && { domain: site }) });
  next();
});
app.get('/admin', (req, res) => res.sendFile(dir('admin.html')));
// the description editor, loaded only by the admin page
for (const f of ['quill/dist/quill.js', 'quill/dist/quill.snow.css', 'marked/lib/marked.umd.js'])
  app.get('/admin/lib/' + path.basename(f), (req, res) => res.sendFile(dir('node_modules/' + f)));
app.post('/admin/api/image', upload, (req, res) => {
  const f = req.files?.desc_image?.[0];
  f ? res.json({ url: '/uploads/' + f.filename }) : res.status(400).json({ error: 'Use a JPG, PNG, WebP or GIF.' });
});
app.get('/admin/api/products', (req, res) => res.json(products.filter(p => !p.deleted).map(p => {
  const v = view(p); return { ...v, files: v.files.map((f, i) => ({ ...f, name: p.files[i].name })) };
})));
app.post('/admin/api/products', upload, (req, res) => {
  const { title, price, was, desc = '', video = '', vis } = req.body;
  const files = arrange(req.body.file_order, [], filesOf(req));
  if (!title || !(Number(price) >= 0.5) || !files.length) return res.status(400).json({ error: 'Title, a file and a price of at least $0.50 are required.' });
  if (badSale(was, price)) return res.status(400).json({ error: badSale(was, price) });
  products.push({
    id: crypto.randomUUID(), title, price: Number(price).toFixed(2), was: Number(was) > Number(price) ? Number(was).toFixed(2) : '', desc: clean(desc), video,
    vis: ['Visible', 'Invisible', 'Unlisted'].includes(vis) ? vis : 'Invisible',
    covers: arrange(req.body.cover_order, [], coversOf(req)).slice(0, 9),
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
  const p = find(req.params.id), { title, price, was, desc = '', video = '', vis } = req.body;
  if (!p) return res.status(404).json({ error: 'Product not found.' });
  const before = inUse();
  if (!title || !(Number(price) >= 0.5)) return res.status(400).json({ error: 'Title and a price of at least $0.50 are required.' });
  const files = arrange(req.body.file_order, p.files, filesOf(req));
  if (!files.length) return res.status(400).json({ error: 'Keep or add at least one product file.' });
  if (badSale(was, price)) return res.status(400).json({ error: badSale(was, price) });
  Object.assign(p, { files, covers: arrange(req.body.cover_order, p.covers, coversOf(req)).slice(0, 9), title, price: Number(price).toFixed(2), was: Number(was) > Number(price) ? Number(was).toFixed(2) : '', desc: clean(desc), video });
  if (['Visible', 'Invisible', 'Unlisted'].includes(vis)) p.vis = vis;
  save(); tidy(before); res.json({ ok: true });
});

const SET = data('settings.json');
let settings = { brand: 'Michaelfilms', headline: '', sub: '', heading: '', before: '', after: '', hero: '', stills: [], photo: '/about.jpg', wipe_text: 'With Michaelfilms color', contact_title: 'Say hi', contact_text: 'Questions about a preset, an order or working together. I read every message.',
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
  settings = { ...settings, ...saved };
}
// every uploaded file the site still needs. Deleted products keep their preset files so past buyers can download, but not their covers
const inUse = () => new Set([
  ...['before', 'after', 'hero', 'photo', 'glow_image', 'name_image'].map(k => settings[k]), ...settings.stills,
  ...products.flatMap(p => [...(p.deleted ? [] : [...p.covers, ...(p.desc || '').match(/\/uploads\/[\w.-]+/g) || []]), ...p.files.map(f => '/files/' + f.stored)])
].filter(x => /^\/(uploads|files)\/[\w.-]+$/.test(x || '')));
const drop = x => fs.unlink(data(x.slice(1)), e => e && e.code !== 'ENOENT' && console.error(e.message));
// delete what was in use before a change and is not any more
const tidy = before => { const now = inUse(); for (const x of before) if (!now.has(x)) drop(x); };
// once at startup, clear leftovers from before. Skipped if either list is missing, and never touches anything under an hour old
if (fs.existsSync(DB) && fs.existsSync(SET)) {
  const now = inUse();
  for (const d of ['uploads', 'files']) for (const n of fs.readdirSync(data(d)))
    if (/^[0-9a-f]{8}-[0-9a-f-]{27}(\.\w+)?$/.test(n) && !now.has(`/${d}/${n}`) && Date.now() - fs.statSync(data(`${d}/${n}`)).mtimeMs > 36e5) drop(`/${d}/${n}`);
}
app.get('/api/settings', (req, res) => res.set('Cache-Control', 'private, no-store').json({ ...settings, contact: !!(RESEND_API_KEY && CONTACT_EMAIL), admin: isAdmin(req) }));

// contact form: emails you, with the visitor as the reply address
const sent = new Map(); let today = '', count = 0;
app.post('/api/contact', express.json({ limit: '30kb' }), async (req, res) => {
  const { name, email, message, website } = req.body || {};
  if (website) return res.json({ ok: true }); // hidden field, only bots fill it in
  const who = String(name || '').replace(/\s+/g, ' ').trim(), from = String(email || '').trim(), text = String(message || '').trim();
  if (!who || who.length > 80) return res.status(400).json({ error: 'Add your name.' });
  if (from.length > 200 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$/.test(from)) return res.status(400).json({ error: 'That email address does not look right.' });
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  if (text.length > 5000) return res.status(400).json({ error: 'Keep the message under 5000 characters.' });
  if (!RESEND_API_KEY || !CONTACT_EMAIL) return res.status(503).json({ error: 'The contact form is not set up yet.' });
  // at most 5 an hour from one visitor and 80 a day overall, so nobody can flood the inbox
  const ip = req.get('cf-connecting-ip') || req.ip, now = Date.now(), day = new Date().toDateString(), mine = (sent.get(ip) || []).filter(t => now - t < 36e5);
  if (day !== today) { today = day; count = 0; sent.clear(); }
  if (mine.length >= 5 || count >= 80) return res.status(429).json({ error: 'Too many messages right now. Try again later.' });
  sent.set(ip, [...mine, now]); count++;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(15000),
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: CONTACT_FROM, to: [CONTACT_EMAIL], reply_to: from, subject: `Message from ${who}`, text: `${text}\n\n${who}\n${from}\n\nSent from your website. Hit reply to answer ${who}.` })
    });
    if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
    res.json({ ok: true });
  } catch (e) { console.error('Contact form:', e.message); res.status(500).json({ error: 'Your message could not be sent. Try again in a minute.' }); }
});
app.put('/admin/api/settings', upload, (req, res) => {
  const before = inUse();
  for (const k of ['brand', 'headline', 'sub', 'heading', 'wipe_text', 'contact_title', 'contact_text', 'about', 'instagram', 'tiktok', 'youtube', 'spotify', 'gear']) if (typeof req.body[k] === 'string') settings[k] = req.body[k];
  for (const k of ['before', 'after', 'hero', 'photo', 'glow_image', 'name_image']) {
    if (req.files?.[k]) settings[k] = '/uploads/' + req.files[k][0].filename;
    else if (req.body['remove_' + k]) settings[k] = '';
  }
  for (const [k, ok] of Object.entries({ glow_mode: ['cover', 'colors', 'image', 'none'], product_glow: ['cover', 'home'], name_mode: ['cover', 'colors', 'image', 'white'] }))
    if (ok.includes(req.body[k])) settings[k] = req.body[k];
  for (const k of ['color1', 'color2', 'color3']) if (/^#[0-9a-f]{6}$/i.test(req.body[k])) settings[k] = req.body[k];
  if (typeof req.body.keep_stills === 'string') {
    const keep = req.body.keep_stills.split('|');
    settings.stills = settings.stills.filter(x => keep.includes(x));
  }
  settings.stills = [...settings.stills, ...(req.files?.stills || []).map(f => '/uploads/' + f.filename)].slice(0, 20);
  fs.writeFileSync(SET, JSON.stringify(settings, null, 2));
  tidy(before);
  res.json(settings);
});

// soft delete, so past buyers keep their downloads
app.delete('/admin/api/products/:id', (req, res) => { const p = find(req.params.id); if (p) { const before = inUse(); p.deleted = true; save(); tidy(before); } res.json({ ok: true }); });

app.get('/api/products', (req, res) => res.json(products.filter(p => !p.deleted && p.vis === 'Visible').map(view)));
app.get('/api/products/:id', (req, res) => { const p = find(req.params.id); p && p.vis !== 'Invisible' ? res.json(view(p)) : res.status(404).json({}); });

app.post('/api/checkout', express.json(), async (req, res) => {
  const items = [...new Set([].concat(req.body?.ids || []))].map(find).filter(p => p && p.vis !== 'Invisible');
  if (!items.length || items.length > 10) return res.status(400).json({ error: 'Choose 1 to 10 available presets.' });
  if (!stripe) return res.status(503).json({ error: 'Payments not set up yet' });
  try {
    const s = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: items.map(p => ({ quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(p.price * 100), product_data: { name: p.title } } })),
      metadata: { products: items.map(p => p.id).join(',') },
      allow_promotion_codes: true,
      success_url: `${BASE_URL}/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${BASE_URL}/?cart=1`
    });
    res.json({ url: s.url });
  } catch (e) { console.error(e.message); res.status(500).json({ error: 'Checkout failed. Try again.' }); }
});

async function purchased(id) {
  if (!stripe) return [];
  try {
    const s = await stripe.checkout.sessions.retrieve(id);
    if (s.status !== 'complete' || s.payment_status === 'unpaid') return [];
    const ids = (s.metadata.products || s.metadata.product || '').split(',');
    return products.filter(p => ids.includes(p.id));
  } catch { return []; }
}
const esc = t => t.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
app.get('/success', async (req, res) => {
  const id = String(req.query.session_id || ''), items = await purchased(id);
  if (!items.length) return res.status(403).send('Payment not found.');
  const icon = d => `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const links = items.map(p => `<h2>${esc(p.title)}</h2>` + p.files.map((f, i) => `<a href="/download/${encodeURIComponent(id)}/${p.id}/${i}"><span>${esc(f.name)}</span>${icon('M12 4v11M7 11l5 5 5-5M5 20h14')}</a>`).join('')).join('');
  res.send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Your downloads</title><link rel="icon" href="/favicon.ico?v=1"><link rel="apple-touch-icon" href="/icon.png?v=1">
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&display=swap" rel="stylesheet">
<style>body{margin:0;background:#000;color:#f4f4f5;font:15px/1.5 Geist,system-ui,sans-serif;display:grid;place-items:center;min-height:100vh}
main{width:min(440px,100% - 32px);text-align:center;padding:40px 0}i{display:inline-grid;place-items:center;width:64px;height:64px;border-radius:50%;background:#fff;color:#000}
h2{font-size:15px;font-weight:500;margin:32px 0 12px}a{display:flex;justify-content:space-between;gap:12px;align-items:center;text-align:left;overflow-wrap:anywhere;color:inherit;text-decoration:none;border:1px solid #ffffff24;border-radius:14px;padding:16px 18px;margin-top:10px}
a:hover{background:#fff;color:#000}svg{flex:none}p{color:#94949c;margin-top:32px}main>*{animation:in 1.3s cubic-bezier(.16,.84,.3,1) backwards}main>:nth-child(2){animation-delay:.25s}main>:nth-child(n+3){animation-delay:.45s}@keyframes in{from{opacity:0;translate:0 24px}}@media(prefers-reduced-motion:reduce){@keyframes in{from{opacity:0}}}</style>
<main><i>${icon('M5 12l5 5 9-10')}</i>${links}<p>Bookmark this page to download again.</p></main><script>localStorage.removeItem('cart')</script>`);
});
app.get('/download/:session/:product/:i', async (req, res) => {
  const p = (await purchased(req.params.session)).find(x => x.id === req.params.product), f = p?.files[req.params.i];
  f ? res.download(data('files/' + f.stored), f.name) : res.sendStatus(403);
});

app.use('/uploads', express.static(data('uploads')));
for (const f of ['favicon.ico', 'icon.png']) app.get('/' + f, (req, res) => res.sendFile(dir(f)));
app.get('/about.jpg', (req, res) => res.sendFile(dir('about.jpg')));
app.get(['/', '/index.html'], (req, res) => res.sendFile(dir('index.html')));
app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Something went wrong. Try again.' }); });
app.listen(PORT, () => console.log('http://localhost:' + PORT));