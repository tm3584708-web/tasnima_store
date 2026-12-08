/* تسنيما - متجر إلكتروني
 * خادم Node بدون أي مكتبات خارجية (يعمل بـ node server.js)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(PUBLIC_DIR, 'uploads');
const PRIVATE_DIR = path.join(ROOT, 'private');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SECRET_FILE = path.join(DATA_DIR, 'secret.key');

const PORT = process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';

/* ---------------------------------------------------------------- helpers */

function ensureDirs() {
  for (const d of [DATA_DIR, UPLOAD_DIR, PRIVATE_DIR, path.join(PRIVATE_DIR, 'digital')]) {
    fs.mkdirSync(d, { recursive: true });
  }
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return fallback; }
}

let db = null;
let writeTimer = null;
function loadDb() {
  db = readJson(DB_FILE, null);
  if (!db) { db = blankDb(); saveDb(true); }
  if (!db.owner) db.owner = null;
  if (!Array.isArray(db.staff)) db.staff = [];
  if (!Array.isArray(db.orders)) db.orders = [];
  if (!Array.isArray(db.products)) db.products = [];
  if (!Array.isArray(db.categories)) db.categories = [];
  if (!db.content) db.content = {};
  if (!db.settings) db.settings = {};
  return db;
}
function saveDb(sync) {
  const write = () => {
    const tmp = DB_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DB_FILE);
  };
  if (sync) { clearTimeout(writeTimer); writeTimer = null; return write(); }
  clearTimeout(writeTimer);
  writeTimer = setTimeout(write, 120);
}

function secret() {
  try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch (e) {
    const s = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, s, { mode: 0o600 });
    return s;
  }
}
let SECRET = null;

/* ------------------------------------------------------------- passwords */

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, s, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
  return { salt: s, hash };
}
function verifyPassword(password, salt, hash) {
  try {
    const h = crypto.scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(h, 'hex'), Buffer.from(hash, 'hex'));
  } catch (e) { return false; }
}

function signSession(subject) {
  const data = typeof subject === 'string' ? { e: subject } : Object.assign({}, subject || {});
  data.exp = Date.now() + 1000 * 60 * 60 * 24 * 30;
  const payload = Buffer.from(JSON.stringify(data)).toString('base64url');
  const mac = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + mac;
}
function readSession(token) {
  if (!token || token.indexOf('.') < 0) return null;
  const [payload, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  if (mac !== expect) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch (e) { return null; }
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  raw.split(';').forEach((part) => {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  });
  return out;
}

/* --------------------------------------------------- accounts + permissions */

const PERMS = ['products', 'prices', 'images', 'orders', 'csv', 'content', 'settings', 'backup'];

function allPerms() {
  const out = {};
  PERMS.forEach((k) => { out[k] = true; });
  return out;
}
function cleanPerms(input) {
  const src = input && typeof input === 'object' ? input : {};
  const out = {};
  PERMS.forEach((k) => { out[k] = !!src[k]; });
  return out;
}
function staffById(id) {
  return (db.staff || []).find((s) => s.id === id) || null;
}

/* المالك: صلاحيات كاملة. المدير: الصلاحيات المختارة بس. */
function getActor(req) {
  const s = readSession(parseCookies(req).tasnima_session);
  if (!s) return null;
  if (s.k === 'manager' && s.sid) {
    const st = staffById(s.sid);
    if (!st || st.disabled || !st.hash || st.email !== s.e) return null;
    return { kind: 'manager', id: st.id, email: st.email, name: st.name || '', perms: cleanPerms(st.perms) };
  }
  if (db.owner && s.e === db.owner.email) return { kind: 'owner', email: db.owner.email, name: 'المالك', perms: allPerms() };
  return null;
}

function isAuthed(req) {
  return !!getActor(req);
}

function can(actor, perm) {
  if (!actor) return false;
  if (actor.kind === 'owner') return true;
  return !!(actor.perms && actor.perms[perm]);
}

/* كل مسار إداري محمي له صلاحية واحدة. 'owner' يعني المالك بس. */
function routePerm(p) {
  if (p === '/admin/me' || p === '/admin/data' || p === '/admin/password') return null;
  if (p === '/admin/staff' || p.startsWith('/admin/staff/')) return 'owner';
  if (p === '/admin/product' || p.startsWith('/admin/product/') || p === '/admin/category' || p.startsWith('/admin/category/')) return 'products';
  if (p === '/admin/prices') return 'prices';
  if (p === '/admin/upload' || p === '/admin/digital-file') return 'images';
  if (p === '/admin/orders.csv') return 'csv';
  if (p.startsWith('/admin/order/') || p.startsWith('/admin/download-link/')) return 'orders';
  if (p === '/admin/content') return 'content';
  if (p === '/admin/settings') return 'settings';
  if (p === '/admin/backup' || p === '/admin/restore') return 'backup';
  return 'owner';
}

function publicStaff(st) {
  return {
    id: st.id, name: st.name, email: st.email, perms: cleanPerms(st.perms),
    disabled: !!st.disabled, pending: !st.hash, createdAt: st.createdAt,
    inviteExpires: st.inviteToken ? st.inviteExpires : null,
  };
}

/* ----------------------------------------------------------------- http */

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};

function send(res, status, body, headers) {
  const h = Object.assign({ 'X-Content-Type-Options': 'nosniff' }, headers || {});
  res.writeHead(status, h);
  res.end(body);
}
function acceptsEncoding(req, enc) {
  const ae = String((req && req.headers && req.headers['accept-encoding']) || '');
  return new RegExp('(^|[,\\s])' + enc + '($|[,\\s;])', 'i').test(ae);
}
function sendJson(res, status, obj, headers) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  const h = Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, headers || {});
  const req = res._req;
  if (body.length > 1024 && req && !h['Content-Encoding']) {
    if (acceptsEncoding(req, 'br')) {
      h['Content-Encoding'] = 'br';
      h['Vary'] = 'Accept-Encoding';
      return send(res, status, zlib.brotliCompressSync(body, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: body.length },
      }), h);
    }
    if (acceptsEncoding(req, 'gzip')) {
      h['Content-Encoding'] = 'gzip';
      h['Vary'] = 'Accept-Encoding';
      return send(res, status, zlib.gzipSync(body, { level: 6 }), h);
    }
  }
  return send(res, status, body, h);
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
async function readJsonBody(req, limit) {
  const raw = await readBody(req, limit);
  if (!raw) return {};
  try { return JSON.parse(raw); } catch (e) { throw new Error('bad_json'); }
}

function serveStatic(req, res, urlPath) {
  let rel = decodeURIComponent(urlPath.split('?')[0]);
  if (rel === '/' || rel === '') rel = '/index.html';
  if (rel.endsWith('/')) rel += 'index.html';
  const full = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!full.startsWith(PUBLIC_DIR)) return send(res, 403, 'forbidden');
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) {
      const notFound = path.join(PUBLIC_DIR, '404.html');
      if (fs.existsSync(notFound)) return send(res, 404, fs.readFileSync(notFound), { 'Content-Type': MIME['.html'] });
      return send(res, 404, 'Not found');
    }
    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const isAsset = rel.startsWith('/assets/') || rel.startsWith('/uploads/');
    const headers = {
      'Content-Type': type,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    const etag = '"' + st.size.toString(16) + '-' + Math.round(st.mtimeMs).toString(16) + '"';
    if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); return res.end(); }
    headers.ETag = etag;
    const accept = req.headers['accept-encoding'] || '';
    const compressible = /text|javascript|json|svg/.test(type) && st.size > 1024;
    if (compressible && /\bbr\b/.test(accept)) {
      headers['Content-Encoding'] = 'br';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      fs.createReadStream(full).pipe(zlib.createBrotliCompress({
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: st.size },
      })).pipe(res);
      return;
    }
    if (compressible && /\bgzip\b/.test(accept)) {
      headers['Content-Encoding'] = 'gzip';
      headers['Vary'] = 'Accept-Encoding';
      res.writeHead(200, headers);
      fs.createReadStream(full).pipe(zlib.createGzip({ level: 6 })).pipe(res);
      return;
    }
    headers['Content-Length'] = st.size;
    res.writeHead(200, headers);
    fs.createReadStream(full).pipe(res);
  });
}

/* ------------------------------------------------------------ public api */

function publicProducts() {
  return db.products.filter((p) => p.published !== false).map((p) => ({
    id: p.id, name: p.name, slug: p.slug, category: p.category, type: p.type,
    price: p.price == null ? null : Number(p.price), pages: p.pages || null,
    age: p.age || '', short: p.short || '', description: p.description || '',
    goals: p.goals || [], image: p.image || '', images: p.images || [],
    featured: !!p.featured, order: p.order || 0, digitalFile: p.digitalFile || '',
  }));
}

function publicCategories() {
  return db.categories.filter((c) => c.published !== false)
    .sort((a, b) => (a.order || 0) - (b.order || 0));
}

function publicSettings() {
  const s = db.settings || {};
  return {
    brand: 'تسنيما',
    slogan: 'إضافة تحلي حياتك',
    countdownTarget: s.countdownTarget || '2026-12-23T00:00:00+02:00',
    surpriseEnabled: !!s.surpriseEnabled,
    whatsapp: s.whatsapp || '',
    phone: s.phone || '',
    email: s.email || '',
    facebook: s.facebook || '',
    youtube: s.youtube || '',
    instagram: s.instagram || '',
    tiktok: s.tiktok || '',
    address: s.address || '',
    shippingMethods: s.shippingMethods || [],
    freeShippingNote: s.freeShippingNote || '',
    ownerSetup: !!db.owner,
  };
}

function publicContent() {
  const c = db.content || {};
  return {
    heroTitle: c.heroTitle || 'أهلاً بيكم في عالم تسنيما!',
    heroSub: c.heroSub || 'هنا كل خطوة صغيرة في رحلة التعلم تستحق احتفالاً كبيراً.',
    heroCta1: c.heroCta1 || 'اكتشفوا منتجاتنا',
    heroCta2: c.heroCta2 || 'تعالوا نكتشف عالم تسنيما',
    intro: c.intro || '',
    surpriseTitle: c.surpriseTitle || 'مستعدين للمفاجأة؟ 🎁',
    surpriseText: c.surpriseText || 'في يوم 23-12 في مفاجأة كبيرة مستنياكم من تسنيما!',
    surpriseDone: c.surpriseDone || 'وصل يوم المفاجأة! افتحوا مفاجأة تسنيما ❤️',
    surpriseContent: (db.settings.surpriseEnabled || surpriseUnlocked()) ? (c.surpriseContent || '') : '',
    surpriseUnlocked: (db.settings.surpriseEnabled || surpriseUnlocked()),
    about: c.about || '',
    faq: c.faq || [],
    privacy: c.privacy || '',
    returns: c.returns || '',
    shipping: c.shipping || '',
    contactNote: c.contactNote || '',
    worlds: c.worlds || [],
  };
}

function surpriseUnlocked() {
  const t = Date.parse(db.settings.countdownTarget || '2026-12-23T00:00:00+02:00');
  return Date.now() >= t;
}

function downloadToken(orderId, productId) {
  return crypto.createHmac('sha256', SECRET).update(orderId + '|' + productId).digest('base64url').slice(0, 32);
}

/* ---------------------------------------------------------------- orders */

function orderNumber() {
  const y = new Date().getFullYear();
  const seq = (db.orders.filter((o) => String(o.number).startsWith('TS' + y)).length + 1).toString().padStart(4, '0');
  return 'TS' + y + '-' + seq;
}

const loginHits = new Map();
function rateLimit(key, max, windowMs) {
  const now = Date.now();
  const rec = loginHits.get(key) || { n: 0, t: now };
  if (now - rec.t > windowMs) { rec.n = 0; rec.t = now; }
  rec.n += 1;
  loginHits.set(key, rec);
  return rec.n <= max;
}

/* ------------------------------------------------------------------ main */

const server = http.createServer(async (req, res) => {
  res._req = req;
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = url.pathname;

  try {
    if (p.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (p.startsWith('/admin')) {
      // serve the dashboard shell; access control happens on the API side
      return serveStatic(req, res, '/admin.html');
    }
    return serveStatic(req, res, p);
  } catch (err) {
    const msg = err && err.message === 'too_large' ? 'too_large' : 'server_error';
    if (!res.headersSent) sendJson(res, msg === 'too_large' ? 413 : 500, { error: msg });
    else res.end();
  }
});

async function handleApi(req, res, url) {
  const p = url.pathname.replace(/^\/api/, '');
  const method = req.method;

  /* ---------- public ---------- */
  if (p === '/site' && method === 'GET') {
    return sendJson(res, 200, {
      settings: publicSettings(),
      content: publicContent(),
      categories: publicCategories(),
      products: publicProducts(),
      serverTime: new Date().toISOString(),
    });
  }

  if (p === '/orders' && method === 'POST') {
    const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'x';
    if (!rateLimit('order:' + ip, 12, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'rate_limited' });
    const body = await readJsonBody(req, 64 * 1024);
    if (body.hp) return sendJson(res, 200, { ok: true }); // honeypot
    const errs = [];
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const governorate = String(body.governorate || '').trim();
    const address = String(body.address || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];
    if (name.length < 3) errs.push('name');
    if (!/^[0-9+\s-]{8,20}$/.test(phone)) errs.push('phone');
    if (!items.length) errs.push('items');
    const clean = [];
    for (const it of items) {
      const prod = db.products.find((x) => x.id === it.id && x.published !== false);
      if (!prod) continue;
      const qty = Math.max(1, Math.min(50, parseInt(it.qty, 10) || 1));
      clean.push({ id: prod.id, name: prod.name, type: prod.type, price: prod.price == null ? null : Number(prod.price), qty });
    }
    if (!clean.length) errs.push('items');
    const hasPrinted = clean.some((c) => c.type === 'printed' || c.type === 'both');
    if (hasPrinted) {
      if (governorate.length < 2) errs.push('governorate');
      if (address.length < 5) errs.push('address');
    }
    if (errs.length) return sendJson(res, 400, { error: 'validation', fields: errs });

    const subtotal = clean.reduce((s, c) => s + (c.price == null ? 0 : c.price * c.qty), 0);
    const hasUnpriced = clean.some((c) => c.price == null);
    const order = {
      id: 'o-' + crypto.randomBytes(6).toString('hex'),
      number: orderNumber(),
      createdAt: new Date().toISOString(),
      status: 'new',
      payment: 'unpaid',
      name, phone, governorate, address,
      notes: String(body.notes || '').slice(0, 800),
      shippingMethod: String(body.shippingMethod || '').slice(0, 60),
      paymentMethod: String(body.paymentMethod || 'cod').slice(0, 30),
      items: clean,
      subtotal: hasUnpriced ? null : subtotal,
      hasUnpriced,
    };
    db.orders.unshift(order);
    saveDb();
    return sendJson(res, 201, { ok: true, order: { number: order.number, id: order.id, subtotal: order.subtotal } });
  }

  if (p.startsWith('/download/') && method === 'GET') {
    const [, , orderId, productId] = p.split('/');
    const t = url.searchParams.get('t') || '';
    if (t !== downloadToken(orderId, productId)) return send(res, 403, 'forbidden');
    const order = db.orders.find((o) => o.id === orderId);
    if (!order) return send(res, 404, 'not_found');
    if (order.payment !== 'paid') return send(res, 402, 'payment_required');
    const prod = db.products.find((x) => x.id === productId);
    if (!prod || !prod.digitalFile) return send(res, 404, 'not_found');
    const file = path.normalize(path.join(PRIVATE_DIR, 'digital', path.basename(prod.digitalFile)));
    if (!file.startsWith(path.join(PRIVATE_DIR, 'digital'))) return send(res, 403, 'forbidden');
    if (!fs.existsSync(file)) return send(res, 404, 'not_found');
    const st = fs.statSync(file);
    res.writeHead(200, {
      'Content-Type': 'application/pdf',
      'Content-Length': st.size,
      'Content-Disposition': 'attachment; filename="tasnima-' + prod.id + '.pdf"',
      'Cache-Control': 'no-store',
    });
    return fs.createReadStream(file).pipe(res);
  }

  /* ---------- admin auth ---------- */
  if (p === '/admin/setup' && method === 'POST') {
    if (db.owner) return sendJson(res, 409, { error: 'already_setup' });
    const ip = req.socket.remoteAddress || 'x';
    if (!rateLimit('setup:' + ip, 6, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'rate_limited' });
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'bad_email' });
    if (password.length < 8) return sendJson(res, 400, { error: 'weak_password' });
    const { salt, hash } = hashPassword(password);
    const rec = crypto.randomBytes(9).toString('hex').toUpperCase().match(/.{1,6}/g).join('-');
    const recHash = hashPassword(rec);
    db.owner = { email, salt, hash, recoverySalt: recHash.salt, recoveryHash: recHash.hash, createdAt: new Date().toISOString() };
    saveDb(true);
    const token = signSession(email);
    return sendJson(res, 201, { ok: true, recoveryCode: rec, email }, { 'Set-Cookie': cookie(token, req) });
  }

  if (p === '/admin/login' && method === 'POST') {
    if (!db.owner) return sendJson(res, 409, { error: 'not_setup' });
    const ip = req.socket.remoteAddress || 'x';
    if (!rateLimit('login:' + ip, 10, 15 * 60 * 1000)) return sendJson(res, 429, { error: 'rate_limited' });
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (email === db.owner.email && verifyPassword(password, db.owner.salt, db.owner.hash)) {
      return sendJson(res, 200, { ok: true, email: db.owner.email, kind: 'owner' }, { 'Set-Cookie': cookie(signSession(db.owner.email), req) });
    }
    const st = (db.staff || []).find((s) => s.email === email && s.hash);
    if (st && st.disabled) return sendJson(res, 401, { error: 'disabled' });
    if (st && verifyPassword(password, st.salt, st.hash)) {
      return sendJson(res, 200, { ok: true, email: st.email, name: st.name, kind: 'manager' },
        { 'Set-Cookie': cookie(signSession({ e: st.email, k: 'manager', sid: st.id }), req) });
    }
    return sendJson(res, 401, { error: 'bad_credentials' });
  }

  if (p === '/admin/logout' && method === 'POST') {
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'tasnima_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
  }

  if (p === '/admin/recover' && method === 'POST') {
    if (!db.owner) return sendJson(res, 409, { error: 'not_setup' });
    const ip = req.socket.remoteAddress || 'x';
    if (!rateLimit('recover:' + ip, 6, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'rate_limited' });
    const body = await readJsonBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim().toUpperCase();
    const password = String(body.password || '');
    if (password.length < 8) return sendJson(res, 400, { error: 'weak_password' });
    const ok = email === db.owner.email && db.owner.recoveryHash &&
      verifyPassword(code, db.owner.recoverySalt, db.owner.recoveryHash);
    if (!ok) return sendJson(res, 401, { error: 'bad_recovery' });
    const { salt, hash } = hashPassword(password);
    const rec = crypto.randomBytes(9).toString('hex').toUpperCase().match(/.{1,6}/g).join('-');
    const recHash = hashPassword(rec);
    db.owner.salt = salt; db.owner.hash = hash;
    db.owner.recoverySalt = recHash.salt; db.owner.recoveryHash = recHash.hash;
    saveDb(true);
    return sendJson(res, 200, { ok: true, recoveryCode: rec }, { 'Set-Cookie': cookie(signSession(email), req) });
  }

  /* ---------- دعوة مدير جديد ---------- */
  if (p === '/admin/invite' && method === 'GET') {
    const token = String(url.searchParams.get('token') || '');
    const st = (db.staff || []).find((s) => s.inviteToken && s.inviteToken === token && s.inviteExpires > Date.now());
    if (!st) return sendJson(res, 404, { error: 'bad_invite' });
    if (st.disabled) return sendJson(res, 403, { error: 'disabled' });
    return sendJson(res, 200, { ok: true, name: st.name, email: st.email });
  }
  if (p === '/admin/invite' && method === 'POST') {
    const ip = req.socket.remoteAddress || 'x';
    if (!rateLimit('invite:' + ip, 10, 60 * 60 * 1000)) return sendJson(res, 429, { error: 'rate_limited' });
    const body = await readJsonBody(req);
    const token = String(body.token || '');
    const password = String(body.password || '');
    const st = (db.staff || []).find((s) => s.inviteToken && s.inviteToken === token && s.inviteExpires > Date.now());
    if (!st) return sendJson(res, 404, { error: 'bad_invite' });
    if (st.disabled) return sendJson(res, 403, { error: 'disabled' });
    if (password.length < 8) return sendJson(res, 400, { error: 'weak_password' });
    const h = hashPassword(password);
    st.salt = h.salt; st.hash = h.hash; st.inviteToken = null; st.inviteExpires = null;
    saveDb(true);
    return sendJson(res, 200, { ok: true, email: st.email },
      { 'Set-Cookie': cookie(signSession({ e: st.email, k: 'manager', sid: st.id }), req) });
  }

  /* ---------- admin (protected) ---------- */
  if (p.startsWith('/admin/')) {
    const actor = getActor(req);
    if (!actor) return sendJson(res, 401, { error: 'unauthorized' });
    if (method !== 'GET' && req.headers['x-requested-with'] !== 'tasnima-admin') {
      return sendJson(res, 403, { error: 'csrf' });
    }
    const need = routePerm(p);
    if (need === 'owner' && actor.kind !== 'owner') return sendJson(res, 403, { error: 'forbidden', need: 'owner' });
    if (need && need !== 'owner' && !can(actor, need)) return sendJson(res, 403, { error: 'forbidden', need });

    if (p === '/admin/me' && method === 'GET') {
      const rec = actor.kind === 'owner' ? db.owner : staffById(actor.id);
      return sendJson(res, 200, {
        email: actor.email, name: actor.name || '', kind: actor.kind, isOwner: actor.kind === 'owner',
        perms: actor.kind === 'owner' ? allPerms() : cleanPerms(actor.perms),
        createdAt: rec ? rec.createdAt : null,
      });
    }
    if (p === '/admin/data' && method === 'GET') {
      const out = {
        email: actor.email, name: actor.name || '', kind: actor.kind, isOwner: actor.kind === 'owner',
        perms: actor.kind === 'owner' ? allPerms() : cleanPerms(actor.perms),
      };
      if (can(actor, 'products') || can(actor, 'prices') || can(actor, 'images')) {
        out.products = db.products;
        out.categories = db.categories;
      }
      if (can(actor, 'orders') || can(actor, 'csv')) out.orders = db.orders;
      if (can(actor, 'content')) out.content = db.content;
      if (can(actor, 'settings')) out.settings = db.settings;
      return sendJson(res, 200, out);
    }

    /* ---------- إدارة الحسابات (المالك بس) ---------- */
    if (p === '/admin/staff' && method === 'GET') {
      return sendJson(res, 200, {
        staff: (db.staff || []).map(publicStaff),
        perms: PERMS,
        owner: { email: db.owner.email, createdAt: db.owner.createdAt },
      });
    }
    if (p === '/admin/staff' && method === 'POST') {
      const body = await readJsonBody(req);
      const name = String(body.name || '').trim().slice(0, 60);
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'bad_email' });
      if (email === db.owner.email || (db.staff || []).some((s) => s.email === email)) return sendJson(res, 400, { error: 'email_taken' });
      if (password && password.length < 8) return sendJson(res, 400, { error: 'weak_password' });
      const st = {
        id: 's-' + crypto.randomBytes(5).toString('hex'),
        name: name || email, email, perms: cleanPerms(body.perms),
        disabled: false, createdAt: new Date().toISOString(), createdBy: actor.email,
        salt: null, hash: null, inviteToken: null, inviteExpires: null,
      };
      if (password) {
        const h = hashPassword(password);
        st.salt = h.salt; st.hash = h.hash;
      } else {
        st.inviteToken = crypto.randomBytes(24).toString('hex');
        st.inviteExpires = Date.now() + 7 * 24 * 60 * 60 * 1000;
      }
      db.staff.push(st);
      saveDb(true);
      return sendJson(res, 201, {
        ok: true, staff: publicStaff(st),
        invitePath: st.inviteToken ? '/admin?invite=' + st.inviteToken : null,
      });
    }
    if (p.startsWith('/admin/staff/') && method === 'POST') {
      const id = p.split('/')[3];
      const st = staffById(id);
      if (!st) return sendJson(res, 404, { error: 'not_found' });
      const body = await readJsonBody(req);
      if (body.name != null) st.name = String(body.name).trim().slice(0, 60) || st.name;
      if (body.email != null) {
        const email = String(body.email).trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, 400, { error: 'bad_email' });
        if (email === db.owner.email || (db.staff || []).some((s) => s.email === email && s.id !== st.id)) return sendJson(res, 400, { error: 'email_taken' });
        st.email = email;
      }
      if (body.perms && typeof body.perms === 'object') st.perms = cleanPerms(body.perms);
      if (typeof body.disabled === 'boolean') st.disabled = body.disabled;
      if (body.password) {
        const password = String(body.password);
        if (password.length < 8) return sendJson(res, 400, { error: 'weak_password' });
        const h = hashPassword(password);
        st.salt = h.salt; st.hash = h.hash; st.inviteToken = null; st.inviteExpires = null;
      }
      if (body.newInvite) {
        st.inviteToken = crypto.randomBytes(24).toString('hex');
        st.inviteExpires = Date.now() + 7 * 24 * 60 * 60 * 1000;
        st.salt = null; st.hash = null;
      }
      saveDb(true);
      return sendJson(res, 200, {
        ok: true, staff: publicStaff(st),
        invitePath: st.inviteToken ? '/admin?invite=' + st.inviteToken : null,
      });
    }
    if (p.startsWith('/admin/staff/') && method === 'DELETE') {
      const id = p.split('/')[3];
      const before = (db.staff || []).length;
      db.staff = (db.staff || []).filter((s) => s.id !== id);
      saveDb(true);
      return sendJson(res, 200, { ok: db.staff.length < before });
    }

    if (p === '/admin/password' && method === 'POST') {
      const body = await readJsonBody(req);
      const rec = actor.kind === 'owner' ? db.owner : staffById(actor.id);
      if (!rec || !verifyPassword(String(body.current || ''), rec.salt, rec.hash)) return sendJson(res, 401, { error: 'bad_credentials' });
      const np = String(body.next || '');
      if (np.length < 8) return sendJson(res, 400, { error: 'weak_password' });
      const { salt, hash } = hashPassword(np);
      rec.salt = salt; rec.hash = hash;
      saveDb(true);
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/admin/product' && method === 'POST') {
      const body = await readJsonBody(req, 256 * 1024);
      const prod = body.product || {};
      if (!prod.name) return sendJson(res, 400, { error: 'name_required' });
      if (!can(actor, 'prices')) delete prod.price;
      if (prod.id) {
        const i = db.products.findIndex((x) => x.id === prod.id);
        if (i < 0) return sendJson(res, 404, { error: 'not_found' });
        db.products[i] = Object.assign(db.products[i], prod, { id: prod.id });
      } else {
        prod.id = 'p-' + crypto.randomBytes(5).toString('hex');
        prod.slug = prod.slug || slugify(prod.name) || prod.id;
        db.products.push(prod);
      }
      saveDb(true);
      return sendJson(res, 200, { ok: true, product: prod });
    }
    if (p.startsWith('/admin/product/') && method === 'DELETE') {
      const id = p.split('/')[3];
      const before = db.products.length;
      db.products = db.products.filter((x) => x.id !== id);
      saveDb(true);
      return sendJson(res, 200, { ok: db.products.length < before });
    }
    if (p === '/admin/category' && method === 'POST') {
      const body = await readJsonBody(req);
      const cat = body.category || {};
      if (!cat.name) return sendJson(res, 400, { error: 'name_required' });
      if (cat.id) {
        const i = db.categories.findIndex((x) => x.id === cat.id);
        if (i < 0) return sendJson(res, 404, { error: 'not_found' });
        db.categories[i] = Object.assign(db.categories[i], cat);
      } else {
        cat.id = 'c-' + crypto.randomBytes(4).toString('hex');
        db.categories.push(cat);
      }
      saveDb(true);
      return sendJson(res, 200, { ok: true, category: cat });
    }
    if (p.startsWith('/admin/category/') && method === 'DELETE') {
      const id = p.split('/')[3];
      db.categories = db.categories.filter((x) => x.id !== id);
      saveDb(true);
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/admin/content' && method === 'POST') {
      const body = await readJsonBody(req, 512 * 1024);
      db.content = Object.assign({}, db.content, body.content || {});
      saveDb(true);
      return sendJson(res, 200, { ok: true });
    }
    if (p === '/admin/settings' && method === 'POST') {
      const body = await readJsonBody(req);
      db.settings = Object.assign({}, db.settings, body.settings || {});
      saveDb(true);
      return sendJson(res, 200, { ok: true });
    }
    if (p.startsWith('/admin/order/') && method === 'POST') {
      const id = p.split('/')[3];
      const body = await readJsonBody(req);
      const order = db.orders.find((o) => o.id === id);
      if (!order) return sendJson(res, 404, { error: 'not_found' });
      if (body.status) order.status = String(body.status).slice(0, 20);
      if (body.payment) order.payment = String(body.payment).slice(0, 20);
      if (typeof body.note === 'string') order.adminNote = body.note.slice(0, 500);
      if (body.prices && typeof body.prices === 'object' && can(actor, 'prices')) {
        order.items.forEach((it) => {
          if (body.prices[it.id] != null) it.price = Number(body.prices[it.id]);
        });
        const hasUnpriced = order.items.some((it) => it.price == null);
        order.hasUnpriced = hasUnpriced;
        order.subtotal = hasUnpriced ? null : order.items.reduce((s, it) => s + it.price * it.qty, 0);
      }
      saveDb(true);
      return sendJson(res, 200, { ok: true, order });
    }
    if (p.startsWith('/admin/order/') && method === 'DELETE') {
      const id = p.split('/')[3];
      db.orders = db.orders.filter((o) => o.id !== id);
      saveDb(true);
      return sendJson(res, 200, { ok: true });
    }
    if (p.startsWith('/admin/download-link/') && method === 'GET') {
      const [, , , orderId, productId] = p.split('/');
      const order = db.orders.find((o) => o.id === orderId);
      if (!order) return sendJson(res, 404, { error: 'not_found' });
      return sendJson(res, 200, {
        url: '/api/download/' + orderId + '/' + productId + '?t=' + downloadToken(orderId, productId),
        paid: order.payment === 'paid',
      });
    }
    if (p === '/admin/upload' && method === 'POST') {
      const body = await readJsonBody(req, 6 * 1024 * 1024);
      const data = String(body.data || '');
      const m = data.match(/^data:(image\/(png|jpeg|jpg|webp));base64,(.+)$/);
      if (!m) return sendJson(res, 400, { error: 'bad_image' });
      const ext = m[2] === 'jpeg' ? 'jpg' : m[2];
      const buf = Buffer.from(m[3], 'base64');
      if (buf.length > 4 * 1024 * 1024) return sendJson(res, 413, { error: 'too_large' });
      const name = 'up-' + crypto.randomBytes(8).toString('hex') + '.' + ext;
      fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
      return sendJson(res, 200, { ok: true, url: '/uploads/' + name });
    }
    if (p === '/admin/digital-file' && method === 'POST') {
      const body = await readJsonBody(req, 40 * 1024 * 1024);
      const data = String(body.data || '');
      const productId = String(body.productId || '');
      const m = data.match(/^data:application\/pdf;base64,(.+)$/);
      if (!m) return sendJson(res, 400, { error: 'bad_pdf' });
      const prod = db.products.find((x) => x.id === productId);
      if (!prod) return sendJson(res, 404, { error: 'not_found' });
      const buf = Buffer.from(m[1], 'base64');
      const name = productId + '.pdf';
      fs.writeFileSync(path.join(PRIVATE_DIR, 'digital', name), buf);
      prod.digitalFile = name;
      saveDb(true);
      return sendJson(res, 200, { ok: true, digitalFile: name });
    }
    if (p === '/admin/orders.csv' && method === 'GET') {
      const STATUS_AR = { new: 'جديد', confirmed: 'تم التأكيد', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي' };
      const cell = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
      const head = ['رقم الطلب', 'التاريخ', 'الاسم', 'الموبايل', 'المحافظة', 'العنوان', 'المنتجات', 'عدد القطع', 'الإجمالي', 'الحالة', 'الدفع', 'طريقة الدفع', 'ملاحظات'];
      const lines = [head.map(cell).join(',')];
      for (const o of db.orders) {
        const items = o.items.map((it) => it.name + ' ×' + it.qty).join(' | ');
        const qty = o.items.reduce((n, it) => n + it.qty, 0);
        lines.push([
          o.number,
          new Date(o.createdAt).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo' }),
          o.name, o.phone, o.governorate || '', o.address || '',
          items, qty,
          o.subtotal == null ? 'يتأكد قبل الشحن' : o.subtotal,
          STATUS_AR[o.status] || o.status,
          o.payment === 'paid' ? 'مدفوع' : 'غير مدفوع',
          o.paymentMethod === 'transfer' ? 'تحويل مسبق' : 'دفع عند الاستلام',
          o.notes || '',
        ].map(cell).join(','));
      }
      const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tasnima-orders-' + new Date().toISOString().slice(0, 10) + '.csv"',
        'Cache-Control': 'no-store',
      });
      return res.end(body);
    }
    if (p === '/admin/prices' && method === 'POST') {
      const body = await readJsonBody(req, 512 * 1024);
      const rows = Array.isArray(body.prices) ? body.prices : [];
      const norm = (s) => String(s || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
      const applied = []; const missing = [];
      for (const row of rows) {
        const target = norm(row.name);
        if (!target) continue;
        const prod = db.products.find((x) => x.id === row.id) ||
          db.products.find((x) => norm(x.name) === target) ||
          db.products.find((x) => norm(x.name).includes(target) || target.includes(norm(x.name)));
        if (!prod) { missing.push(row.name); continue; }
        const price = row.price === '' || row.price == null ? null : Number(row.price);
        if (price != null && (!isFinite(price) || price < 0)) { missing.push(row.name); continue; }
        prod.price = price;
        applied.push({ id: prod.id, name: prod.name, price });
      }
      saveDb(true);
      return sendJson(res, 200, { ok: true, applied, missing });
    }
    if (p === '/admin/backup' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="tasnima-backup-' + new Date().toISOString().slice(0, 10) + '.json"',
        'Cache-Control': 'no-store',
      });
      return res.end(JSON.stringify(db, null, 2));
    }
    if (p === '/admin/restore' && method === 'POST') {
      const body = await readJsonBody(req, 8 * 1024 * 1024);
      const next = body.db;
      if (!next || !Array.isArray(next.products) || !Array.isArray(next.categories)) return sendJson(res, 400, { error: 'bad_backup' });
      if (!next.owner) next.owner = db.owner;
      // المالك الحالي بيفضل هو المالك دايمًا — الاسترجاع مش بيدي ملكية لحد تاني
      next.owner = db.owner;
      if (!Array.isArray(next.staff)) next.staff = [];
      db = next;
      saveDb(true);
      return sendJson(res, 200, { ok: true, products: db.products.length, orders: (db.orders || []).length });
    }
    return sendJson(res, 404, { error: 'not_found' });
  }

  return sendJson(res, 404, { error: 'not_found' });
}

function cookie(token, req) {
  const secure = (req.headers['x-forwarded-proto'] || '').includes('https');
  return 'tasnima_session=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (60 * 60 * 24 * 30) + (secure ? '; Secure' : '');
}

function slugify(s) {
  return String(s).trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60);
}

/* ------------------------------------------------------------- bootstrap */

function blankDb() {
  return { version: 1, owner: null, staff: [], settings: {}, content: {}, products: [], categories: [], orders: [] };
}

ensureDirs();
loadDb();
SECRET = secret();

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log('تسنيما تعمل على http://localhost:' + PORT);
  });
}

module.exports = { server, loadDb, saveDb, hashPassword, verifyPassword, orderNumber };
