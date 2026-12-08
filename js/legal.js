// صياغة التكييف: تعليمات النموذج، القالب بدون إنترنت، عرض النص، التحقق من الإحالات
import { tokenize, termMatcher } from "./text.js";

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
  if (a.page) return `الصفحة (${a.label})`;
  return `المادة (${a.label})`;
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

// يختار من نص المادة الجمل الأقرب إلى وقائع الشكوى فقط (إيجاز دون حشو)
export function relevantExcerpt(text, facts, max = 2) {
  const match = termMatcher(facts);
  // تقسيم إلى جمل وبنود (دون القطع عند نطاق رقمي مثل 18-15)
  const sents = text.replace(/\n+/g, " ").split(/(?<=[.؛:])\s+|\s+(?=\d+\s*[-–)]\s*[^\d\s])/).map((x) => x.trim()).filter((x) => x.length > 15);
  if (sents.length <= max) return text.replace(/\n+/g, " ").trim();
  // عدد كلمات الواقعة المختلفة في الجملة
  const scored = sents.map((x, i) => ({ x, i, s: new Set(tokenize(x).map(match).filter(Boolean)).size }));
  const best = scored.filter((o) => o.s > 0).sort((a, b) => b.s - a.s).slice(0, max).sort((a, b) => a.i - b.i);
  if (!best.length) return sents[0] + " …";
  return best.map((o, k) => (k && o.i !== best[k - 1].i + 1 ? "… " : "") + o.x).join(" ") + (best.at(-1).i < sents.length - 1 ? " …" : "");
}

// نص العقوبة نفسه: جملة «يعاقب…» مع البنود المنطبقة (أو جميع البنود إن كانت هي العقوبات)
export function penaltyText(text, facts) {
  const ITEM = /^(\d+\s*[-–)]|[أبجدهوز]\s*[-–)])/;
  const lines = [];
  for (const l of text.split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (lines.length && !ITEM.test(l) && !/[.:؛]$/.test(lines.at(-1))) lines[lines.length - 1] += " " + l;
    else lines.push(l);
  }
  let h = lines.findIndex((l) => /يعاقب|يُعاقب/.test(l));
  if (h < 0) h = lines.findIndex((l) => PENALTY_RE.test(l));
  if (h < 0) return relevantExcerpt(text, facts);
  const head = lines[h].replace(/^مع عدم الإخلال[^،]*،\s*/, "");
  const items = [];
  for (let i = h + 1; i < lines.length && ITEM.test(lines[i]); i++) items.push(lines[i]);
  if (!items.length) return head;
  let pick;
  if (/بالعقوبات|العقوبات (التالية|الآتية)|هي:?$/.test(head)) pick = items;
  else {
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
  const name = (r) => { const d = docs.get(r.article.docId) || {}; return `${articleLabel(r.article)} من ${d.title || ""}`; };
  const pen = refs.filter((r) => PENALTY_RE.test(r.article.text));
  const nonPen = refs.filter((r) => !pen.includes(r));
  const primary = nonPen.filter((r) => !r.article.page);
  // المواد النظامية بأسمائها؛ وصفحات المرفقات تُجمع تحت مرفقها: «اشتراطات المرفق (4): … (ص 25، 31)»
  const basis = [];
  for (const r of primary.slice(0, 3)) basis.push(name(r));
  const pages = new Map();
  for (const r of nonPen.filter((x) => x.article.page)) { const k = r.article.docId; if (!pages.has(k)) pages.set(k, []); pages.get(k).push(r.article.label); }
  for (const [id, ls] of [...pages].slice(0, primary.length ? 1 : 2)) basis.push(`اشتراطات ${(docs.get(id) || {}).title || id} (ص ${ls.slice(0, 4).join("، ")})`);
  // لا يُذكر نوع المخالفة إلا إذا كان التصنيف واضحاً
  const what = cat && (cat.clear || cat.score >= 4) ? `مخالفة تتعلق بـ«${cat.name}»` : "مخالفة للأحكام النظامية الواردة في السند أدناه";
  const charge = `تُكيَّف الواقعة نظاماً بأنها ${what}${basis.length ? "، بالمخالفة لأحكام " + basis.join("، و") : ""}.`;
  const bodies = [];
  if (cat?.id === "malpractice") bodies.push("الهيئة الصحية الشرعية المختصة بالنظر في الأخطاء المهنية الصحية وفق المادة (الرابعة والثلاثين) من نظام مزاولة المهن الصحية");
  if (pen.some((r) => r.article.docId === "law-phi")) bodies.push("لجنة النظر في مخالفات نظام المؤسسات الصحية الخاصة المنصوص عليها في المادة (الخامسة والعشرين) من النظام");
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
${refs.map((r) => `- **${name(r)}**: «${relevantExcerpt(r.article.text, facts)}» [${r.ref}]`).join("\n")}

## رابعاً: العقوبة أو الأثر النظامي
${pen.length ? pen.map((r) => `- **${name(r)}**: «${penaltyText(r.article.text, facts)}» [${r.ref}]`).join("\n") : "[لم تتضمن المواد المختارة نصاً على العقوبة]"}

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
