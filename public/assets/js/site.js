/* تسنيما — منطق الموقع المشترك */
(function () {
  'use strict';
  const CART_KEY = 'tasnima_cart_v1';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* صورة مصغّرة للشبكة (نفس النسبة والمقاس، ملف أصغر) */
  const THUMB_RE = /^\/assets\/covers\/([^/]+)\.(?:jpe?g|png)$/i;
  function thumbUrl(u) {
    const s = String(u || '');
    const m = s.match(THUMB_RE);
    return m ? '/assets/covers/thumb/' + m[1] + '.webp' : s;
  }
  /* الاسم الأول بس، وفاضي لو الاسم مش موجود — عشان مفيش «يا» متعلقة في الهوا */
  function firstName(v) {
    const s = String(v || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    const first = s.split(' ')[0];
    return first.length >= 2 ? first : s;
  }

  function thumbFallbackAttr(u) {
    const m = String(u || '').match(THUMB_RE);
    return m ? ' data-fallback="/assets/covers/thumb/' + m[1] + '.jpg"' : '';
  }

  /* صورة بديلة لو الأصل مش موجود — بدون onerror إنلاين عشان CSP */
  document.addEventListener('error', (e) => {
    const el = e.target;
    if (el && el.tagName === 'IMG' && el.dataset && el.dataset.fallback) {
      const f = el.dataset.fallback;
      delete el.dataset.fallback;
      el.src = f;
    }
  }, true);

  /* ---------------- state ---------------- */
  const state = { site: null, products: [], categories: [], settings: {}, content: {} };

  function api(path, opts) {
    return fetch('/api' + path, Object.assign({ headers: { 'Content-Type': 'application/json' } }, opts || {}))
      .then((r) => r.json().then((j) => ({ ok: r.ok, status: r.status, data: j })));
  }

  function dealState() {
    const d = (state.settings && state.settings.surprise) || {};
    return { active: !!d.active, percent: Number(d.percent || 0) };
  }
  function arNum(n) {
    return String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[d]);
  }
  function dealLabel() {
    const d = (state.settings && state.settings.surprise) || {};
    const raw = String(d.date || '2026-12-23');
    let when = '٢٣ ديسمبر';
    try {
      when = new Date(raw + 'T12:00:00').toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
    } catch (e) {}
    return 'خصم ' + when;
  }
  function salePrice(p) {
    const d = dealState();
    if (!d.active || p.price == null) return null;
    return Math.round(Number(p.price) * (100 - d.percent) / 100);
  }
  function priceHtml(p) {
    if (p.price == null) return '<span class="price price--ask">السعر يتأكد قبل الشحن</span>';
    const sale = salePrice(p);
    if (sale == null) return '<span class="price">' + money(p.price) + '</span>';
    return '<span class="price"><s class="price--old">' + money(p.price) + '</s><span class="price--sale">' + money(sale) + '</span></span>';
  }

  function money(n) {
    if (n == null) return null;
    const v = Number(n);
    return v.toLocaleString('ar-EG', { maximumFractionDigits: 0 }) + ' ج.م';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------------- cart ---------------- */
  function readCart() {
    try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; } catch (e) { return []; }
  }
  function writeCart(items) {
    localStorage.setItem(CART_KEY, JSON.stringify(items));
    paintCartCount();
  }
  function cartCount() { return readCart().reduce((s, i) => s + i.qty, 0); }
  function paintCartCount() {
    const n = cartCount();
    $$('[data-cart-count]').forEach((el) => {
      el.textContent = n;
      el.classList.toggle('on', n > 0);
    });
  }
  function addToCart(id, qty) {
    const items = readCart();
    const found = items.find((i) => i.id === id);
    if (found) found.qty = Math.min(50, found.qty + (qty || 1));
    else items.push({ id: id, qty: Math.min(50, qty || 1) });
    writeCart(items);
    celebrate();
    toast('تمت الإضافة للسلة ✦');
  }
  function setQty(id, qty) {
    const items = readCart();
    const it = items.find((i) => i.id === id);
    if (!it) return;
    it.qty = Math.max(1, Math.min(50, qty));
    writeCart(items);
  }
  function removeItem(id) {
    writeCart(readCart().filter((i) => i.id !== id));
  }

  /* ---------------- feedback ---------------- */
  function toast(msg) {
    let t = $('.toast');
    if (!t) {
      t = document.createElement('div');
      t.className = 'toast';
      t.innerHTML = '<svg viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg><span></span>';
      document.body.appendChild(t);
    }
    $('span', t).textContent = msg;
    requestAnimationFrame(() => t.classList.add('on'));
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('on'), 2400);
  }

  function celebrate() {
    if (reduceMotion) return;
    const wrap = document.createElement('div');
    wrap.className = 'confetti';
    const colors = ['#B96F54', '#9FAA91', '#E8C4B4', '#F4E1D5', '#7E8C6F'];
    for (let i = 0; i < 22; i++) {
      const p = document.createElement('i');
      p.style.insetInlineStart = Math.random() * 100 + 'vw';
      p.style.insetBlockStart = '-20px';
      p.style.background = colors[i % colors.length];
      p.style.animationDuration = 1.4 + Math.random() * 0.9 + 's';
      p.style.animationDelay = Math.random() * 0.25 + 's';
      p.style.borderRadius = Math.random() > 0.5 ? '50%' : '2px';
      wrap.appendChild(p);
    }
    document.body.appendChild(wrap);
    setTimeout(() => wrap.remove(), 2800);
  }

  /* ---------------- contact ---------------- */
  // بيانات التواصل الرسمية. بتستخدم لو الإعدادات في لوحة التحكم فاضية.
  const CONTACT_WA = '201508221294';
  const CONTACT_WA_TEXT = '\u0660\u0661\u0665\u0660\u0668\u0662\u0662\u0661\u0662\u0669\u0664';
  const CONTACT_FB = 'https://www.facebook.com/tasnima.eg/';
  function waDigits() {
    const raw = String((state.settings && state.settings.whatsapp) || CONTACT_WA);
    return raw.replace(/[^0-9]/g, '') || CONTACT_WA;
  }
  function waLink(text) {
    return 'https://wa.me/' + waDigits() + (text ? '?text=' + encodeURIComponent(text) : '');
  }
  function fbLink() {
    return String((state.settings && state.settings.facebook) || CONTACT_FB);
  }

  /* ---------------- icons ---------------- */
  const ICONS = {
    book: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M19 18v3H6.5"/></svg>',
    speech: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 1 1-3.2-6.4"/><path d="M8 11h.01M12 11h.01M16 11h.01"/></svg>',
    brain: '<svg viewBox="0 0 24 24"><path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-1 5.8V16a3 3 0 0 0 4 2.8V4z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 1 5.8V16a3 3 0 0 1-4 2.8V4z"/></svg>',
    heart: '<svg viewBox="0 0 24 24"><path d="M20.8 5.6a5 5 0 0 0-7.1 0L12 7.3l-1.7-1.7a5 5 0 1 0-7.1 7.1L12 21.5l8.8-8.8a5 5 0 0 0 0-7.1z"/></svg>',
    sparkle: '<svg viewBox="0 0 24 24"><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/></svg>',
    palette: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.7-.9 1.7-1.8 0-1.6 1-2.4 2.3-2.4H18a3 3 0 0 0 3-3 9 9 0 0 0-9-8.8z"/><circle cx="8" cy="10" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="15.5" cy="10" r="1"/></svg>',
    calendar: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10h18"/></svg>',
    moon: '<svg viewBox="0 0 24 24"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>',
    gift: '<svg viewBox="0 0 24 24"><rect x="3" y="8" width="18" height="13" rx="2"/><path d="M3 12h18M12 8v13"/><path d="M12 8S10 3 7.5 4.5 9 8 12 8zM12 8s2-5 4.5-3.5S15 8 12 8z"/></svg>',
    truck: '<svg viewBox="0 0 24 24"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg>',
    shield: '<svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.4 3 8 7 9 4-1 7-4.6 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg>',
    cash: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
    star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/></svg>',
    cart: '<svg viewBox="0 0 24 24"><path d="M3 4h2l2.4 11.2a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6"/><circle cx="10" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>',
    facebook: '<svg viewBox="0 0 24 24"><path d="M14 9h3V6h-3c-2.2 0-4 1.8-4 4v2H7v3h3v7h3v-7h3l1-3h-4v-2c0-.6.4-1 1-1z"/></svg>',
    youtube: '<svg viewBox="0 0 24 24"><path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3z"/></svg>',
    whatsapp: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 0 0-8.6 15L2 22l5.1-1.3A10 10 0 1 0 12 2zm5.3 14.1c-.2.6-1.2 1.2-1.7 1.2-.5.1-1 .1-1.7-.1a11 11 0 0 1-5.6-4.9c-.4-.7-.6-1.4-.4-2 .1-.5.6-1.2 1-1.4.3-.1.6-.1.8 0l1 1.8c.1.3 0 .5-.1.7l-.5.6c-.1.2-.2.4 0 .6a8 8 0 0 0 2.9 2.5c.3.1.5 0 .6-.1l.7-.8c.2-.2.4-.2.6-.1l1.7 1c.2.1.2.4.1.7z"/></svg>',
    mail: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>',
    phone: '<svg viewBox="0 0 24 24"><path d="M5 3h3l2 5-2 1.5a12 12 0 0 0 5.5 5.5L15 13l5 2v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 3 5.2 2 2 0 0 1 5 3z"/></svg>',
    pin: '<svg viewBox="0 0 24 24"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.6"/></svg>',
  };
  // أيقونة واتساب ملوّنة للهيدر (الأصل مرسوم للتعبئة)
  const WA_ICON = ICONS.whatsapp.replace('<svg ', '<svg style="fill:var(--sage-d);stroke:none" ');

  /* ---------------- header / footer ---------------- */
  const NAV = [
    { href: '/', label: 'الرئيسية' },
    { href: '/products.html', label: 'جميع المنتجات' },
    { href: '/about.html', label: 'من نحن' },
    { href: '/faq.html', label: 'الأسئلة الشائعة' },
    { href: '/contact.html', label: 'تواصل معنا' },
  ];

  function mountHeader() {
    const host = $('[data-header]');
    if (!host) return;
    const path = location.pathname === '/index.html' ? '/' : location.pathname;
    host.innerHTML = `
      <div class="topbar">${esc(state.content.topbar || 'الدفع عند الاستلام · شحن لكل محافظات مصر · معاينة قبل الدفع')}</div>
      <header class="header" id="siteHeader">
        <div class="wrap header__inner">
          <a class="brand" href="/" aria-label="تسنيما - الرئيسية">
            <img src="/assets/logo-sm.webp" data-fallback="/assets/logo-sm.jpg" alt="شعار تسنيما" width="52" height="52" decoding="async">
          </a>
          <nav class="nav" id="mainNav">
            ${NAV.map((n) => `<a href="${n.href}" class="${path === n.href ? 'is-active' : ''}">${n.label}</a>`).join('')}
          </nav>
          <div class="header__actions">
            <a class="icon-btn" href="${esc(waLink())}" target="_blank" rel="noopener" aria-label="تواصل معنا على واتساب">
              ${WA_ICON}
            </a>
            <a class="icon-btn" href="/cart.html" aria-label="سلة المشتريات">
              ${ICONS.cart}
              <span class="cart-count" data-cart-count>0</span>
            </a>
            <button class="burger" id="burger" aria-label="القائمة" aria-expanded="false">
              <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>
            </button>
          </div>
        </div>
      </header>`;
    const burger = $('#burger');
    const nav = $('#mainNav');
    if (burger && nav) {
      burger.addEventListener('click', () => {
        const open = nav.classList.toggle('open');
        burger.setAttribute('aria-expanded', open ? 'true' : 'false');
        document.body.classList.toggle('no-scroll', open);
      });
      $$('a', nav).forEach((a) => a.addEventListener('click', () => {
        nav.classList.remove('open');
        document.body.classList.remove('no-scroll');
      }));
    }
    const header = $('#siteHeader');
    window.addEventListener('scroll', () => {
      if (header) header.classList.toggle('is-stuck', window.scrollY > 8);
    }, { passive: true });
    paintCartCount();
  }

  function mountFooter() {
    const host = $('[data-footer]');
    if (!host) return;
    const s = state.settings;
    const social = [
      { icon: ICONS.facebook, href: fbLink(), label: 'صفحة تسنيما على فيسبوك' },
      s.youtube ? { icon: ICONS.youtube, href: s.youtube, label: 'يوتيوب' } : '',
      s.instagram ? { icon: ICONS.facebook, href: s.instagram, label: 'إنستجرام' } : '',
    ].filter(Boolean);
    host.innerHTML = `
      <footer class="footer">
        <div class="wrap footer__grid">
          <div class="footer__brand">
            <img src="/assets/logo-sm.webp" data-fallback="/assets/logo-sm.jpg" alt="تسنيما" width="160" height="160" loading="lazy" decoding="async">
            <p style="font-family:var(--head);font-size:1.05rem;color:#fff;margin:0 0 6px">تسنيما… إضافة تحلي حياتك</p>
            <p class="small" style="opacity:.8;margin:0">كتب وأنشطة تعليمية وتربوية للأطفال، وبلانرز بتنظيم حياتك.</p>
            ${social.length ? `<div class="footer__social">${social.map((x) => `<a href="${esc(x.href)}" target="_blank" rel="noopener" aria-label="${x.label}">${x.icon}</a>`).join('')}</div>` : ''}
          </div>
          <div>
            <h4>تسوّقي</h4>
            <ul>
              <li><a href="/products.html">جميع المنتجات</a></li>
              <li><a href="/products.html?type=printed">المنتجات المطبوعة</a></li>
              <li><a href="/products.html?type=digital">المنتجات الرقمية</a></li>
              <li><a href="/cart.html">سلة المشتريات</a></li>
            </ul>
          </div>
          <div>
            <h4>السياسات</h4>
            <ul>
              <li><a href="/shipping.html">سياسة الشحن والتوصيل</a></li>
              <li><a href="/returns.html">الاستبدال والاسترجاع</a></li>
              <li><a href="/privacy.html">سياسة الخصوصية</a></li>
              <li><a href="/faq.html">الأسئلة الشائعة</a></li>
            </ul>
          </div>
          <div>
            <h4>تواصلي معنا</h4>
            <ul>
              <li><a href="${esc(waLink())}" target="_blank" rel="noopener">واتساب: <bdi dir="ltr">${CONTACT_WA_TEXT}</bdi></a></li>
              <li><a href="${esc(fbLink())}" target="_blank" rel="noopener">صفحة تسنيما على فيسبوك</a></li>
              ${s.phone ? `<li><a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></li>` : ''}
              ${s.email ? `<li><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li>` : ''}
              <li><a href="/contact.html">صفحة التواصل</a></li>
            </ul>
          </div>
        </div>
        <div class="wrap footer__bottom">
          <span>© ${new Date().getFullYear()} تسنيما — كل الحقوق محفوظة</span>
          <span>صنع بحب في مصر 🌷</span>
        </div>
      </footer>`;
  }

  /* ---------------- product card ---------------- */
  function productCard(p, delay) {
    const cat = state.categories.find((c) => c.id === p.category);
    const isDigital = p.type === 'digital';
    return `
      <article class="product-card reveal${delay ? ' d' + Math.min(5, delay) : ''}">
        <a class="product-card__media" href="/product.html?id=${encodeURIComponent(p.id)}" aria-label="${esc(p.name)}">
          <img src="${esc(thumbUrl(p.image || '/assets/logo.jpg'))}"${thumbFallbackAttr(p.image || '/assets/logo.jpg')} alt="${esc(p.name)}" loading="lazy" decoding="async" width="400" height="500">
          <span class="badge${isDigital ? ' badge--digital' : ''}">${isDigital ? 'رقمي' : p.type === 'both' ? 'مطبوع ورقمي' : 'مطبوع'}</span>
        </a>
        <div class="product-card__body">
          <h3><a href="/product.html?id=${encodeURIComponent(p.id)}">${esc(p.name)}</a></h3>
          <div class="product-card__meta">${cat ? esc(cat.name) : ''}${p.pages ? ' · ' + p.pages + ' صفحة' : ''}</div>
          <div class="product-card__foot">
            ${priceHtml(p)}
            <button class="add-mini" data-add="${esc(p.id)}" aria-label="أضيفي ${esc(p.name)} للسلة">
              <svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>
            </button>
          </div>
        </div>
      </article>`;
  }

  function bindAddButtons(root) {
    $$('[data-add]', root || document).forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        addToCart(btn.getAttribute('data-add'), 1);
      });
    });
  }

  /* ---------------- floaties ---------------- */
  function mountFloaties() {
    const host = $('[data-floaties]');
    if (!host || reduceMotion) return;
    const shapes = [
      '<svg viewBox="0 0 24 24"><path d="m12 2 2.6 6.4L21 11l-6.4 2.6L12 20l-2.6-6.4L3 11l6.4-2.6z"/></svg>',
      '<svg viewBox="0 0 24 24"><path d="M12 21s-7-4.4-7-9.4A4.6 4.6 0 0 1 12 8a4.6 4.6 0 0 1 7 3.6C19 16.6 12 21 12 21z"/></svg>',
      '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.4"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg>',
      '<svg viewBox="0 0 24 24"><path d="M4 17c0-3 2-5 4-5s4 2 4 5M14 17c0-2.6 1.8-4.4 3.6-4.4S21 14.4 21 17z"/></svg>',
    ];
    const colors = ['floaty--star', 'floaty--heart', 'floaty--flower'];
    const spots = [
      [6, 12], [88, 18], [12, 72], [93, 66], [46, 6], [72, 88], [28, 30], [64, 40],
    ];
    host.innerHTML = spots.map((s, i) => {
      const size = 12 + Math.round(Math.random() * 16);
      const delay = (i * 0.7).toFixed(1);
      const dur = (6 + Math.random() * 4).toFixed(1);
      return `<span class="floaty ${colors[i % colors.length]}" style="inset-inline-start:${s[0]}%;inset-block-start:${s[1]}%;width:${size}px;height:${size}px;animation:floatX ${dur}s ease-in-out ${delay}s infinite">${shapes[i % shapes.length]}</span>`;
    }).join('');
  }

  /* ---------------- reveals ---------------- */
  function mountReveals() {
    const els = $$('.reveal');
    if (!els.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      els.forEach((e) => e.classList.add('in'));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    els.forEach((e) => io.observe(e));
    setTimeout(() => els.forEach((e) => e.classList.add('in')), 1600);
  }

  /* ---------------- countdown ---------------- */
  function mountCountdown() {
    const box = $('[data-countdown]');
    if (!box) return;
    const sp = state.settings.surprise || {};
    const when = (sp.enabled && sp.date) ? (sp.date + 'T00:00:00+02:00') : (state.settings.countdownTarget || '2026-12-23T00:00:00+02:00');
    const target = Date.parse(when);
    const cells = {
      d: $('[data-cd="d"]', box), h: $('[data-cd="h"]', box),
      m: $('[data-cd="m"]', box), s: $('[data-cd="s"]', box),
    };
    const section = box.closest('.surprise') || box.parentElement;
    const doneText = $('[data-surprise-done]', section);

    function tick() {
      const diff = target - Date.now();
      if (diff <= 0) {
        box.classList.add('done');
        if (section) section.classList.add('done');
        if (doneText) doneText.textContent = state.content.surpriseDone || 'وصل يوم المفاجأة! افتحوا مفاجأة تسنيما ❤️';
        clearInterval(timer);
        revealSurprise();
        return;
      }
      const d = Math.floor(diff / 86400000);
      const h = Math.floor((diff % 86400000) / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      const pad = (n) => String(n).padStart(2, '0');
      if (cells.d) cells.d.textContent = d;
      if (cells.h) cells.h.textContent = pad(h);
      if (cells.m) cells.m.textContent = pad(m);
      if (cells.s) cells.s.textContent = pad(s);
    }
    const timer = setInterval(tick, 1000);
    tick();

    function revealSurprise() {
      const slot = $('[data-surprise-content]');
      if (!slot) return;
      const reveal = state.content.surpriseReveal || state.content.surpriseContent;
      if (reveal) {
        slot.innerHTML = '<p style="font-family:var(--head);font-size:1.15rem;color:var(--terra-d);margin:0 0 10px">' + esc(reveal) + '</p>' +
          (state.content.surpriseContent || '');
        slot.hidden = false;
      }
    }
    if (Date.now() >= target) revealSurprise();
  }

  /* ---------------- faq ---------------- */
  function mountFaq() {
    $$('.faq__item').forEach((item) => {
      const q = $('.faq__q', item);
      if (!q) return;
      q.addEventListener('click', () => item.classList.toggle('open'));
    });
  }

  /* ---------------- pages ---------------- */
  function pageHome() {
    const cats = $('[data-render="categories"]');
    if (cats) {
      cats.innerHTML = state.categories.filter((c) => c.kind !== 'format').map((c, i) => {
        const n = state.products.filter((p) => p.category === c.id).length;
        return `<a class="cat-card reveal d${(i % 5) + 1}" href="/products.html?cat=${encodeURIComponent(c.id)}">
          <div class="cat-card__icon">${ICONS[c.icon] || ICONS.book}</div>
          <h3>${esc(c.name)}</h3>
          <span>${n ? n + ' منتج' : 'قريبًا'}</span>
        </a>`;
      }).join('');
    }
    const feat = $('[data-render="featured"]');
    if (feat) {
      const list = state.products.filter((p) => p.featured).slice(0, 8);
      feat.innerHTML = list.length ? list.map((p, i) => productCard(p, i % 4)).join('')
        : '<p class="muted">لسه مفيش منتجات مميزة متحددة.</p>';
    }
    const latest = $('[data-render="latest"]');
    if (latest) {
      const list = state.products.slice().sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 8);
      latest.innerHTML = list.map((p, i) => productCard(p, i % 4)).join('');
    }
    const planners = $('[data-render="planners"]');
    if (planners) {
      const list = state.products.filter((p) => p.category === 'planner-new' || p.category === 'planner-ramadan');
      planners.innerHTML = list.length ? list.map((p, i) => productCard(p, i % 4)).join('')
        : '<p class="muted">البلانرز هتظهر هنا أول ما تتضاف.</p>';
    }
    const worlds = $('[data-render="worlds"]');
    if (worlds) {
      const list = (state.content.worlds && state.content.worlds.length) ? state.content.worlds : [
        { icon: 'book', name: 'عالم المهارات', desc: 'قراءة وكتابة وحساب' },
        { icon: 'speech', name: 'عالم التخاطب', desc: 'لغة وتواصل' },
        { icon: 'brain', name: 'عالم التعلم', desc: 'تركيز وانتباه' },
        { icon: 'palette', name: 'عالم الأنشطة', desc: 'تلوين وألعاب' },
        { icon: 'calendar', name: 'عالم البلانرز', desc: 'تنظيم السنة' },
        { icon: 'gift', name: 'عالم المفاجآت', desc: 'حاجات مستنياكم' },
      ];
      worlds.innerHTML = list.map((w, i) => `<div class="world reveal d${(i % 5) + 1}">
        <div class="world__ring">${ICONS[w.icon] || ICONS.sparkle}</div>
        <h3>${esc(w.name)}</h3><p>${esc(w.desc || '')}</p>
      </div>`).join('');
    }
    const faq = $('[data-render="faq"]');
    if (faq && Array.isArray(state.content.faq)) {
      faq.innerHTML = state.content.faq.slice(0, 6).map((f) => `
        <div class="faq__item"><button class="faq__q">${esc(f.q)}</button><div class="faq__a"><p>${esc(f.a)}</p></div></div>`).join('');
    }
    const intro = $('[data-content="intro"]');
    if (intro) intro.textContent = state.content.intro || '';
    const heroTitle = $('[data-content="heroTitle"]');
    if (heroTitle) heroTitle.innerHTML = state.content.heroTitle || '';
    const heroSub = $('[data-content="heroSub"]');
    if (heroSub) heroSub.textContent = state.content.heroSub || '';
    const cta1 = $('[data-content="heroCta1"]');
    if (cta1) cta1.textContent = state.content.heroCta1 || 'اكتشفوا منتجاتنا';
    const cta2 = $('[data-content="heroCta2"]');
    if (cta2) cta2.textContent = state.content.heroCta2 || 'تعالوا نكتشف عالم تسنيما';
    const st = $('[data-content="surpriseTitle"]');
    if (st) st.textContent = state.content.surpriseTitle || '';
    const sx = $('[data-content="surpriseText"]');
    if (sx) sx.textContent = state.content.surpriseText || '';
  }

  function pageProducts() {
    const grid = $('[data-render="grid"]');
    if (!grid) return;
    const params = new URLSearchParams(location.search);
    let cat = params.get('cat') || '';
    let type = params.get('type') || '';
    let q = '';
    const chips = $('[data-render="chips"]');
    // فلتر النوع بيظهر بس لما يبقى فيه منتجات بنوع حقيقي (مش كله مطبوع ورقمي)
    const hasRealTypes = state.products.some((p) => p.type === 'printed' || p.type === 'digital');
    if (chips) {
      chips.innerHTML = `<button class="pill ${!cat && !type ? 'pill--sage' : ''}" data-f-cat="">الكل</button>` +
        state.categories.filter((c) => hasRealTypes || c.kind !== 'format')
          .map((c) => `<button class="pill ${cat === c.id ? 'pill--sage' : ''}" data-f-cat="${esc(c.id)}">${esc(c.name)}</button>`).join('') +
        (hasRealTypes
          ? `<button class="pill ${type === 'printed' ? 'pill--sage' : ''}" data-f-type="printed">مطبوع</button>` +
            `<button class="pill ${type === 'digital' ? 'pill--sage' : ''}" data-f-type="digital">رقمي</button>`
          : '');
    }
    function render() {
      let list = state.products.slice();
      if (cat) {
        const c = state.categories.find((x) => x.id === cat);
        if (c && c.kind === 'format') list = list.filter((p) => p.type === c.filter || p.type === 'both');
        else list = list.filter((p) => p.category === cat);
      }
      if (type) list = list.filter((p) => p.type === type || p.type === 'both');
      if (q) {
        const t = q.trim();
        list = list.filter((p) => (p.name + ' ' + (p.short || '')).includes(t));
      }
      const title = $('[data-render="title"]');
      if (title) {
        const c = state.categories.find((x) => x.id === cat);
        title.textContent = c ? c.name : type === 'digital' ? 'المنتجات الرقمية' : type === 'printed' ? 'المنتجات المطبوعة' : 'جميع المنتجات';
      }
      const count = $('[data-render="count"]');
      if (count) count.textContent = list.length ? list.length + ' منتج' : '';
      grid.innerHTML = list.length ? list.map((p, i) => productCard(p, i % 4)).join('')
        : `<div class="empty" style="grid-column:1/-1"><p>لسه مفيش منتجات في القسم ده.</p><a class="btn btn--ghost btn--sm" href="/products.html">شوفي كل المنتجات</a></div>`;
      bindAddButtons(grid);
      mountReveals();
    }
    if (chips) {
      chips.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.hasAttribute('data-f-cat')) { cat = b.getAttribute('data-f-cat'); type = ''; }
        if (b.hasAttribute('data-f-type')) { type = b.getAttribute('data-f-type'); cat = ''; }
        $$('button', chips).forEach((x) => x.classList.remove('pill--sage'));
        b.classList.add('pill--sage');
        render();
      });
    }
    const search = $('[data-search]');
    if (search) {
      search.addEventListener('input', () => { q = search.value; render(); });
    }
    render();
  }

  function pageProduct() {
    const host = $('[data-product]');
    if (!host) return;
    const id = new URLSearchParams(location.search).get('id');
    const p = state.products.find((x) => x.id === id);
    if (!p) {
      host.innerHTML = '<div class="empty"><p>المنتج ده مش موجود أو اتشال.</p><a class="btn btn--primary" href="/products.html">شوفي كل المنتجات</a></div>';
      return;
    }
    document.title = p.name + ' | تسنيما';
    const cat = state.categories.find((c) => c.id === p.category);
    const related = state.products.filter((x) => x.id !== p.id && (x.category === p.category)).slice(0, 4);
    host.innerHTML = `
      <div class="product">
        <div class="product__media reveal"><img src="${esc(p.image)}" alt="${esc(p.name)}" width="640" height="800"></div>
        <div class="product__info reveal d1">
          <h1>${esc(p.name)}</h1>
          <div class="pills">
            <span class="pill pill--terra">${p.type === 'digital' ? 'منتج رقمي' : p.type === 'both' ? 'مطبوع ورقمي' : 'منتج مطبوع'}</span>
            ${p.pages ? `<span class="pill">${p.pages} صفحة</span>` : ''}
            ${p.age ? `<span class="pill pill--sage">${esc(p.age)}</span>` : ''}
            ${cat ? `<span class="pill">${esc(cat.name)}</span>` : ''}
          </div>
          <p class="lead">${esc(p.short || '')}</p>
          <div class="buybox">
            <div class="buybox__price">
              ${p.price == null
                ? '<span class="price price--ask" style="font-size:1rem">السعر بيتأكد معاكي قبل الشحن والدفع</span>'
                : (salePrice(p) == null
                  ? `<b>${money(p.price)}</b>`
                  : `<div>${dealState().percent ? `<span class="deal-tag">خصم ${arNum(dealState().percent)}٪ النهاردة</span>` : ''}</div>
                     <div><s class="price--old" style="font-size:1.1rem">${money(p.price)}</s><b class="price--sale">${money(salePrice(p))}</b></div>`)}
            </div>
            <div class="buybox__row">
              <div class="qty">
                <button type="button" data-q="-1" aria-label="أقل">−</button>
                <input type="number" value="1" min="1" max="50" id="qtyInput" aria-label="الكمية">
                <button type="button" data-q="1" aria-label="أكتر">+</button>
              </div>
              <button class="btn btn--primary" id="addBtn">أضيفي للسلة</button>
              <a class="btn btn--ghost" href="/cart.html">السلة</a>
            </div>
            <p class="form-note">${p.type === 'digital'
              ? 'منتج رقمي: الملف بيتبعتلك بعد تأكيد الدفع، مش بيتم تحميله قبل كده.'
              : 'الدفع عند الاستلام متاح · شحن لكل المحافظات · معاينة قبل الدفع.'}</p>
          </div>
          ${p.description ? `<div class="details"><h2>عن المنتج</h2><p>${esc(p.description)}</p></div>` : ''}
          ${p.goals && p.goals.length ? `<div class="details"><h2>بيشتغل على</h2><ul class="goals">${p.goals.map((g) => `<li>${esc(g)}</li>`).join('')}</ul></div>` : ''}
        </div>
      </div>
      ${related.length ? `<section class="section"><div class="wrap"><h2>منتجات تانية ممكن تعجبك</h2><div class="product-grid">${related.map((r, i) => productCard(r, i)).join('')}</div></div></section>` : ''}`;
    const input = $('#qtyInput');
    $$('[data-q]').forEach((b) => b.addEventListener('click', () => {
      input.value = Math.max(1, Math.min(50, (parseInt(input.value, 10) || 1) + parseInt(b.getAttribute('data-q'), 10)));
    }));
    $('#addBtn').addEventListener('click', () => addToCart(p.id, parseInt(input.value, 10) || 1));
    bindAddButtons(host);
    mountReveals();
  }

  function pageCart() {
    const host = $('[data-cart]');
    if (!host) return;
    function render() {
      const items = readCart().map((i) => {
        const p = state.products.find((x) => x.id === i.id);
        return p ? Object.assign({ qty: i.qty }, p) : null;
      }).filter(Boolean);
      if (!items.length) {
        host.innerHTML = `<div class="empty">${ICONS.cart}<p>السلة فاضية لسه.</p><a class="btn btn--primary" href="/products.html">ابدأي التسوق</a></div>`;
        const sum = $('[data-summary]'); if (sum) sum.innerHTML = '';
        return;
      }
      const hasUnpriced = items.some((i) => i.price == null);
      const listTotal = items.reduce((s, i) => s + (i.price == null ? 0 : i.price * i.qty), 0);
      const subtotal = items.reduce((s, i) => { const sp = salePrice(i); return s + (i.price == null ? 0 : (sp == null ? i.price : sp) * i.qty); }, 0);
      const saved = listTotal - subtotal;
      host.innerHTML = items.map((i) => { const sp = salePrice(i); return `
        <div class="cart-item">
          <div class="cart-item__img"><img src="${esc(thumbUrl(i.image))}"${thumbFallbackAttr(i.image)} alt="${esc(i.name)}" loading="lazy" decoding="async"></div>
          <div>
            <h3><a href="/product.html?id=${encodeURIComponent(i.id)}">${esc(i.name)}</a></h3>
            <div class="cart-item__price">${i.price == null ? 'السعر يتأكد قبل الشحن' : (sp == null ? money(i.price) : '<s class="price--old">' + money(i.price) + '</s>' + money(sp))}</div>
            <div style="margin-top:8px"><div class="qty">
              <button data-dec="${esc(i.id)}" aria-label="أقل">−</button>
              <input type="number" value="${i.qty}" min="1" max="50" data-qty="${esc(i.id)}" aria-label="الكمية">
              <button data-inc="${esc(i.id)}" aria-label="أكتر">+</button>
            </div></div>
          </div>
          <div style="text-align:end">
            <div style="font-family:var(--head);color:var(--brown)">${i.price == null ? '—' : money((sp == null ? i.price : sp) * i.qty)}</div>
            <button class="cart-item__rm" data-rm="${esc(i.id)}">إزالة</button>
          </div>
        </div>`; }).join('');
      const sum = $('[data-summary]');
      if (sum) {
        sum.innerHTML = `
          <h3 style="margin-top:0">ملخص الطلب</h3>
          <div class="summary__row"><span>عدد المنتجات</span><span>${items.reduce((s, i) => s + i.qty, 0)}</span></div>
          <div class="summary__row"><span>المجموع</span><span>${hasUnpriced ? 'يتأكد' : money(listTotal)}</span></div>
          ${saved > 0 ? `<div class="summary__row" style="color:var(--terra-d)"><span>${dealLabel()} (${arNum(dealState().percent)}٪)</span><span>− ${money(saved)}</span></div>` : ''}
          <div class="summary__row"><span>الشحن</span><span>يتحدد حسب المنطقة</span></div>
          <div class="summary__row summary__row--total"><span>الإجمالي</span><span>${hasUnpriced ? 'يتأكد قبل الشحن' : money(subtotal)}</span></div>
          ${hasUnpriced ? '<p class="form-note">في منتجات لسه من غير سعر معلن. هنأكدلك الإجمالي والشحن قبل التنفيذ، ومفيش دفع قبل ما توافقي.</p>' : ''}
          <a class="btn btn--primary btn--block" style="margin-top:14px" href="/checkout.html">إتمام الطلب</a>`;
      }
      $$('[data-inc]', host).forEach((b) => b.addEventListener('click', () => { const id = b.getAttribute('data-inc'); const cur = readCart().find((x) => x.id === id); setQty(id, (cur ? cur.qty : 1) + 1); render(); }));
      $$('[data-dec]', host).forEach((b) => b.addEventListener('click', () => { const id = b.getAttribute('data-dec'); const cur = readCart().find((x) => x.id === id); setQty(id, Math.max(1, (cur ? cur.qty : 1) - 1)); render(); }));
      $$('[data-qty]', host).forEach((inp) => inp.addEventListener('change', () => { setQty(inp.getAttribute('data-qty'), parseInt(inp.value, 10) || 1); render(); }));
      $$('[data-rm]', host).forEach((b) => b.addEventListener('click', () => { removeItem(b.getAttribute('data-rm')); render(); }));
    }
    render();
  }

  function pageCheckout() {
    const form = $('[data-checkout]');
    if (!form) return;
    const items = readCart().map((i) => {
      const p = state.products.find((x) => x.id === i.id);
      return p ? Object.assign({ qty: i.qty }, p) : null;
    }).filter(Boolean);
    const sumBox = $('[data-checkout-summary]');
    if (!items.length) {
      if (sumBox) sumBox.innerHTML = '<p class="muted">السلة فاضية. <a href="/products.html">اختاري منتج الأول</a>.</p>';
      const btn = $('[data-submit]');
      if (btn) btn.disabled = true;
      return;
    }
    const hasPrinted = items.some((i) => i.type !== 'digital');
    const hasUnpriced = items.some((i) => i.price == null);
    const listTotal = items.reduce((s, i) => s + (i.price == null ? 0 : i.price * i.qty), 0);
    const subtotal = items.reduce((s, i) => { const sp = salePrice(i); return s + (i.price == null ? 0 : (sp == null ? i.price : sp) * i.qty); }, 0);
    const saved = listTotal - subtotal;
    const zones = state.settings.shippingZones || [];
    const zoneSel = $('[data-zones]');
    if (zoneSel && zoneSel.options.length <= 1) {
      zoneSel.innerHTML = '<option value="">اختاري منطقتك</option>' +
        zones.map((z) => `<option value="${esc(z.id)}">${esc(z.label)} — ${z.fee == null ? 'الشحن يتأكد' : money(z.fee)}</option>`).join('');
    }
    const chosenZone = () => zones.find((z) => zoneSel && z.id === zoneSel.value) || null;
    function paintSummary() {
      if (!sumBox) return;
      const z = chosenZone();
      const fee = hasPrinted && z && z.fee != null ? Number(z.fee) : null;
      const total = hasUnpriced || fee == null ? null : subtotal + fee;
      sumBox.innerHTML = items.map((i) => { const sp = salePrice(i); return `
        <div class="summary__row"><span>${esc(i.name)} × ${i.qty}</span><span>${i.price == null ? 'يتأكد' : money((sp == null ? i.price : sp) * i.qty)}</span></div>`; }).join('') +
        (saved > 0 ? `<div class="summary__row" style="color:var(--terra-d)"><span>${dealLabel()} (${arNum(dealState().percent)}٪)</span><span>− ${money(saved)}</span></div>` : '') +
        `<div class="summary__row"><span>الشحن${z && z.eta ? ' — ' + esc(z.eta) : ''}</span><span>${!hasPrinted ? 'مش مطلوب' : fee == null ? 'اختاري منطقتك' : money(fee)}</span></div>` +
        `<div class="summary__row summary__row--total"><span>الإجمالي</span><span>${hasUnpriced ? 'يتأكد قبل الشحن' : total == null ? 'يتأكد' : money(total)}</span></div>`;
    }
    paintSummary();
    if (zoneSel) zoneSel.addEventListener('change', paintSummary);
    const printedBlock = $('[data-printed-fields]');
    if (printedBlock) printedBlock.hidden = !hasPrinted;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = $('[data-submit]', form);
      const errBox = $('[data-err]', form);
      btn.disabled = true;
      const fd = new FormData(form);
      const payload = {
        name: fd.get('name'), phone: fd.get('phone'),
        zone: fd.get('zone') || '', address: fd.get('address') || '',
        notes: fd.get('notes') || '', paymentMethod: fd.get('paymentMethod') || 'cod',
        shippingMethod: fd.get('shippingMethod') || '',
        hp: fd.get('website') || '',
        items: items.map((i) => ({ id: i.id, qty: i.qty })),
      };
      const res = await api('/orders', { method: 'POST', body: JSON.stringify(payload) });
      if (!res.ok) {
        btn.disabled = false;
        const map = { name: 'الاسم', phone: 'رقم الموبايل', zone: 'منطقة الشحن', governorate: 'منطقة الشحن', address: 'العنوان', items: 'السلة' };
        const fields = (res.data.fields || []).map((f) => map[f] || f).join('، ');
        if (errBox) { errBox.textContent = 'محتاجين نتأكد من: ' + (fields || 'البيانات') + '.'; errBox.hidden = false; }
        return;
      }
      writeCart([]);
      try {
        sessionStorage.setItem('tasnima_last_order', JSON.stringify({
          n: res.data.order.number,
          name: String(payload.name || '').trim(),
          count: res.data.order.count || 0,
          total: res.data.order.total == null ? null : res.data.order.total,
        }));
      } catch (e) { /* التخزين ممكن يكون مقفول */ }
      location.href = '/order-success.html?n=' + encodeURIComponent(res.data.order.number) + '&id=' + encodeURIComponent(res.data.order.id);
    });
  }

  function pageSuccess() {
    const host = $('[data-success]');
    if (!host) return;
    const params = new URLSearchParams(location.search);
    const num = params.get('n') || '';
    const id = params.get('id') || '';
    const wa = waDigits();
    let last = null;
    try { last = JSON.parse(sessionStorage.getItem('tasnima_last_order') || 'null'); } catch (e) { last = null; }
    if (!last || String(last.n || '') !== num) last = null;
    const nm = last ? firstName(last.name) : '';
    const count = last && last.count ? Number(last.count) : 0;
    const total = last && last.total != null ? Number(last.total) : null;
    let waText = 'أهلاً، طلبي رقم ' + num;
    if (count) waText += ' — ' + (count === 1 ? 'منتج واحد' : count === 2 ? 'منتجين' : arNum(count) + (count <= 10 ? ' منتجات' : ' منتج'));
    if (total != null) waText += ' — الإجمالي ' + money(total);
    waText += '، عايزة أتأكد من التفاصيل.';
    host.innerHTML = `
      <div class="card" style="padding:clamp(24px,4vw,44px);max-width:640px;margin-inline:auto;text-align:center">
        <div style="font-size:2.4rem">🎉</div>
        <h1 style="font-size:1.6rem">${nm ? 'وصلنا طلبك يا ' + esc(nm) : 'وصلنا طلبك'}</h1>
        <p class="muted">رقم الطلب: <b style="font-family:var(--head);color:var(--terra)">${esc(num)}</b></p>
        <p>هنتواصل معاكي على رقم الموبايل اللي كتبتيه عشان نأكد المنتج المناسب والتفاصيل قبل أي دفع، زي سياسة تسنيما.</p>
        ${wa ? `<a class="btn btn--sage" target="_blank" rel="noopener" href="https://wa.me/${esc(wa)}?text=${encodeURIComponent(waText)}">كلّمينا على واتساب</a>` : ''}
        <a class="btn btn--ghost" href="/products.html">كمّلي تسوق</a>
      </div>`;
  }

  function pageContent() {
    $$('[data-field]').forEach((el) => {
      const key = el.getAttribute('data-field');
      const val = state.content[key] || '';
      if (el.tagName === 'UL' || el.hasAttribute('data-list')) {
        el.innerHTML = String(val).split('\n').filter(Boolean).map((l) => '<li>' + esc(l) + '</li>').join('');
      } else {
        el.textContent = val;
      }
    });
    const faq = $('[data-render="faq"]');
    if (faq && Array.isArray(state.content.faq)) {
      faq.innerHTML = state.content.faq.map((f) => `
        <div class="faq__item"><button class="faq__q">${esc(f.q)}</button><div class="faq__a"><p>${esc(f.a)}</p></div></div>`).join('');
    }
    const shipTable = $('[data-shipping-table]');
    if (shipTable) {
      const zones = state.settings.shippingZones || [];
      shipTable.innerHTML = `<table class="ship-table"><thead><tr><th>المنطقة</th><th>الشحن</th><th>مدة التوصيل</th></tr></thead><tbody>` +
        zones.map((z) => `<tr><td>${esc(z.label)}</td><td>${z.fee == null ? 'يتأكد' : money(z.fee)}</td>` +
          `<td>${esc(z.eta || '—')}${z.note ? '<br><span class="muted small">' + esc(z.note) + '</span>' : ''}</td></tr>`).join('') +
        `</tbody></table>`;
    }
    const contact = $('[data-contact]');
    if (contact) {
      const s = state.settings;
      contact.innerHTML = [
        s.phone ? `<li>${ICONS.phone}<a href="tel:${esc(s.phone)}">${esc(s.phone)}</a></li>` : '',
        s.email ? `<li>${ICONS.mail}<a href="mailto:${esc(s.email)}">${esc(s.email)}</a></li>` : '',
        s.youtube ? `<li>${ICONS.youtube}<a href="${esc(s.youtube)}" target="_blank" rel="noopener">يوتيوب</a></li>` : '',
        s.instagram ? `<li>${ICONS.facebook}<a href="${esc(s.instagram)}" target="_blank" rel="noopener">إنستجرام</a></li>` : '',
        s.address ? `<li>${ICONS.pin}<span>${esc(s.address)}</span></li>` : '',
      ].filter(Boolean).join('');
    }
    $$('[data-wa]').forEach((a) => a.setAttribute('href', waLink(a.getAttribute('data-wa') || '')));
    $$('[data-fb]').forEach((a) => a.setAttribute('href', fbLink()));
  }

  /* ---------------- boot ---------------- */
  async function boot() {
    const res = await api('/site');
    if (res.ok) {
      state.settings = res.data.settings || {};
      state.content = res.data.content || {};
      state.categories = res.data.categories || [];
      state.products = res.data.products || [];
    }
    mountHeader();
    mountFooter();
    mountFloaties();
    const page = document.body.getAttribute('data-page');
    if (page === 'home') pageHome();
    if (page === 'products') pageProducts();
    if (page === 'product') pageProduct();
    if (page === 'cart') pageCart();
    if (page === 'checkout') pageCheckout();
    if (page === 'success') pageSuccess();
    if (page === 'content') pageContent();
    mountCountdown();
    mountFaq();
    mountReveals();
    bindAddButtons(document);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.Tasnima = { addToCart, money, state, ICONS };
})();
