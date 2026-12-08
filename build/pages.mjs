/* يبني صفحات الموقع الثابتة */
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(process.cwd(), 'public');

const head = (title, desc, page, extra = '') => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="/assets/hero-scene.jpg">
<meta property="og:type" content="website">
<meta name="theme-color" content="#FAF5EC">
<link rel="icon" href="/assets/logo.jpg">
<link rel="apple-touch-icon" href="/assets/logo.jpg">
<link rel="stylesheet" href="/assets/css/fonts.css">
<link rel="stylesheet" href="/assets/css/style.css">
<script>document.documentElement.classList.add("js")</script>
${extra}
</head>
<body data-page="${page}">
<a href="#main" class="skip" style="position:absolute;inset-inline-start:-9999px">تخطي للمحتوى</a>
<div data-header></div>
<main id="main">`;

const foot = `
</main>
<div data-footer></div>
<script src="/assets/js/site.js" defer></script>
</body>
</html>`;

const write = (name, html) => fs.writeFileSync(path.join(OUT, name), html);

/* ------------------------------------------------------------------ home */
const home = head(
  'تسنيما | كتب وأنشطة تعليمية للأطفال وبلانرز — إضافة تحلي حياتك',
  'تسنيما: كتب وأنشطة تعليمية وتربوية للأطفال، منتجات للمهارات الأولية والمهارات الاجتماعية وصعوبات التعلم، وبلانر السنة الجديدة وبلانر رمضان.',
  'home') + `
<section class="hero">
  <div class="wrap hero__inner">
    <div class="hero__copy">
      <span class="eyebrow reveal">تسنيما · إضافة تحلي حياتك</span>
      <h1 class="reveal d1"><span data-content="heroTitle">أهلاً بيكم في عالم تسنيما!</span></h1>
      <p class="hero__sub reveal d2" data-content="heroSub">هنا كل خطوة صغيرة في رحلة التعلم تستحق احتفالاً كبيراً.</p>
      <div class="hero__cta reveal d3">
        <a class="btn btn--primary" href="/products.html"><span data-content="heroCta1">اكتشفوا منتجاتنا</span></a>
        <a class="btn btn--ghost" href="#worlds"><span data-content="heroCta2">تعالوا نكتشف عالم تسنيما</span></a>
      </div>
      <div class="hero__badges reveal d4">
        <span class="chip">✦ دفع عند الاستلام</span>
        <span class="chip">✦ شحن لكل المحافظات</span>
        <span class="chip">✦ معاينة قبل الدفع</span>
      </div>
    </div>
    <div class="hero__art reveal d2">
      <div data-floaties></div>
      <div class="hero__blob" style="position:absolute;width:min(96%,460px);aspect-ratio:1;border-radius:50%;background:radial-gradient(circle at 40% 35%,#FDF1E4,#EFE9DC 70%,#E7EBDD);filter:blur(2px);opacity:.9"></div>
      <img class="hero__chars hero__wave" src="/assets/characters-group.png" alt="شخصيات تسنيما: تسنيم بتلوّح وصحابها وتولة" width="520" height="349" fetchpriority="high">
    </div>
  </div>
</section>

<section class="section section--tight">
  <div class="wrap center">
    <p class="lead reveal" style="margin-inline:auto;font-size:1.12rem" data-content="intro">تسنيما بتعمل كتب وأنشطة تعليمية وتربوية للأطفال، وبلانرز بتنظّم بيها السنة، بمحتوى تحت إشراف متخصصين.</p>
  </div>
</section>

<section class="section" id="categories">
  <div class="wrap">
    <div class="center" style="margin-bottom:28px">
      <span class="eyebrow reveal">الأقسام</span>
      <h2 class="reveal d1">اختاري اللي يناسب طفلك</h2>
    </div>
    <div class="cat-grid" data-render="categories"></div>
  </div>
</section>

<section class="section" style="background:var(--cream-2)">
  <div class="wrap">
    <div style="display:flex;align-items:end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px">
      <div>
        <span class="eyebrow reveal">مختارة</span>
        <h2 class="reveal d1" style="margin:0">منتجات مميزة</h2>
      </div>
      <a class="btn btn--ghost btn--sm reveal d2" href="/products.html">كل المنتجات</a>
    </div>
    <div class="product-grid" data-render="featured"></div>
  </div>
</section>

<section class="section" id="worlds">
  <div class="wrap">
    <div class="center" style="margin-bottom:28px">
      <span class="eyebrow reveal">عالم تسنيما</span>
      <h2 class="reveal d1">ست عوالم… وكلها لطفلك</h2>
      <p class="lead reveal d2" style="margin-inline:auto">كل عالم فيه حاجة مختلفة: مهارات، تخاطب، تعلّم، أنشطة، بلانرز، ومفاجآت.</p>
    </div>
    <div class="worlds" data-render="worlds"></div>
  </div>
</section>

<section class="section" style="background:var(--cream-2)">
  <div class="wrap">
    <div style="display:flex;align-items:end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:24px">
      <div>
        <span class="eyebrow reveal">البلانرز</span>
        <h2 class="reveal d1" style="margin:0">بلانر السنة وبلانر رمضان</h2>
      </div>
      <a class="btn btn--ghost btn--sm reveal d2" href="/products.html?cat=planner-new">شوفي البلانرز</a>
    </div>
    <div class="product-grid" data-render="planners"></div>
  </div>
</section>

<section class="section" id="surprise">
  <div class="wrap">
    <div class="surprise reveal">
      <div class="surprise__inner">
        <div>
          <span class="eyebrow">مفاجأة</span>
          <h2 data-content="surpriseTitle">مستعدين للمفاجأة؟ 🎁</h2>
          <p data-content="surpriseText" style="color:var(--brown-2)">في يوم 23-12 في مفاجأة كبيرة مستنياكم من تسنيما!</p>
          <div class="countdown" data-countdown>
            <div class="cd-cell"><b data-cd="d">0</b><span>يوم</span></div>
            <div class="cd-cell"><b data-cd="h">00</b><span>ساعة</span></div>
            <div class="cd-cell"><b data-cd="m">00</b><span>دقيقة</span></div>
            <div class="cd-cell"><b data-cd="s">00</b><span>ثانية</span></div>
          </div>
          <div class="surprise__done" data-surprise-done></div>
          <div data-surprise-content hidden style="margin-top:16px"></div>
        </div>
        <div class="gift">
          <img class="gift__tola" src="/assets/tola.png" alt="تولة" width="78" height="143">
          <div class="gift__box">
            <svg viewBox="0 0 200 200" role="img" aria-label="صندوق هدية">
              <ellipse cx="100" cy="180" rx="62" ry="9" fill="#4D3E35" opacity=".08"/>
              <rect x="34" y="88" width="132" height="82" rx="12" fill="#B96F54"/>
              <rect x="34" y="88" width="132" height="82" rx="12" fill="url(#g1)" opacity=".25"/>
              <rect x="88" y="88" width="24" height="82" fill="#F4E1D5"/>
              <g class="gift__lid">
                <rect x="26" y="62" width="148" height="32" rx="10" fill="#C97F63"/>
                <rect x="88" y="62" width="24" height="32" fill="#F4E1D5"/>
                <path d="M100 62c-14 0-26-6-26-14s14-10 20-2c4 5 6 10 6 16z" fill="#9FAA91"/>
                <path d="M100 62c14 0 26-6 26-14s-14-10-20-2c-4 5-6 10-6 16z" fill="#9FAA91"/>
                <circle cx="100" cy="46" r="7" fill="#7E8C6F"/>
              </g>
              <defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
            </svg>
          </div>
        </div>
      </div>
    </div>
  </div>
</section>

<section class="section">
  <div class="wrap">
    <div class="center" style="margin-bottom:26px">
      <span class="eyebrow reveal">ليه تسنيما</span>
      <h2 class="reveal d1">تشترى وانت مطمنة</h2>
    </div>
    <div class="why">
      <div class="why__item reveal"><svg viewBox="0 0 24 24"><path d="M12 3 5 6v6c0 4.4 3 8 7 9 4-1 7-4.6 7-9V6z"/><path d="m9 12 2 2 4-4"/></svg><h3>محتوى تحت إشراف متخصصين</h3><p>محتوى توعوي وتعليمي تحت إشراف متخصصين، ومش بديل عن استشارة الطبيب أو الأخصائي.</p></div>
      <div class="why__item reveal d1"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg><h3>دفع عند الاستلام</h3><p>تدفعي لما يوصلك، أو تحويل مسبق لو حابة — والإجمالي بيتأكد قبل التنفيذ.</p></div>
      <div class="why__item reveal d2"><svg viewBox="0 0 24 24"><path d="M3 16V6h11v10M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/></svg><h3>شحن لكل المحافظات</h3><p>بنشحن لكل محافظات مصر، وتكلفة الشحن بتتعرف قبل تأكيد الطلب.</p></div>
      <div class="why__item reveal d3"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19v15H6.5A2.5 2.5 0 0 0 4 20.5z"/></svg><h3>معاينة قبل الدفع</h3><p>افحصي المنتج قدام المندوب قبل الدفع، ولو فيه عيب ارفضي الاستلام في نفس اللحظة.</p></div>
    </div>
  </div>
</section>

<section class="section" style="background:var(--cream-2)">
  <div class="wrap">
    <div class="center" style="margin-bottom:24px">
      <span class="eyebrow reveal">أسئلة</span>
      <h2 class="reveal d1">أسئلة بتتكرر</h2>
    </div>
    <div class="faq" data-render="faq"></div>
    <div class="center" style="margin-top:22px"><a class="btn btn--ghost btn--sm" href="/faq.html">كل الأسئلة</a></div>
  </div>
</section>
` + foot;
write('index.html', home);

/* -------------------------------------------------------------- products */
write('products.html', head('جميع المنتجات | تسنيما', 'كل منتجات تسنيما: كتب، أنشطة، ملفات تعليمية، وبلانرز — مطبوعة ورقمية.', 'products') + `
<section class="page-head">
  <div class="wrap">
    <span class="eyebrow reveal">المتجر</span>
    <h1 class="reveal d1" data-render="title">جميع المنتجات</h1>
    <p class="reveal d2" data-render="count"></p>
  </div>
</section>
<section class="section section--tight">
  <div class="wrap">
    <div class="field" style="max-width:420px;margin:0 auto 20px">
      <input type="search" placeholder="ابحثي باسم المنتج…" data-search aria-label="بحث">
    </div>
    <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center;margin-bottom:28px" data-render="chips"></div>
    <div class="product-grid" data-render="grid"></div>
  </div>
</section>
` + foot);

/* --------------------------------------------------------------- product */
write('product.html', head('تفاصيل المنتج | تسنيما', 'تفاصيل المنتج، المحتوى، والسعر — تسنيما.', 'product') + `
<div class="wrap"><nav class="crumbs"><a href="/">الرئيسية</a> · <a href="/products.html">المنتجات</a></nav></div>
<section class="section section--tight"><div class="wrap" data-product></div></section>
` + foot);

/* ------------------------------------------------------------------ cart */
write('cart.html', head('سلة المشتريات | تسنيما', 'راجعي سلة مشترياتك وأتمّي الطلب.', 'cart') + `
<section class="page-head"><div class="wrap"><span class="eyebrow reveal">السلة</span><h1 class="reveal d1">سلة المشتريات</h1></div></section>
<section class="section section--tight">
  <div class="wrap cart-layout">
    <div class="card" style="padding:10px 22px" data-cart></div>
    <aside class="summary" data-summary></aside>
  </div>
</section>
` + foot);

/* -------------------------------------------------------------- checkout */
write('checkout.html', head('إتمام الطلب | تسنيما', 'أكملي بياناتك لتأكيد الطلب — دفع عند الاستلام.', 'checkout') + `
<section class="page-head"><div class="wrap"><span class="eyebrow reveal">خطوة أخيرة</span><h1 class="reveal d1">إتمام الطلب</h1></div></section>
<section class="section section--tight">
  <div class="wrap cart-layout">
    <form class="card" style="padding:22px" data-checkout novalidate>
      <div class="alert alert--err" data-err hidden></div>
      <div class="form-grid">
        <div class="field field--full">
          <label for="name">الاسم بالكامل</label>
          <input id="name" name="name" autocomplete="name" required placeholder="اسمك زي ما تحبي ننادي بيه">
        </div>
        <div class="field field--full">
          <label for="phone">رقم الموبايل</label>
          <input id="phone" name="phone" inputmode="tel" autocomplete="tel" required placeholder="01xxxxxxxxx">
          <span class="hint">عليه هنتواصل معاكي لتأكيد الطلب.</span>
        </div>
      </div>
      <div data-printed-fields hidden>
        <h3 style="margin-top:20px;font-size:1.05rem">بيانات الشحن (للمنتجات المطبوعة)</h3>
        <div class="form-grid">
          <div class="field">
            <label for="governorate">المحافظة</label>
            <input id="governorate" name="governorate" placeholder="مثال: الإسكندرية">
          </div>
          <div class="field">
            <label for="shippingMethod">طريقة الشحن</label>
            <select id="shippingMethod" name="shippingMethod">
              <option value="home">توصيل للعنوان</option>
              <option value="office">استلام من مكتب الشحن</option>
            </select>
          </div>
          <div class="field field--full">
            <label for="address">العنوان بالتفصيل</label>
            <textarea id="address" name="address" placeholder="الشارع، رقم العمارة، الدور، علامة مميزة"></textarea>
          </div>
        </div>
      </div>
      <h3 style="margin-top:20px;font-size:1.05rem">طريقة الدفع</h3>
      <div class="radio-row">
        <label class="radio"><input type="radio" name="paymentMethod" value="cod" checked><span><b>دفع عند الاستلام</b><span>تدفعي للمندوب لما يوصلك الطلب.</span></span></label>
        <label class="radio"><input type="radio" name="paymentMethod" value="transfer"><span><b>تحويل مسبق</b><span>هنبعتلك تفاصيل التحويل بعد تأكيد الطلب.</span></span></label>
      </div>
      <div class="field" style="margin-top:16px">
        <label for="notes">ملاحظات (اختياري)</label>
        <textarea id="notes" name="notes" placeholder="أي حاجة تحبي تقوليها عن حالة طفلك أو الطلب"></textarea>
      </div>
      <input type="text" name="website" tabindex="-1" autocomplete="off" style="position:absolute;inset-inline-start:-9999px" aria-hidden="true">
      <button class="btn btn--primary btn--block" type="submit" data-submit style="margin-top:8px">تأكيد الطلب</button>
      <p class="form-note">بالضغط على تأكيد الطلب، بياناتك بتتستخدم بس لتنفيذ طلبك ومش بتتشارك مع أي طرف خارج فريق تسنيما. <a href="/privacy.html">سياسة الخصوصية</a></p>
    </form>
    <aside class="summary">
      <h3 style="margin-top:0">ملخص الطلب</h3>
      <div data-checkout-summary></div>
      <div class="summary__row"><span>الشحن</span><span>حسب المحافظة</span></div>
      <p class="form-note">الطلب بيتأكد تلقائيًا لو مردتيش على رسالة التأكيد خلال ٤٨ ساعة.</p>
    </aside>
  </div>
</section>
` + foot);

/* --------------------------------------------------------- order success */
write('order-success.html', head('تم استلام طلبك | تسنيما', 'طلبك وصلنا وهنتواصل معاكي للتأكيد.', 'success') + `
<section class="section"><div class="wrap" data-success></div></section>
` + foot);

/* ----------------------------------------------------------------- about */
write('about.html', head('من نحن | تسنيما', 'تسنيما: إضافة تحلي حياتك — كتب وأنشطة تعليمية وتربوية للأطفال وبلانرز.', 'content') + `
<section class="page-head"><div class="wrap"><span class="eyebrow reveal">تسنيما</span><h1 class="reveal d1">من نحن</h1></div></section>
<section class="section">
  <div class="wrap">
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:34px;align-items:center" class="about-grid">
      <div class="prose" style="margin:0">
        <p data-field="about"></p>
      </div>
      <div class="reveal" style="text-align:center">
        <img src="/assets/characters-group.png" alt="شخصيات تسنيما" style="max-width:460px;margin-inline:auto;filter:drop-shadow(0 16px 26px rgba(77,62,53,.14))">
      </div>
    </div>
  </div>
</section>
` + foot);

/* --------------------------------------------------------------- contact */
write('contact.html', head('تواصل معنا | تسنيما', 'طرق التواصل الرسمية مع تسنيما.', 'content') + `
<section class="page-head"><div class="wrap"><span class="eyebrow reveal">تواصل</span><h1 class="reveal d1">تواصل معنا</h1><p class="reveal d2">أي سؤال عن منتج أو طلب، إحنا هنا.</p></div></section>
<section class="section section--tight">
  <div class="wrap" style="max-width:760px">
    <div class="card" style="padding:26px">
      <ul class="contact-list" data-contact style="list-style:none;padding:0;margin:0;display:grid;gap:14px"></ul>
      <p class="form-note" data-field="contactNote" style="margin-top:18px"></p>
    </div>
  </div>
</section>
<style>.contact-list li{display:flex;align-items:center;gap:12px;font-family:var(--head)}.contact-list svg{width:22px;height:22px;stroke:var(--terra);fill:none;stroke-width:1.7}</style>
` + foot);

/* ------------------------------------------------------------------- faq */
write('faq.html', head('الأسئلة الشائعة | تسنيما', 'أجوبة عن الطلب والدفع والشحن والاسترجاع.', 'content') + `
<section class="page-head"><div class="wrap"><span class="eyebrow reveal">مساعدة</span><h1 class="reveal d1">الأسئلة الشائعة</h1></div></section>
<section class="section section--tight"><div class="wrap"><div class="faq" data-render="faq"></div></div></section>
` + foot);

/* -------------------------------------------------------------- policies */
const policyPage = (file, title, desc, field) => write(file, head(title + ' | تسنيما', desc, 'content') + `
<section class="page-head"><div class="wrap"><h1 class="reveal">${title}</h1></div></section>
<section class="section section--tight"><div class="wrap"><div class="prose"><div data-field="${field}"></div></div></div></section>
` + foot);
policyPage('shipping.html', 'سياسة الشحن والتوصيل', 'سياسة الشحن والتوصيل في تسنيما.', 'shipping');
policyPage('returns.html', 'سياسة الاستبدال والاسترجاع', 'سياسة الاستبدال والاسترجاع في تسنيما.', 'returns');
policyPage('privacy.html', 'سياسة الخصوصية', 'سياسة الخصوصية في تسنيما.', 'privacy');

/* ------------------------------------------------------------------- 404 */
write('404.html', head('الصفحة مش موجودة | تسنيما', 'الصفحة اللي بتدوري عليها مش موجودة.', 'content') + `
<section class="section"><div class="wrap center">
  <h1>الصفحة مش موجودة</h1>
  <p class="muted">ممكن اللينك قديم أو فيه غلطة.</p>
  <a class="btn btn--primary" href="/">الرئيسية</a>
</div></section>
` + foot);

console.log('تم بناء الصفحات');
