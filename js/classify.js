// تصنيف الشكاوى بدون إنترنت: كلمات دالة لكل فئة + المرفقات ذات الصلة
import { tokenize, norm } from "./text.js";

export const CATEGORIES = [
  { id: "license", pins: [["law-hp",2],["law-hp",28],["law-phi",4],["law-phi",8],["law-phi",20]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "مزاولة المهنة أو التشغيل دون ترخيص", annexes: [8, 9, 7, 11, 12, 13, 14],
    words: "ترخيص رخصة مرخص تراخيص تصنيف مصنف مصنفة التخصصات مزاولة مؤهل منتحل مزورة انتهاء سجل تجاري افتتاح امتيازات صلاحيات" },
  { id: "malpractice", pins: [["law-hp",26],["law-hp",27],["law-hp",34]], docs: ["law-hp", "reg-hp"], name: "خطأ طبي أو سوء ممارسة", annexes: [21, 11, 12, 26, 62],
    words: "خطأ اخطاء اهمال إهمال مضاعفات وفاة توفي تشخيص خاطئ تشوه ضرر نزيف تقصير حدث جسيم شلل عاهة" },
  { id: "ads", pins: [["law-phi",31],["law-phi",21],["law-hp",10],["law-hp",29],["annex-10",1],["annex-10",3]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "الإعلانات والعروض والتخفيضات", annexes: [10],
    words: "اعلان إعلان اعلانات دعاية تسويق عروض خصم تخفيض تخفيضات ترويج ترويجية سناب انستقرام تيك تويتر مشهور مشاهير اعلاني مجاني التواصل الاجتماعي" },
  { id: "billing", pins: [["law-phi",7],["law-phi",21]], docs: ["law-phi", "reg-phi"], name: "الأسعار والفواتير والتأمين", annexes: [10, 7],
    words: "سعر اسعار أسعار فاتورة فواتير مبلغ مبالغ رسوم دفع استرداد تأمين التأمين مطالبة مالية زيادة السعر غير مبرر" },
  { id: "emergency", pins: [["law-phi",16],["reg-phi",16],["law-hp",8],["law-phi",21]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "الطوارئ والحالات الإسعافية", annexes: [66, 22, 23, 6, 27, 28],
    words: "طوارئ طارئة طارئه اسعاف إسعاف اسعافي إسعافية حرجة رفض استقبال نقل سيارة انعاش إنعاش الاسعافية" },
  { id: "infection", pins: [["law-phi",3],["reg-phi",3],["law-phi",21]], name: "مكافحة العدوى والنظافة", annexes: [3, 45, 24],
    words: "عدوى تعقيم معقم ملوث ملوثة نظافة قذارة أدوات مستعملة غسيل الايدي قفازات كمامات انتقال عدوى" },
  { id: "waste", pins: [["law-phi",3],["reg-phi",3],["law-phi",21]], name: "النفايات الطبية", annexes: [4],
    words: "نفايات مخلفات حاويات رمي ابر إبر مستعملة تخلص تخزين" },
  { id: "drugs", pins: [["law-hp",23],["law-hp",28]], docs: ["law-hp", "reg-hp"], name: "الأدوية والمواد المخدرة والمؤثرات العقلية", annexes: [17, 22],
    words: "مخدر مخدره مخدرات مؤثرات عقلية وصفة وصفات صرف دواء ادوية أدوية جرعة مسكنات منتهية صيدلية" },
  { id: "facility", pins: [["law-phi",3],["law-phi",11],["law-phi",21]], docs: ["law-phi", "reg-phi"], name: "المبنى والتجهيزات والمعدات", annexes: [1, 2, 24, 25],
    words: "مبنى تجهيزات اجهزة أجهزة معدات معطلة عطل سلامة حريق مصعد مساحة غرفة عيادة تهوية كهرباء" },
  { id: "reporting", pins: [["law-hp",11],["law-phi",12],["law-phi",30],["law-phi",21]], docs: ["law-hp", "reg-hp"], name: "التبليغ عن الأمراض المعدية أو المواليد والوفيات", annexes: [20, 16],
    words: "تبليغ ابلاغ إبلاغ يبلغ يبلغوا بلغ مرض معدي معدية امراض كورونا مؤكدة جنائي جنائية مشتبه مواليد وفيات شهادة ميلاد" },
  { id: "lab", name: "المختبرات والأشعة والعينات", annexes: [24, 25, 48, 53],
    words: "مختبر تحليل تحاليل عينة عينات نتيجة نتائج اشعة أشعة رنين مقطعية خاطئة" },
  { id: "homecare", name: "الرعاية المنزلية والطب الاتصالي", annexes: [31, 30],
    words: "رعاية منزلية زيارة منزلية طب اتصالي استشارة عن بعد تطبيق مكالمة فيديو" },
  { id: "staffing", pins: [["law-phi",10],["law-phi",14],["law-phi",21]], docs: ["law-phi", "reg-phi"], name: "نقص الكوادر أو المناوبات", annexes: [14, 7],
    words: "نقص الكوادر كادر غياب مناوبة مناوبات ممرض ممرضين تمريض استشاري استشاريين يغطي العدد" },
  { id: "fertility", name: "الإخصاب والأجنة وعلاج العقم", annexes: [47],
    words: "اخصاب إخصاب اجنة أجنة عقم أطفال الأنابيب بويضات تلقيح" },
  { id: "cosmetic", name: "التجميل وجراحات السمنة والجراحات المكتبية", annexes: [13, 57, 62, 26],
    words: "تجميل تجميلية بوتكس بوتوكس فيلر شفط تكميم ربط معدة سمنة بدانة ليزر نضارة تقشير تاتو وشم" },
  { id: "altmed", pins: [["reg-hp",2],["law-hp",2],["law-hp",28]], docs: ["law-hp", "reg-hp"], name: "ممارسة الطب البديل والتكميلي", annexes: [],
    words: "طب بديل البديل تكميلي حجامة اعشاب أعشاب كي رقية حجام عطار" },
  { id: "conflict", pins: [["law-hp",12],["law-hp",29]], docs: ["law-hp", "reg-hp"], name: "تعارض المصالح والعمولات والجمع بين جهتين", annexes: [],
    words: "عمولة عمولات مكافأة نسبة يجمع جهتين مستشفيين منشأتين ترويج توجيه المرضى صيدلية معينة" },
  { id: "conduct", pins: [["law-hp",5],["law-hp",19],["law-hp",21],["law-hp",31],["law-hp",32]], docs: ["law-hp", "reg-hp"], name: "سوء التعامل أو انتهاك الخصوصية", annexes: [],
    words: "سوء تعامل اساءة إساءة مسيئة الفاظ ألفاظ تلفظ تحرش خصوصية سر سرية أسرار اسرار افشى أفشى افشاء إفشاء صور تصوير نشر موافقة موافقتها مستنيرة رضا" },
];

const prepared = CATEGORIES.map((c) => {
  // الجذور القصيرة (3 أحرف) ملتبسة: «أعلى» و«إعلان» كلاهما «اعل»؛ فيُشترط ورود الكلمة الأصلية نفسها
  const full = new Map();
  for (const w of c.words.split(/\s+/)) { const t = tokenize(w)[0]; if (t && t.length <= 3) (full.get(t) || full.set(t, []).get(t)).push(norm(w)); }
  return { ...c, toks: new Set(tokenize(c.words)), full };
});

const STRONG = [
  ["license", /(دون|بدون|بلا|غير) ?(ترخيص|تصريح|رخصة|مرخص|تصنيف|مصنف|مسجل)/],
  ["emergency", /(رفض|عدم) (استقبال|علاج|إسعاف|اسعاف)|حالة (طارئة|حرجة|اسعافية|إسعافية)/],
  ["malpractice", /خطأ طبي|خطا طبي|أخطأ|اخطأ|مضاعفات|توفي|وفاة المريض/],
  ["waste", /نفايات|مخلفات طبي|حاويات النفايات|حاوية النفايات/],
  ["conduct", /أفشى|افشى|سر المريض|بدون موافقت|تحرش|ألفاظ|الفاظ/],
];
export function classify(text) {
  const toks = tokenize(text);
  if (!toks.length) return [];
  const nt = norm(text);
  const res = prepared.map((c) => {
    let s = 0;
    const hits = new Set();
    for (const t of toks) if (c.toks.has(t) && (!c.full.has(t) || c.full.get(t).some((w) => nt.includes(w)))) { s += 1; hits.add(t); }
    return { id: c.id, name: c.name, annexes: c.annexes, docs: c.docs || [], pins: c.pins || [], score: s + hits.size, hits: [...hits] };
  }).map((r) => {
    // عبارات حاسمة ترجّح فئتها
    for (const [id, re] of STRONG) if (r.id === id && re.test(text)) r.score += 3;
    return r;
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  const top = res[0]?.score || 1;
  return res.slice(0, 3).map((r) => ({ ...r, confidence: Math.min(0.95, r.score / Math.max(top, 6)) }));
}

// المواد الأساسية المثبّتة: لفئة الشكوى الأرجح، ولما يساويها في الدرجة (مثل: طوارئ + مطالبة مالية)،
// ولفئة ثانية قريبة إن لم يكن للأولى مواد مثبّتة
export function pinsFor(cats) {
  if (!cats.length) return [];
  const top = cats[0].score;
  const use = cats.filter((c, i) => i < 2 && ((c.score === top && top >= 4) || (i === 1 && !cats[0].pins.length && c.score >= top / 2)));
  const seen = new Set(), out = [];
  for (const c of use) for (const p of c.pins) { const k = p.join(":"); if (!seen.has(k)) { seen.add(k); out.push(p); } }
  return out.slice(0, 8);
}
