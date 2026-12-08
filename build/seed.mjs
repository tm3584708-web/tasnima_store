/* يبني بيانات المتجر من ملفات المنتجات الحقيقية */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'data', 'db.json');
const COVERS_SRC = '/downloads/covers';
const COVERS_DST = path.join(ROOT, 'public', 'assets', 'covers');
fs.mkdirSync(COVERS_DST, { recursive: true });

const rows = fs.readFileSync('/tmp/dl_all.tsv', 'utf8').trim().split('\n').map((l) => {
  const [id, , name] = l.split('\t');
  return { id, name };
});
const meta = {};
fs.readFileSync('/tmp/meta.tsv', 'utf8').trim().split('\n').forEach((l) => {
  const [id, pages] = l.split('\t');
  meta[id] = pages ? Number(pages) : null;
});

const clean = (n) => n
  .replace(/\.pdf$/i, '')
  .replace(/\s*-\s*PDF$/i, '')
  .replace(/\s*-\s*نسخة محسّنة v2$/i, ' (نسخة محسّنة)')
  .replace(/\s+-\s+/g, ' — ').replace(/\s+/g, ' ')
  .trim();

const CATEGORIES = [
  { id: 'skills', name: 'كتب المهارات الأولية', icon: 'book', order: 1, kind: 'subject', published: true },
  { id: 'social', name: 'المهارات الاجتماعية', icon: 'heart', order: 2, kind: 'subject', published: true },
  { id: 'speech', name: 'منتجات التخاطب', icon: 'speech', order: 3, kind: 'subject', published: true },
  { id: 'learning', name: 'صعوبات التعلم', icon: 'brain', order: 4, kind: 'subject', published: true },
  { id: 'syndromes', name: 'كتب وأنشطة المتلازمات والإعاقات', icon: 'sparkle', order: 5, kind: 'subject', published: true },
  { id: 'activities', name: 'الأنشطة والملفات التعليمية', icon: 'palette', order: 6, kind: 'subject', published: true },
  { id: 'stories', name: 'قصص الأنبياء', icon: 'moon', order: 7, kind: 'subject', published: true },
  { id: 'planner-new', name: 'بلانر السنة الجديدة', icon: 'calendar', order: 8, kind: 'subject', published: true },
  { id: 'planner-ramadan', name: 'بلانر رمضان', icon: 'moon', order: 9, kind: 'subject', published: true },
  { id: 'digital', name: 'المنتجات الرقمية', icon: 'sparkle', order: 10, kind: 'format', filter: 'digital', published: true },
  { id: 'printed', name: 'المنتجات المطبوعة', icon: 'book', order: 11, kind: 'format', filter: 'printed', published: true },
];

/* تصنيف ووصف كل منتج حسب محتواه الحقيقي */
function spec(name) {
  const n = name;
  if (n.includes('بلانر السنة 2027 مع المراجعة')) return {
    cat: 'planner-new', featured: true, age: '',
    short: 'بلانر ٢٠٢٧ مع صفحة مراجعة في آخر كل شهر.',
    desc: 'بلانر «سنة على مزاجي ٢٠٢٧» — شهورك وأهدافك، وصفحة مراجعة في آخر كل شهر ترجعي لها وتعدّلي الخطة بدل ما تسيبيها. صفحات النهاية بتحتفل بالإنجازات حتى لو الهدف مكمّلش.',
    goals: ['تنظيم السنة على شهور', 'مراجعة شهرية للأهداف', 'صفحة احتفال بالإنجازات'],
  };
  if (n.includes('بلانر السنة 2027')) return {
    cat: 'planner-new', featured: false, age: '',
    short: 'بلانر سنة كامل ٢٠٢٧ بتصميم تسنيما.',
    desc: 'بلانر «سنة على مزاجي ٢٠٢٧» — مساحة لاسمك وصورتك، شهورك وأهدافك، والمناسبات والأعياد متعلّمة في مكانها.',
    goals: ['تنظيم الشهور والأهداف', 'متابعة المناسبات'],
  };
  if (n.includes('بلانر رمضان')) return {
    cat: 'planner-ramadan', featured: true, age: '',
    short: 'بلانر ٣٠ يوم لرمضان.',
    desc: 'بلانر رمضان ٣٠ يوم — متابعة الصيام والقيام، ختمة القرآن، الأدعية، ومساحة للدعاء، والعشر الأواخر.',
    goals: ['متابعة أيام رمضان', 'ختمة قرآن', 'أدعية ومساحة دعاء'],
  };
  if (n.includes('بلانر العروسة')) return {
    cat: 'planner-new', featured: false, age: '',
    short: 'بلانر تجهيز العروسة خطوة بخطوة.',
    desc: 'بلانر تجهيز العروسة — قوائم المشتريات والتجهيزات مقسّمة بترتيب، بمساحة لكل بند تعلّمي عليه.',
    goals: ['ترتيب تجهيزات العروسة', 'قوائم قابلة للتأشير'],
  };
  if (n.includes('مختبر تسنيما')) {
    let age = '';
    if (n.includes('٤ إلى ٦')) age = '٤ إلى ٦ سنوات';
    else if (n.includes('٧ إلى ٩')) age = '٧ إلى ٩ سنوات';
    else if (n.includes('١٠ إلى ١٢')) age = '١٠ إلى ١٢ سنة';
    return {
      cat: 'activities', featured: n.includes('لوّن واكتشف'), age,
      short: 'من سلسلة «مختبر تسنيما الصغير» — أنشطة علمية وتلوين.',
      desc: 'من سلسلة «مختبر تسنيما الصغير»: أنشطة علمية للأطفال فيها تلوين وألغاز وتوصيل وعدّ، وكل نشاط بيعلّم معلومة علمية حقيقية.',
      goals: ['مفاهيم علمية مبسطة', 'تلوين وأنشطة متنوعة', 'ملاحظة واستكشاف'],
    };
  }
  if (n.includes('لوّن خيالك')) {
    const p = n.includes('50') ? '٥٠ صفحة' : '٢٠ صفحة';
    return {
      cat: 'activities', featured: n.includes('50'), age: '',
      short: `كتيب تلوين ${p}.`,
      desc: `كتيب تلوين «لوّن خيالك» — ${p} للتلوين، بسيطة ومريحة لليد الصغيرة.`,
      goals: ['تلوين', 'تنمية الخيال'],
    };
  }
  if (n.includes('حكايات النور')) {
    const story = n.replace(/^حكايات النور\s*-\s*/, '').replace(/\s*-\s*PDF$/i, '').replace(/\.pdf$/i, '');
    return {
      cat: 'stories', featured: n.includes('قصة آدم'), age: '',
      short: `من سلسلة «حكايات النور» — ${story}.`,
      desc: `قصة ${story} بأسلوب مبسط للأطفال، من سلسلة «حكايات النور» — بدون رسم للوجوه.`,
      goals: ['قصة من قصص الأنبياء', 'أسلوب مبسط للأطفال'],
    };
  }
  if (n.includes('ضيوف قلبي')) {
    const emo = n.replace(/^ضيوف قلبي\s*-\s*/, '').replace(/\.pdf$/i, '');
    return {
      cat: 'social', featured: n.includes('غيمة خجولة'), age: '',
      short: `من سلسلة «ضيوف قلبي» — ${emo}.`,
      desc: `قصة من سلسلة «ضيوف قلبي» بتتعامل مع المشاعر: ${emo}. القصة بتفتح حوار بين الطفل وأهله عن الإحساس اللي جواه.`,
      goals: ['فهم المشاعر وتسميتها', 'حوار بين الطفل وأهله'],
    };
  }
  if (n.includes('قلب صغير')) return {
    cat: 'social', featured: true, age: '٣ إلى ٧ سنوات',
    short: 'كتاب أنشطة المهارات النفسية والاجتماعية للأطفال ٣–٧ سنوات.',
    desc: 'كتاب أنشطة المهارات النفسية والاجتماعية للأطفال من ٣ إلى ٧ سنوات. توال وصحابه بيرافقوا الطفل وهو بيفهم مشاعره، ويكون طيب، ويحافظ على نفسه — بقراءة ولعب وتلوين ورسم، من غير إجابات غلط. مش وسيلة تشخيص أو علاج.',
    goals: ['فهم المشاعر', 'الطيبة والتعامل مع الآخرين', 'حماية النفس'],
  };
  if (n.includes('مهارات المشاعر الاجتماعية')) return {
    cat: 'social', featured: false, age: '٣ إلى ٧ سنوات',
    short: 'كتاب أنشطة المهارات النفسية والاجتماعية (SEL).',
    desc: 'كتاب أنشطة المهارات النفسية والاجتماعية للأطفال من ٣ إلى ٧ سنوات، بنفس عالم «قلب صغير»: توال وصحابه، وقراءة ولعب وتلوين وحوار مع شخص كبير. مش وسيلة تشخيص أو علاج.',
    goals: ['مهارات اجتماعية', 'وعي بالمشاعر', 'حوار أسري'],
  };
  if (n.includes('شنطة القوى السحرية')) return {
    cat: 'social', featured: true, age: '٤ إلى ٨ سنوات',
    short: 'كتاب أنشطة «شنطة القوى السحرية» — ٦ قوى.',
    desc: 'كتاب أنشطة فيه ٦ محطات، كل محطة فيها قصة ونشاط وركن للأهل وشهادة في الآخر.',
    goals: ['مهارات نفسية واجتماعية', 'أنشطة مع الأهل'],
  };
  if (n.includes('بركون')) return {
    cat: 'social', featured: false, age: '',
    short: 'قصة «بُركون ضيف البيت».',
    desc: 'قصة «بُركون ضيف البيت» — حكاية عن ضيف جديد في البيت ورد فعل الطفل عليه.',
    goals: ['قصة مصورة', 'حوار عن المشاعر'],
  };
  if (n.includes('عينك وعقلك')) return {
    cat: 'learning', featured: true, age: '',
    short: 'كتيب التركيز «عينك وعقلك عند تسنيما».',
    desc: 'كتيب التركيز والانتباه — تدريبات بتشغّل عين الطفل وعقله مع بعض.',
    goals: ['تركيز وانتباه', 'متابعة بصرية'],
  };
  if (n.includes('صديق الوقت')) return {
    cat: 'learning', featured: false, age: '٤ إلى ٨ سنوات',
    short: 'كتيب الإدراك الزمني «أنا وصديق الوقت».',
    desc: 'كتيب الإدراك الزمني للأطفال من ٤ إلى ٨ سنوات — مفاهيم الوقت والترتيب بأسلوب مبسط.',
    goals: ['إدراك الوقت', 'ترتيب الأحداث'],
  };
  if (n.includes('عربي')) return {
    cat: 'skills', featured: n.includes('الجزء 1'), age: '',
    short: 'كتيب تدريبات عربي.',
    desc: 'كتيب تدريبات في اللغة العربية — حروف وكلمات وتدريبات متنوعة.',
    goals: ['حروف وكلمات', 'تدريبات كتابة'],
  };
  if (n.includes('إنجلش')) return {
    cat: 'skills', featured: false, age: '',
    short: 'كتيب تدريبات إنجليزي.',
    desc: 'كتيب تدريبات في اللغة الإنجليزية — حروف وكلمات وتدريبات متنوعة.',
    goals: ['حروف إنجليزي', 'كلمات وتدريبات'],
  };
  if (n.includes('ماث')) return {
    cat: 'skills', featured: false, age: '',
    short: 'كتيب تدريبات ماث.',
    desc: 'كتيب تدريبات في الحساب — أرقام وعدّ وعمليات بأسلوب مبسط.',
    goals: ['أرقام وعدّ', 'عمليات حسابية'],
  };
  if (n.includes('تنمية مهارات')) return {
    cat: 'skills', featured: false, age: '',
    short: 'كتيب تنمية مهارات.',
    desc: 'كتيب تنمية المهارات — أنشطة متنوعة لتنمية مهارات الطفل الأساسية.',
    goals: ['مهارات أساسية', 'أنشطة متنوعة'],
  };
  return { cat: 'activities', featured: false, age: '', short: '', desc: '', goals: [] };
}

const products = rows.map((r, i) => {
  const name = clean(r.name);
  const s = spec(name);
  const cover = path.join(COVERS_SRC, r.id + '-01.jpg');
  const imgName = r.id + '.jpg';
  if (fs.existsSync(cover)) fs.copyFileSync(cover, path.join(COVERS_DST, imgName));
  return {
    id: 'p' + String(i + 1).padStart(3, '0'),
    name,
    category: s.cat,
    type: 'both',
    price: null,
    pages: meta[r.id] || null,
    age: s.age || '',
    short: s.short,
    description: s.desc,
    goals: s.goals,
    image: '/assets/covers/' + imgName,
    featured: !!s.featured,
    published: true,
    order: i + 1,
    sourceFile: r.name,
    sourceId: r.id,
    createdAt: new Date().toISOString(),
  };
});

/* نصوص الصفحات — كلها من كلام تسنيما ومحتوى سياستها */
const content = {
  heroTitle: 'أهلاً بيكم في عالم تسنيما!',
  heroSub: 'هنا كل خطوة صغيرة في رحلة التعلم تستحق احتفالاً كبيراً.',
  heroCta1: 'اكتشفوا منتجاتنا',
  heroCta2: 'تعالوا نكتشف عالم تسنيما',
  intro: 'تسنيما بتعمل كتب وأنشطة تعليمية وتربوية للأطفال، وبلانرز بتنظّم بيها السنة — بمحتوى تحت إشراف متخصصين، ومش بديل عن استشارة الطبيب أو الأخصائي.',
  surpriseTitle: 'مستعدين للمفاجأة؟ 🎁',
  surpriseText: 'في يوم 23-12 في مفاجأة كبيرة مستنياكم من تسنيما!',
  surpriseDone: 'وصل يوم المفاجأة! افتحوا مفاجأة تسنيما ❤️',
  surpriseContent: '',
  about: 'تسنيما علامة تجارية بتعمل كتب وأنشطة تعليمية وتربوية للأطفال، وبلانرز بتنظّم بيها السنة.\n\nاسم تسنيما جاي من إن تسنيم هو الربيع اللي بيحلّي الماء في الجنة — فالبراند بييجي ويحلّي الحاجة. وعشان كده الشعار: «تسنيما… إضافة تحلي حياتك».\n\nبنشتغل على: المهارات الأولية، المهارات الاجتماعية، التخاطب، صعوبات التعلم، والأنشطة والملفات التعليمية — للأطفال العاديين وللأطفال اللي محتاجين دعم أكتر.\n\nكل محتوى تسنيما توعوي وتعليمي وتحت إشراف متخصصين، ومش بديل عن استشارة طبيب أو أخصائي لطفلك.',
  faq: [
    { q: 'إزاي أطلب؟', a: 'اختاري المنتجات وضيفيها للسلة، وكمّلي بياناتك في صفحة إتمام الطلب. بنأكد معاكي المنتج المناسب لحالة طفلك قبل أي دفع.' },
    { q: 'إيه طرق الدفع؟', a: 'الدفع عند الاستلام، أو تحويل مسبق لو حابة. بنأكدلك إجمالي المنتج والشحن قبل التنفيذ.' },
    { q: 'الشحن بيوصل فين وبكام؟', a: 'بنشحن لكل محافظات مصر. تكلفة الشحن بتتحسب حسب المحافظة وبتتعرف قبل تأكيد الطلب.' },
    { q: 'مدة التوصيل قد إيه؟', a: 'مدة التوصيل تقديرية حسب شركة الشحن والمحافظة، وهنبعتلك رقم التتبع أول ما الطلب يخرج.' },
    { q: 'ينفع أستبدل أو أرجّع؟', a: 'من حقك تعايني المنتج عند الاستلام. لو فيه عيب صناعة أو المنتج مش اللي طلبتيه، ارفضي الاستلام في نفس اللحظة وهنبعتلك البديل الصح على حسابنا. بعد قبول الاستلام وإتمام المعاينة مفيش استرجاع، باستثناء عيوب الصناعة الخفية اللي تظهر مع أول استخدام بتستبدل خلال ١٤ يوم.' },
    { q: 'المنتجات الرقمية بتوصل إزاي؟', a: 'الملف الرقمي بيتبعت بعد تأكيد الدفع، وبيبقى بلينك مخصص لطلبك — مش متاح للتحميل قبل تأكيد الدفع.' },
    { q: 'الطلب بيتلغي إمتى؟', a: 'الطلب بيتلغي تلقائيًا لو مردتيش على رسالة التأكيد خلال ٤٨ ساعة.' },
  ],
  privacy: 'بنستخدم بياناتك — الاسم والرقم والعنوان وحالة الطفل — بس لتنفيذ طلبك وخدمتك، ومش بتتشارك مع أي طرف خارج فريق تسنيما.\n\nمش بننشر صور الأطفال أو أسمائهم إلا بموافقة كتابية من الأم.\n\nلو عايزة تعرفي إيه البيانات المسجلة عندنا أو تطلبي تعديلها، كلّمينا من صفحة التواصل.',
  returns: 'من حقك تعايني المنتج عند الاستلام: افحصي المنتج قدام المندوب قبل الدفع والاستلام.\n\nلو فيه عيب صناعة أو المنتج غير اللي طلبتيه، ارفضي الاستلام في نفس اللحظة وهنبعتلك البديل الصح على حسابنا.\n\nبعد قبول الاستلام وإتمام المعاينة لا يوجد استرجاع أو استبدال.\n\nاستثناء: عيوب الصناعة الخفية التي لا تظهر إلا مع أول استخدام تُستبدل خلال ١٤ يومًا من الاستلام.',
  shipping: 'بنشحن لكل محافظات مصر، وتكلفة الشحن بتتحسب حسب المحافظة وبتتعرف قبل تأكيد الطلب.\n\nمدة التوصيل تقديرية حسب شركة الشحن والمحافظة، وهنبعتلك رقم التتبع أول ما الطلب يخرج.\n\nالطلب بيتلغي تلقائيًا لو مردتيش على رسالة التأكيد خلال ٤٨ ساعة.',
  contactNote: 'أي سؤال عن منتج أو طلب، إحنا هنا. بنرد على الرسائل في أسرع وقت.',
  worlds: [
    { icon: 'book', name: 'عالم المهارات', desc: 'قراءة وكتابة وحساب' },
    { icon: 'speech', name: 'عالم التخاطب', desc: 'لغة وتواصل' },
    { icon: 'brain', name: 'عالم التعلم', desc: 'تركيز وانتباه' },
    { icon: 'palette', name: 'عالم الأنشطة', desc: 'تلوين وألعاب' },
    { icon: 'calendar', name: 'عالم البلانرز', desc: 'تنظيم السنة' },
    { icon: 'gift', name: 'عالم المفاجآت', desc: 'حاجات مستنياكم' },
  ],
};

const settings = {
  countdownTarget: '2026-12-23T00:00:00+02:00',
  surpriseEnabled: false,
  whatsapp: '',
  phone: '',
  email: '',
  address: '',
  facebook: '',
  youtube: 'https://www.youtube.com/@tasnimaeg',
  instagram: '',
  tiktok: '',
  shippingMethods: [],
};

fs.writeFileSync(OUT, JSON.stringify({ version: 1, owner: null, settings, content, categories: CATEGORIES, products, orders: [] }, null, 2));
console.log('منتجات:', products.length, '| أقسام:', CATEGORIES.length, '| صور:', fs.readdirSync(COVERS_DST).length);
