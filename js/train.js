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
const WASTE_SVG = `<svg viewBox="0 0 366 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <rect width="366" height="300" fill="#e9eceb"/><rect width="366" height="150" fill="#dfe4e2"/><rect y="150" width="366" height="150" fill="#cfd6d3"/><g stroke="#c3cbc8"><path d="M0 190h366M0 230h366M0 270h366M60 150v150M140 150v150M220 150v150M300 150v150"/></g>
 <rect x="292" y="40" width="58" height="140" fill="#9aa7a3" stroke="#6f7c78" stroke-width="3"/><rect x="300" y="40" width="58" height="140" fill="#b9c3bf" stroke="#6f7c78" stroke-width="3" transform="skewY(8) translate(8 -40)"/><circle cx="352" cy="118" r="3" fill="#444"/><rect x="300" y="22" width="44" height="12" rx="2" fill="#fff" stroke="#aaa" stroke-dasharray="3 2"/>
 <rect x="226" y="30" width="44" height="22" rx="3" fill="#1d2b2c"/><text x="248" y="46" font-size="12" text-anchor="middle" fill="#ff6b5a" font-family="monospace">26°C</text>
 <rect x="20" y="24" width="56" height="70" rx="2" fill="#fff" stroke="#999"/><text x="48" y="38" font-size="7" text-anchor="middle" fill="#333">سجل النقل</text><path d="M28 46h40M28 56h40M28 66h40" stroke="#ddd"/><text x="48" y="84" font-size="7" text-anchor="middle" fill="#c0392b">آخر نقل: قبل 3 أيام</text>
 <g><path d="M96 252 q-4-50 22-58 h20 q26 8 22 58 z" fill="#f2c200" stroke="#c99f00" stroke-width="2"/><path d="M110 196 q18-16 36 0" stroke="#c99f00" stroke-width="3" fill="none"/><text x="127" y="236" font-size="7" text-anchor="middle" fill="#7a5d00">☣</text>
  <path d="M168 252 q-6-70 28-74 h10 q32 4 26 74 z" fill="#f2c200" stroke="#c99f00" stroke-width="2"/><path d="M176 190 l8-14 l10 12 l8-16 l8 14 l10-10" stroke="#888" stroke-width="2" fill="none"/></g>
 <path d="M244 254 q-4-44 20-50 h14 q22 6 18 50 z" fill="#222" stroke="#000" stroke-width="2"/>
 <rect x="30" y="200" width="34" height="44" rx="3" fill="#f2c200" stroke="#a88600" stroke-width="2"/><rect x="34" y="194" width="26" height="8" fill="#d33"/><text x="47" y="228" font-size="6" text-anchor="middle" fill="#5a4400">حادة ☣</text>
 <rect x="150" y="96" width="44" height="14" rx="3" fill="#fff" stroke="#9fb0ae" stroke-width="2"/><path d="M172 96v-10h8" stroke="#7d8b8b" stroke-width="3" fill="none"/><rect x="198" y="88" width="10" height="16" rx="2" fill="#4caf50"/><rect x="132" y="90" width="14" height="18" rx="2" fill="#e46c5a"/>
 <rect x="102" y="40" width="12" height="30" rx="5" fill="#c0392b"/><rect x="104" y="34" width="8" height="8" fill="#333"/>
 <circle cx="320" cy="214" r="11" fill="#e9c9a8"/><rect x="308" y="225" width="24" height="40" rx="8" fill="#3d6b8a"/><path d="M300 240 q-10 10 4 22 h18 q6-10-2-22 z" fill="#f2c200" stroke="#c99f00"/>
</svg>`;
const ICU_SVG = `<svg viewBox="0 0 366 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
 <rect width="366" height="300" fill="#eef4f6"/><rect width="366" height="140" fill="#e2edf1"/><rect y="140" width="366" height="160" fill="#d7e2e6"/>
 <rect x="150" y="160" width="140" height="34" rx="8" fill="#fff" stroke="#9fb0ae" stroke-width="2"/><rect x="156" y="194" width="8" height="40" fill="#7d8b8b"/><rect x="276" y="194" width="8" height="40" fill="#7d8b8b"/><rect x="150" y="150" width="34" height="14" rx="6" fill="#dfe9ec"/>
 <rect x="24" y="30" width="80" height="8" fill="#b98f5a"/><rect x="24" y="66" width="80" height="8" fill="#b98f5a"/><g fill="#d9ecf5" stroke="#7fa8bf"><rect x="30" y="12" width="20" height="18"/><rect x="54" y="14" width="20" height="16"/><rect x="78" y="12" width="20" height="18"/><rect x="30" y="48" width="20" height="18"/><rect x="54" y="50" width="20" height="16"/></g><text x="64" y="86" font-size="7" text-anchor="middle" fill="#c0392b">معقم حتى 1446/01</text>
 <rect x="128" y="30" width="16" height="30" rx="4" fill="#fff" stroke="#7d8b8b" stroke-width="2"/><rect x="131" y="50" width="10" height="7" fill="#eee"/><text x="136" y="70" font-size="6" text-anchor="middle" fill="#c0392b">فارغ</text>
 <rect x="300" y="96" width="46" height="12" rx="3" fill="#fff" stroke="#9fb0ae" stroke-width="2"/><path d="M322 96v-10h8" stroke="#7d8b8b" stroke-width="3" fill="none"/><rect x="304" y="78" width="9" height="14" rx="2" fill="#4caf50"/>
 <rect x="196" y="110" width="70" height="8" rx="3" fill="#aab7bb"/><path d="M206 108 l26 -6" stroke="#666" stroke-width="2"/><path d="M232 102 l10-2" stroke="#999" stroke-width="1"/><rect x="246" y="98" width="16" height="10" fill="#fff" stroke="#c0392b"/><text x="254" y="95" font-size="6" text-anchor="middle" fill="#c0392b">للاستخدام مرة أخرى</text>
 <rect x="40" y="200" width="30" height="40" rx="3" fill="#f2c200" stroke="#a88600" stroke-width="2"/><rect x="44" y="194" width="22" height="8" fill="#d33"/>
 <path d="M86 270 q-2-34 14-36 h12 q16 2 14 36 z" fill="#f2c200" stroke="#c99f00"/><path d="M124 270 q-2-30 12-32 h10 q14 2 12 32 z" fill="#222"/>
 <circle cx="214" cy="120" r="0" /><circle cx="320" cy="168" r="12" fill="#e9c9a8"/><rect x="306" y="180" width="28" height="44" rx="8" fill="#5aa0b8"/><path d="M310 176 h20 v6 h-20 z" fill="#8fd0e0"/>
 <circle cx="104" cy="150" r="12" fill="#e9c9a8"/><rect x="90" y="162" width="28" height="42" rx="8" fill="#e8a0b4"/><rect x="72" y="176" width="16" height="10" rx="2" fill="#333"/><circle cx="88" cy="182" r="5" fill="#7fd6c2"/>
</svg>`;
// تسميات الخيارات لمراجع المرفقات (أوضح من «الصفحة (25) من المرفق (4)»)
const W = (n, f, t) => ({ k: "annex-4|" + n, f, lbl: "مرفق النفايات الطبية (4) — " + t });
const IC = (n, f, t) => ({ k: "annex-3|" + n, f, lbl: "دليل مكافحة العدوى (3) — " + t });
const W_STORE_T = W(25, "18-15 درجة", "م8: اشتراطات موقع التخزين (الحرارة والتهوية)");
const W_STORE_H = W(26, "وحدة التجميد لا تزيد عن 72", "م8: مدة التخزين المؤقت");
const W_FILL = W(22, "ثلاثة أرباع", "م5: قفل الأكياس والحاويات عند ثلاثة أرباع");
const W_LABEL = W(22, "اسم منتج النفايات", "م6: بيانات الملصق على الكيس");
const W_MOVE = W(24, "الواقيات الشخصية", "م7: الجمع والنقل (الواقيات وطريقة الحمل)");
const W_BLACK = W(23, "أكياس سوداء", "م7: فصل النفايات غير الخطرة (الأكياس السوداء)");
const W_ACCESS = W(25, "المصرح لهم", "م8: موقع مغلق ودخول المصرح لهم وعلامات واضحة");
const W_SORT = W(19, "حاويات سميكة صفراء", "م5: الفرز والتعبئة حسب نوع النفاية");
const I_GLOVE = IC(21, "قم بإزالة القفازات", "القفازات: متى تُلبس ومتى تُخلع");
const I_HH = IC(20, "قبل الاحتكاك بالمريض", "نظافة الأيدي: اللحظات الخمس");
const I_MASK = IC(22, "ارتدي قناع جراحي", "القناع وحماية العينين");
const I_SHARP = IC(22, "التخلص من المواد الحادة", "الإبر والمواد الحادة");
const I_SINGLE = IC(403, "الاستعمال الواحد", "أدوات الاستعمال الواحد");
const I_STER = IC(454, "تاريخ التعقيم", "تخزين المواد المعقمة وصلاحيتها");
export const SCENES = [
  { id: "waste", name: "غرفة النفايات الطبية", icon: "☣️", svg: WASTE_SVG, spots: [
    { x: 248, y: 41, t: "حرارة الغرفة", bad: true, see: "شاشة الحرارة في غرفة التخزين تقرأ 26°، والمكيّف طافي.", info: "موقع التخزين يكون مكيّفاً جيد الإضاءة والتهوية، وحرارته بين 15 و18 درجة مئوية — الحرارة العالية تسرّع تحلل النفايات وتكاثر الميكروبات والروائح.", ...W_STORE_T, d: [W_FILL, W_LABEL] },
    { x: 48, y: 60, t: "سجل النقل", bad: true, see: "سجل النقل: آخر نقل للنفايات قبل 3 أيام، والغرفة غير مزودة بوحدة تجميد.", info: "لا تزيد مدة تخزين النفايات الخطرة في غرفة التخزين على 24 ساعة. وفي العيادات ومراكز الأسنان يجوز بدلها وحدة تجميد لا تزيد مدة التخزين فيها على 72 ساعة.", ...W_STORE_H, d: [W_MOVE, W_BLACK] },
    { x: 196, y: 205, t: "الكيس الممتلئ", bad: true, see: "كيس أصفر ممتلئ لآخره ومكبوس، وأطراف أدوات بارزة منه، وما عليه أي ملصق.", info: "تُقفل الأكياس بإحكام عند امتلائها إلى ثلاثة أرباع حجمها، ولا تُضغط ولا تُكبس. والأدوات الحادة مكانها الحاوية الصفراء المقاومة للثقب، لا الكيس.", ...W_FILL, d: [W_STORE_T, W_ACCESS] },
    { x: 127, y: 226, t: "ملصق الكيس", bad: true, see: "الكيس الأصفر مقفل لكن بدون ملصق بيانات.", info: "كل كيس وحاوية عليه ملصق بحبر ثابت مقاوم للماء فيه: اسم المنشأة، والقسم، ونوع النفايات، والوزن أو الكمية، ووقت وتاريخ التجميع والنقل — مع شعار النفايات الحيوية الخطرة.", ...W_LABEL, d: [W_FILL, W_STORE_H] },
    { x: 268, y: 232, t: "الكيس الأسود", bad: true, see: "كيس أسود (نفايات عادية) محطوط بين الأكياس الصفراء داخل غرفة النفايات الخطرة.", info: "النفايات غير الخطرة في أكياس سوداء، وتُفصل تماماً عن الخطرة في كل المراحل: التعبئة والجمع والنقل والتخزين، حتى تنقلها البلدية.", ...W_BLACK, d: [W_LABEL, W_STORE_T] },
    { x: 322, y: 100, t: "باب الغرفة", bad: true, see: "باب غرفة النفايات مفتوح، وما عليه لوحة تبين محتواها، والممر يمر منه المراجعون.", info: "موقع التخزين يكون في مبنى محكم الغلق يمنع دخول القوارض والحشرات، ودخوله مقتصر على المصرح لهم، وعليه علامات واضحة توضح محتواه، وبعيد عن أماكن رعاية المرضى.", ...W_ACCESS, d: [W_MOVE, W_FILL] },
    { x: 318, y: 246, t: "العامل", bad: true, see: "عامل النظافة يحمل كيس النفايات الأصفر ضامّه إلى جسمه، وبدون قفازات.", info: "يلتزم العاملون بالواقيات الشخصية أثناء التعامل مع النفايات، ولا تُضم الأكياس إلى الجسم ولا تُمسك من الأسفل، بل من الجزء الأعلى، وتُنقل بعربات مخصصة مغطاة.", ...W_MOVE, d: [W_BLACK, W_ACCESS] },
    { x: 47, y: 222, t: "حاوية الحادة", bad: false, see: "حاوية صفراء سميكة مقاومة للثقب، عليها «نفايات حادة» والشعار، وممتلئة لنصفها.", info: "هذا الصحيح: الأدوات الحادة في حاويات صفراء مقاومة للثقب والتسرب، وتُقفل عند الحد المبين عليها بحيث لا تتجاوز ثلاثة أرباع، ثم توضع في الكيس الأصفر.", ...W_SORT },
    { x: 172, y: 100, t: "المغسلة", bad: false, see: "حوض لغسل الأيدي بمياه جارية، ومعه صابون ومواد تطهير وعدة للانسكاب.", info: "هذا المطلوب: مياه جارية وحوض لغسل الأيدي ومواد تنظيف وتطهير، وخطة طوارئ للتعامل مع انسكاب النفايات — والنفايات المنسكبة تُعامل على أنها شديدة الخطورة.", ...W(25, "حوض لغسيل الأيدي", "م8: تجهيزات موقع التخزين") },
    { x: 108, y: 54, t: "طفاية الحريق", bad: false, see: "طفاية حريق مفحوصة معلقة عند المدخل.", info: "موقع التخزين يجب أن يكون مزوداً بأدوات السلامة والحماية ضد الحريق.", ...W(25, "الحماية ضد الحريق", "م8: السلامة والحماية من الحريق") },
  ] },
  { id: "icu", name: "غرفة الكشف — مكافحة العدوى", icon: "🧤", svg: ICU_SVG, spots: [
    { x: 84, y: 180, t: "الممرضة على المكتب", bad: true, see: "الممرضة خلصت من سحب الدم، وجالسة على الكمبيوتر وترد على الجوال وهي لابسة نفس القفازات.", info: "اخلع القفازات فوراً بعد الإجراء وقبل لمس الأسطح والأدوات النظيفة، ونظّف يديك مباشرة بعد خلعها، ولا تُلبس القفازات خارج منطقة الإجراء — لأن القفاز الملوث ينقل الميكروبات للأسطح.", ...I_GLOVE, d: [I_HH, I_MASK] },
    { x: 136, y: 46, t: "معقّم الأيدي", bad: true, see: "موزّع المعقم الكحولي عند باب الغرفة فارغ، والطبيب دخل وفحص المريض مباشرة.", info: "نظافة الأيدي بالماء والصابون أو بالفرك الكحولي في اللحظات الخمس: قبل ملامسة المريض، وقبل الإجراء المعقم، وبعد التعرض لسوائل الجسم، وبعد ملامسة المريض، وبعد ملامسة محيطه.", ...I_HH, d: [I_GLOVE, I_STER] },
    { x: 320, y: 178, t: "الطبيب", bad: true, see: "الطبيب يجري إجراء فيه رذاذ (تنظيف جرح بالضغط) والقناع نازل تحت ذقنه، وبدون واقي للعينين.", info: "البس قناعاً جراحياً مع حماية العينين أو واقي الوجه إذا كان متوقعاً تطاير رذاذ أو سوائل الجسم، وغيّر القناع بين المرضى وفوراً إذا تبلل أو تمزق.", ...I_MASK, d: [I_GLOVE, I_SINGLE] },
    { x: 254, y: 103, t: "صينية الأدوات", bad: true, see: "محاقن وأدوات «للاستعمال الواحد» مغسولة ومحطوطة في صينية مكتوب عليها «للاستخدام مرة أخرى».", info: "الأدوات المعدّة للاستعمال الواحد يُتخلص منها فوراً بعد الاستخدام، ولا يعاد تعقيمها أو استخدامها — إعادة استخدامها من أخطر طرق نقل العدوى بين المرضى.", ...I_SINGLE, d: [I_STER, I_SHARP] },
    { x: 220, y: 106, t: "الإبرة", bad: true, see: "إبرة مستعملة مكشوفة متروكة على الصينية جنب المريض.", info: "تُرمى الإبر والمواد الحادة فوراً بعد الاستخدام في الصندوق المعتمد المقاوم للثقب، في نقطة الاستخدام أو أقرب مكان لها — وترك الإبرة مكشوفة يسبب إصابات الوخز.", ...I_SHARP, d: [I_SINGLE, I_GLOVE] },
    { x: 64, y: 50, t: "رف المعقمات", bad: true, see: "حزم معقمة على الرف تاريخ صلاحية تعقيمها 1446/01 (منتهية)، ومخلوطة مع الجديدة بدون ترتيب.", info: "تُفحص سلامة الحزم المعقمة بانتظام، ويُقدَّم الأقرب انتهاءً أمام الرف، والمنتهية أو المفتوحة تُعاد لقسم التعقيم لإعادة معالجتها ولا تُستخدم.", ...I_STER, d: [I_SINGLE, I_HH] },
    { x: 55, y: 220, t: "حاوية الحادة", bad: false, see: "حاوية الأدوات الحادة الصفراء قريبة من سرير المريض وممتلئة لأقل من ثلاثة أرباعها.", info: "هذا الصحيح: الحاوية قريبة من نقطة الاستخدام، وتُقفل عند الحد المبين عليها (لا تتجاوز ثلاثة أرباع).", ...W_FILL },
    { x: 322, y: 100, t: "المغسلة", bad: false, see: "مغسلة أيدي فيها صابون ومناشف ورقية، وعليها ملصق خطوات غسل اليدين.", info: "هذا المطلوب: وسائل نظافة الأيدي متوفرة — الصابون والماء للأيدي المتسخة بوضوح، والفرك الكحولي لبقية الحالات.", ...I_HH },
    { x: 118, y: 252, t: "سلال النفايات", bad: false, see: "سلة صفراء للنفايات المعدية وسلة سوداء للنفايات العادية، كل وحدة بمكانها.", info: "هذا الصحيح: الفرز من مصدر الإنتاج — المعدية في الأكياس الصفراء عليها «نفايات طبية خطرة» والشعار، والعادية في السوداء.", ...W_SORT },
  ] },

  { id: "clinic", name: "عيادة أسنان", icon: "🦷", svg: CLINIC_SVG, spots: [
    { x: 309, y: 45, t: "الترخيص", bad: true, see: "ترخيص المؤسسة المعلّق على الجدار: تاريخ انتهائه 1445/03/14، ولم يُقدَّم طلب تجديد، والعيادة تستقبل المرضى.", info: "لا يجوز الاستمرار بتشغيل المؤسسة بعد انتهاء مدة الترخيص دون البدء في إجراءات التجديد، ويُقدَّم طلب التجديد قبل انتهاء الترخيص بثلاثة أشهر على الأقل.", k: "reg-phi|19", d: ["law-phi|31", "reg-phi|7"] },
    { x: 238, y: 43, t: "لوحة الأسعار", bad: true, see: "لوحة الأسعار فاضية — الأسعار المعتمدة للخدمات غير معلنة للمراجعين.", info: "تنشر المؤسسة الأسعار المعتمدة من إدارة التراخيص إلكترونياً على موقعها أو بنسخة مطبوعة، ويُؤخذ إقرار المريض الخطي أو تصدر فاتورة قبل تقديم الخدمة.", k: "reg-phi|7", d: ["law-phi|3", "law-hp|21"] },
    { x: 153, y: 76, t: "الملصق", bad: true, see: "ملصق دعائي: «تبييض الأسنان بنتائج مضمونة 100% — خصم 70%».", info: "يحظر على المؤسسة الدعاية عن نفسها إلا في حدود لا تتعارض مع أخلاق المهنة، و«نتائج مضمونة» ادعاء مضلل. والتخفيضات والعروض الترويجية لا تجوز إلا بعد موافقة الوزارة (اللائحة 4/7).", k: "law-phi|31", d: ["reg-phi|19", "law-hp|23"] },
    { x: 320, y: 228, t: "سلة النفايات", bad: true, see: "إبر مستعملة مرمية في كيس النفايات العادي، ولا توجد حاوية للأدوات الحادة.", info: "يجب أن يكون لدى المؤسسة نظام للتخلص من النفايات الطبية ونظام لمكافحة العدوى. والإبر مكانها حاوية صفراء مقاومة للثقب، لا الكيس — وتفاصيلها في مرفق النفايات الطبية (4).", k: "law-phi|3", d: ["law-phi|31", "law-hp|2"] },
    { x: 73, y: 214, t: "بطاقة الطبيب", bad: true, see: "بطاقة الطبيب المهنية: ترخيصه بمزاولة المهنة منتهٍ من ثمانية أشهر وما زال يعالج المرضى.", info: "يحظر ممارسة أي مهنة صحية إلا بعد الحصول على ترخيص من الوزارة، والترخيص المنتهي لا يُجيز المزاولة (عقوبة المزاولة دون ترخيص في المادة 28: غرامة حتى 100 ألف أو السجن حتى 6 أشهر، أو إحداهما). والمؤسسة نفسها لا يجوز لها تشغيله (نظام المؤسسات م8).", k: "law-hp|2", d: ["reg-phi|7", "law-phi|3"] },
    { x: 108, y: 214, t: "ملفات المرضى", bad: true, see: "ملفات المرضى مفتوحة على طاولة الاستقبال، يقرؤها أي مراجع.", info: "يجب على الممارس الصحي أن يحافظ على الأسرار التي علم بها عن طريق مهنته، ولا يفشيها إلا في الأحوال التي حددها النظام — وترك الملفات مكشوفة إفشاء لها.", k: "law-hp|21", d: ["law-hp|23", "reg-phi|19"] },
    { x: 28, y: 240, t: "طفاية الحريق", bad: false, see: "طفاية الحريق في مكانها، وعليها بطاقة فحص سارية.", info: "سليم — وجود وسائل السلامة من الحريق وصيانتها الدورية من اشتراطات المبنى." },
    { x: 131, y: 134, t: "المغسلة", bad: false, see: "مغسلة اليدين فيها صابون ومعقّم ومناشف ورقية.", info: "سليم — وسائل نظافة الأيدي متوفرة في منطقة العلاج.", ...I_HH },
    { x: 50, y: 95, t: "الثلاجة", bad: false, see: "ثلاجة اللقاحات والأدوية على 5° ومعها سجل حرارة يومي مكتمل.", info: "سليم — اللقاحات والأدوية المبردة تُحفظ بين 2 و8 درجات مع تسجيل الحرارة يومياً." },
  ] },
  { id: "pharm", name: "صيدلية", icon: "💊", svg: PHARM_SVG, spots: [
    { x: 175, y: 182, t: "الكاونتر", bad: true, see: "المساعد صرف مضاداً حيوياً لمراجع بدون وصفة طبية.", info: "يحظر على الصيدلي صرف أي دواء إلا بوصفة طبية من طبيب مرخص، ويُستثنى ما تحدده الوزارة من الأدوية (أدوية بدون وصفة). والمضادات الحيوية ليست منها.", k: "law-hp|23", d: ["law-pharm|19", "law-pharm|14"] },
    { x: 94, y: 70, t: "الرف الأوسط", bad: true, see: "علب دواء منتهية الصلاحية من شهرين معروضة للبيع.", info: "يحظر على المنشآت الصيدلية بيع أو شراء أي مستحضر منتهي الصلاحية أو غير مسجل لدى هيئة الغذاء والدواء، والمنتهي يُعزل عن البيع ويُتخلص منه بالطريقة النظامية.", k: "reg-pharm|18", d: ["law-pharm|14", "law-hp|23"] },
    { x: 260, y: 70, t: "الأعشاب", bad: true, see: "مستحضر عشبي «للتنحيف» بدون رقم تسجيل لدى الهيئة.", info: "يحظر تداول المستحضرات الصيدلانية والعشبية قبل تسجيلها لدى الوزارة (هيئة الغذاء والدواء)، ورقم التسجيل يكون على العبوة.", k: "law-pharm|19", d: ["law-pharm|3", "law-pharm|14"] },
    { x: 76, y: 110, t: "الرف السفلي", bad: true, see: "علب أدوية معروضة للبيع بدون تسعيرة على العبوة.", info: "تلتزم المنشأة الصيدلية ببيع المستحضرات المسجلة في العبوات التي تحددها الوزارة، ويحظر بيعها قبل تسعيرها من الجهة المختصة.", k: "law-pharm|14", d: ["reg-pharm|18", "law-pharm|19"] },
    { x: 320, y: 222, t: "العامل", bad: true, see: "ما فيه صيدلي — اللي يصرف الأدوية عامل غير مرخص له بمزاولة المهنة.", info: "صرف الأدوية عمل صيدلي لا يزاوله إلا ممارس مرخص، ومدير الصيدلية لازم يكون صيدلياً متفرغاً مرخصاً (نظام المنشآت الصيدلانية م3).", k: "law-hp|2", d: ["law-pharm|19", "reg-pharm|18"] },
    { x: 325, y: 144, t: "الترخيص", bad: false, see: "ترخيص الصيدلية ساري حتى 1449هـ ومعلّق في مكان ظاهر.", info: "سليم — مدة ترخيص المنشأة الصيدلية خمس سنوات قابلة للتجديد.", k: "law-pharm|7" },
    { x: 45, y: 200, t: "الثلاجة", bad: false, see: "ثلاجة الأدوية على 5° ومعها سجل حرارة يومي.", info: "سليم — الأدوية المبردة تُحفظ بين 2 و8 درجات مع تسجيل الحرارة يومياً." },
  ] },
];
