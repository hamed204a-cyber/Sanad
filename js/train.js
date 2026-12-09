// وضع التدريب: مشاهد مرسومة لجولة تفتيش. كل نقطة إما مخالفة (مع المادة الصحيحة وخيارين خاطئين) أو سليمة.
// الإحداثيات x,y بوحدات المشهد (366×300).
const CLINIC_SVG = `<svg viewBox="0 0 366 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <rect width="366" height="300" fill="#eef3f1"/><rect width="366" height="118" fill="#e3ecea"/><rect y="118" width="366" height="4" fill="#c9d6d3"/>
 <rect y="122" width="366" height="178" fill="#dfe6e2"/><g stroke="#d2dbd7"><path d="M0 160h366M0 200h366M0 240h366M0 280h366"/></g>
 <rect x="278" y="22" width="62" height="46" rx="3" fill="#fff" stroke="#b08a3a" stroke-width="4"/><path d="M288 34h42M288 42h30M288 50h36" stroke="#9aa" stroke-width="2"/><text x="309" y="63" font-size="7" text-anchor="middle" fill="#c0392b">1445/03/14</text>
 <rect x="210" y="18" width="56" height="50" rx="4" fill="#fdfdfb" stroke="#7d8b8b" stroke-width="2"/><text x="238" y="30" font-size="8" text-anchor="middle" fill="#334">الأسعار</text><path d="M218 40h40M218 48h40M218 56h40" stroke="#e1e6e5" stroke-width="2"/>
 <rect x="128" y="56" width="50" height="40" rx="3" fill="#ffe08a" stroke="#d9a520" stroke-width="2"/><text x="153" y="72" font-size="8" text-anchor="middle" fill="#a0441c" font-weight="700">خصم 70%</text><text x="153" y="86" font-size="6" text-anchor="middle" fill="#a0441c">نتائج مضمونة</text>
 <path d="M150 210 q10-40 50-40 h40 q14 0 16 12 l4 30 z" fill="#2c8f86"/><rect x="190" y="212" width="30" height="40" fill="#8aa"/><rect x="170" y="250" width="70" height="10" rx="4" fill="#6b7c7c"/>
 <path d="M244 172 l30-50 h22" stroke="#6b7c7c" stroke-width="5" fill="none"/><circle cx="298" cy="122" r="10" fill="#f7e9a6" stroke="#6b7c7c" stroke-width="3"/>
 <rect x="104" y="128" width="54" height="16" rx="4" fill="#fff" stroke="#9fb0ae" stroke-width="3"/><path d="M131 128v-14h10" stroke="#7d8b8b" stroke-width="4" fill="none"/><rect x="118" y="144" width="26" height="40" fill="#cfd9d7"/><rect x="146" y="116" width="8" height="12" rx="2" fill="#5a8fd6"/>
 <rect x="300" y="208" width="40" height="52" rx="4" fill="#3d4a4b"/><path d="M296 208h48" stroke="#2a3536" stroke-width="5"/><path d="M308 206 l6-16 M322 206 l-3-18" stroke="#c0392b" stroke-width="3"/>
 <rect x="20" y="226" width="16" height="36" rx="6" fill="#c0392b"/><rect x="24" y="218" width="8" height="10" fill="#333"/><rect x="22" y="238" width="12" height="8" fill="#fff"/>
 <rect x="56" y="230" width="84" height="10" rx="3" fill="#a07c4a"/><rect x="62" y="240" width="6" height="40" fill="#8b6a3c"/><rect x="128" y="240" width="6" height="40" fill="#8b6a3c"/>
 <rect x="92" y="220" width="22" height="10" fill="#f4f0e2" stroke="#b9ad8a"/><rect x="98" y="216" width="22" height="10" fill="#fffbe9" stroke="#b9ad8a" transform="rotate(-8 109 221)"/>
 <rect x="64" y="216" width="18" height="12" rx="2" fill="#fff" stroke="#2c8f86" stroke-width="2"/><circle cx="70" cy="222" r="2.5" fill="#2c8f86"/>
 <rect x="22" y="70" width="56" height="110" rx="6" fill="#f8fbfb" stroke="#9fb0ae" stroke-width="3"/><path d="M22 112h56" stroke="#9fb0ae" stroke-width="3"/><rect x="30" y="78" width="26" height="12" rx="3" fill="#1d2b2c"/><text x="43" y="87" font-size="9" text-anchor="middle" fill="#7fe08a" font-family="monospace">5°C</text>
</svg>`;
const PHARM_SVG = `<svg viewBox="0 0 366 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <rect width="366" height="300" fill="#f1f4f2"/><rect width="366" height="160" fill="#e7eeeb"/><rect y="160" width="366" height="140" fill="#dde4df"/>
 <g fill="#b98f5a"><rect x="40" y="40" width="110" height="6"/><rect x="40" y="80" width="110" height="6"/><rect x="40" y="120" width="110" height="6"/><rect x="220" y="40" width="110" height="6"/><rect x="220" y="80" width="110" height="6"/><rect x="220" y="120" width="110" height="6"/></g>
 <g><rect x="48" y="22" width="14" height="18" fill="#5a8fd6"/><rect x="66" y="26" width="14" height="14" fill="#e46c5a"/><rect x="84" y="20" width="14" height="20" fill="#7ab06a"/><rect x="102" y="24" width="14" height="16" fill="#e0b54f"/><rect x="120" y="22" width="14" height="18" fill="#9b7fd0"/></g>
 <g><rect x="50" y="62" width="14" height="18" fill="#e46c5a"/><rect x="68" y="64" width="14" height="16" fill="#e46c5a"/><rect x="86" y="62" width="14" height="18" fill="#e46c5a"/><text x="76" y="58" font-size="7" fill="#c0392b" text-anchor="middle">EXP 2026/10</text><rect x="106" y="64" width="14" height="16" fill="#5a8fd6"/><rect x="124" y="62" width="14" height="18" fill="#7ab06a"/></g>
 <g><rect x="48" y="102" width="14" height="18" fill="#fff" stroke="#999"/><rect x="66" y="104" width="14" height="16" fill="#fff" stroke="#999"/><rect x="84" y="102" width="14" height="18" fill="#fff" stroke="#999"/><text x="76" y="98" font-size="7" fill="#7d8b8b" text-anchor="middle">بدون سعر</text></g>
 <g><rect x="228" y="62" width="18" height="18" rx="3" fill="#6aa84f"/><rect x="250" y="60" width="18" height="20" rx="3" fill="#6aa84f"/><rect x="272" y="62" width="18" height="18" rx="3" fill="#6aa84f"/><text x="262" y="56" font-size="7" fill="#3d6b2a" text-anchor="middle">أعشاب التنحيف</text></g>
 <g><rect x="230" y="22" width="14" height="18" fill="#5a8fd6"/><rect x="248" y="24" width="14" height="16" fill="#e0b54f"/><rect x="266" y="22" width="14" height="18" fill="#9b7fd0"/><rect x="284" y="26" width="14" height="14" fill="#e46c5a"/><rect x="230" y="102" width="14" height="18" fill="#7ab06a"/><rect x="248" y="104" width="14" height="16" fill="#5a8fd6"/></g>
 <rect x="300" y="132" width="50" height="24" rx="3" fill="#fff" stroke="#b08a3a" stroke-width="3"/><text x="325" y="148" font-size="7" text-anchor="middle" fill="#2f7d49">ساري 1449</text>
 <rect x="20" y="170" width="50" height="100" rx="6" fill="#f8fbfb" stroke="#9fb0ae" stroke-width="3"/><rect x="28" y="178" width="26" height="12" rx="3" fill="#1d2b2c"/><text x="41" y="187" font-size="9" text-anchor="middle" fill="#7fe08a" font-family="monospace">5°C</text><rect x="54" y="200" width="12" height="16" fill="#fff" stroke="#aaa"/>
 <rect x="100" y="196" width="200" height="60" rx="6" fill="#2c8f86"/><rect x="100" y="190" width="200" height="10" rx="4" fill="#3aa198"/>
 <rect x="160" y="178" width="20" height="14" fill="#e46c5a"/><text x="196" y="186" font-size="7" fill="#fff">مضاد حيوي</text>
 <circle cx="140" cy="150" r="12" fill="#e9c9a8"/><rect x="128" y="162" width="24" height="30" rx="8" fill="#8aa"/>
 <circle cx="320" cy="200" r="12" fill="#e9c9a8"/><rect x="308" y="212" width="24" height="34" rx="8" fill="#c48a3a"/><text x="320" y="262" font-size="7" text-anchor="middle" fill="#555">عامل</text>
</svg>`;
export const SCENES = [
  { id: "clinic", name: "عيادة أسنان", icon: "🦷", svg: CLINIC_SVG, spots: [
    { x: 309, y: 45, t: "الترخيص", bad: true, see: "ترخيص المؤسسة المعلّق على الجدار: تاريخ انتهائه 1445/03/14، ولم يُقدَّم طلب تجديد، والعيادة تستقبل المرضى.", k: "reg-phi|19", d: ["law-phi|31", "reg-phi|7"] },
    { x: 238, y: 43, t: "لوحة الأسعار", bad: true, see: "لوحة الأسعار فاضية — الأسعار المعتمدة للخدمات غير معلنة للمراجعين.", k: "reg-phi|7", d: ["law-phi|3", "law-hp|21"] },
    { x: 153, y: 76, t: "الملصق", bad: true, see: "ملصق دعائي: «تبييض الأسنان بنتائج مضمونة 100% — خصم 70%».", k: "law-phi|31", d: ["reg-phi|19", "law-hp|23"] },
    { x: 320, y: 228, t: "سلة النفايات", bad: true, see: "إبر مستعملة مرمية في كيس النفايات العادي، ولا توجد حاوية للأدوات الحادة.", k: "law-phi|3", d: ["law-phi|31", "law-hp|2"] },
    { x: 73, y: 214, t: "بطاقة الطبيب", bad: true, see: "بطاقة الطبيب المهنية: ترخيصه بمزاولة المهنة منتهٍ من ثمانية أشهر وما زال يعالج المرضى.", k: "law-hp|2", d: ["reg-phi|7", "law-phi|3"] },
    { x: 108, y: 214, t: "ملفات المرضى", bad: true, see: "ملفات المرضى مفتوحة على طاولة الاستقبال، يقرؤها أي مراجع.", k: "law-hp|21", d: ["law-hp|23", "reg-phi|19"] },
    { x: 28, y: 240, t: "طفاية الحريق", bad: false, see: "طفاية الحريق في مكانها، وعليها بطاقة فحص سارية." },
    { x: 131, y: 134, t: "المغسلة", bad: false, see: "مغسلة اليدين فيها صابون ومعقّم ومناشف ورقية." },
    { x: 50, y: 95, t: "الثلاجة", bad: false, see: "ثلاجة اللقاحات والأدوية على 5° ومعها سجل حرارة يومي مكتمل." },
  ] },
  { id: "pharm", name: "صيدلية", icon: "💊", svg: PHARM_SVG, spots: [
    { x: 175, y: 182, t: "الكاونتر", bad: true, see: "المساعد صرف مضاداً حيوياً لمراجع بدون وصفة طبية.", k: "law-hp|23", d: ["law-pharm|19", "law-pharm|14"] },
    { x: 94, y: 70, t: "الرف الأوسط", bad: true, see: "علب دواء منتهية الصلاحية من شهرين معروضة للبيع.", k: "reg-pharm|18", d: ["law-pharm|14", "law-hp|23"] },
    { x: 260, y: 70, t: "الأعشاب", bad: true, see: "مستحضر عشبي «للتنحيف» بدون رقم تسجيل لدى الهيئة.", k: "law-pharm|19", d: ["law-pharm|3", "law-pharm|14"] },
    { x: 76, y: 110, t: "الرف السفلي", bad: true, see: "علب أدوية معروضة للبيع بدون تسعيرة على العبوة.", k: "law-pharm|14", d: ["reg-pharm|18", "law-pharm|19"] },
    { x: 320, y: 222, t: "العامل", bad: true, see: "ما فيه صيدلي — اللي يصرف الأدوية عامل غير مرخص له بمزاولة المهنة.", k: "law-hp|2", d: ["law-pharm|19", "reg-pharm|18"] },
    { x: 325, y: 144, t: "الترخيص", bad: false, see: "ترخيص الصيدلية ساري حتى 1449هـ ومعلّق في مكان ظاهر." },
    { x: 45, y: 200, t: "الثلاجة", bad: false, see: "ثلاجة الأدوية على 5° ومعها سجل حرارة يومي." },
  ] },
];
