/* تسنيما — لوحة التحكم */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => (n == null ? '—' : Number(n).toLocaleString('ar-EG') + ' ج.م');

  const THUMB_RE = /^\/assets\/covers\/([^/]+)\.(?:jpe?g|png)$/i;
  function thumbUrl(u) {
    const m = String(u || '').match(THUMB_RE);
    return m ? '/assets/covers/thumb/' + m[1] + '.webp' : String(u || '');
  }
  /* الاسم الأول بس، وفاضي لو الاسم مش موجود */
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

  /* عناوين الأعمدة تتحول لِ labels فوق كل خلية على الموبايل */
  function labelTables(root) {
    Array.from((root || document).querySelectorAll('table.table')).forEach((table) => {
      const heads = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
      if (!heads.length) return;
      Array.from(table.querySelectorAll('tbody tr')).forEach((tr) => {
        Array.from(tr.querySelectorAll('td')).forEach((td, i) => {
          td.setAttribute('data-label', heads[i] || '');
        });
      });
    });
  }

  let DATA = { products: [], categories: [], orders: [], content: {}, settings: {} };
  let SITE = {};
  let ME = { isOwner: false, perms: {}, email: '', name: '' };
  let INVITE = null;
  let STAFF = null;

  async function api(path, method, body) {
    const res = await fetch('/api' + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'tasnima-admin' },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    let data = {};
    try { data = await res.json(); } catch (e) { data = {}; }
    return { ok: res.ok, status: res.status, data };
  }

  /* ------------------------------------------------ auth */
  function showAuth(which) {
    $('#dashView').hidden = true;
    $('#authView').hidden = false;
    ['loginForm', 'setupForm', 'recoverForm', 'recoveryShown', 'inviteForm'].forEach((id) => { $('#' + id).hidden = id !== which; });
  }
  function showDash() {
    $('#authView').hidden = true;
    $('#dashView').hidden = false;
    loadData();
    initPush();
  }

  async function boot() {
    const site = await fetch('/api/site').then((r) => r.json()).catch(() => ({}));
    SITE = site || {};
    const invite = new URLSearchParams(location.search).get('invite');
    if (invite) {
      const r = await fetch('/api/admin/invite?token=' + encodeURIComponent(invite)).then((x) => x.json()).catch(() => ({}));
      if (r && r.ok) {
        INVITE = invite;
        $('#inviteName').textContent = r.name || '';
        $('#inviteEmail').value = r.email || '';
        showAuth('inviteForm');
        return;
      }
    }
    const me = await api('/admin/me');
    if (me.ok) {
      showDash();
      return;
    }
    if (site.settings && site.settings.ownerSetup === false) showAuth('setupForm');
    else showAuth('loginForm');
  }

  function formErr(form, msg) {
    const box = $('[data-err]', form);
    if (!box) return;
    box.textContent = msg;
    box.hidden = !msg;
  }

  const ERR = {
    bad_credentials: 'الإيميل أو كلمة السر غلط.',
    weak_password: 'كلمة السر لازم ٨ حروف على الأقل.',
    bad_email: 'اكتبي إيميل صحيح.',
    bad_recovery: 'الكود مش صح.',
    disabled: 'حسابك متوقف، كلمي صاحبة المتجر.',
    bad_invite: 'اللينك مش صالح أو انتهت مدته.',
    email_taken: 'الإيميل ده مستخدم بالفعل.',
    forbidden: 'مش مسموح لك بالحاجة دي.',
    already_setup: 'الحساب موجود بالفعل، سجّلي الدخول.',
    rate_limited: 'محاولات كتير — استني شوية وجربي تاني.',
    csrf: 'المتصفح رفض الطلب، حدّثي الصفحة وجربي تاني.',
  };

  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (form.id === 'loginForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const r = await api('/admin/login', 'POST', { email: fd.get('email'), password: fd.get('password') });
      if (!r.ok) return formErr(form, ERR[r.data.error] || 'حصلت مشكلة، جربي تاني.');
      showDash();
    }
    if (form.id === 'setupForm') {
      e.preventDefault();
      const fd = new FormData(form);
      if (fd.get('password') !== fd.get('password2')) return formErr(form, 'كلمتين السر مش زي بعض.');
      const r = await api('/admin/setup', 'POST', { email: fd.get('email'), password: fd.get('password') });
      if (!r.ok) return formErr(form, ERR[r.data.error] || 'حصلت مشكلة، جربي تاني.');
      $('#recoveryCode').textContent = r.data.recoveryCode;
      showAuth('recoveryShown');
    }
    if (form.id === 'recoverForm') {
      e.preventDefault();
      const fd = new FormData(form);
      const r = await api('/admin/recover', 'POST', { email: fd.get('email'), code: fd.get('code'), password: fd.get('password') });
      if (!r.ok) return formErr(form, ERR[r.data.error] || 'حصلت مشكلة، جربي تاني.');
      $('#recoveryCode').textContent = r.data.recoveryCode;
      showAuth('recoveryShown');
    }
    if (form.id === 'inviteForm') {
      e.preventDefault();
      const fd = new FormData(form);
      if (fd.get('password') !== fd.get('password2')) return formErr(form, 'كلمتين السر مش زي بعض.');
      const r = await api('/admin/invite', 'POST', { token: INVITE, password: fd.get('password') });
      if (!r.ok) return formErr(form, ERR[r.data.error] || 'اللينك مش صالح، اطلبي من صاحبة المتجر لينك جديد.');
      history.replaceState({}, '', '/admin');
      showDash();
    }
  });

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-show]');
    if (t) { e.preventDefault(); showAuth(t.getAttribute('data-show')); }
    if (e.target.closest('#recoveryDone')) showDash();
    if (e.target.closest('#logoutBtn')) {
      e.preventDefault();
      await api('/admin/logout', 'POST', {});
      location.reload();
    }
    if (e.target.closest('#navToggle')) {
      const side = $('#adminSide');
      if (side) side.classList.add('open');
      $('#navBackdrop').hidden = false;
      document.body.classList.add('no-scroll');
    }
    if (e.target.closest('#navBackdrop') || e.target.closest('.admin-side a')) closeNav();
  });

  /* ------------------------------------------------ إشعارات الطلبات على الموبايل */
  function b64ToU8(v) {
    const pad = '='.repeat((4 - (v.length % 4)) % 4);
    const raw = atob((v + pad).replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  async function initPush() {
    const card = $('#pushCard');
    const btn = $('#pushBtn');
    const testBtn = $('#pushTest');
    const note = $('#pushState');
    if (!card || !btn) return;
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!supported) { card.hidden = true; return; }
    let st = null;
    try { st = await api('/admin/push/status'); } catch (e) { st = null; }
    if (!st || !st.ok || !st.data.enabled) { card.hidden = true; return; }
    card.hidden = false;
    const say = (text, good) => {
      if (!note) return;
      note.hidden = false;
      note.textContent = text;
      note.style.color = good ? 'var(--sage-btn)' : 'var(--terra-d)';
    };
    let reg = null;
    try { reg = await navigator.serviceWorker.register('/sw.js'); } catch (e) { card.hidden = true; return; }
    let sub = null;
    try { sub = await reg.pushManager.getSubscription(); } catch (e) { sub = null; }
    const done = () => {
      say('الإشعارات شغالة على الجهاز ده ✓', true);
      btn.textContent = 'الإشعارات شغالة';
      btn.disabled = true;
      if (testBtn) testBtn.hidden = false;
    };
    if (sub) done();
    else if (Notification.permission === 'denied') say('الإشعارات مقفولة من إعدادات المتصفح. افتحيها للموقع ده وبعدين اضغطي الزرار.', false);

    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          say('من غير ما تسمحي بالإشعارات مش هينفع توصلك الطلبات.', false);
          btn.disabled = false;
          return;
        }
        let s2 = await reg.pushManager.getSubscription();
        if (!s2) {
          s2 = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToU8(st.data.publicKey) });
        }
        const r = await api('/admin/push/subscribe', 'POST', { subscription: s2.toJSON() });
        if (r.ok) done();
        else { say('حصلت مشكلة، جربي تاني بعد شوية.', false); btn.disabled = false; }
      } catch (e) {
        say('المتصفح مش سامح بالإشعارات على الجهاز ده.', false);
        btn.disabled = false;
      }
    });

    if (testBtn) testBtn.addEventListener('click', async () => {
      testBtn.disabled = true;
      const r = await api('/admin/push/test', 'POST', {});
      testBtn.disabled = false;
      say(r.ok && r.data.sent ? 'بعتنالك إشعار تجريبي، شوفيه على الموبايل.' : 'مفيش جهاز متسجل بالإشعارات لسه.', !!r.ok);
    });
  }

  function closeNav() {
    const side = $('#adminSide');
    if (side) side.classList.remove('open');
    const bd = $('#navBackdrop');
    if (bd) bd.hidden = true;
    document.body.classList.remove('no-scroll');
  }

  /* ------------------------------------------------ data */
  async function loadData() {
    const r = await api('/admin/data');
    if (r.status === 401) { showAuth('loginForm'); return; }
    DATA = r.data;
    ME = { isOwner: !!DATA.isOwner, perms: DATA.perms || {}, email: DATA.email || '', name: DATA.name || '' };
    $('#whoami').textContent = ME.isOwner ? (ME.email + ' · المالك') : (ME.name || ME.email) + ' · مدير';
    $('#accEmail').textContent = ME.email || '';
    applyPerms();
    renderStats();
    renderProducts();
    renderCats();
    renderOrders();
    renderContent();
    renderSettings();
    labelTables();
  }

  const TABS = { overview: 'نظرة عامة', products: 'المنتجات', categories: 'الأقسام', orders: 'الطلبات', content: 'المحتوى والصفحات', settings: 'الإعدادات', accounts: 'الحسابات', account: 'الحساب' };

  /* ------------------------------------------------ permissions (واجهة) */
  function has(need) {
    if (!need) return true;
    if (ME.isOwner) return true;
    return need.split(',').some((k) => !!(ME.perms && ME.perms[k]));
  }
  function applyPerms() {
    $$('[data-need]').forEach((el) => { el.hidden = !has(el.getAttribute('data-need')); });
    $$('[data-owner]').forEach((el) => { el.hidden = !ME.isOwner; });
    const links = $$('.admin-side a[data-tab]');
    let first = null;
    links.forEach((a) => {
      const ok = has(a.getAttribute('data-need')) && (!a.hasAttribute('data-owner') || ME.isOwner);
      a.hidden = !ok;
      if (ok && !first) first = a;
    });
    const active = links.find((a) => a.classList.contains('on'));
    if (!active || active.hidden) {
      if (first) first.click();
    }
  }

  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-tab]');
    if (!a) return;
    e.preventDefault();
    const tab = a.getAttribute('data-tab');
    $$('[data-tab]').forEach((x) => x.classList.toggle('on', x === a));
    $$('[data-panel]').forEach((p) => { p.hidden = p.getAttribute('data-panel') !== tab; });
    $('#tabTitle').textContent = TABS[tab] || '';
    if (tab === 'accounts') loadStaff();
  });

  /* ------------------------------------------------ overview */
  function renderStats() {
    const orders = DATA.orders || [];
    const newOrders = orders.filter((o) => o.status === 'new').length;
    const paid = orders.filter((o) => o.payment === 'paid');
    const revenue = paid.reduce((s, o) => s + (o.subtotal || 0), 0);
    const priced = (DATA.products || []).filter((p) => p.price != null).length;
    const cards = [
      ['الطلبات', orders.length],
      ['طلبات جديدة', newOrders],
      ['المنتجات', (DATA.products || []).length],
      ['منتجات بسعر', priced + ' من ' + (DATA.products || []).length],
      ['المدفوع (المؤكد)', money(revenue)],
    ];
    $('#stats').innerHTML = cards.map((c) => `<div style="background:var(--cream);border-radius:14px;padding:14px">
      <div style="font-size:.8rem;color:var(--brown-3);font-family:var(--head)">${c[0]}</div>
      <div style="font-family:var(--head);font-size:1.3rem;color:var(--terra)">${c[1]}</div></div>`).join('');

    const recent = orders.slice(0, 5);
    $('#recentOrders').innerHTML = recent.length ? `<table class="table"><thead><tr><th>رقم</th><th>الاسم</th><th>الإجمالي</th><th>الحالة</th></tr></thead><tbody>
      ${recent.map((o) => `<tr><td>${esc(o.number)}</td><td>${esc(o.name)}</td><td>${o.subtotal == null ? 'يتأكد' : money(o.subtotal)}</td><td><span class="tag ${o.status === 'new' ? 'tag--new' : 'tag--ok'}">${esc(statusLabel(o.status))}</span></td></tr>`).join('')}
      </tbody></table>` : '<p class="muted small">لسه مفيش طلبات.</p>';

    const todos = [];
    const S = DATA.settings || {};
    const C = DATA.content || {};
    const noPrice = (DATA.products || []).filter((p) => p.price == null).length;
    if (noPrice && has('prices')) todos.push('في ' + noPrice + ' منتج من غير سعر — ضيفي السعر من تبويب المنتجات عشان يظهر في الموقع.');
    if (!S.whatsapp && has('settings')) todos.push('ضيفي رقم واتساب من الإعدادات عشان زر الواتساب يظهر.');
    if (!S.facebook && has('settings')) todos.push('ضيفي لينك صفحة فيسبوك من الإعدادات.');
    if (!C.about && has('content')) todos.push('اكتبي نص «من نحن» من تبويب المحتوى.');
    if (!todos.length) todos.push('كل حاجة تمام ✦');
    $('#todoList').innerHTML = todos.map((t) => '<li>' + esc(t) + '</li>').join('');
  }

  const STATUS = { new: 'جديد', confirmed: 'تم التأكيد', shipped: 'تم الشحن', delivered: 'تم التسليم', cancelled: 'ملغي' };
  const statusLabel = (s) => STATUS[s] || s;

  /* ------------------------------------------------ products */
  function renderProducts() {
    const cats = DATA.categories || [];
    $('#pCat').innerHTML = cats.filter((c) => c.kind !== 'format').map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
    const rows = (DATA.products || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    $('#productsTable').innerHTML = `<thead><tr><th>صورة</th><th>الاسم</th><th>القسم</th><th>النوع</th><th>السعر</th><th>ظاهر</th><th></th></tr></thead><tbody>
      ${rows.map((p) => {
        const cat = cats.find((c) => c.id === p.category);
        return `<tr>
          <td><img src="${esc(thumbUrl(p.image || '/assets/logo.jpg'))}"${thumbFallbackAttr(p.image || '/assets/logo.jpg')} alt="" loading="lazy" decoding="async"></td>
          <td>${esc(p.name)}</td>
          <td class="small">${esc(cat ? cat.name : '—')}</td>
          <td class="small">${p.type === 'digital' ? 'رقمي' : p.type === 'both' ? 'مطبوع ورقمي' : 'مطبوع'}</td>
          <td>${p.price == null ? '<span class="tag tag--warn">يتأكد</span>' : money(p.price)}</td>
          <td>${p.published === false ? '<span class="tag">مخفي</span>' : '<span class="tag tag--ok">ظاهر</span>'}</td>
          <td style="white-space:nowrap">
            <button class="btn btn--ghost btn--sm" data-edit="${esc(p.id)}">تعديل</button>
            <button class="btn btn--ghost btn--sm" data-del="${esc(p.id)}">حذف</button>
          </td></tr>`;
      }).join('')}
      </tbody>`;
  }

  document.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    if (ed) {
      const p = DATA.products.find((x) => x.id === ed.getAttribute('data-edit'));
      if (p) fillProductForm(p);
    }
    const del = e.target.closest('[data-del]');
    if (del) {
      const id = del.getAttribute('data-del');
      const p = DATA.products.find((x) => x.id === id);
      if (!confirm('متأكدة إنك عايزة تحذفي «' + (p ? p.name : '') + '»؟')) return;
      await api('/admin/product/' + id, 'DELETE');
      loadData();
    }
    if (e.target.closest('#newProduct')) fillProductForm(null);
    if (e.target.closest('#cancelProduct')) $('#productFormCard').hidden = true;
  });

  function fillProductForm(p) {
    const form = $('#productForm');
    form.reset();
    $('#productFormCard').hidden = false;
    $('#productFormTitle').textContent = p ? 'تعديل: ' + p.name : 'منتج جديد';
    const img = $('#pImagePreview');
    if (p) {
      form.id.value = p.id;
      form.name.value = p.name || '';
      form.category.value = p.category || '';
      form.type.value = p.type || 'printed';
      form.price.value = p.price == null ? '' : p.price;
      form.pages.value = p.pages || '';
      form.age.value = p.age || '';
      form.order.value = p.order || 0;
      form.short.value = p.short || '';
      form.description.value = p.description || '';
      form.goals.value = (p.goals || []).join('\n');
      form.image.value = p.image || '';
      form.featured.value = p.featured ? 'true' : 'false';
      form.published.value = p.published === false ? 'false' : 'true';
      if (p.image) { img.src = p.image; img.hidden = false; }
    } else {
      form.id.value = '';
      form.order.value = 0;
      img.hidden = true;
    }
    $('#productFormCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('#pImageFile').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) { alert('الصورة كبيرة — أقصى حجم ٤ ميجا.'); return; }
    const data = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(file); });
    const r = await api('/admin/upload', 'POST', { data: data });
    if (r.ok) {
      $('#productForm').image.value = r.data.url;
      const img = $('#pImagePreview');
      img.src = r.data.url; img.hidden = false;
    } else alert('مقدرتش أرفع الصورة.');
  });

  $('#productForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    const fd = new FormData(form);
    const product = {
      id: fd.get('id') || undefined,
      name: fd.get('name'),
      category: fd.get('category'),
      type: fd.get('type'),
      price: fd.get('price') === '' ? null : Number(fd.get('price')),
      pages: fd.get('pages') ? Number(fd.get('pages')) : null,
      age: fd.get('age') || '',
      order: Number(fd.get('order') || 0),
      short: fd.get('short') || '',
      description: fd.get('description') || '',
      goals: String(fd.get('goals') || '').split('\n').map((s) => s.trim()).filter(Boolean),
      image: fd.get('image') || '',
      featured: fd.get('featured') === 'true',
      published: fd.get('published') === 'true',
    };
    const r = await api('/admin/product', 'POST', { product: product });
    if (!r.ok) { formErr(form, 'مقدرتش أحفظ المنتج.'); return; }
    formErr(form, '');
    $('#productFormCard').hidden = true;
    loadData();
  });

  /* ------------------------------------------------ categories */
  const ICON_NAMES = { book: 'كتاب', speech: 'تخاطب', brain: 'تعلم', heart: 'قلب', sparkle: 'نجمة', palette: 'ألوان', calendar: 'بلانر', moon: 'قمر', gift: 'هدية', star: 'نجمة ٢' };
  function renderCats() {
    $('#catIcon').innerHTML = Object.keys(ICON_NAMES).map((k) => `<option value="${k}">${ICON_NAMES[k]}</option>`).join('');
    const cats = (DATA.categories || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    $('#catsTable').innerHTML = `<thead><tr><th>الاسم</th><th>النوع</th><th>عدد المنتجات</th><th>ظاهر</th><th></th></tr></thead><tbody>
      ${cats.map((c) => `<tr>
        <td>${esc(c.name)}</td>
        <td class="small">${c.kind === 'format' ? 'حسب النوع (' + (c.filter === 'digital' ? 'رقمي' : 'مطبوع') + ')' : 'قسم منتجات'}</td>
        <td>${(DATA.products || []).filter((p) => p.category === c.id).length}</td>
        <td>${c.published === false ? '<span class="tag">مخفي</span>' : '<span class="tag tag--ok">ظاهر</span>'}</td>
        <td style="white-space:nowrap">
          <button class="btn btn--ghost btn--sm" data-cedit="${esc(c.id)}">تعديل</button>
          <button class="btn btn--ghost btn--sm" data-cdel="${esc(c.id)}">حذف</button>
        </td></tr>`).join('')}
      </tbody>`;
  }

  document.addEventListener('click', async (e) => {
    if (e.target.closest('#newCat')) {
      const f = $('#catForm'); f.reset(); f.id.value = ''; $('#catFormCard').hidden = false;
    }
    if (e.target.closest('#cancelCat')) $('#catFormCard').hidden = true;
    const ce = e.target.closest('[data-cedit]');
    if (ce) {
      const c = DATA.categories.find((x) => x.id === ce.getAttribute('data-cedit'));
      const f = $('#catForm'); f.reset();
      f.id.value = c.id; f.name.value = c.name; f.icon.value = c.icon || 'book';
      f.order.value = c.order || 0; f.kind.value = c.kind || 'subject';
      f.filter.value = c.filter || ''; f.published.value = c.published === false ? 'false' : 'true';
      $('#catFormCard').hidden = false;
    }
    const cd = e.target.closest('[data-cdel]');
    if (cd) {
      if (!confirm('حذف القسم؟ المنتجات هتفضل موجودة بس مش هتظهر تحت قسم.')) return;
      await api('/admin/category/' + cd.getAttribute('data-cdel'), 'DELETE');
      loadData();
    }
  });

  $('#catForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const category = {
      id: fd.get('id') || undefined, name: fd.get('name'), icon: fd.get('icon'),
      order: Number(fd.get('order') || 0), kind: fd.get('kind'),
      filter: fd.get('filter') || '', published: fd.get('published') === 'true',
    };
    await api('/admin/category', 'POST', { category: category });
    $('#catFormCard').hidden = true;
    loadData();
  });

  /* ------------------------------------------------ orders */
  function renderOrders() {
    const orders = DATA.orders || [];
    if (!orders.length) { $('#ordersTable').innerHTML = '<tbody><tr><td class="muted small">لسه مفيش طلبات.</td></tr></tbody>'; return; }
    $('#ordersTable').innerHTML = `<thead><tr><th>رقم</th><th>التاريخ</th><th>الاسم</th><th>الموبايل</th><th>الإجمالي</th><th>الحالة</th><th>الدفع</th><th></th></tr></thead><tbody>
      ${orders.map((o) => `<tr>
        <td>${esc(o.number)}</td>
        <td class="small">${new Date(o.createdAt).toLocaleDateString('ar-EG')}</td>
        <td>${esc(o.name)}</td>
        <td class="small" dir="ltr">${esc(o.phone)}</td>
        <td>${o.subtotal == null ? '<span class="tag tag--warn">يتأكد</span>' : money(o.subtotal)}</td>
        <td><span class="tag ${o.status === 'new' ? 'tag--new' : o.status === 'cancelled' ? 'tag' : 'tag--ok'}">${esc(statusLabel(o.status))}</span></td>
        <td>${o.payment === 'paid' ? '<span class="tag tag--ok">مدفوع</span>' : '<span class="tag tag--warn">غير مدفوع</span>'}
          ${(o.items || []).some((it) => it.type === 'digital' || it.type === 'both') && !o.digitalSent ? '<span class="tag tag--new">ملف رقمي</span>' : ''}</td>
        <td><button class="btn btn--ghost btn--sm" data-order="${esc(o.id)}">فتح</button></td>
      </tr>`).join('')}</tbody>`;
  }

  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-order]');
    if (!b) return;
    const o = DATA.orders.find((x) => x.id === b.getAttribute('data-order'));
    if (!o) return;
    const box = $('#orderDetail');
    box.hidden = false;
    const wa = ((DATA.settings || {}).whatsapp || '').replace(/[^0-9]/g, '');
    const phone = String(o.phone || '').replace(/[^0-9]/g, '').replace(/^0/, '20');
    const digitalItems = (o.items || []).filter((it) => it.type === 'digital' || it.type === 'both');
    const nm = firstName(o.name);
    const hi = nm ? ' ' + nm : '';
    const digitalMsg = 'أهلاً' + hi + '، معاكي تسنيما. دي نسخة ' + digitalItems.map((it) => it.name).join(' و') + ' من طلبك رقم ' + o.number + '، ولو في أي سؤال أنا موجودة.';
    box.innerHTML = `
      <h3>طلب ${esc(o.number)}</h3>
      <p class="small">${esc(o.name)} · <span dir="ltr">${esc(o.phone)}</span>${o.governorate ? ' · ' + esc(o.governorate) : ''}</p>
      ${o.shippingZone ? `<p class="small">منطقة الشحن: ${esc(o.shippingZone.label)} · الشحن ${o.shippingFee == null ? 'يتأكد' : money(o.shippingFee)}${o.shippingZone.eta ? ' · ' + esc(o.shippingZone.eta) : ''}</p>` : ''}
      ${o.address ? `<p class="small">${esc(o.address)}</p>` : ''}
      ${o.notes ? `<p class="small">ملاحظات العميل: ${esc(o.notes)}</p>` : ''}
      <table class="table"><thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th></tr></thead><tbody>
      ${o.items.map((it) => `<tr><td>${esc(it.name)}</td><td>${it.qty}</td><td>${it.price == null ? 'يتأكد' : money(it.price)}</td></tr>`).join('')}
      </tbody></table>
      ${o.subtotal != null ? `<p class="small" style="margin-top:8px">المنتجات ${money(o.subtotal)}${o.shippingFee ? ' + الشحن ' + money(o.shippingFee) : ''} = <b>${money((o.subtotal || 0) + (o.shippingFee || 0))}</b></p>` : ''}
      ${has('orders') ? `<div class="form-grid" style="margin-top:14px">
        <div class="field"><label>حالة الطلب</label><select id="oStatus">
          ${Object.keys(STATUS).map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${STATUS[s]}</option>`).join('')}
        </select></div>
        <div class="field"><label>الدفع</label><select id="oPay">
          <option value="unpaid" ${o.payment !== 'paid' ? 'selected' : ''}>غير مدفوع</option>
          <option value="paid" ${o.payment === 'paid' ? 'selected' : ''}>مدفوع</option>
        </select></div>
      </div>
      <div class="field"><label>ملاحظة داخلية</label><input id="oNote" value="${esc(o.adminNote || '')}"></div>` : '<p class="small muted">عندك صلاحية عرض الطلبات بس.</p>'}
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">
        ${has('orders') ? '<button class="btn btn--primary btn--sm" id="oSave">حفظ</button>' : ''}
        <a class="btn btn--sage btn--sm" target="_blank" rel="noopener" href="https://wa.me/${esc(phone)}?text=${encodeURIComponent('أهلاً' + hi + '، بخصوص طلبك رقم ' + o.number + ' من تسنيما')}">واتساب للعميل</a>
        ${has('orders') ? '<button class="btn btn--ghost btn--sm" id="oDel">حذف الطلب</button>' : ''}
      </div>
      ${digitalItems.length ? `
        <div class="digital-box">
          <h4>منتجات رقمية — الملف بيتبعت منك</h4>
          <p class="small" style="margin:0 0 10px">${digitalItems.map((it) => esc(it.name)).join('، ')}</p>
          <p class="small" style="margin:0 0 10px">
            <span class="tag ${o.digitalSent ? 'tag--ok' : 'tag--warn'}">${o.digitalSent ? 'الملف اتبعت' : 'لسه ما اتبعتش'}</span>
            ${o.digitalSent && o.digitalSentAt ? `<span class="muted small"> · ${new Date(o.digitalSentAt).toLocaleDateString('ar-EG')}</span>` : ''}
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn btn--sage btn--sm" target="_blank" rel="noopener" href="https://wa.me/${esc(phone)}?text=${encodeURIComponent(digitalMsg)}">ابعتيلها الملف على واتساب</a>
            ${has('orders') ? `<button class="btn ${o.digitalSent ? 'btn--ghost' : 'btn--primary'} btn--sm" id="oDigital">${o.digitalSent ? 'رجّعيها: لسه ما اتبعتش' : 'علّمي إن الملف اتبعت'}</button>` : ''}
          </div>
          ${o.payment !== 'paid' ? '<p class="form-note">الدفع لسه مش متأكد — الأفضل تبعتيلها الملف بعد ما تتأكدي من الدفع.</p>' : ''}
        </div>` : ''}
    `;
    const saveBtn = $('#oSave');
    if (saveBtn) saveBtn.addEventListener('click', async () => {
      await api('/admin/order/' + o.id, 'POST', {
        status: $('#oStatus').value, payment: $('#oPay').value, note: $('#oNote').value,
      });
      loadData();
      box.hidden = true;
    });
    const delBtn = $('#oDel');
    if (delBtn) delBtn.addEventListener('click', async () => {
      if (!confirm('حذف الطلب نهائي؟')) return;
      await api('/admin/order/' + o.id, 'DELETE');
      loadData();
      box.hidden = true;
    });
    const digitalBtn = $('#oDigital');
    if (digitalBtn) digitalBtn.addEventListener('click', async () => {
      await api('/admin/order/' + o.id, 'POST', { digitalSent: !o.digitalSent });
      await loadData();
      box.hidden = true;
      const row = document.querySelector('[data-order="' + o.id + '"]');
      if (row) row.click();
    });
    labelTables(box);
    box.scrollIntoView({ behavior: 'smooth' });
  });

  /* ------------------------------------------------ content */
  function renderContent() {
    const form = $('#contentForm');
    const c = DATA.content || {};
    ['heroTitle', 'heroSub', 'heroCta1', 'heroCta2', 'intro', 'surpriseTitle', 'surpriseText', 'surpriseDone', 'surpriseReveal', 'surpriseContent', 'about', 'privacy', 'returns', 'shipping', 'contactNote'].forEach((k) => {
      if (form[k]) form[k].value = c[k] || '';
    });
    renderFaq(c.faq || []);
  }
  function renderFaq(list) {
    const box = $('#faqEditor');
    box.innerHTML = list.map((f, i) => `<div style="display:grid;gap:6px;border:1px solid var(--sage-s);border-radius:12px;padding:10px" data-faqrow>
      <input placeholder="السؤال" value="${esc(f.q)}" data-fq>
      <textarea placeholder="الجواب" rows="2" data-fa>${esc(f.a)}</textarea>
      <button type="button" class="cart-item__rm" data-fdel>حذف السؤال</button>
    </div>`).join('');
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#addFaq')) {
      const list = readFaq(); list.push({ q: '', a: '' }); renderFaq(list);
    }
    if (e.target.closest('[data-fdel]')) {
      const row = e.target.closest('[data-faqrow]');
      const idx = Array.from($('#faqEditor').children).indexOf(row);
      const list = readFaq(); list.splice(idx, 1); renderFaq(list);
    }
  });
  function readFaq() {
    return $$('[data-faqrow]').map((row) => ({ q: $('[data-fq]', row).value, a: $('[data-fa]', row).value }))
      .filter((f) => f.q.trim());
  }

  $('#contentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const content = {};
    ['heroTitle', 'heroSub', 'heroCta1', 'heroCta2', 'intro', 'surpriseTitle', 'surpriseText', 'surpriseDone', 'surpriseReveal', 'surpriseContent', 'about', 'privacy', 'returns', 'shipping', 'contactNote'].forEach((k) => { content[k] = fd.get(k) || ''; });
    content.faq = readFaq();
    await api('/admin/content', 'POST', { content: content });
    $('#contentSaved').hidden = false;
    setTimeout(() => { $('#contentSaved').hidden = true; }, 2500);
    loadData();
  });

  /* ------------------------------------------------ settings */
  function renderSettings() {
    const form = $('#settingsForm');
    const s = DATA.settings || {};
    ['countdownTarget', 'whatsapp', 'phone', 'email', 'address', 'facebook', 'youtube', 'instagram', 'tiktok', 'surpriseDate', 'orderNoticeTo'].forEach((k) => {
      if (form[k]) form[k].value = s[k] || '';
    });
    if (form.surpriseDate && !form.surpriseDate.value) form.surpriseDate.value = '2026-12-23';
    if (form.surprisePercent) form.surprisePercent.value = s.surprisePercent == null ? 25 : s.surprisePercent;
    form.surpriseEnabled.value = (s.surpriseEnabled == null ? true : !!s.surpriseEnabled) ? 'true' : 'false';
    if (form.surpriseEarly) form.surpriseEarly.value = s.surpriseEarly ? 'true' : 'false';
    renderZones(s.shippingZones || []);
  }

  /* أسعار الشحن */
  function renderZones(list) {
    const box = $('[data-zones-editor]');
    if (!box) return;
    box.innerHTML = list.map((z) => `<div class="zone-row" data-zone-row data-id="${esc(z.id || '')}">
      <input data-zone-label value="${esc(z.label || '')}" placeholder="المنطقة (مثال: القاهرة والجيزة)" aria-label="المنطقة">
      <input data-zone-fee type="number" min="0" step="1" value="${z.fee == null ? '' : esc(z.fee)}" placeholder="السعر" aria-label="سعر الشحن">
      <input data-zone-eta value="${esc(z.eta || '')}" placeholder="مدة التوصيل" aria-label="مدة التوصيل">
      <button class="btn btn--ghost btn--sm" type="button" data-zone-del aria-label="حذف المنطقة">حذف</button>
    </div>`).join('');
  }
  function readZones() {
    return $$('[data-zone-row]').map((r) => ({
      id: r.getAttribute('data-id') || '',
      label: $('[data-zone-label]', r).value.trim(),
      fee: $('[data-zone-fee]', r).value === '' ? null : Number($('[data-zone-fee]', r).value),
      eta: $('[data-zone-eta]', r).value.trim(),
    })).filter((z) => z.label);
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#zoneAdd')) {
      renderZones(readZones().concat([{ id: '', label: '', fee: null, eta: '' }]));
      return;
    }
    const del = e.target.closest('[data-zone-del]');
    if (del) {
      const row = del.closest('[data-zone-row]');
      const idx = Array.from($('[data-zones-editor]').children).indexOf(row);
      const list = readZones();
      list.splice(idx, 1);
      renderZones(list);
    }
  });
  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const settings = {};
    ['countdownTarget', 'whatsapp', 'phone', 'email', 'address', 'facebook', 'youtube', 'instagram', 'tiktok', 'surpriseDate', 'orderNoticeTo'].forEach((k) => { settings[k] = fd.get(k) || ''; });
    settings.surpriseEnabled = fd.get('surpriseEnabled') === 'true';
    settings.surpriseEarly = fd.get('surpriseEarly') === 'true';
    settings.surprisePercent = Number(fd.get('surprisePercent') || 0);
    settings.shippingZones = readZones();
    await api('/admin/settings', 'POST', { settings: settings });
    $('#settingsSaved').hidden = false;
    setTimeout(() => { $('#settingsSaved').hidden = true; }, 2500);
    loadData();
  });

  /* ------------------------------------------------ bulk prices */
  let bulkRows = [];
  function parseBulk(text) {
    const out = [];
    String(text || '').split('\n').forEach((line) => {
      const raw = line.trim().replace(/\u200f|\u200e/g, '');
      if (!raw) return;
      const m = raw.match(/^(.*?)\s*(?:=|,|\t|;|\s-\s)\s*([0-9]+(?:\.[0-9]+)?)\s*(?:ج\.م|جنيه|EGP)?$/i);
      if (!m) {
        const m2 = raw.match(/^([0-9]+(?:\.[0-9]+)?)\s*(?:=|,|\t|;)\s*(.+)$/);
        if (m2) out.push({ name: m2[2].trim(), price: Number(m2[1]) });
        return;
      }
      out.push({ name: m[1].trim().replace(/^["']|["']$/g, ''), price: Number(m[2]) });
    });
    return out;
  }
  function renderBulkPreview(rows) {
    const box = $('#bulkResult');
    const norm = (x) => String(x || '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
    const lines = rows.map((r) => {
      const p = DATA.products.find((x) => norm(x.name) === norm(r.name)) ||
        DATA.products.find((x) => norm(x.name).includes(norm(r.name)) || norm(r.name).includes(norm(x.name)));
      return { row: r, product: p };
    });
    const okCount = lines.filter((l) => l.product).length;
    box.innerHTML = `<p class="small"><b>${okCount}</b> من <b>${rows.length}</b> سطر اتطابقوا.</p>
      <table class="table"><thead><tr><th>اللي كتبتيه</th><th>المنتج في المتجر</th><th>السعر</th></tr></thead><tbody>
      ${lines.map((l) => `<tr>
        <td class="small">${esc(l.row.name)}</td>
        <td class="small">${l.product ? esc(l.product.name) : '<span class="tag tag--warn">مش لاقي منتج بالاسم ده</span>'}</td>
        <td>${money(l.row.price)}</td></tr>`).join('')}
      </tbody></table>`;
    labelTables(box);
    $('#bulkApply').disabled = okCount === 0;
    return lines.filter((l) => l.product).map((l) => ({ id: l.product.id, name: l.product.name, price: l.row.price }));
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('#bulkPreview')) {
      bulkRows = parseBulk($('#bulkText').value);
      if (!bulkRows.length) { $('#bulkResult').innerHTML = '<p class="small" style="color:var(--terra)">مفيش سطور مقروءة. اكتبي: اسم المنتج = السعر</p>'; $('#bulkApply').disabled = true; return; }
      renderBulkPreview(bulkRows);
    }
    if (e.target.closest('#bulkApply')) {
      const payload = renderBulkPreview(bulkRows);
      api('/admin/prices', 'POST', { prices: payload }).then((r) => {
        if (r.ok) {
          $('#bulkResult').innerHTML = `<div class="alert alert--ok">تم تحديث ${r.data.applied.length} سعر${r.data.missing.length ? ' — و' + r.data.missing.length + ' اسم مش متطابق' : ''}.</div>`;
          $('#bulkApply').disabled = true;
          $('#bulkText').value = '';
          loadData();
        }
      });
    }
  });
  $('#bulkFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const fr = new FileReader();
    fr.onload = () => { $('#bulkText').value = String(fr.result); $('#bulkPreview').click(); };
    fr.readAsText(f, 'utf-8');
  });

  /* ------------------------------------------------ backup / restore */
  $('#restoreFile').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    if (!confirm('استرجاع نسخة هيستبدل كل حاجة موجودة دلوقتي (منتجات وطلبات ومحتوى وحسابات). متأكدة؟')) return;
    const fr = new FileReader();
    fr.onload = async () => {
      let parsed;
      try { parsed = JSON.parse(String(fr.result)); } catch (err) { alert('الملف مش نسخة صالحة.'); return; }
      const r = await api('/admin/restore', 'POST', { db: parsed });
      const msg = $('#restoreMsg');
      msg.hidden = false;
      msg.textContent = r.ok ? `تم الاسترجاع: ${r.data.products} منتج و${r.data.orders} طلب.` : 'مقدرتش أسترجع الملف.';
      if (r.ok) loadData();
    };
    fr.readAsText(f, 'utf-8');
  });

  /* ------------------------------------------------ الحسابات (المالك) */
  const PERM_LABELS = {
    products: 'تعديل المنتجات والأقسام',
    prices: 'الأسعار وتعديل سعر المنتج',
    images: 'رفع الصور والملفات',
    orders: 'الطلبات وتغيير حالتها',
    csv: 'تنزيل ملف الطلبات (CSV)',
    content: 'المحتوى والسياسات',
    settings: 'الإعدادات وبيانات التواصل',
    backup: 'النسخة الاحتياطية والاسترجاع',
  };
  function permBoxes(nameFor, perms) {
    return Object.keys(PERM_LABELS).map((k) =>
      `<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="${nameFor(k)}" ${perms && perms[k] ? 'checked' : ''}> ${esc(PERM_LABELS[k])}</label>`).join('');
  }
  async function loadStaff() {
    if (!ME.isOwner) return;
    const r = await api('/admin/staff');
    if (!r.ok) return;
    STAFF = r.data;
    renderStaff();
  }
  function renderStaff() {
    $('#newPerms').innerHTML = permBoxes((k) => 'new-' + k, null);
    const list = (STAFF && STAFF.staff) || [];
    if (!list.length) {
      $('#staffList').innerHTML = '<p class="muted small">لسه مفيش مديرين. ضيفي واحد من الفورم اللي فوق.</p>';
      return;
    }
    $('#staffList').innerHTML = list.map((s) => `<div style="border:1px solid rgba(77,62,53,.12);border-radius:14px;padding:14px;margin-bottom:12px">
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;align-items:center">
        <div><b>${esc(s.name)}</b> <span class="small muted">${esc(s.email)}</span></div>
        <span class="tag ${s.disabled ? '' : s.pending ? 'tag--warn' : 'tag--ok'}">${s.disabled ? 'موقوف' : s.pending ? 'مستني يدخل' : 'نشط'}</span>
      </div>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;margin-top:10px">${permBoxes((k) => 'p-' + s.id + '-' + k, s.perms)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
        <button class="btn btn--primary btn--sm" data-staff-save="${esc(s.id)}">حفظ الصلاحيات</button>
        <button class="btn btn--ghost btn--sm" data-staff-toggle="${esc(s.id)}">${s.disabled ? 'تشغيل' : 'إيقاف'}</button>
        <button class="btn btn--ghost btn--sm" data-staff-invite="${esc(s.id)}">لينك دعوة جديد</button>
        <button class="btn btn--ghost btn--sm" data-staff-del="${esc(s.id)}">حذف</button>
      </div>
      <div class="small" data-staff-msg="${esc(s.id)}" hidden style="margin-top:8px"></div>
    </div>`).join('');
  }
  function readPerms(prefix) {
    const out = {};
    Object.keys(PERM_LABELS).forEach((k) => { const el = $('[name="' + prefix + k + '"]'); out[k] = !!(el && el.checked); });
    return out;
  }
  function showInvite(path) {
    if (!path) return;
    $('#inviteBox').hidden = false;
    $('#inviteLink').value = location.origin + path;
    $('#inviteLink').select();
  }
  $('#staffForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const r = await api('/admin/staff', 'POST', {
      name: fd.get('name'), email: fd.get('email'), password: fd.get('password'), perms: readPerms('new-'),
    });
    if (!r.ok) return formErr(e.target, ERR[r.data.error] || 'حصلت مشكلة، جربي تاني.');
    formErr(e.target, '');
    e.target.reset();
    showInvite(r.data.invitePath);
    loadStaff();
  });
  document.addEventListener('click', async (e) => {
    const save = e.target.closest('[data-staff-save]');
    if (save) {
      const id = save.getAttribute('data-staff-save');
      const r = await api('/admin/staff/' + id, 'POST', { perms: readPerms('p-' + id + '-') });
      const msg = $('[data-staff-msg="' + id + '"]');
      if (msg) { msg.hidden = false; msg.textContent = r.ok ? 'تم حفظ الصلاحيات.' : 'مقدرتش أحفظ.'; }
      loadStaff();
    }
    const tog = e.target.closest('[data-staff-toggle]');
    if (tog) {
      const id = tog.getAttribute('data-staff-toggle');
      const s = ((STAFF && STAFF.staff) || []).find((x) => x.id === id);
      if (!s) return;
      await api('/admin/staff/' + id, 'POST', { disabled: !s.disabled });
      loadStaff();
    }
    const inv = e.target.closest('[data-staff-invite]');
    if (inv) {
      const id = inv.getAttribute('data-staff-invite');
      if (!confirm('لينك دعوة جديد هيلغي كلمة السر القديمة (لو موجودة). تكمل؟')) return;
      const r = await api('/admin/staff/' + id, 'POST', { newInvite: true });
      if (r.ok) showInvite(r.data.invitePath);
      loadStaff();
    }
    const del = e.target.closest('[data-staff-del]');
    if (del) {
      const id = del.getAttribute('data-staff-del');
      if (!confirm('حذف المدير نهائيًا؟')) return;
      await api('/admin/staff/' + id, 'DELETE');
      loadStaff();
    }
    if (e.target.closest('#copyInvite')) {
      const inp = $('#inviteLink');
      inp.select();
      try { await navigator.clipboard.writeText(inp.value); } catch (err) { document.execCommand('copy'); }
      e.target.textContent = 'اتنسخ ✓';
      setTimeout(() => { e.target.textContent = 'انسخي'; }, 1500);
    }
  });

  /* ------------------------------------------------ password */
  $('#passForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const r = await api('/admin/password', 'POST', { current: fd.get('current'), next: fd.get('next') });
    if (r.ok) { $('#passOk').hidden = false; e.target.reset(); setTimeout(() => { $('#passOk').hidden = true; }, 2500); }
    else alert(r.data.error === 'bad_credentials' ? 'كلمة السر الحالية غلط.' : 'كلمة السر الجديدة قصيرة.');
  });

  boot();
})();
