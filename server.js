/* تسنيما - متجر إلكتروني
 * خادم Node بدون أي مكتبات خارجية (يعمل بـ node server.js)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const net = require('net');
const tls = require('tls');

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
  if (p.startsWith('/admin/push')) return 'settings';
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


/* ---------------------------------------------------------------- seo */
const SITE_INFO = {
  name: 'تسنيما',
  tagline: 'إضافة تحلي حياتك',
  facebook: 'https://www.facebook.com/tasnima.eg/',
  youtube: 'https://www.youtube.com/@tasnimaeg',
  whatsapp: '+201508221294',
  image: '/assets/hero-scene.jpg',
};

function siteOrigin(req) {
  const host = String((req && (req.headers['x-forwarded-host'] || req.headers.host)) || '').split(',')[0].trim() || 'localhost';
  const proto = String((req && req.headers['x-forwarded-proto']) || '').split(',')[0].trim() ||
    (/^(localhost|127\.|\[::1\])/.test(host) ? 'http' : 'https');
  return proto + '://' + host;
}
function escAttr(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function escXml(v) {
  return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function absUrl(origin, u) {
  if (!u) return origin + SITE_INFO.image;
  return /^https?:/i.test(u) ? u : origin + u;
}
function clampText(v, n) {
  const t = String(v || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n - 1).trim() + '…' : t;
}

function productLd(p, canonical, origin) {
  const cat = (db.categories.find((c) => c.id === p.category) || {}).name || '';
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: p.name,
    sku: p.id,
    url: canonical,
    image: [absUrl(origin, p.image)],
    description: clampText(p.description || p.short || p.name, 500),
    brand: { '@type': 'Brand', name: SITE_INFO.name },
    inLanguage: 'ar',
  };
  if (cat) ld.category = cat;
  if (p.pages) ld.numberOfPages = Number(p.pages);
  if (p.price != null && isFinite(Number(p.price))) {
    const deal = surpriseState();
    const effective = deal.active ? Math.round(Number(p.price) * (100 - deal.percent) / 100) : Number(p.price);
    ld.offers = {
      '@type': 'Offer',
      url: canonical,
      priceCurrency: 'EGP',
      price: effective.toFixed(2),
      availability: 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition',
      seller: { '@type': 'Organization', name: SITE_INFO.name, url: origin + '/' },
    };
  }
  return ld;
}

function homeLd(origin) {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: SITE_INFO.name,
      alternateName: 'Tasnima',
      url: origin + '/',
      logo: origin + '/assets/logo.jpg',
      description: 'تسنيما: كتب وأنشطة تعليمية وتربوية للأطفال، وبلانرز.',
      sameAs: [SITE_INFO.facebook, SITE_INFO.youtube],
      contactPoint: [{
        '@type': 'ContactPoint',
        telephone: SITE_INFO.whatsapp,
        contactType: 'customer service',
        availableLanguage: ['ar'],
        areaServed: 'EG',
      }],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: SITE_INFO.name,
      url: origin + '/',
      inLanguage: 'ar',
      publisher: { '@type': 'Organization', name: SITE_INFO.name },
    },
  ];
}

function pageSeo(req, rel, urlPath) {
  const origin = siteOrigin(req);
  const query = String(urlPath || '').split('?')[1] || '';
  const clean = rel === '/index.html' ? '/' : rel;
  const base = {
    title: '', description: '', image: origin + SITE_INFO.image, imageAlt: SITE_INFO.name,
    canonical: origin + clean, ogType: 'website', jsonld: [], status: 200, robots: '',
  };
  if (clean === '/product.html') {
    const id = new URLSearchParams(query).get('id') || '';
    const prod = db.products.find((x) => x.id === id && x.published !== false);
    if (!prod) {
      return Object.assign(base, {
        title: 'المنتج مش موجود | ' + SITE_INFO.name,
        description: 'المنتج ده مش موجود أو اتشال.',
        canonical: origin + '/products.html',
        robots: 'noindex,follow',
        status: 404,
      });
    }
    const canonical = origin + '/product.html?id=' + encodeURIComponent(prod.id);
    return Object.assign(base, {
      title: prod.name + ' | ' + SITE_INFO.name,
      description: clampText(prod.short || prod.description || prod.name, 200),
      image: absUrl(origin, prod.image),
      imageAlt: prod.name,
      canonical,
      ogType: 'product',
      jsonld: [productLd(prod, canonical, origin)],
    });
  }
  if (clean === '/') return Object.assign(base, { jsonld: homeLd(origin) });
  if (clean === '/admin.html') return Object.assign(base, { robots: 'noindex,nofollow' });
  return base;
}

function injectSeo(html, seo) {
  const htmlTitle = (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1];
  const htmlDesc = (html.match(/<meta name="description" content="([^"]*)"/i) || [])[1];
  const title = seo.title || (htmlTitle || SITE_INFO.name).trim();
  const description = seo.description || (htmlDesc || '').trim();
  const tags = [
    '<title>' + escAttr(title) + '</title>',
    '<meta name="description" content="' + escAttr(description) + '">',
    '<link rel="canonical" href="' + escAttr(seo.canonical) + '">',
    seo.robots ? '<meta name="robots" content="' + escAttr(seo.robots) + '">' : '',
    '<meta property="og:type" content="' + escAttr(seo.ogType) + '">',
    '<meta property="og:site_name" content="' + escAttr(SITE_INFO.name) + '">',
    '<meta property="og:locale" content="ar_EG">',
    '<meta property="og:title" content="' + escAttr(title) + '">',
    '<meta property="og:description" content="' + escAttr(description) + '">',
    '<meta property="og:url" content="' + escAttr(seo.canonical) + '">',
    '<meta property="og:image" content="' + escAttr(seo.image) + '">',
    '<meta property="og:image:alt" content="' + escAttr(seo.imageAlt || '') + '">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="twitter:title" content="' + escAttr(title) + '">',
    '<meta name="twitter:description" content="' + escAttr(description) + '">',
    '<meta name="twitter:image" content="' + escAttr(seo.image) + '">',
    '<meta name="twitter:image:alt" content="' + escAttr(seo.imageAlt || '') + '">',
  ].filter(Boolean);
  for (const ld of seo.jsonld || []) {
    tags.push('<script type="application/ld+json">' + JSON.stringify(ld).replace(/</g, '\\u003c') + '</script>');
  }
  const stripped = html
    .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
    .replace(/<meta name="description"[^>]*>\s*/gi, '')
    .replace(/<meta name="robots"[^>]*>\s*/gi, '')
    .replace(/<meta property="og:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<meta name="twitter:[^"]*"[^>]*>\s*/gi, '')
    .replace(/<link rel="canonical"[^>]*>\s*/gi, '');
  return stripped.replace('</head>', tags.join('\n') + '\n</head>');
}

function sitemapXml(origin) {
  const pages = ['/', '/products.html', '/about.html', '/contact.html', '/faq.html', '/shipping.html', '/returns.html', '/privacy.html'];
  const urls = [];
  for (const pg of pages) {
    const file = path.join(PUBLIC_DIR, pg === '/' ? 'index.html' : pg.slice(1));
    let lastmod = '';
    try { lastmod = fs.statSync(file).mtime.toISOString().slice(0, 10); } catch (e) {}
    urls.push({ loc: origin + pg, lastmod });
  }
  for (const pr of db.products) {
    if (pr.published === false) continue;
    const lastmod = String(pr.updatedAt || pr.createdAt || '').slice(0, 10);
    urls.push({ loc: origin + '/product.html?id=' + encodeURIComponent(pr.id), lastmod });
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map((u) => '  <url><loc>' + escXml(u.loc) + '</loc>' + (u.lastmod ? '<lastmod>' + escXml(u.lastmod) + '</lastmod>' : '') + '</url>').join('\n') +
    '\n</urlset>\n';
}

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

/* سياسة أمان المحتوى: السكربتات الداخلية بس بالـnonce، الستايلات الإنلاين مسموحة */
function cspFor(nonce) {
  return [
    "default-src 'self'",
    nonce ? "script-src 'self' 'nonce-" + nonce + "'" : "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
  ].join('; ');
}

function sendHtmlPage(req, res, full, rel, urlPath, forceStatus) {
  const raw = fs.readFileSync(full, 'utf8');
  const seo = pageSeo(req, rel, urlPath);
  if (forceStatus === 404) { seo.status = 404; seo.robots = 'noindex,follow'; }
  const injected = injectSeo(raw, seo);
  // مفيش ETag للصفحات: كل رد بياخد nonce جديد، فالصفحة لازم تتبعت كاملة كل مرة
  const nonce = crypto.randomBytes(16).toString('base64');
  const out = Buffer.from(injected.replace(/<script>/g, '<script nonce="' + nonce + '">'), 'utf8');
  const headers = {
    'Content-Type': MIME['.html'],
    'Cache-Control': 'no-cache',
    'Content-Security-Policy': cspFor(nonce),
  };
  const acc = req.headers['accept-encoding'] || '';
  if (out.length > 1024 && /\bbr\b/.test(acc)) {
    headers['Content-Encoding'] = 'br';
    headers['Vary'] = 'Accept-Encoding';
    return send(res, seo.status || 200, zlib.brotliCompressSync(out, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: out.length },
    }), headers);
  }
  if (out.length > 1024 && /\bgzip\b/.test(acc)) {
    headers['Content-Encoding'] = 'gzip';
    headers['Vary'] = 'Accept-Encoding';
    return send(res, seo.status || 200, zlib.gzipSync(out, { level: 6 }), headers);
  }
  return send(res, seo.status || 200, out, headers);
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
      if (fs.existsSync(notFound)) return sendHtmlPage(req, res, notFound, '/404.html', '/404.html', 404);
      return send(res, 404, 'Not found');
    }
    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    const isAsset = rel.startsWith('/assets/') || rel.startsWith('/uploads/');
    const headers = {
      'Content-Type': type,
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (ext === '.html') return sendHtmlPage(req, res, full, rel, urlPath, 0);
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

/* ------------------------------------------------------------ إشعار الطلبات بالإيميل */
/* كل إعدادات البريد من متغيرات البيئة. لو أي واحدة ناقصة، الميزة بتتقفل بهدوء. */
/* عناوين إشعارات الطلبات: من الإعدادات الأول، وبعدها من متغيرات البيئة. ممكن أكتر من عنوان بفاصلة. */
function noticeRecipients() {
  const fromSettings = String((db.settings && db.settings.orderNoticeTo) || '');
  const raw = fromSettings || String(process.env.ORDER_NOTICE_TO || '');
  const list = raw.split(/[,;\s]+/).map((x) => x.trim())
    .filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x));
  return Array.from(new Set(list)).slice(0, 5);
}

function mailConfig() {
  const e = process.env;
  const host = String(e.SMTP_HOST || '').trim();
  const port = parseInt(String(e.SMTP_PORT || ''), 10);
  const user = String(e.SMTP_USER || '').trim();
  const pass = String(e.SMTP_PASS || '');
  const from = String(e.SMTP_FROM || e.ORDER_NOTICE_FROM || user || '').trim();
  const to = noticeRecipients();
  if (!host || !port || !from || !to.length) return null;
  const secure = String(e.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465;
  const fromName = String(e.SMTP_FROM_NAME || '').trim() || 'تسنيما';
  const siteUrl = String(e.SITE_URL || e.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  const replyRaw = String(e.REPLY_TO || '').trim() || String((db.settings && db.settings.email) || '').trim();
  const replyTo = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(replyRaw) ? replyRaw : '';
  return { host, port, user, pass, from, to, secure, fromName, replyTo, siteUrl };
}

function smtpReader(sock) {
  let buf = '';
  const ready = [];
  const waiting = [];
  const pump = () => {
    let again = true;
    while (again) {
      again = false;
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3} /.test(lines[i])) {
          const reply = lines.slice(0, i + 1).join('\n');
          buf = lines.slice(i + 1).join('\r\n');
          const w = waiting.shift();
          if (w) w(reply); else ready.push(reply);
          again = true;
          break;
        }
      }
    }
  };
  sock.on('data', (d) => { buf += d.toString('utf8'); pump(); });
  return () => new Promise((resolve, reject) => {
    if (ready.length) return resolve(ready.shift());
    const t = setTimeout(() => reject(new Error('smtp timeout')), 15000);
    waiting.push((r) => { clearTimeout(t); resolve(r); });
  });
}

function smtpConnect(cfg) {
  return new Promise((resolve, reject) => {
    const opts = { host: cfg.host, port: cfg.port };
    const sock = cfg.secure
      ? tls.connect(Object.assign({ servername: cfg.host }, opts), () => resolve(sock))
      : net.connect(opts, () => resolve(sock));
    sock.setTimeout(20000, () => sock.destroy(new Error('smtp timeout')));
    sock.once('error', reject);
  });
}

function smtpUpgrade(sock, host) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({ socket: sock, servername: host }, () => resolve(s));
    s.once('error', reject);
    s.setTimeout(20000, () => s.destroy(new Error('smtp tls timeout')));
  });
}

/* رسالة multipart/alternative: نص عادي + HTML، باسم مرسل عربي وReply-To وMessage-ID وDate سليمين */
function buildMail(opts) {
  const b64 = (v) => Buffer.from(String(v), 'utf8').toString('base64');
  const wrap = (v) => b64(v).replace(/(.{76})/g, '$1\r\n');
  const encName = (v) => '=?UTF-8?B?' + b64(v) + '?=';
  const addr = String(opts.from || '');
  const domain = (addr.split('@')[1] || 'tasnima.local').replace(/[^a-zA-Z0-9.-]/g, '') || 'tasnima.local';
  const boundary = '----=_Tasnima_' + crypto.randomBytes(8).toString('hex');
  const headers = [
    'From: ' + encName(opts.fromName || 'تسنيما') + ' <' + addr + '>',
    'To: ' + opts.to,
  ];
  if (opts.replyTo) headers.push('Reply-To: ' + opts.replyTo);
  headers.push(
    'Subject: ' + encName(opts.subject),
    'Date: ' + new Date().toUTCString(),
    'Message-ID: <' + crypto.randomBytes(12).toString('hex') + '@' + domain + '>',
    'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="' + boundary + '"',
    'Content-Language: ar',
    'X-Mailer: Tasnima Store'
  );
  const body = [
    '--' + boundary,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(opts.text),
    '--' + boundary,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    wrap(opts.html),
    '--' + boundary + '--',
    '',
  ].join('\r\n');
  return headers.join('\r\n') + '\r\n\r\n' + body;
}

async function smtpSendMail(cfg, message) {
  let sock = await smtpConnect(cfg);
  try {
    let read = smtpReader(sock);
    const need = (reply, codes, what) => {
      const code = parseInt(String(reply).slice(0, 3), 10);
      if (codes.indexOf(code) < 0) throw new Error(what + ' ' + code);
      return code;
    };
    need(await read(), [220], 'greeting');
    sock.write('EHLO tasnima.local\r\n');
    let reply = await read();
    need(reply, [250], 'EHLO');
    if (!cfg.secure && /STARTTLS/i.test(reply)) {
      sock.write('STARTTLS\r\n');
      need(await read(), [220], 'STARTTLS');
      sock = await smtpUpgrade(sock, cfg.host);
      read = smtpReader(sock);
      sock.write('EHLO tasnima.local\r\n');
      need(await read(), [250], 'EHLO2');
    }
    if (cfg.user && cfg.pass) {
      const plain = Buffer.from('\u0000' + cfg.user + '\u0000' + cfg.pass, 'utf8').toString('base64');
      sock.write('AUTH PLAIN ' + plain + '\r\n');
      reply = await read();
      if (parseInt(String(reply).slice(0, 3), 10) !== 235) {
        sock.write('AUTH LOGIN\r\n');
        need(await read(), [334], 'AUTH LOGIN');
        sock.write(Buffer.from(cfg.user, 'utf8').toString('base64') + '\r\n');
        need(await read(), [334], 'user');
        sock.write(Buffer.from(cfg.pass, 'utf8').toString('base64') + '\r\n');
        need(await read(), [235], 'pass');
      }
    }
    sock.write('MAIL FROM:<' + cfg.from + '>\r\n');
    need(await read(), [250], 'MAIL FROM');
    for (const rcpt of cfg.to) {
      sock.write('RCPT TO:<' + rcpt + '>\r\n');
      need(await read(), [250, 251], 'RCPT TO');
    }
    sock.write('DATA\r\n');
    need(await read(), [354], 'DATA');
    sock.write(message.replace(/\r\n\./g, '\r\n..') + '\r\n.\r\n');
    need(await read(), [250], 'end of data');
    sock.write('QUIT\r\n');
    try { await read(); } catch (e) { /* السيرفر ممكن يقفل */ }
    sock.end();
  } catch (e) {
    try { sock.destroy(); } catch (x) { /* متجاهل */ }
    throw e;
  }
}

function orderMailHtml(order, siteUrl) {
  const e = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const money = (n) => (n == null ? 'يتأكد' : String(Math.round(n)) + ' ج.م');
  const row = (k, v) => (v ? '<tr><td style="padding:5px 0;color:#6B594C;font-size:14px;width:34%">' + e(k) + '</td><td style="padding:5px 0;color:#4D3E35;font-size:14px;font-weight:bold">' + e(v) + '</td></tr>' : '');
  const items = (order.items || []).map((it) => '<tr>' +
    '<td style="padding:7px 0;border-bottom:1px solid #F0E4D6;color:#4D3E35;font-size:14px">' + e(it.name) + ' × ' + e(it.qty) + '</td>' +
    '<td style="padding:7px 0;border-bottom:1px solid #F0E4D6;color:#4D3E35;font-size:14px;text-align:left">' + (it.price == null ? 'السعر يتأكد' : money(it.price * it.qty)) + '</td>' +
    '</tr>').join('');
  const totalRow = (k, v, strong) => '<tr><td style="padding:6px 0;color:' + (strong ? '#4D3E35' : '#6B594C') + ';font-size:' + (strong ? '16px' : '14px') + ';font-weight:' + (strong ? 'bold' : 'normal') + '">' + e(k) + '</td>' +
    '<td style="padding:6px 0;text-align:left;color:' + (strong ? '#A15B42' : '#4D3E35') + ';font-size:' + (strong ? '16px' : '14px') + ';font-weight:bold">' + e(v) + '</td></tr>';
  const fee = order.shippingFee ? money(order.shippingFee) + (order.shippingZone && order.shippingZone.eta ? ' (' + order.shippingZone.eta + ')' : '') : 'بدون';
  return '<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>طلب جديد ' + e(order.number) + '</title></head>' +
    '<body style="margin:0;padding:0;background:#FAF5EC">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF5EC;padding:22px 10px"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFDFA;border:1px solid #EBCFBE;border-radius:18px;overflow:hidden;font-family:Tahoma,Arial,sans-serif">' +
    '<tr><td style="background:#B96F54;padding:16px 20px;color:#ffffff;font-size:17px;font-weight:bold">تسنيما · طلب جديد</td></tr>' +
    '<tr><td style="padding:18px 20px 6px">' +
    '<p style="margin:0 0 12px;color:#4D3E35;font-size:15px">وصل طلب جديد رقم <b style="color:#A15B42">' + e(order.number) + '</b></p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
    row('الاسم', order.name) + row('الموبايل', order.phone) + row('المنطقة', order.governorate) +
    row('العنوان', order.address) + row('طريقة الدفع', order.paymentMethod === 'transfer' ? 'تحويل مسبق' : 'دفع عند الاستلام') +
    row('ملاحظات', order.notes) +
    '</table>' +
    '<h3 style="margin:18px 0 6px;color:#4D3E35;font-size:15px">المنتجات</h3>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' + items + '</table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px">' +
    (order.discountAmount ? totalRow('الخصم', '- ' + money(order.discountAmount)) : '') +
    totalRow('الشحن', fee) + totalRow('الإجمالي', money(order.total), true) +
    '</table>' +
    (siteUrl ? '<p style="margin:18px 0 4px"><a href="' + e(siteUrl) + '/admin.html" style="display:inline-block;background:#6D795D;color:#ffffff;text-decoration:none;padding:11px 20px;border-radius:100px;font-size:14px;font-weight:bold">افتحي الطلب في لوحة التحكم</a></p>' : '') +
    '</td></tr>' +
    '<tr><td style="padding:12px 20px;background:#F6EBDD;color:#6B594C;font-size:12px">رسالة تلقائية من موقع تسنيما.</td></tr>' +
    '</table></td></tr></table></body></html>';
}

async function notifyNewOrder(order) {
  const cfg = mailConfig();
  if (!cfg) return; // مفيش إعدادات بريد: الإشعار مقفول
  const money = (n) => (n == null ? 'يتأكد' : String(Math.round(n)) + ' ج.م');
  const lines = [
    'طلب جديد من موقع تسنيما',
    '',
    'رقم الطلب: ' + order.number,
    'الاسم: ' + order.name,
    'الموبايل: ' + order.phone,
    'المنطقة: ' + (order.governorate || '-'),
  ];
  if (order.address) lines.push('العنوان: ' + order.address);
  lines.push('', 'المنتجات:');
  for (const it of order.items || []) {
    lines.push('- ' + it.name + ' × ' + it.qty + (it.price == null ? ' (السعر يتأكد)' : ' = ' + money(it.price * it.qty)));
  }
  if (order.discountAmount) lines.push('', 'الخصم: - ' + money(order.discountAmount));
  const fee = order.shippingFee ? money(order.shippingFee) + (order.shippingZone && order.shippingZone.eta ? ' (' + order.shippingZone.eta + ')' : '') : 'بدون';
  lines.push('الشحن: ' + fee);
  lines.push('الإجمالي: ' + money(order.total));
  lines.push('الدفع: ' + (order.paymentMethod === 'transfer' ? 'تحويل مسبق' : 'دفع عند الاستلام'));
  if (order.notes) lines.push('ملاحظات: ' + order.notes);
  lines.push('', cfg.siteUrl ? 'افتحي الطلب من لوحة التحكم: ' + cfg.siteUrl + '/admin.html' : 'افتحي الطلب من لوحة التحكم: /admin.html');
  const subject = 'طلب جديد ' + order.number + ' — تسنيما';
  await smtpSendMail(cfg, buildMail({
    from: cfg.from,
    fromName: cfg.fromName,
    to: cfg.to.join(', '),
    replyTo: cfg.replyTo,
    subject: subject,
    text: lines.join('\n'),
    html: orderMailHtml(order, cfg.siteUrl),
  }));
}

/* ------------------------------------------------------------ إشعارات الويب (Web Push) */
/* مفاتيح VAPID بتيجي من متغيرات البيئة بس. لو مش موجودة، الإشعارات مقفولة بهدوء. */
function vapidConfig() {
  const e = process.env;
  const pub = String(e.VAPID_PUBLIC_KEY || '').trim();
  const priv = String(e.VAPID_PRIVATE_KEY || '').trim();
  if (!pub || !priv) return null;
  const subject = String(e.VAPID_SUBJECT || '').trim() || 'mailto:orders@tasnima.local';
  return { pub, priv, subject };
}

function pushSubs() {
  return Array.isArray(db.pushSubs) ? db.pushSubs.filter((x) => x && x.endpoint && x.keys) : [];
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/* تشفير الرسالة حسب RFC 8291 (aes128gcm) */
function pushEncrypt(sub, text) {
  const uaPublic = Buffer.from(sub.keys.p256dh, 'base64url');
  const authSecret = Buffer.from(sub.keys.auth, 'base64url');
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, authSecret,
    Buffer.concat([Buffer.from('WebPush: info\u0000', 'utf8'), uaPublic, asPublic]), 32));
  const salt = crypto.randomBytes(16);
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\u0000', 'utf8'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\u0000', 'utf8'), 12));
  const cipher = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const enc = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(text, 'utf8'), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const rs = Buffer.alloc(4);
  rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, enc]);
}

/* توقيع VAPID (RFC 8292) */
function vapidHeaders(endpoint, cfg) {
  const aud = new URL(endpoint).origin;
  const head = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const body = b64url(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: cfg.subject }));
  const input = head + '.' + body;
  const raw = Buffer.from(cfg.pub, 'base64url');
  const key = crypto.createPrivateKey({
    key: { kty: 'EC', crv: 'P-256', x: b64url(raw.slice(1, 33)), y: b64url(raw.slice(33, 65)), d: cfg.priv },
    format: 'jwk',
  });
  const sig = crypto.sign('sha256', Buffer.from(input, 'utf8'), { key, dsaEncoding: 'ieee-p1363' });
  return {
    Authorization: 'vapid t=' + input + '.' + b64url(sig) + ', k=' + cfg.pub,
    'Crypto-Key': 'p256ecdsa=' + cfg.pub,
  };
}

async function pushSend(sub, cfg, payload) {
  const body = pushEncrypt(sub, JSON.stringify(payload));
  const headers = Object.assign(vapidHeaders(sub.endpoint, cfg), {
    'Content-Encoding': 'aes128gcm',
    'Content-Type': 'application/octet-stream',
    TTL: '86400',
    Urgency: 'high',
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', headers, body, signal: ctrl.signal });
    return r.status;
  } finally {
    clearTimeout(timer);
  }
}

async function pushToAll(payload) {
  const cfg = vapidConfig();
  if (!cfg) return 0;
  const subs = pushSubs();
  if (!subs.length) return 0;
  let sent = 0;
  const gone = [];
  for (const sub of subs) {
    try {
      const status = await pushSend(sub, cfg, payload);
      if (status === 404 || status === 410) gone.push(sub.endpoint);
      else if (status >= 200 && status < 300) sent++;
      else console.error('[push] status ' + status);
    } catch (e) {
      console.error('[push] ' + (e && e.message ? e.message : e));
    }
  }
  if (gone.length) {
    db.pushSubs = pushSubs().filter((x) => gone.indexOf(x.endpoint) < 0);
    saveDb();
  }
  return sent;
}

async function notifyNewOrderPush(order) {
  const cfg = vapidConfig();
  if (!cfg || !pushSubs().length) return;
  const count = (order.items || []).reduce((n, it) => n + (it.qty || 1), 0);
  const ar = (v) => String(v).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  const countText = count === 1 ? 'منتج واحد' : count === 2 ? 'منتجين' : ar(count) + (count <= 10 ? ' منتجات' : ' منتج');
  const total = order.total == null ? 'الإجمالي يتأكد' : ar(Math.round(order.total)) + ' ج.م';
  await pushToAll({
    title: 'طلب جديد ' + order.number,
    body: (order.name || 'عميل') + ' — ' + countText + ' — ' + total,
    url: '/admin.html?order=' + order.id,
    tag: order.number,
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

/* مناطق الشحن وأسعارها — قابلة للتعديل من لوحة التحكم */
const DEFAULT_SHIPPING_ZONES = [
  { id: 'alex-abuqir-moharam', label: 'الإسكندرية: من أبو قير حتى محرم بك', fee: 45, eta: 'نفس اليوم', note: '' },
  { id: 'alex-wardian-kilo21', label: 'الإسكندرية: من الورديان حتى الكيلو ٢١', fee: 50, eta: 'نفس اليوم', note: '' },
  { id: 'alex-abuqir-maamoura', label: 'أبو قير والمعمورة والإصلاح وطوسون', fee: 50, eta: '٤٨ ساعة', note: '' },
  { id: 'alex-awayed-mahmoudia', label: 'العوايد والمحمودية', fee: 50, eta: 'نفس اليوم', note: '' },
  { id: 'alex-abis-bridge', label: 'أبيس حتى أول الكوبري', fee: 50, eta: 'نفس اليوم', note: '' },
  { id: 'alex-outskirts', label: 'أطراف الإسكندرية (أبيس ١–١٠، العوايد، خورشيد، المراغي، أبو ثلاث، الكنج، عبد القادر، العامرية، البرج)', fee: 70, eta: '٧٢ ساعة', note: 'التغطية يومين في الأسبوع' },
  { id: 'cairo-giza', label: 'القاهرة والجيزة', fee: 80, eta: '٤٨ ساعة', note: '' },
  { id: 'new-cities', label: 'المدن الجديدة وأطراف القاهرة', fee: 95, eta: '٧٢ ساعة', note: '' },
  { id: 'delta-canal', label: 'مدن الدلتا والقناة', fee: 85, eta: '٧٢–٩٦ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'north-coast', label: 'الساحل الشمالي', fee: 100, eta: '٧٢–٩٦ ساعة', note: '' },
  { id: 'minya-fayoum-beniseuf', label: 'المنيا والفيوم وبني سويف', fee: 105, eta: '٧٢–١٢٠ ساعة', note: '' },
  { id: 'asyut-sohag-qena-luxor', label: 'أسيوط وسوهاج وقنا والأقصر', fee: 115, eta: '٧٢–١٢٠ ساعة', note: '' },
  { id: 'aswan', label: 'أسوان', fee: 140, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'red-sea', label: 'البحر الأحمر', fee: 190, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'matrouh', label: 'مرسى مطروح', fee: 165, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'north-sinai', label: 'شمال سيناء', fee: 175, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'south-sinai', label: 'جنوب سيناء', fee: 180, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
  { id: 'new-valley', label: 'الوادي الجديد', fee: 210, eta: '٧٢–١٦٨ ساعة', note: 'من وصول الشحنة لفرع المحافظة' },
];

function shippingZones() {
  const z = db.settings && db.settings.shippingZones;
  return Array.isArray(z) && z.length ? z : DEFAULT_SHIPPING_ZONES;
}

/* المفاجأة: خصم في يوم محدد بتوقيت القاهرة */
function cairoDate() {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  } catch (e) {
    return new Date().toISOString().slice(0, 10);
  }
}
function surpriseState() {
  const st = db.settings || {};
  const date = String(st.surpriseDate || '2026-12-23').slice(0, 10);
  const percent = Math.max(0, Math.min(90, Number(st.surprisePercent == null ? 25 : st.surprisePercent) || 0));
  const enabled = st.surpriseEnabled == null ? true : !!st.surpriseEnabled;
  const today = cairoDate();
  return {
    enabled,
    early: !!st.surpriseEarly,
    date,
    percent,
    today,
    active: enabled && percent > 0 && today === date,
  };
}

function publicSettings() {
  const s = db.settings || {};
  return {
    brand: 'تسنيما',
    slogan: 'إضافة تحلي حياتك',
    countdownTarget: s.countdownTarget || '2026-12-23T00:00:00+02:00',
    surpriseEnabled: s.surpriseEnabled == null ? true : !!s.surpriseEnabled,
    whatsapp: s.whatsapp || '',
    phone: s.phone || '',
    email: s.email || '',
    facebook: s.facebook || '',
    youtube: s.youtube || '',
    instagram: s.instagram || '',
    tiktok: s.tiktok || '',
    address: s.address || '',
    shippingMethods: s.shippingMethods || [],
    shippingZones: shippingZones(),
    surprise: surpriseState(),
    freeShippingNote: s.freeShippingNote || '',
    ownerSetup: !!db.owner,
  };
}

/* الإعدادات زي ما لوحة التحكم لازم تشوفها: القيم المحفوظة فوق القيم الافتراضية في الكود */
function adminSettings() {
  const s = db.settings || {};
  return Object.assign({}, s, {
    countdownTarget: s.countdownTarget || '2026-12-23T00:00:00+02:00',
    shippingZones: shippingZones(),
    surpriseEnabled: s.surpriseEnabled == null ? true : !!s.surpriseEnabled,
    surpriseEarly: !!s.surpriseEarly,
    surpriseDate: String(s.surpriseDate || '2026-12-23').slice(0, 10),
    surprisePercent: s.surprisePercent == null ? 25 : s.surprisePercent,
    whatsapp: s.whatsapp || '201508221294',
    orderNoticeTo: s.orderNoticeTo || String(process.env.ORDER_NOTICE_TO || '').trim(),
    facebook: s.facebook || 'https://www.facebook.com/tasnima.eg/',
  });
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
    surpriseReveal: c.surpriseReveal || ('خصم ' + String(surpriseState().percent).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]) + '٪ على كل المنتجات النهاردة بس'),
    surpriseContent: (surpriseState().early || surpriseState().active) ? (c.surpriseContent || '') : '',
    surpriseUnlocked: (surpriseState().early || surpriseState().active),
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
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  const p = url.pathname;

  try {
    if (p.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    if (p === '/favicon.ico') {
      const ico = path.join(PUBLIC_DIR, 'assets', 'icon-192.png');
      if (fs.existsSync(ico)) return send(res, 200, fs.readFileSync(ico), { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return send(res, 404, '');
    }
    if (p === '/robots.txt') {
      const body = 'User-agent: *\nAllow: /\n\nSitemap: ' + siteOrigin(req) + '/sitemap.xml\n';
      return send(res, 200, Buffer.from(body, 'utf8'), { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
    }
    if (p === '/sitemap.xml') {
      return send(res, 200, Buffer.from(sitemapXml(siteOrigin(req)), 'utf8'), { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=300' });
    }
    if (p.startsWith('/admin')) {
      // serve the dashboard shell; access control happens on the API side
      return serveStatic(req, res, '/admin.html');
    }
    return serveStatic(req, res, p + (url.search || ''));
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
    const address = String(body.address || '').trim();
    const zones = shippingZones();
    const zone = zones.find((z) => z.id === String(body.zone || '').trim()) || null;
    const governorate = zone ? zone.label : String(body.governorate || '').trim();
    const items = Array.isArray(body.items) ? body.items : [];
    if (name.length < 3) errs.push('name');
    if (!/^[0-9+\s-]{8,20}$/.test(phone)) errs.push('phone');
    if (!items.length) errs.push('items');
    const clean = [];
    const deal = surpriseState();
    for (const it of items) {
      const prod = db.products.find((x) => x.id === it.id && x.published !== false);
      if (!prod) continue;
      const qty = Math.max(1, Math.min(50, parseInt(it.qty, 10) || 1));
      const listPrice = prod.price == null ? null : Number(prod.price);
      const price = listPrice == null ? null : (deal.active ? Math.round(listPrice * (100 - deal.percent) / 100) : listPrice);
      clean.push({ id: prod.id, name: prod.name, type: prod.type, price, listPrice, qty });
    }
    if (!clean.length) errs.push('items');
    const hasPrinted = clean.some((c) => c.type === 'printed' || c.type === 'both');
    if (hasPrinted) {
      if (!zone && governorate.length < 2) errs.push('zone');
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
      discountPercent: deal.active ? deal.percent : 0,
      discountAmount: deal.active ? clean.reduce((n, c) => n + ((c.listPrice == null || c.price == null ? 0 : (c.listPrice - c.price) * c.qty)), 0) : 0,
      shippingZone: zone ? { id: zone.id, label: zone.label, fee: Number(zone.fee), eta: zone.eta || '' } : null,
      shippingFee: hasPrinted && zone ? Number(zone.fee) : 0,
      total: hasUnpriced || (hasPrinted && !zone) ? null : subtotal + (hasPrinted && zone ? Number(zone.fee) : 0),
    };
    db.orders.unshift(order);
    saveDb();
    sendJson(res, 201, { ok: true, order: { number: order.number, id: order.id, subtotal: order.subtotal, total: order.total, count: clean.reduce((n, c) => n + c.qty, 0) } });
    // الإشعار بعد رد الطلب، عشان أي بطء في البريد ما يعطلش العميل
    setImmediate(() => {
      notifyNewOrder(order).catch((e) => console.error('[order-mail] ' + (e && e.message ? e.message : e)));
      notifyNewOrderPush(order).catch((e) => console.error('[order-push] ' + (e && e.message ? e.message : e)));
    });
    return;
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
    if (p === '/admin/push/status' && method === 'GET') {
      const cfg = vapidConfig();
      return sendJson(res, 200, { enabled: !!cfg, publicKey: cfg ? cfg.pub : '', count: pushSubs().length });
    }
    if (p === '/admin/push/subscribe' && method === 'POST') {
      const body = await readJsonBody(req, 16 * 1024);
      const sub = body && body.subscription;
      if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return sendJson(res, 400, { error: 'bad_subscription' });
      if (!/^https:\/\//.test(String(sub.endpoint))) return sendJson(res, 400, { error: 'bad_endpoint' });
      const list = pushSubs().filter((x) => x.endpoint !== sub.endpoint);
      list.push({
        endpoint: String(sub.endpoint).slice(0, 700),
        keys: { p256dh: String(sub.keys.p256dh).slice(0, 200), auth: String(sub.keys.auth).slice(0, 100) },
        addedAt: new Date().toISOString(),
        ua: String(req.headers['user-agent'] || '').slice(0, 160),
      });
      db.pushSubs = list.slice(-20);
      saveDb();
      return sendJson(res, 200, { ok: true, count: db.pushSubs.length });
    }
    if (p === '/admin/push/unsubscribe' && method === 'POST') {
      const body = await readJsonBody(req, 8 * 1024);
      const endpoint = String((body && body.endpoint) || '');
      db.pushSubs = pushSubs().filter((x) => x.endpoint !== endpoint);
      saveDb();
      return sendJson(res, 200, { ok: true, count: db.pushSubs.length });
    }
    if (p === '/admin/push/test' && method === 'POST') {
      if (!vapidConfig()) return sendJson(res, 400, { error: 'push_disabled' });
      const sent = await pushToAll({
        title: 'إشعار تجريبي من تسنيما',
        body: 'لو وصلتك الرسالة دي، يبقى إشعارات الطلبات شغالة على الجهاز ده.',
        url: '/admin.html',
        tag: 'test-' + Date.now(),
      });
      return sendJson(res, 200, { ok: true, sent });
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
      if (can(actor, 'settings')) out.settings = adminSettings();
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
      if (body.settings && Array.isArray(body.settings.shippingZones)) {
        body.settings.shippingZones = body.settings.shippingZones.map((z) => ({
          id: String(z.id || '').slice(0, 40) || 'z-' + crypto.randomBytes(3).toString('hex'),
          label: String(z.label || '').trim().slice(0, 140),
          fee: z.fee == null || z.fee === '' ? null : Math.max(0, Number(z.fee)),
          eta: String(z.eta || '').trim().slice(0, 40),
          note: String(z.note || '').trim().slice(0, 140),
        })).filter((z) => z.label);
      }
      if (body.settings) {
        if (body.settings.surpriseDate != null) {
          const d = String(body.settings.surpriseDate).slice(0, 10);
          body.settings.surpriseDate = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '2026-12-23';
        }
        if (body.settings.surprisePercent != null) body.settings.surprisePercent = Math.max(0, Math.min(90, Number(body.settings.surprisePercent) || 0));
        if (body.settings.orderNoticeTo != null) {
          body.settings.orderNoticeTo = String(body.settings.orderNoticeTo).split(/[,;\s]+/)
            .map((x) => x.trim()).filter((x) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(x))
            .slice(0, 5).join(', ').slice(0, 300);
        }
      }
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
      if (typeof body.digitalSent === 'boolean') {
        order.digitalSent = body.digitalSent;
        order.digitalSentAt = body.digitalSent ? new Date().toISOString() : null;
      }
      if (body.prices && typeof body.prices === 'object' && can(actor, 'prices')) {
        order.items.forEach((it) => {
          if (body.prices[it.id] != null) it.price = Number(body.prices[it.id]);
        });
        const hasUnpriced = order.items.some((it) => it.price == null);
        order.hasUnpriced = hasUnpriced;
        order.subtotal = hasUnpriced ? null : order.items.reduce((s, it) => s + it.price * it.qty, 0);
        order.total = hasUnpriced ? null : order.subtotal + (order.shippingFee || 0);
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
      const head = ['رقم الطلب', 'التاريخ', 'الاسم', 'الموبايل', 'منطقة الشحن', 'العنوان', 'المنتجات', 'عدد القطع', 'المنتجات (ج.م)', 'الشحن (ج.م)', 'الإجمالي (ج.م)', 'الحالة', 'الدفع', 'طريقة الدفع', 'ملاحظات'];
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
          o.shippingFee == null ? 0 : o.shippingFee,
          o.total == null ? 'يتأكد' : o.total,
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
