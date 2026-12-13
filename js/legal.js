// صياغة التكييف: تعليمات النموذج، القالب بدون إنترنت، عرض النص، التحقق من الإحالات
import { tokenize, termMatcher, norm } from "./text.js";
import { annexesFor } from "./annexmap.js";

export const SYSTEM_PROMPT = `أنت مستشار قانوني متخصص في الأنظمة واللوائح الصحية في المملكة العربية السعودية، تكتب مذكرات "تكييف نظامي" بأسلوب قانوني رصين.

قواعد ملزمة:
1. اعتمد حصراً على نصوص المواد المرفقة داخل وسوم <article>. لا تستشهد بأي مادة أو نظام أو لائحة أو عقوبة غير موجودة في المرفقات، ولا تعتمد على معلوماتك العامة في تحديد أرقام المواد أو العقوبات.
2. كل استشهاد بمادة يجب أن يذكر رقمها كما ورد في وسمها (number) واسم النظام أو اللائحة، متبوعاً برمز المرجع بين قوسين معقوفين، مثل: المادة (الحادية عشرة) من نظام مزاولة المهن الصحية [R3]. وإن كان الوسم يحمل رقم صفحة (page) بدلاً من رقم مادة فاستشهد بالمرفق والصفحة، مثل: المرفق (10) من مرفقات اللائحة التنفيذية، الصفحة (2) [R4]، ولا تخترع رقم مادة. وإذا وردت عبارة "مرفق المادة (س)" في بيانات المستند فاذكرها لبيان السند الأصلي في اللائحة التنفيذية.
3. الإيجاز إلزامي — «خير الكلام ما قلّ ودلّ»: لا حشو ولا تكرار ولا شرح عام ولا عبارات إنشائية. كل جملة يجب أن تخدم الشكوى مباشرة.
4. لا تتطرق لأي مادة أو مسألة لا تتصل بوقائع الشكوى، حتى لو وردت ضمن المواد المرفقة؛ استبعدها بصمت. اقتبس من المادة الجملة المنطبقة فقط حرفياً بين «» لا المادة كاملة.
5. إذا كانت المواد المرفقة لا تكفي لتكييف الواقعة أو تحديد العقوبة أو الجهة المختصة، فاذكر ذلك في سطر واحد ولا تخمّن.
6. إذا احتملت الواقعة أكثر من تكييف فاذكرها باختصار ورجّح بسبب موجز.
7. اكتب بالعربية الفصحى، بصيغة Markdown، دون مقدمات أو خاتمة أو مجاملة. المذكرة كلها في حدود صفحة واحدة غالباً.

هيكل المذكرة (احذف أي قسم لا يوجد فيه ما يخدم الشكوى):
## أولاً: الوقائع
(سطران أو ثلاثة بأهم ما يتصل بالمخالفة فقط)
## ثانياً: التكييف النظامي
(وصف المخالفة/المخالفات في جمل قصيرة مرقمة)
## ثالثاً: السند النظامي
(نقطة لكل مادة منطبقة: رقمها والنظام أو اللائحة، الجملة المنطبقة مقتبسة، ووجه الانطباق في سطر واحد)
## رابعاً: العقوبة أو الأثر النظامي
## خامساً: التوصية
(إجراء محدد قابل للتنفيذ في سطر أو سطرين)`;

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export function articleLabel(a) {
  if (a.chunk) return `المقطع (${a.label})`;
  // الصفحة الطويلة من المرفق تُجزّأ: «60 ج1» = الصفحة 60، الجزء 1
  if (a.page) { const m = String(a.label).match(/^(\S+) ج(\d+)$/); return m ? `الصفحة (${m[1]}، الجزء ${m[2]})` : `الصفحة (${a.label})`; }
  if (a.unit) return `${a.unit} (${a.label})`;
  // توحيد العدد الترتيبي المؤنث في العرض: «الرابعة عشر» ← «الرابعة عشرة» (المادة مؤنثة)، دون تغيير النص المخزّن
  return `المادة (${String(a.label).replace(/(ال(?:حادية|ثانية|ثالثة|رابعة|خامسة|سادسة|سابعة|ثامنة|تاسعة)) عشر(?!ة)/, "$1 عشرة")})`;
}

export function buildUserPrompt(facts, refs, docs) {
  const parts = refs.map((r) => {
    const d = docs.get(r.article.docId) || {};
    const unit = r.article.page ? ` page="${esc(r.article.label)}"` : ` number="${esc(r.article.label)}"`;
    return `<article ref="${r.ref}" document="${esc(d.title)}"${d.ref ? ` instrument="${esc(d.ref)}"` : ""}${unit}>\n${r.article.text}\n</article>`;
  });
  return `<articles>\n${parts.join("\n\n")}\n</articles>\n\n<facts>\n${facts}\n</facts>\n\nاكتب مذكرة التكييف النظامي للواقعة أعلاه وفق التعليمات.`;
}

const PENALTY_RE = /يعاقب|يُعاقب|بغرامة|غرامة مالية|عقوبة|العقوبات|بالسجن|سحب الترخيص|إلغاء الترخيص|الغاء الترخيص/;
const BODY_RE = /لجن|هيئ|الجهة المختصة|المحكمة|ديوان|النيابة|تختص|تنظر/;

// فقرات النص وبنوده: السطر الذي لا يبدأ ببند ولا تنتهي قبله جملة يُضم إلى ما قبله
export function textParas(text) {
  // «18-15 درجة» تكملة سطر لا بند؛ و«1-1-» بند فرعي
  const ITEM = /^(\[|\d+\s*\/\s*\d+|\d{1,2}-\d{1,2}-|\d{1,2}-\d{1,2}\s+(?!درج|ساع|يوم|سم|سنت|مم|%)|\d{1,2}\s*[-–)](?!\s*\d)|[أابجدهوزحطي]\s*[-–)])/;
  const ps = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (ps.length && !ITEM.test(l) && !/[.:؛]$/.test(ps.at(-1))) ps[ps.length - 1] += " " + l; else ps.push(l);
  }
  // البنود المتتالية في سطر واحد («1 - … 2 - …») تُفصل ليُظلَّل البند المقصود وحده
  for (let i = 0; i < ps.length; i++) { const sp = ps[i].split(/\s(?=(?:\d{1,2}|[أابجدهوزحطي])\s?-\s?[^\d\s])/); if (sp.length > 1) { ps.splice(i, 1, ...sp); i += sp.length - 1; } }
  return ps;
}
// البند الذي يحوي عبارة حرفية من نص المادة (عبارة الربط في التدريب والحالات): هو الشاهد بعينه، لا ما يختاره التشابه اللفظي
export function anchorClause(text, phrase) {
  if (!text || !phrase) return null;
  const ps = textParas(text), sq = (x) => x.replace(/\s+/g, " "), f = sq(phrase.trim());
  let i = ps.findIndex((p) => sq(p).includes(f));
  if (i < 0) { const j = sq(text).indexOf(f); if (j < 0) return null; let n = 0; i = ps.findIndex((p) => (n += sq(p).length + 1) > j); }
  if (i < 0) return null;
  // صفحات الجداول تخرج فقرة طويلة: الشاهد هو السطر أو الخلية التي فيها العبارة، لا الصفحة كلها
  let key = ps[i];
  // فقرة طويلة أو صف جدول: الشاهد هو الجملة أو البند النقطي أو الخلية التي فيها العبارة (ويبقى مع البند تكراره مثل «(أسبوعياً)»)
  if (key.length > 400 || /\s\|\s/.test(key)) {
    const pk = sq(key), at = pk.indexOf(f);
    const u = pk.split(/(?<=[.؛])\s+(?!\([^()]{2,20}\)(?:\s|$))|\s(?=[-•]\s)|\s\|\s/).map((x) => x.trim()).find((x) => x.includes(f));
    if (u && u.length <= 400) key = u;
    else if (at >= 0 && pk.length > 400) key = pk.slice(Math.max(0, pk.lastIndexOf(" ", at - 120)), (pk.indexOf(" ", at + f.length + 120) + 1 || pk.length + 1) - 1).trim();
  }
  // خلية جدول مشوّهة بالمسح الضوئي (رموز وحروف لاتينية مختلطة): تُقتبس العبارة نفسها فقط، وهي من النص حرفياً
  const ar = (key.match(/[\u0600-\u06FF]/g) || []).length, lat = (key.match(/[A-Za-z]/g) || []).length;
  if ((/[|€“”{}]/.test(key) || (ar && lat && ar / (ar + lat) < 0.85)) && key !== f && key.length > f.length + 3) return { ps, i, key: f, lead: "", part: true };
  // بند فرعي أو ملاحظة: يُسبق بتمهيده («… المعلومات التالية:») ليُفهم الاقتباس وحده
  let lead = "";
  if (key === ps[i] && /^(\d{1,2}(-\d{1,2})?\s*[-–.)]|[أابجدهوزحطي]\s*[-–)]|ملاحظة|[؟?]\.)/.test(key))
    for (let j = i - 1; j >= Math.max(0, i - 15); j--) if (/:$/.test(ps[j])) { if (ps[j].length <= 300) lead = ps[j]; break; }
  return { ps, i, key, lead };
}
// يختار من نص المادة الجمل الأقرب إلى وقائع الشكوى فقط (إيجاز دون حشو)
export function relevantExcerpt(text, facts, max = 2) {
  // ترويسة صفحة المرفق («وزارة الصحة Ministry of Health») ليست من النص فلا تُقتبس
  text = String(text || "").replace(/^\s*وزارة الصحة\s*Ministry of Health\s*/i, "");
  const match = termMatcher(facts);
  // تقسيم إلى جمل وبنود (دون القطع عند نطاق رقمي مثل 18-15)
  // البنود النقطية («- …» أو «• …» في أول السطر) وحدات مستقلة، ويبقى معها تكرارها في آخرها مثل «(أسبوعياً)»
  const sents = text.split(/\n(?=\s*[-•]\s)/).flatMap((b) => b.replace(/\n+/g, " ").replace(/^\s*[-•]\s+/, "").split(/(?<=[.؛:])\s+(?!\([^()]{2,20}\)\s*$)|\s+(?=\d+\s*[-–)]\s*[^\d\s])/)).map((x) => x.trim()).filter((x) => x.length > 15);
  // عدد كلمات الواقعة المختلفة في الجملة
  // الجمل المشوّهة (خلايا جداول «|»، أو أغلبها حروف لاتينية وأرقام) لا تُعرض ما دام غيرها مطابقاً
  const bad = (x) => (x.match(/\|/g) || []).length >= 2 || (x.match(/[\u0600-\u06FF]/g) || []).length / (x.replace(/\s/g, "").length || 1) < 0.6;
  // جملة تحمل عبارة من ثلاث كلمات بنصها من صياغة الواقعة أو المادة المقصودة (مثل «ترخيص كلا المؤسستين») هي المقصودة
  const words = (t) => norm(t).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const fw = words(facts), tri = new Set(fw.slice(2).map((w, i) => fw[i] + " " + fw[i + 1] + " " + w));
  const hits = (x) => { const w = words(x); let n = 0; for (let i = 2; i < w.length; i++) if (tri.has(w[i - 2] + " " + w[i - 1] + " " + w[i])) n++; return n; };
  if (sents.length <= max) {
    // مادة قصيرة من بندين: إن حمل أحدهما وحده صياغة المادة المقصودة (مثل م9/ب «يجاوز اختصاصه») اقتُبس وحده
    const hs = sents.map(hits);
    if (sents.length === 2 && Math.max(...hs) >= 2 && Math.min(...hs) === 0) { const k = hs[0] ? 0 : 1; return (k ? "… " : "") + sents[k] + (k ? "" : " …"); }
    return text.replace(/\n+/g, " ").trim();
  }
  const phrase = (x) => (hits(x) ? 3 : 0);
  const scored = sents.map((x, i) => ({ x, i, s: new Set(tokenize(x).map(match).filter(Boolean)).size + phrase(x) - (bad(x) ? 10 : 0) }));
  // عبارة بنصها من صياغة المادة المقصودة: يُقتبس البند الذي يحملها مسبوقاً برأس فقرته (مثل «2/8 لا يجوز… إلا من خلال ما يلي»)
  const ph = scored.map((o) => ({ ...o, h: hits(o.x) })).filter((o) => o.h >= 2 && !bad(o.x)).sort((a, b) => b.h - a.h || a.i - b.i).slice(0, max);
  if (ph.length) {
    const idx = new Set(ph.map((o) => o.i));
    for (const o of ph) if (!/^\d+\/\d+\s/.test(o.x)) for (let j = o.i - 1; j >= 0; j--) if (/^\d+\/\d+\s/.test(sents[j])) { idx.add(j); break; }
    const pick = [...idx].sort((a, b) => a - b);
    return (pick[0] > 0 ? "… " : "") + pick.map((i, k) => (k && i !== pick[k - 1] + 1 ? "… " : "") + sents[i]).join(" ") + (pick.at(-1) < sents.length - 1 ? " …" : "");
  }
  // جملة إضافية لا تُقتبس إلا إذا قاربت الأفضل صلةً بالواقعة (لا بند مجاور يشترك معها في «المريض» فقط)
  const top = Math.max(0, ...scored.map((o) => o.s));
  const best = scored.filter((o) => o.s > 0 && o.s >= top * 0.5).sort((a, b) => b.s - a.s).slice(0, max).sort((a, b) => a.i - b.i);
  if (!best.length) return sents[0] + " …";
  return best.map((o, k) => (k && o.i !== best[k - 1].i + 1 ? "… " : "") + o.x).join(" ") + (best.at(-1).i < sents.length - 1 ? " …" : "");
}

// أدق بند في صفحة مرفق: البند الأقرب للواقعة، مع رقمه، والمادة أو العنوان الذي يقع تحته.
// يتعامل مع صيغ المرفقات المختلفة: 1- / 1. / (1) / أ- / 1-3 / أولاً / مادة (8)، ويتجاهل الفهارس والقوائم الإنجليزية.
const GENERIC = new Set(tokenize("مخالفة مخالف المخالفة مخالفات اشتراطات الاشتراطات اشتراط شروط الشروط منشأة المنشأة منشآت مؤسسة المؤسسة مركز المركز مراكز عيادة العيادة مستشفى المستشفى مجمع المجمع مستوصف يوجد وجود عدم توفر توفير تطبيق النظام"));
const ITEM_RE = /^(?:\(?(\d{1,2})\s*[-–.)]|\((\d{1,2})\)|([أابجدهوزحطيكلمن])\s*[-–)])\s*(?=[^\d\s.\-–)])/;
const HEAD_RE = /^(?:(?:ال)?مادة\s*[()]\s*\d+\s*[()]|(?:أولا|ثانيا|ثالثا|رابعا|خامسا|سادسا|سابعا|ثامنا|تاسعا|عاشرا)[ًا]?|\d+\s*-\s*\d+\s+\S|الفصل|الباب|القسم)/;
export function bestClause(text, facts, docTitle = "") {
  const titleT = new Set(tokenize(docTitle));
  const want = new Set(tokenize(facts).filter((t) => !GENERIC.has(t) && !titleT.has(t)));
  if (!want.size) return null;
  const match = termMatcher([...want].join(" "));
  const raw = text.split("\n").map((l) => l.trim()).filter(Boolean);
  // فهرس محتويات (أغلب الأسطر تنتهي برقم صفحة) أو صفحة إنجليزية: لا يُقتبس منها
  if (raw.length >= 4 && raw.filter((l) => /\s\d{1,3}$/.test(l)).length / raw.length > 0.5) return null;
  // عنوان موثوق: عربي، قصير، بلا رموز أو أرقام صفحات، ويأتي بعد نهاية جملة (لا مقطعاً من وسط فقرة)
  const goodHead = (h, prevEnd) => h && prevEnd && h.length >= 6 && h.length <= 70 && !/[A-Za-z]|\d\s+\d|["“”*]/.test(h)
    && (h.match(/[\u0600-\u06FF]/g) || []).length / h.replace(/\s/g, "").length > 0.85 && h.split(/\s+/).length <= 10;
  const units = [];
  let head = null, art = null, prevEnd = true;
  for (const l of raw) {
    const am = l.match(/(?:ال)?مادة\s*[()]\s*(\d+)\s*[()]/);
    if (am && l.indexOf(am[0]) < 6) { art = am[1]; const h = l.replace(am[0], "").replace(/^[\s:：\-–]+/, "").replace(/:$/, "").trim(); head = goodHead(h, true) ? h : null; prevEnd = true; continue; }
    const im = l.match(ITEM_RE);
    // لا يُعدّ السطر عنواناً إذا جاء تكملةً لجملة سابقة (مثل «18-15 درجة مئوية» بعد «بين»)
    const isHead = !im && prevEnd && (HEAD_RE.test(l) || (/:$/.test(l) && l.length < 90));
    if (isHead) { const h = l.replace(HEAD_RE, (m) => (/^\d/.test(m) ? m.replace(/^\d+\s*-\s*\d+\s+/, "") : "")).replace(/^[\s:：\-–]+/, "").replace(/:$/, "").trim(); head = goodHead(h, prevEnd) ? h : null; prevEnd = true; continue; }
    prevEnd = /[.:؛]$/.test(l);
    const it = im && (im[1] || im[2] || im[3]);
    if (im && !(/^\d+$/.test(it) && (+it < 1 || +it > 40))) units.push({ item: it, body: l.slice(im[0].length), head, art });
    else if (units.length && !/[.؛:]$/.test(units.at(-1).body)) units.at(-1).body += " " + l;
    else units.push({ item: null, body: l, head, art });
  }
  let best = null;
  for (const u of units) {
    if (u.body.length < 15) continue;
    const ar = (u.body.match(/[؀-ۿ]/g) || []).length / u.body.replace(/\s/g, "").length;
    if (ar < 0.5) continue;
    const s = new Set(tokenize(u.body).map(match).filter(Boolean)).size;
    if (!best || s > best.s) best = { ...u, s };
  }
  if (!best || !best.s) return null;
  const body = best.body.length > 420 ? best.body.slice(0, 420).replace(/\s+\S*$/, "") + " …" : best.body;
  return { s: best.s, need: Math.max(3, Math.ceil(want.size * 0.6)), item: best.item, art: best.art, head: best.head && best.head.length <= 80 ? best.head : null, text: body };
}

// نص العقوبة نفسه: جملة «يعاقب…» مع البنود المنطبقة (أو جميع البنود إن كانت هي العقوبات)
// مادة نظامية تبدأ بحكمها (يجب/يحظر/لا يجوز… إلا في الأحوال الآتية): يُقتبس الحكم أولاً ثم ما يخص الواقعة، لا الاستثناءات وحدها
function withRule(a, ex) {
  if (a.page || a.chunk) return ex;
  const first = (a.text.trim().split(/\n|(?<=[.:؛])\s/)[0] || "").trim();
  const RULE = /^(\d+\/\d+\s*)?([أابجدهـو]\s*[-–]\s*)?(يجب|يحظر|لا يجوز|يلتزم|على الممارس|على المؤسسة)/;
  if (!RULE.test(first) || ex.includes(first.slice(0, 40))) return ex;
  // المقتبس حكمٌ مستقل بنفسه (مثل م9/ب «لا يجوز…» أو 2/8 «يلتزم…»): لا يُسبق بحكم الفقرة الأولى
  if (RULE.test(ex.replace(/^…\s*/, ""))) return ex;
  const rule = first.length > 220 ? first.slice(0, 220).replace(/\s+\S*$/, "") + " …" : first;
  // الحكم ثم الاستثناءات (إلا في الأحوال الآتية): المخالفة تقع على الحكم، فيُقتبس وحده
  if (/(إلا|الا) في (الأحوال|الاحوال|الحالات)/.test(rule)) return rule.replace(/\s*(إلا|الا) في (الأحوال|الاحوال|الحالات)[^.]*$/, ".");
  return `${rule} … ${ex.replace(/^…\s*/, "")}`;
}

export function penaltyText(text, facts, cited = [], onlyCited = false) {
  const ITEM = /^(\d+\s*[-–)]|[أبجدهوز]\s*[-–)])/;
  const lines = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (lines.length && !ITEM.test(l) && !/[.:؛]$/.test(lines.at(-1))) lines[lines.length - 1] += " " + l;
    else lines.push(l);
  }
  let h = lines.findIndex((l) => /يعاقب|يُعاقب/.test(l));
  if (h < 0) h = lines.findIndex((l) => PENALTY_RE.test(l));
  if (h < 0) return onlyCited ? null : relevantExcerpt(text, facts);
  const head = lines[h].replace(/^مع عدم الإخلال[^،]*،\s*/, "");
  const items = [];
  for (let i = h + 1; i < lines.length && ITEM.test(lines[i]); i++) items.push(lines[i]);
  if (!items.length) return onlyCited ? null : head;
  let pick;
  if (/بالعقوبات|العقوبات (التالية|الآتية)|هي:?$/.test(head)) pick = items;
  else {
    // البند الذي يُحيل إلى رقم المادة المخالَفة نفسها (مثل «خالف أحكام المواد: … (الثالثة والعشرين)») هو المنطبق
    const forms = cited.flatMap((l) => [l, l.replace(/ون(?=$|\s)/g, "ين"), l.replace(/ين(?=$|\s)/g, "ون"), l.replace(/عشر$/, "عشرة"), l.replace(/عشرة$/, "عشر")]).filter(Boolean);
    const hit = forms.length ? items.find((x) => forms.some((f) => x.includes(`(${f})`))) : null;
    if (hit) {
      const f = forms.find((g) => hit.includes(`(${g})`));
      const short = hit.length > 170 ? `${hit.slice(0, hit.indexOf(":") + 1 || 40).trim()} … (${f}) … ${/من هذا النظام/.test(hit) ? "من هذا النظام." : ""}`.trim() : hit;
      return [head, short].join(" ");
    }
    // onlyCited: لا يُعاد إلا بند يُحيل إلى مادة مستشهد بها (وإلا يبقى اختيار المقتطف لمن استدعى)
    if (onlyCited) return null;
    const ft = new Set(tokenize(facts));
    const sc = items.map((x) => ({ x, s: tokenize(x).filter((t) => ft.has(t)).length }));
    const mx = Math.max(...sc.map((o) => o.s));
    pick = mx > 0 ? sc.filter((o) => o.s === mx).slice(0, 1).map((o) => o.x) : [];
  }
  const cut = (x) => (x.length > 170 ? x.slice(0, 170).replace(/\s+\S*$/, "") + " …" : x);
  return [head, ...pick.map(cut)].join(" ");
}

export function buildOfflineMemo(facts, refs, docs, cat) {
  const date = new Date().toLocaleDateString("ar-SA-u-ca-islamic-umalqura", { year: "numeric", month: "long", day: "numeric" });
  const title = (r) => (docs.get(r.article.docId) || {}).title || "";
  const name = (r) => `${articleLabel(r.article)} من ${title(r)}`;
  // مواد العقوبة من الأنظمة واللوائح والجداول فقط؛ الأدلة والمرفقات قد تذكر «العقوبات» عرضاً (لوحات تحذير…) وليست نص عقوبة
  const pen = refs.filter((r) => /^(law|reg|tbl|sfda)-/.test(r.article.docId) && PENALTY_RE.test(r.article.text));
  const nonPen = refs.filter((r) => !pen.includes(r));
  const primary = nonPen.filter((r) => !r.article.page);
  // الاشتراط المحدد من المرفق (بند بعينه يطابق الواقعة) هو الأساس المباشر للمخالفة
  // يُعتمد البند المحدد فقط من المرفق المختص بالنشاط المذكور أو بنوع المخالفة
  const relevant = new Set([...annexesFor(facts), ...(cat?.annexes || [])].map((n) => "annex-" + n));
  // المادة المختارة مع عبارة ربطها (من حالة جاهزة أو اشتراط أو تدريب): يُقتبس البند الذي يحويها بعينه
  const hinted = (r) => { const c = r.hint && anchorClause(r.article.text, r.hint); return c ? (c.part ? `… ${c.key} …` : (c.lead ? c.lead + " … " : "") + c.key.replace(/^[-•]\s+/, "")) : null; };
  const anchored = nonPen.filter((r) => r.article.page && hinted(r)).map((r) => {
    const text = hinted(r), b = bestClause(r.article.text, text, title(r));
    const same = b && b.text && (b.text.includes(text.slice(0, 60)) || text.includes(b.text.slice(0, 60)));
    const item = same ? b.item : (text.match(/^(\d{1,2}|[أابجدهوزحطيكلمن])\s*[-–.)]\s*/) || [])[1] || null;
    return { r, c: { s: 99, need: 0, item, art: same ? b.art : null, head: same ? b.head : null, text: text.length > 420 ? text.slice(0, 420).replace(/\s+\S*$/, "") + " …" : text } };
  });
  const specific = anchored.length ? anchored : nonPen.filter((r) => r.article.page && relevant.has(r.article.docId)).map((r) => ({ r, c: bestClause(r.article.text, facts, title(r)) }))
    // بند مرقّم يغطي نصف كلمات الواقعة على الأقل (وإلا فالصفحة مرجع عام لا أساس مباشر)
    .filter((x) => x.c && x.c.item && x.c.s >= x.c.need).sort((a, b) => b.c.s - a.c.s).slice(0, 2);
  // «البند (7) من المادة (8) من المرفق (4)…» أو «البند (2) من «عنوان القسم» في المرفق (35)…»
  const clauseName = ({ r, c }) => (c.item ? `البند (${c.item}) من ` : "") + (c.art ? `المادة (${c.art}) من ${title(r)}` : c.head ? `«${c.head}» في ${title(r)}` : `${articleLabel(r.article)} من ${title(r)}`);
  const restPages = nonPen.filter((r) => r.article.page && !specific.some((x) => x.r === r));
  // لا يُذكر نوع المخالفة إلا إذا كان التصنيف واضحاً
  const named = !!(cat && (cat.clear || cat.score >= 4));
  const what = named ? `مخالفة تتعلق بـ«${cat.name}»` : "مخالفة للأحكام النظامية الواردة في السند أدناه";
  // نوع غير مسمّى: «مخالفة لأحكام …» مباشرة بدل «مخالفة للأحكام الواردة في السند أدناه، بالمخالفة لأحكام …»
  const lead = (via) => (named ? `${what}، بالمخالفة ${via}` : `مخالفة ${via}`);
  let charge, sanad;
  if (specific.length) {
    const li = (t) => (t.startsWith("ال") ? "ل" + t.slice(1) : "لـ" + t); // لـ + البند = للبند
    // «المُحال إليه» فقط إذا نصّت المادة العامة فعلاً على المرفق، وإلا تُذكر معه كأحكام مستقلة
    const nums = specific.map((x) => (title(x.r).match(/المرفق \((\d+)\)/) || [])[1]).filter(Boolean);
    const refers = (r) => nums.some((n) => new RegExp(`المرفق (رقم )?\\(?${n}\\)?(?!\\d)`).test(r.article.text));
    const ref1 = primary.slice(0, 3).filter(refers).map(name), other = primary.slice(0, 3).filter((r) => !refers(r)).map(name);
    charge = `تُكيَّف الواقعة نظاماً بأنها ${lead(specific.map((x) => li(clauseName(x))).join("، و"))}${ref1.length ? "، المُحال إليه بموجب " + ref1.join("، و") : ""}${other.length ? "، ولأحكام " + other.join("، و") : ""}.`;
    sanad = [
      ...specific.map((x) => `- **${clauseName(x)}**: «${x.c.text}» [${x.r.ref}]`),
      ...(primary.length || restPages.length ? [`- **السند العام:** ${[...primary, ...restPages].map((r) => `${name(r)} [${r.ref}]`).join("، و")}.`] : []),
    ].join("\n");
  } else {
    // المواد النظامية بأسمائها؛ وصفحات المرفقات تُجمع تحت مرفقها: «اشتراطات المرفق (4): … (ص 25، 31)»
    const basis = primary.slice(0, 3).map(name);
    const pages = new Map();
    for (const r of restPages) { const k = r.article.docId; if (!pages.has(k)) pages.set(k, []); pages.get(k).push(r.article.label); }
    for (const [id, ls] of [...pages].slice(0, primary.length ? 1 : 2)) basis.push(`اشتراطات ${(docs.get(id) || {}).title || id} (ص ${ls.slice(0, 4).join("، ")})`);
    charge = `تُكيَّف الواقعة نظاماً بأنها ${basis.length ? lead("لأحكام " + basis.join("، و")) : what}.`;
    sanad = nonPen.map((r) => `- **${name(r)}**: «${withRule(r.article, hinted(r) || relevantExcerpt(r.article.text, cat?.hint ? facts + " " + cat.hint : facts))}» [${r.ref}]`).join("\n");
  }
  if (!sanad) sanad = "- المواد المحددة كلها مواد عقوبة، وهي واردة في القسم التالي.";
  const bodies = [];
  if (cat?.id === "malpractice") bodies.push("الهيئة الصحية الشرعية المختصة بالنظر في الأخطاء المهنية الصحية وفق المادة (الرابعة والثلاثين) من نظام مزاولة المهن الصحية");
  if (pen.some((r) => r.article.docId === "law-phi")) bodies.push("لجنة النظر في مخالفات نظام المؤسسات الصحية الخاصة المنصوص عليها في المادة (الخامسة والعشرين) من النظام");
  if (pen.some((r) => r.article.docId === "law-pharm")) bodies.push("اللجان المكونة وفقاً لنظام المؤسسات الصحية الخاصة للنظر في مخالفات نظام المنشآت والمستحضرات الصيدلانية وفق المادة (السابعة والثلاثين) منه");
  if (pen.some((r) => r.article.docId === "law-bms")) bodies.push("اللجنة المشكلة بقرار من وزير الصحة للنظر في مخالفات نظام تداول بدائل حليب الأم وفق المادة (التاسعة عشرة) منه");
  if (pen.some((r) => r.article.docId === "law-hiv" && +r.article.num === 23)) bodies.push("اللجنة المكونة بقرار من وزير الصحة للنظر في مخالفات نظام الوقاية من متلازمة العوز المناعي المكتسب وفق المادة (الخامسة والعشرين) منه");
  if (pen.some((r) => r.article.docId === "law-hiv" && +r.article.num === 24)) bodies.push("النيابة العامة لإقامة الدعوى أمام المحكمة المختصة وفق المادة (السادسة والعشرين) من نظام الوقاية من متلازمة العوز المناعي المكتسب");
  if (refs.some((r) => r.article.docId === "tbl-muni9")) bodies.push("أعضاء الالتزام المسمَّين لضبط المخالفات البلدية وفق جدول الجزاءات عن المخالفات البلدية (جدول 9)، دون تكرار ضبط المخالفة نفسها بنظام آخر");
  if (pen.some((r) => r.article.docId === "law-hp") || (cat?.id !== "malpractice" && refs.some((r) => r.article.docId === "law-hp") && !bodies.length)) bodies.push("لجنة مخالفات نظام مزاولة المهن الصحية المنصوص عليها في المادة (الثامنة والثلاثين) من النظام");
  const rec = bodies.length
    ? `إحالة الواقعة إلى ${bodies.join("، وإلى ")}${pen.length ? "، للنظر في إيقاع العقوبة المقررة" : ""}، مع إلزام المخالف بتصحيح الوضع فوراً.`
    : "إلزام المخالف بتصحيح المخالفة فوراً ومتابعة الالتزام، والرفع للجهة المختصة عند التكرار.";
  return `# مذكرة تكييف نظامي
**التاريخ:** ${date}

## أولاً: الوقائع
${facts.trim()}

## ثانياً: التكييف النظامي
${charge}

## ثالثاً: السند النظامي
${sanad}

## رابعاً: العقوبة أو الأثر النظامي
${pen.length ? pen.map((r) => `- **${name(r)}**: «${penaltyText(r.article.text, facts, nonPen.filter((x) => x.article.docId === r.article.docId).map((x) => x.article.label))}» [${r.ref}]`).join("\n") : "[لم تتضمن المواد المختارة نصاً على العقوبة]"}

## خامساً: التوصية
${rec}
`;
}

// التحقق: كل رمز [Rn] يجب أن يطابق مادة مرسلة فعلاً
export function verifyRefs(text, refs) {
  const known = new Set(refs.map((r) => r.ref));
  const used = new Set(), unknown = new Set();
  for (const m of text.matchAll(/\[(R\d+)\]/g)) (known.has(m[1]) ? used : unknown).add(m[1]);
  return { used: [...used], unknown: [...unknown], unused: refs.filter((r) => !used.has(r.ref)).map((r) => r.ref) };
}

/* ---------- عرض Markdown مبسّط ---------- */
function inline(s, refMap) {
  let h = esc(s);
  h = h.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  h = h.replace(/⟦([^⟧]+)⟧/g, '<sup class="fn">[$1]</sup>');
  h = h.replace(/\[(R\d+)\]/g, (m, id) => {
    const r = refMap?.get(id);
    if (!r) return `<span class="chip bad" title="مرجع غير موجود ضمن المواد المرسلة">${id} ⚠</span>`;
    return `<button type="button" class="chip" data-ref="${id}" title="${esc(r.title)}">${esc(r.short)}</button>`;
  });
  return h;
}

export function renderMarkdown(md, refMap) {
  const lines = String(md).replace(/\r/g, "").split("\n");
  let html = "", list = null, para = [];
  const flushPara = () => { if (para.length) { html += `<p>${para.map((l) => inline(l, refMap)).join("<br>")}</p>`; para = []; } };
  const flushList = () => { if (list) { html += `</${list}>`; list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flushPara(); flushList(); const n = Math.min(m[1].length + 1, 4); html += `<h${n}>${inline(m[2], refMap)}</h${n}>`; continue; }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { flushPara(); flushList(); html += "<hr>"; continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); html += `<blockquote>${inline(m[1], refMap)}</blockquote>`; continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flushPara(); if (list !== "ul") { flushList(); html += "<ul>"; list = "ul"; } html += `<li>${inline(m[1], refMap)}</li>`; continue; }
    if ((m = line.match(/^\s*(\d+|[٠-٩]+)[.)]\s+(.*)$/))) { flushPara(); if (list !== "ol") { flushList(); html += "<ol>"; list = "ol"; } html += `<li>${inline(m[2], refMap)}</li>`; continue; }
    flushList();
    para.push(line);
  }
  flushPara(); flushList();
  return html;
}
