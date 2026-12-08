// تصنيف الشكاوى بدون إنترنت: كلمات دالة لكل فئة + المرفقات ذات الصلة
import { tokenize } from "./text.js";

export const CATEGORIES = [
  { id: "license", pins: [["law-hp",2],["law-hp",28],["law-phi",4],["law-phi",8],["law-phi",20]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "مزاولة المهنة أو التشغيل دون ترخيص", annexes: [8, 9, 7, 11, 12, 13, 14],
    words: "ترخيص رخصة مرخص تراخيص تصنيف التخصصات مزاولة مؤهل منتحل مزورة انتهاء سجل تجاري افتتاح امتيازات صلاحيات" },
  { id: "malpractice", pins: [["law-hp",27],["law-hp",34]], docs: ["law-hp", "reg-hp"], name: "خطأ طبي أو سوء ممارسة", annexes: [21, 11, 12, 26, 62],
    words: "خطأ اخطاء اهمال إهمال مضاعفات وفاة توفي تشخيص خاطئ تشوه ضرر نزيف تقصير حدث جسيم شلل عاهة" },
  { id: "ads", pins: [["law-phi",31],["law-hp",10],["law-hp",29]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "الإعلانات والعروض والتخفيضات", annexes: [10],
    words: "اعلان إعلان اعلانات دعاية تسويق عروض خصم تخفيض تخفيضات ترويج ترويجية سناب انستقرام تيك تويتر مشهور مشاهير اعلاني مجاني التواصل الاجتماعي" },
  { id: "billing", pins: [["law-phi",7],["law-phi",21]], docs: ["law-phi", "reg-phi"], name: "الأسعار والفواتير والتأمين", annexes: [10, 7],
    words: "سعر اسعار أسعار فاتورة فواتير مبلغ مبالغ رسوم دفع استرداد تأمين التأمين مطالبة مالية زيادة السعر غير مبرر" },
  { id: "emergency", pins: [["law-phi",16],["law-hp",8],["law-phi",21]], docs: ["law-hp", "reg-hp", "law-phi", "reg-phi"], name: "الطوارئ والحالات الإسعافية", annexes: [66, 22, 23, 6, 27, 28],
    words: "طوارئ اسعاف إسعاف اسعافي حالة حرجة رفض استقبال رفض علاج نقل سيارة اسعاف انعاش انتظار طويل الحالات الاسعافية" },
  { id: "infection", name: "مكافحة العدوى والنظافة", annexes: [3, 45, 24],
    words: "عدوى تعقيم معقم ملوث ملوثة نظافة قذارة أدوات مستعملة غسيل الايدي قفازات كمامات انتقال عدوى" },
  { id: "waste", name: "النفايات الطبية", annexes: [4],
    words: "نفايات مخلفات حاويات رمي ابر إبر مستعملة تخلص" },
  { id: "drugs", pins: [["law-hp",23]], docs: ["law-hp", "reg-hp"], name: "الأدوية والمواد المخدرة والمؤثرات العقلية", annexes: [17, 22],
    words: "مخدر مخدره مخدرات مؤثرات عقلية وصفة وصفات صرف دواء ادوية أدوية جرعة مسكنات منتهية صيدلية" },
  { id: "facility", docs: ["law-phi", "reg-phi"], name: "المبنى والتجهيزات والمعدات", annexes: [1, 2, 24, 25],
    words: "مبنى تجهيزات اجهزة أجهزة معدات معطلة عطل سلامة حريق مصعد مساحة غرفة عيادة تهوية كهرباء" },
  { id: "reporting", pins: [["law-hp",11],["law-phi",30]], docs: ["law-hp", "reg-hp"], name: "التبليغ عن الأمراض المعدية أو المواليد والوفيات", annexes: [20, 16],
    words: "تبليغ ابلاغ إبلاغ مرض معدي امراض معدية مواليد وفيات شهادة ميلاد شهادة وفاة" },
  { id: "lab", name: "المختبرات والأشعة والعينات", annexes: [24, 25, 48, 53],
    words: "مختبر تحليل تحاليل عينة عينات نتيجة نتائج اشعة أشعة رنين مقطعية خاطئة" },
  { id: "homecare", name: "الرعاية المنزلية والطب الاتصالي", annexes: [31, 30],
    words: "رعاية منزلية زيارة منزلية طب اتصالي استشارة عن بعد تطبيق مكالمة فيديو" },
  { id: "staffing", pins: [["law-phi",14]], docs: ["law-phi", "reg-phi"], name: "نقص الكوادر أو المناوبات", annexes: [14, 7],
    words: "نقص الكوادر لا يوجد طبيب غياب الطبيب مناوبة ممرض تمريض عدد الاطباء استشاري" },
  { id: "fertility", name: "الإخصاب والأجنة وعلاج العقم", annexes: [47],
    words: "اخصاب إخصاب اجنة أجنة عقم أطفال الأنابيب بويضات تلقيح" },
  { id: "cosmetic", name: "التجميل وجراحات السمنة والجراحات المكتبية", annexes: [57, 62, 26],
    words: "تجميل تجميلية بوتكس فيلر شفط تكميم ربط معدة سمنة بدانة ليزر" },
  { id: "conduct", pins: [["law-hp",21],["law-hp",19]], docs: ["law-hp", "reg-hp"], name: "سوء التعامل أو انتهاك الخصوصية", annexes: [],
    words: "سوء تعامل اساءة إساءة الفاظ تحرش خصوصية سرية افشاء إفشاء تصوير المريض موافقة مستنيرة" },
];

const prepared = CATEGORIES.map((c) => {
  return { ...c, toks: new Set(tokenize(c.words)) };
});

export function classify(text) {
  const toks = tokenize(text);
  if (!toks.length) return [];
  const res = prepared.map((c) => {
    let s = 0;
    const hits = new Set();
    for (const t of toks) if (c.toks.has(t)) { s += 1; hits.add(t); }
    return { id: c.id, name: c.name, annexes: c.annexes, docs: c.docs || [], pins: c.pins || [], score: s + hits.size, hits: [...hits] };
  }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score);
  const top = res[0]?.score || 1;
  return res.slice(0, 3).map((r) => ({ ...r, confidence: Math.min(0.95, r.score / Math.max(top, 6)) }));
}
