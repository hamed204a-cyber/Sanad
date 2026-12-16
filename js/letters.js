// «خطاباتي»: كتابة الخطابات وتنظيمها في مجلدات حسب الجهة المرسل إليها، والنماذج الجاهزة — كل شيء محفوظ على الجهاز فقط
import { db } from "./db.js";
import { arabicRatio, looksGarbled } from "./extract.js";

let C = null; // أدوات التطبيق: toast, esc, ico, download, askConfirm, IN_CLAUDE, onBackup, findArts
const $ = (s, r = document) => r.querySelector(s);
const ALL = "\u0000"; // M.folder: "" = لا تظهر الخطابات حتى يُختار مجلد (طلب المستخدم)، وALL = كل الخطابات
const M = { list: [], tpls: [], cur: null, view: "list", folder: "", q: "", fonts: [], learn: {}, range: null, saveT: 0, ready: false, review: null, head: null };
const UNCAT = "دون تصنيف", CIRC = "التعاميم", OLD_UNCAT = "بدون تصنيف";

/* ---------------- الخطوط والمقاسات ---------------- */
// الخط الثابت للخطابات: Sakkal Majalla؛ والمقاسات بالنقطة (pt) كما في Word
const FONTS = [
  ["Majalla, 'Sakkal Majalla', serif", "Sakkal Majalla"],
  ["'Traditional Arabic', 'Noto Naskh Arabic', 'Amiri', serif", "Traditional Arabic"],
  ["'Simplified Arabic', 'Noto Naskh Arabic', serif", "Simplified Arabic"],
  ["Arial, 'Noto Sans Arabic', Tahoma, sans-serif", "Arial"],
  ["'Times New Roman', 'Noto Naskh Arabic', serif", "Times New Roman"],
  ["KhalidArt, Majalla, serif", "Khalid Art"],
];
const SIZES = [12, 14, 16, 18, 20, 22, 24, 28];
const DEF_FONT = FONTS[0][0], DEF_SIZE = 16, FIX_SIZE = 18;
// هوامش الصفحة يميناً ويساراً بالسنتيمتر (عرض A4 = 21 سم)
const DEF_MGN = 3, DEF_SH = 1.5, MGN_MIN = 0.5, MGN_MAX = 5; // الافتراضي بطلب المستخدم: الهامشان 3 سم، والبداية منزلة 1.5 سم
const shOf = (l) => l.sh ?? DEF_SH;
const mgn = (l) => ({ r: l.mr ?? DEF_MGN, l: l.ml ?? DEF_MGN });
const mgnVars = (l) => { const m = mgn(l); return `--ml-mr:${m.r};--ml-ml:${m.l};--ml-sh:${shOf(l)}`; };
// موضع بداية الخطاب: إزاحة بالسنتيمتر (موجبة تنزل النص، سالبة ترفعه) عن الحد العلوي الافتراضي
const SH_MIN = -4, SH_MAX = 10, SH_STEP = 0.5;
const topCm = (l, hf) => Math.max(0.3, (hf ? hf.top : 42 / 28.35) + shOf(l));
const allFonts = () => [...FONTS, ...M.fonts.map((f) => [`'${f.fam}', Majalla, serif`, f.name])];

// نموذج الجهة العام: صورة ورقة الجهة تكون خلفية كل الخطابات (ما لم يكن للخطاب رأس خاص، أو بدونه)
// افتراضياً ورقة فرع حفر الباطن الرسمية، ما لم يحفظ المستخدم نموذجاً آخر أو يزله (فتُحفظ القيمة null)
const HEAD_DEFAULT = { src: "img/tpl-default.jpg", s: 1, dx: 0, dy: 0, top: 5.6, bot: 1.8 };
async function loadHead() { const v = await db.getMeta("ltrHead", "__unset__").catch(() => null); M.head = v === "__unset__" ? { ...HEAD_DEFAULT } : (v || null); }
async function loadFonts() {
  M.fonts = (await db.getMeta("ltrFonts", [])) || [];
  for (const f of M.fonts) { try { const ff = new FontFace(f.fam, f.data); await ff.load(); document.fonts.add(ff); } catch {} }
}
async function addFont(file) {
  const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "Font";
  const fam = "ml-" + name.replace(/[^\p{L}\p{N}]+/gu, "-");
  const data = await file.arrayBuffer();
  try { const ff = new FontFace(fam, data.slice(0)); await ff.load(); document.fonts.add(ff); }
  catch { C.toast("ملف الخط غير صالح، يُرجى اختيار ملف بصيغة TTF أو OTF.", 3500); return null; }
  M.fonts = M.fonts.filter((f) => f.fam !== fam); M.fonts.push({ name, fam, data });
  await db.setMeta("ltrFonts", M.fonts);
  C.toast(`أُضيف الخط «${name}» إلى قائمة الخطوط.`);
  return `'${fam}', Majalla, serif`;
}

/* ---------------- عناصر الخطاب الثابتة ---------------- */
const HONS = ["سعادة", "معالي", "صاحب السمو", "فضيلة", "المكرم", "المكرمة", "الأستاذ", "الدكتور", "السادة"];
const TAILS = ["المحترم", "المحترمة", "المحترمون", "حفظه الله", "سلمه الله", "وفقه الله"];
const OTHER = "\u0001"; // خيار «أخرى…» في قائمتي اللقب وما بعد الاسم
const LHS = ["1.0", "1.15", "1.5", "2.0", "2.5", "3.0"], DEF_LH = "1.5";
const PGS = [["0", "دون تباعد"], ["4", "4 نقاط"], ["6", "6 نقاط"], ["12", "12 نقطة"], ["18", "18 نقطة"]];
const ALIGNS = [["right", "محاذاة لليمين"], ["center", "توسيط"], ["left", "محاذاة لليسار"], ["justify", "ضبط"], ["dist", "ضبط مع توزيع السطر الأخير"]];
const GREETS = ["السلام عليكم ورحمة الله وبركاته", "السلام عليكم ورحمة الله وبركاته، وبعد:", "تحية طيبة، وبعد:"];
const CLOSES = ["وتقبلوا أطيب تحياتي", "وتقبلوا خالص تحياتي وتقديري،،،", "شاكرين لكم حسن تعاونكم،،،", "والله يحفظكم ويرعاكم،،،", "وبالله التوفيق،،،"];
const DEF_TO = () => ({ hon: "سعادة", name: "", tail: "المحترم" });

/* ---------------- التطبيع والمجلدات ---------------- */
const norm = (s) => String(s || "").replace(/[ًٌٍَُِّْـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const HON = /^(?:إلى\s+|الى\s+)?(?:صاحب\s+السمو\s+الملكي|صاحب\s+السمو|صاحب\s+المعالي|صاحب\s+الفضيلة|صاحبة\s+السمو|معالي|سعادة|سعاده|المكرمة|المكرم|المكرّم|المكرّمة|فضيلة|حضرة|الأستاذة|الأستاذ|الاستاذة|الاستاذ|الدكتورة|الدكتور|السادة|السيدة|السيد|الأخت|الأخ|الاخ|الاخت)(?=[\s/:،.]|$)\s*[/:،.]?\s*/;
const TAIL = /\s*(?:المحترمون|المحترمين|المحترمات|المحترمة|المحترم|حفظه\s+الله|حفظها\s+الله|حفظهم\s+الله|وفقه\s+الله|وفقها\s+الله|سلمه\s+الله|يحفظه\s+الله|رعاه\s+الله|أيده\s+الله|دامت\s+توفيقاته|،|,|\.).*$/;
const TAIL_END = /\s*(المحترمون|المحترمين|المحترمات|المحترمة|المحترم|حفظه\s+الله|حفظها\s+الله|حفظهم\s+الله|وفقه\s+الله|وفقها\s+الله|سلمه\s+الله|يحفظه\s+الله|رعاه\s+الله)\s*[،,.]*\s*$/;
const GREET_RX = /^(?:السلام\s+عليكم|تحية\s+طيبة|تحيه\s+طيبه|بعد\s+التحية)/;
const CLOSE_RX = /^(?:وتقبلوا|وتقبل|تقبلوا|ولكم\s+(?:خالص|أطيب|جزيل)|والله\s+الموفق|والله\s+يحفظكم|وفق\s+الله|وبالله\s+التوفيق|شاكرين|شاكراً|شاكرا|مع\s+خالص|هذا\s+وتقبلوا)/;
const LETTERHEAD = /^(?:المملكة\s+العربية\s+السعودية|المملكه\s+العربيه\s+السعوديه|وزارة\s+|وزاره\s+|الرقم\s*[:：]?|التاريخ\s*[:：]?|المرفقات\s*[:：]?|المشفوعات\s*[:：]?|بسم\s+الله\s+الرحمن\s+الرحيم|Kingdom|Ministry|[\d٠-٩\/\-\s.]+$)/i;
const ROLE = /^(?:المدير\s+العام|مدير\s+عام|مديرة\s+عام|المدير\s+التنفيذي|مدير\s+تنفيذي|المشرف\s+العام|مشرف\s+عام|نائب\s+المدير\s+العام|مساعد\s+المدير\s+العام|وكيل\s+الوزارة|وكيل|وكيلة|نائب|نائبة|مساعد|مساعدة|مدير|مديرة|المدير|رئيس|رئيسة|الرئيس|مشرف|مشرفة|المشرف|المسؤول|مسؤول|مسؤولة|قائد|قائدة|أمين|امين)(?:\s|$)\s*/;
function entityOf(s) {
  let t = String(s || "").replace(/[‎‏‪-‮]/g, "").replace(TAIL, "").replace(/[\/\\:]+/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 4; i++) { const n = t.replace(ROLE, ""); if (n === t) break; t = n.trim(); }
  if (/^لل/.test(t)) t = "ال" + t.slice(2);
  return t.replace(/^(?:في|ب)\s+/, "").trim().slice(0, 70);
}
// المجلد من سطر المخاطَب، والتعاميم مجلد خاص
function detectFolder(l) {
  const head = norm(`${l.title || ""} ${plainOf(l.html || "").split("\n").slice(0, 4).join(" ")}`);
  if (/(^|\s)تعميم(\s|$)/.test(head) || /(الي|ل)\s*(جميع|كافه)\s/.test(norm(l.to?.name))) return { folder: CIRC, key: "" };
  const ent = entityOf(String(l.to?.name || "").replace(TOKEN, " ").replace(/[()]/g, " "));
  if (ent.length >= 3) { const key = norm(ent); return { folder: M.learn[key] || matchFolder(ent), key }; }
  return { folder: UNCAT, key: "" };
}
const toks = (s) => new Set(norm(s).split(" ").map((w) => w.replace(/^(و?ال|بال|لل)(?=.{2})/, "")).filter((w) => w.length > 1 && !/^(في|من|على|عن|مع)$/.test(w)));
function similar(a, b) {
  const A = toks(a), B = toks(b); if (!A.size || !B.size) return 0;
  let n = 0; A.forEach((w) => B.has(w) && n++);
  return n / Math.min(A.size, B.size) * (Math.min(A.size, B.size) / Math.max(A.size, B.size)) ** 0.35;
}
function matchFolder(ent) {
  let best = "", sc = 0;
  for (const f of folders()) { if (f === UNCAT || f === CIRC) continue; const s = similar(ent, f); if (s > sc) { sc = s; best = f; } }
  return sc >= 0.72 ? best : ent;
}
const toLine = (t) => (t && t.name ? [t.hon && t.hon + " /", t.name.replace(/\s*\n\s*/g, " "), t.tail].filter(Boolean).join(" ") : "");
// الجهات التي أُرسل إليها سابقاً: قائمة جاهزة يُختار منها المخاطَب
function recipients(exceptId) {
  const seen = new Map();
  for (const l of M.list) {
    if (l.id === exceptId || !l.to?.name) continue;
    const k = norm(toLine(l.to)); if (!seen.has(k)) seen.set(k, { to: { ...l.to }, line: toLine(l.to), folder: l.folder || UNCAT });
  }
  return [...seen.values()].sort((a, b) => a.folder.localeCompare(b.folder, "ar") || a.line.localeCompare(b.line, "ar"));
}
function folders() { const s = new Set(); for (const l of M.list) s.add(l.folder || UNCAT); return [...s]; }
function guessTitle(l) {
  const lines = plainOf(l.html || "").split("\n").map((x) => x.trim()).filter(Boolean);
  for (const x of lines.slice(0, 12)) { const m = x.match(/^(?:الموضوع|بشأن)\s*[:\/]?\s*(.{3,})/); if (m) return m[1].replace(/[.،]+$/, "").slice(0, 90); }
  const body = lines.find((x) => x.length > 12 && !/السلام عليكم|بسم الله|المحترم|^الرقم|^التاريخ|^المشفوعات|المملكة العربية|^وزارة/.test(x));
  return (body || "خطاب دون عنوان").slice(0, 70);
}

/* ---------------- تنظيف HTML (لصق، Word) ---------------- */
const OK_TAGS = new Set(["P", "DIV", "BR", "B", "STRONG", "I", "EM", "U", "S", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TR", "TD", "TH", "H1", "H2", "H3", "H4", "SPAN", "FONT", "BLOCKQUOTE", "SUP", "SUB", "MARK", "HR"]);
const OK_CSS = /^(text-align|font-weight|font-style|text-decoration|text-decoration-line|color|background-color|font-family|font-size|direction)$/;
function clean(html) {
  const t = document.createElement("template"); t.innerHTML = String(html || "");
  const walk = (el) => {
    for (const n of [...el.childNodes]) {
      if (n.nodeType === 8) { n.remove(); continue; }
      if (n.nodeType !== 1) continue;
      if (/^(SCRIPT|STYLE|META|LINK|TITLE|IFRAME|OBJECT|EMBED|svg|SVG|IMG|INPUT|BUTTON|TEXTAREA|SELECT|XML)$/i.test(n.tagName) || n.tagName.includes(":")) { n.remove(); continue; }
      walk(n);
      if (!OK_TAGS.has(n.tagName)) { n.replaceWith(...n.childNodes); continue; }
      for (const a of [...n.attributes]) {
        const k = a.name.toLowerCase();
        if (k === "style") {
          const keep = a.value.split(";").map((d) => d.split(":")).filter(([p, v]) => p && v && OK_CSS.test(p.trim().toLowerCase()) && !/url\(|expression|javascript/i.test(v)).map(([p, ...v]) => `${p.trim()}:${v.join(":").trim()}`).join(";");
          keep ? n.setAttribute("style", keep) : n.removeAttribute("style");
        } else if (!(k === "dir" || k === "align" || (n.tagName === "FONT" && /^(color|face|size)$/.test(k)) || (/^T[DH]$/.test(n.tagName) && /^(colspan|rowspan)$/.test(k)) || (k === "class" && /^ml-(un|tbl|art)$/.test(a.value)))) n.removeAttribute(a.name);
      }
    }
  };
  walk(t.content);
  return t.innerHTML;
}
const escH = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------------- تحسين النص المقروء ---------------- */
const AR = /[؀-ۿ]/g;
// كلمة «و» المنفصلة تلتصق بما بعدها، وتُزال المسافة قبل علامات الترقيم، وتُحذف الأسطر التي هي رموز فقط
function tidyWords(ws) {
  const out = [];
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    if (w.t === "و" && ws[i + 1] && /^[؀-ۿ]/.test(ws[i + 1].t)) { const n = ws[++i]; out.push({ t: "و" + n.t, low: w.low || n.low }); continue; }
    if (/^[،؛:.!؟)\]]+$/.test(w.t) && out.length) { out[out.length - 1] = { ...out[out.length - 1], t: out[out.length - 1].t + w.t }; continue; }
    out.push(w);
  }
  return out;
}
function noiseLine(ws) {
  const s = ws.map((w) => w.t).join(" ");
  const ar = (s.match(AR) || []).length, dg = (s.match(/[0-9٠-٩]/g) || []).length, lt = (s.match(/[A-Za-z]/g) || []).length;
  return ar < 2 && dg < 2 && lt < 3;
}
// أسطر النص المقروء ← فقرات، والكلمات المشكوك فيها مظللة
function linesHtml(lines, merge = true) {
  const special = (raw) => GREET_RX.test(raw) || CLOSE_RX.test(raw) || /^(?:بسم الله|الموضوع|بشأن|الرقم|التاريخ|المشفوعات|المرفقات|تعميم)/.test(raw) || HON.test(raw) || /(?:المحترم|المحترمين|حفظه الله|وفقه الله)\s*$/.test(raw);
  const paras = []; let cur = null, closed = false;
  for (let l of lines) {
    // فاصل الفقرة من القراءة لا يُعتمد إذا لم ينتهِ السطر السابق بعلامة نهاية جملة
    if (!l.length) { if (cur && /[.:؟!»]$/.test(cur.raw)) cur = null; continue; }
    const { br, end } = l; l = tidyWords(l); l.br = br; l.end = end; if (noiseLine(l)) continue;
    const raw = l.map((w) => w.t).join(" ");
    // ما بعد الختام (الصفة والاسم) أسطر مستقلة لا تُدمج
    if (special(raw) || !merge || l.br || closed) { paras.push({ ws: l, raw }); cur = null; if (CLOSE_RX.test(raw)) closed = true; continue; }
    if (cur) { cur.ws = cur.ws.concat(l); cur.raw += " " + raw; } else { cur = { ws: l, raw }; paras.push(cur); }
    if (l.end) cur = null;
  }
  return paras.map(({ ws, raw }) => {
    let s = ws.map((w) => (w.low ? `<mark class="ml-un">${escH(w.t)}</mark>` : escH(w.t))).join(" ");
    let st = "text-align:justify";
    if (/^(?:الموضوع|بشأن)\s*[:\/]?/.test(raw) || /^تعميم/.test(raw)) { st = "text-align:right"; s = `<b>${s}</b>`; }
    else if (/^(?:الرقم|التاريخ|المشفوعات|المرفقات)/.test(raw)) st = "text-align:right";
    return `<p style="${st}">${s}</p>`;
  }).join("");
}
const textLines = (text) => String(text || "").split("\n").map((l) => (l.trim() ? l.trim().split(/\s+/).map((t) => ({ t, low: false })) : []));
const plainOf = (html) => { const d = document.createElement("div"); d.innerHTML = html; d.querySelectorAll("p,div,li,tr,br,h1,h2,h3,h4").forEach((e) => e.append("\n")); return d.textContent.replace(/[ \t ]+/g, " ").replace(/\n\s*\n+/g, "\n").trim(); };

/* ---------------- فصل عناصر الخطاب: المخاطَب، التحية، المتن، الختام، التوقيع ---------------- */
function splitParts(html) {
  const box = document.createElement("div"); box.innerHTML = html || "";
  const txt = (e) => (e?.textContent || "").replace(/\s+/g, " ").trim();
  const blocks = () => [...box.children];
  const out = { to: null, greet: null, close: null, sig: [] };
  let bs = blocks(), ti = -1;
  for (let i = 0; i < Math.min(bs.length, 12); i++) if (HON.test(txt(bs[i]))) { ti = i; break; }
  if (ti >= 0) {
    const s = txt(bs[ti]), m = s.match(HON);
    const hon = m[0].replace(/^(?:إلى|الى)\s+/, "").replace(/[\s/:،.]+$/, "").replace(/سعاده/, "سعادة").replace(/ّ/g, "").trim();
    let name = s.slice(m[0].length).trim(), tail = "";
    const tm = name.match(TAIL_END); if (tm) { tail = tm[1].replace(/\s+/g, " "); name = name.slice(0, tm.index).trim(); }
    const nx = bs[ti + 1], nt = txt(nx);
    if (!tail && !name && nx && !GREET_RX.test(nt) && nt.length < 120) {
      name = nt; const t2 = name.match(TAIL_END); if (t2) { tail = t2[1]; name = name.slice(0, t2.index).trim(); } nx.remove();
    } else if (!tail && nx && TAIL_END.test(" " + nt) && nt.length < 20) { tail = nt.replace(/[،,.]+$/, ""); nx.remove(); }
    out.to = { hon, name: name.replace(/[\/،,]+$/, "").trim(), tail: tail || "المحترم" };
    bs.slice(0, ti).forEach((b) => { if (!txt(b) || LETTERHEAD.test(txt(b))) b.remove(); });
    bs[ti].remove();
  } else bs.slice(0, 6).forEach((b) => { if (/^(?:المملكة\s+العربية|وزارة\s+)/.test(txt(b))) b.remove(); });
  bs = blocks();
  const gi = bs.slice(0, 6).findIndex((b) => GREET_RX.test(txt(b)));
  if (gi >= 0) {
    let g = txt(bs[gi]); bs[gi].remove();
    if (!/وبعد/.test(g) && /^وبعد\s*[:،]?$/.test(txt(bs[gi + 1]))) { g += "، وبعد:"; bs[gi + 1].remove(); }
    // صيغة التحية المعروفة تُصحَّح أخطاء قراءتها
    if (/^السلام عليكم ورحم/.test(norm(g))) g = GREETS[0] + (/وبعد/.test(g) ? "، وبعد:" : "");
    out.greet = g;
  }
  bs = blocks();
  for (let i = bs.length - 1; i >= Math.max(0, bs.length - 7); i--) {
    if (!CLOSE_RX.test(txt(bs[i]))) continue;
    out.close = txt(bs[i]).replace(/\s*[.]{2,}\s*$/, "،،،");
    const known = CLOSES.find((c) => norm(c).replace(/[^\p{L}\s]/gu, "").trim() === norm(out.close).replace(/[^\p{L}\s]/gu, "").trim()); if (known) out.close = known;
    const after = bs.slice(i + 1).map(txt).filter(Boolean);
    if (after.length && after.length <= 3 && after.every((x) => x.length <= 70)) out.sig = after;
    if (after.length <= 3) bs.slice(i).forEach((b) => b.remove()); else bs[i].remove();
    break;
  }
  const empty = (b) => b && !txt(b) && !b.querySelector("table,img") && b.tagName !== "TABLE";
  while (empty(box.firstElementChild)) box.firstElementChild.remove();
  while (empty(box.lastElementChild)) box.lastElementChild.remove();
  out.html = box.innerHTML || "<p><br></p>";
  return out;
}
// نقل الخطاب لصيغة الخانات المستقلة (للخطابات المحفوظة قبل هذا الإصدار، وللملفات المستوردة)
function applyParts(l, keepEmpty) {
  const p = splitParts(l.html);
  l.html = p.html;
  l.to = p.to || (keepEmpty ? { hon: "", name: "", tail: "" } : DEF_TO());
  if (p.to && !p.to.name) l.to = { ...DEF_TO(), ...p.to };
  l.greet = p.greet ?? (keepEmpty ? "" : GREETS[0]);
  l.close = p.close ?? (keepEmpty ? "" : CLOSES[0]);
  if (p.sig.length && !l.sigTitle && !l.sigName) { if (p.sig.length === 1) { if (ROLE.test(p.sig[0])) l.sigTitle = p.sig[0]; else l.sigName = p.sig[0]; } else { l.sigTitle = p.sig[0]; l.sigName = p.sig[p.sig.length - 1]; } }
  return l;
}
function upgrade(l) {
  if (l.v === 2) return false;
  if (l.folder === OLD_UNCAT) l.folder = UNCAT;
  if (l.scan) { l.to = { hon: "", name: "", tail: "" }; l.greet = ""; l.close = ""; }
  else applyParts(l, true);
  l.font = DEF_FONT; l.size = DEF_SIZE; l.v = 2;
  return true;
}

/* ---------------- التخزين ---------------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
async function loadAll() {
  if (M.ready) return;
  const all = ((await db.getAll("letters").catch(() => [])) || []);
  for (const l of all) if (upgrade(l)) await db.put("letters", { ...l, plain: plainAll(l) }).catch(() => {});
  M.list = all.filter((l) => !l.isTpl).sort((a, b) => b.updated - a.updated);
  M.tpls = all.filter((l) => l.isTpl).sort((a, b) => b.updated - a.updated);
  M.learn = (await db.getMeta("ltrLearn", {})) || {};
  await loadFonts(); await loadHead();
  M.ready = true;
}
const plainAll = (l) => [toLine(l.to), l.greet, plainOf(l.html || ""), l.close].filter(Boolean).join("\n");
async function save(l) {
  l.updated = Date.now(); l.plain = plainAll(l);
  await db.put("letters", l);
  if (l === M.cur) { M.snapObj = JSON.parse(JSON.stringify(l)); M.snap = snapOf(l); document.querySelector("#ml-saved .ml-unsaved")?.remove(); }
  if (l.isTpl) M.tpls = [l, ...M.tpls.filter((x) => x.id !== l.id)];
  else M.list = [l, ...M.list.filter((x) => x.id !== l.id)];
}
async function remove(l) {
  await db.del("letters", l.id);
  M.list = M.list.filter((x) => x.id !== l.id); M.tpls = M.tpls.filter((x) => x.id !== l.id);
}
function newLetter(o = {}) {
  return { id: uid(), v: 2, title: "", folder: UNCAT, key: "", to: DEF_TO(), greet: GREETS[0], html: "<p><br></p>", close: CLOSES[0], font: DEF_FONT, size: DEF_SIZE, sigTitle: localStorage.getItem("sigTitle") || "", sigName: localStorage.getItem("author") || "", created: Date.now(), updated: Date.now(), src: "new", ...o };
}
const copyOf = (l, o = {}) => newLetter({ title: l.title, folder: l.folder, key: l.key, to: { ...(l.to || DEF_TO()) }, greet: l.greet ?? "", html: l.html, close: l.close ?? "", font: l.font || DEF_FONT, size: l.size || DEF_SIZE, sigTitle: l.sigTitle || "", sigName: l.sigName || "", ...(l.lh ? { lh: l.lh } : {}), ...(l.pg != null ? { pg: l.pg } : {}), ...(l.mr != null ? { mr: l.mr, ml: l.ml } : {}), ...(l.sh != null ? { sh: l.sh } : {}), ...(l.hf ? { hf: l.hf } : {}), ...(l.gPos ? { gPos: l.gPos } : {}), ...(l.gAl != null ? { gAl: l.gAl } : {}), ...(l.annex ? { annex: l.annex } : {}), ...(l.atts?.length ? { atts: l.atts.map((a) => ({ ...a, id: uid() })) } : {}), src: "copy", ...o });

/* ---------------- النماذج الجاهزة ---------------- */
const BUILTIN = [
  { id: "b-viol", name: "إشعار منشأة صحية بمخالفة", title: "إشعار بمخالفة", to: { hon: "المكرم", name: "مدير {اسم المنشأة}", tail: "المحترم" }, greet: GREETS[0], close: CLOSES[0],
    html: `<p style="text-align:justify">إشارة إلى الجولة الرقابية التي نُفّذت على منشأتكم ({اسم المنشأة}) المرخصة برقم ({رقم الترخيص}) بتاريخ {التاريخ الهجري}، فقد رُصدت المخالفة الآتية: {وصف المخالفة}.</p><p style="text-align:justify">وحيث إن ذلك يُعدّ مخالفة لأحكام {النظام أو اللائحة}، فنأمل المبادرة إلى تصحيح الوضع خلال {المدة} من تاريخه، وتزويدنا بما يفيد ذلك.</p>` },
  { id: "b-docs", name: "طلب تزويد بمستندات", title: "طلب تزويد بمستندات", to: { hon: "المكرم", name: "مدير {اسم المنشأة}", tail: "المحترم" }, greet: GREETS[0], close: CLOSES[2],
    html: `<p style="text-align:justify">نأمل تزويدنا بالمستندات الآتية خلال {المدة} من تاريخه، وذلك لاستكمال الإجراءات النظامية:</p><ol><li>{المستند الأول}</li><li>{المستند الثاني}</li></ol>` },
  { id: "b-refer", name: "إحالة محضر مخالفة", title: "إحالة محضر مخالفة", to: { hon: "سعادة", name: "مدير إدارة {اسم الإدارة}", tail: "المحترم" }, greet: GREETS[0], close: CLOSES[1],
    html: `<p style="text-align:justify">نرفق لسعادتكم محضر المخالفة رقم ({رقم المحضر}) وتاريخ {التاريخ الهجري} المحرر على منشأة ({اسم المنشأة}) المرخصة برقم ({رقم الترخيص})، وذلك للاطلاع واتخاذ ما ترونه حياله وفق الأنظمة والتعليمات.</p>` },
];

/* ---------------- الخانات التي تُعبّأ ---------------- */
const TOKEN = /\{([^{}\n]{2,40})\}/g;
const FIELD_PICKS = ["اسم المنشأة", "رقم الترخيص", "نوع المنشأة", "المدينة", "التاريخ الهجري", "التاريخ الميلادي", "اسم الممارس", "رقم المحضر", "وصف المخالفة", "المدة"];
const hijri = () => { try { return new Date().toLocaleDateString("ar-SA-u-ca-islamic-umalqura-nu-latn", { day: "numeric", month: "long", year: "numeric" }).replace(/\s*هـ?$/, "") + "هـ"; } catch { return ""; } };
const greg = () => { try { return new Date().toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", year: "numeric" }) + "م"; } catch { return ""; } };
function autoVal(name) {
  if (/تاريخ.*هجري|^التاريخ$/.test(name)) return hijri();
  if (/تاريخ.*ميلادي/.test(name)) return greg();
  if (/^(?:اسم\s+)?(?:الموقع|الموقّع|المرسل)$/.test(name)) return M.cur?.sigName || "";
  return "";
}
const FAC_MAP = [[/اسم\s+المنشأ/, "name"], [/ترخيص/, "lic"], [/نوع\s+المنشأ|النشاط/, "type"], [/المدينة|المحافظة/, "city"]];
const tokensOf = (l) => [...new Set([l.title, toLine(l.to), l.greet, l.html, l.close, l.sigTitle, l.sigName].join("\n").match(TOKEN) || [])].map((t) => t.slice(1, -1));
function fillTokens(l, vals) {
  const rep = (s, h) => String(s || "").replace(TOKEN, (m, k) => (vals[k] ? (h ? escH(vals[k]) : vals[k]) : m));
  l.title = rep(l.title); l.to = { ...l.to, name: rep(l.to?.name) }; l.greet = rep(l.greet); l.close = rep(l.close); l.html = rep(l.html, true);
  l.sigTitle = rep(l.sigTitle); l.sigName = rep(l.sigName);
}
// نافذة تعبئة الخانات: التاريخ يُعبّأ تلقائياً، وبيانات المنشأة من المنشآت المحفوظة
async function fillForm(l) {
  const ks = tokensOf(l); if (!ks.length) return false;
  const facs = ks.some((k) => FAC_MAP.some(([r]) => r.test(k))) ? ((await db.getMeta("facilities").catch(() => null)) || []) : [];
  return new Promise((res) => {
    const d = document.createElement("dialog"); d.className = "confirm-dialog ml-fill";
    d.innerHTML = `<h3>تعبئة خانات الخطاب</h3>
      ${facs.length ? `<label class="ml-fill-fac">من المنشآت المحفوظة<select><option value="">اختر المنشأة…</option>${facs.map((f, i) => `<option value="${i}">${escH(f.name || "ترخيص " + f.lic)}</option>`).join("")}</select></label>` : ""}
      <div class="ml-fill-l">${ks.map((k) => `<label>${escH(k)}<input type="text" data-k="${escH(k)}" value="${escH(autoVal(k))}" autocomplete="off"></label>`).join("")}</div>
      <p class="hint small">الخانات المتروكة فارغة تبقى في الخطاب بين قوسين {…} لتعبئتها لاحقاً.</p>
      <div class="row"><button class="primary" data-v="1">تعبئة</button><button data-v="0">لاحقاً</button></div>`;
    d.addEventListener("change", (e) => {
      if (!e.target.matches(".ml-fill-fac select") || e.target.value === "") return;
      const f = facs[+e.target.value];
      d.querySelectorAll("[data-k]").forEach((i) => { const m = FAC_MAP.find(([r]) => r.test(i.dataset.k)); if (m && f[m[1]]) i.value = f[m[1]]; });
    });
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button[data-v]"); if (!b) return;
      if (b.dataset.v === "1") { const v = {}; d.querySelectorAll("[data-k]").forEach((i) => { if (i.value.trim()) v[i.dataset.k] = i.value.trim(); }); fillTokens(l, v); }
      d.close(); res(b.dataset.v === "1");
    });
    d.addEventListener("cancel", () => res(false)); d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal(); d.querySelector("[data-k]")?.focus();
  });
}

/* ---------------- نوافذ صغيرة: قائمة خيارات، وإدخال نص ---------------- */
function sheet(title, items) {
  return new Promise((res) => {
    const d = document.createElement("dialog"); d.className = "ml-sheet";
    d.innerHTML = `<h3></h3><div class="ml-sheet-l">${items.map((it, i) => (it.h ? `<div class="ml-sheet-h" data-h="${i}"></div>` : `<button type="button" data-i="${i}" class="${it.danger ? "danger" : ""}${it.on ? " on" : ""}">${it.svg || (it.ic ? C.ico(it.ic) : "")}<span></span></button>`)).join("")}</div><button type="button" class="ml-sheet-x" data-i="-1">إلغاء</button>`;
    d.querySelector("h3").textContent = title;
    d.querySelectorAll(".ml-sheet-l button[data-i]").forEach((b) => { b.querySelector("span").textContent = items[+b.dataset.i].t; });
    d.querySelectorAll(".ml-sheet-h").forEach((h) => { h.textContent = items[+h.dataset.h].h; });
    d.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) { d.close(); res(+b.dataset.i >= 0 ? items[+b.dataset.i].v : null); } else if (e.target === d) { d.close(); res(null); } });
    d.addEventListener("cancel", () => res(null)); d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal();
  });
}
function askText(title, val, ph = "") {
  return new Promise((res) => {
    const d = document.createElement("dialog"); d.className = "confirm-dialog";
    d.innerHTML = `<h3></h3><input type="text" class="ml-ask"><div class="row"><button class="primary" data-v="1">حفظ</button><button data-v="0">إلغاء</button></div>`;
    d.querySelector("h3").textContent = title; const i = d.querySelector("input"); i.value = val || ""; i.placeholder = ph;
    d.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { d.close(); res(b.dataset.v === "1" ? i.value.trim() : null); } });
    i.addEventListener("keydown", (e) => { if (e.key === "Enter") { d.close(); res(i.value.trim()); } });
    d.addEventListener("cancel", () => res(null)); d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal(); i.select();
  });
}

/* ---------------- الواجهة: القائمة ---------------- */
const fmtDate = (t) => { try { return new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", year: "numeric" }); } catch { return new Date(t).toISOString().slice(0, 10); } };
const nW = (n, w) => (n === 1 ? w[0] : n === 2 ? w[1] : n >= 3 && n <= 10 ? `${n} ${w[2]}` : `${n} ${w[3]}`);
const KEBAB = `<svg class="sv" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>`;
function setTop(view) {
  M.view = view; const inner = view !== "list";
  $("#ml-up").hidden = !inner; $("#ml-ttl").hidden = inner;
  const mo = $("#ml-more"); if (mo) mo.hidden = view !== "edit";
  $("#ml .qz-top").classList.toggle("in-ed", inner);
  $("#ml-sub").textContent = inner ? "" : M.list.length ? nW(M.list.length, ["خطاب واحد", "خطابان", "خطابات", "خطاباً"]) : "";
}
function words(q) { return norm(q).split(" ").filter((w) => w.length > 1).map((w) => w.replace(/^(و?ال)(?=.{3})/, "").replace(/(?<=.{3})ه$/, "")); }
function snippet(l, ws) {
  const p = (l.plain || (l.scan ? "خطاب محفوظ بصيغة صورة، ويمكن تفريغه نصاً عند فتحه." : "")).replace(/\n/g, " ");
  if (!ws.length) return escH(p.slice(0, 120));
  const np = norm(p), i = Math.max(0, np.indexOf(ws.find((w) => np.includes(w)) || "") - 40);
  return (i ? "… " : "") + escH(p.slice(i, i + 150));
}
function drawList() {
  M.cur = null; M.review = null; setTop("list");
  const ws = words(M.q), ic = C.ico;
  const cnt = new Map(); M.list.forEach((l) => cnt.set(l.folder || UNCAT, (cnt.get(l.folder || UNCAT) || 0) + 1));
  const fl = [...cnt.keys()].sort((a, b) => (a === UNCAT) - (b === UNCAT) || (b === CIRC) - (a === CIRC) || cnt.get(b) - cnt.get(a) || a.localeCompare(b, "ar"));
  if (M.folder && M.folder !== ALL && !cnt.has(M.folder)) M.folder = "";
  const one = M.folder && M.folder !== ALL, shown = !!M.folder || ws.length > 0;
  const hits = M.list.filter((l) => (!one || (l.folder || UNCAT) === M.folder) && (!ws.length || ws.every((w) => norm(`${l.title} ${l.folder} ${l.plain}`).includes(w))));
  const nT = BUILTIN.length + M.tpls.length;
  $("#ml-body").innerHTML = `
    <div class="ml-new">
      <button type="button" class="ml-act" id="ml-blank"><span class="ml-act-ic">${ic("pen")}</span><b>خطاب جديد</b><small>بالجهة والتحية والختام جاهزة</small></button>
      <button type="button" class="ml-act" id="ml-tpl"><span class="ml-act-ic">${ic("doc")}</span><b>من نموذج</b><small>${nW(nT, ["نموذج واحد", "نموذجان", "نماذج", "نموذجاً"])} بخانات تُعبّأ</small></button>
      <button type="button" class="ml-act" id="ml-head"><span class="ml-act-ic">${ic("image")}</span><b>نموذج الجهة</b><small>${M.head?.src ? "مُفعّل: خلفية كل خطاباتك" : "صورة ورقة الجهة خلفيةً لخطاباتك"}</small></button>
      <label class="ml-act"><input type="file" id="ml-cam" accept="image/*" capture="environment" hidden><span class="ml-act-ic">${ic("camera")}</span><b>تصوير خطاب</b><small>قراءة النص وتجهيزه للتعديل</small></label>
      <label class="ml-act ml-act-wide"><input type="file" id="ml-file" accept=".pdf,.docx,.txt,image/*,application/pdf" multiple hidden><span class="ml-act-ic">${ic("upload")}</span><b>رفع ملفات</b><small>PDF أو Word أو صور، ملف أو أكثر</small></label>
    </div>
    <div id="ml-prog" class="ml-prog" hidden></div>
    ${M.list.length ? `<input type="search" id="ml-q" class="chk-q ml-q" placeholder="البحث في الخطابات بالعنوان أو بأي كلمة…" value="${escH(M.q)}" autocomplete="off">
    <button type="button" class="ml-fdrop" id="ml-fdrop" aria-haspopup="listbox">${ic(one ? (M.folder === CIRC ? "megaphone" : "folder") : M.folder ? "mail" : "folder")}<b>${escH(one ? M.folder : M.folder ? "كل الخطابات" : "اختر مجلداً لعرض خطاباته")}</b><small>${one ? cnt.get(M.folder) : M.list.length}</small><i>▾</i></button>
    ${one && M.folder !== UNCAT ? `<div class="ml-fbar"><span></span><button type="button" id="ml-ren" class="link-btn">تغيير اسم المجلد</button></div>` : ""}
    ${shown ? `<div class="ml-list">${hits.map((l) => `<div class="ml-card" data-id="${l.id}"><button type="button" class="ml-card-main"><span class="ml-card-ic">${ic("mail")}</span><span class="ml-card-t"><b>${escH(l.title || "خطاب دون عنوان")}</b><small>${ic("folder")}<span>${escH(l.folder || UNCAT)}</span><span class="ml-dot">·</span><span>${fmtDate(l.updated)}</span></small><span class="ml-snip">${snippet(l, ws)}</span></span></button><button type="button" class="ml-kebab" data-more="${l.id}" aria-label="خيارات الخطاب">${KEBAB}</button></div>`).join("") || `<p class="hint">لا توجد خطابات تطابق هذه الكلمات${one ? " في هذا المجلد" : ""}.</p>`}</div>` : `<p class="hint small ml-pick">الخطابات مخفية؛ اختر مجلداً من القائمة أعلاه لعرض خطاباته، أو ابحث بكلمة.</p>`}
    <p class="hint small ml-note">${ic("lock")} الخطابات محفوظة في هذا الجهاز فقط، وتُضمَّن في <button type="button" class="link-btn" id="ml-bk">النسخة الاحتياطية</button> للتطبيق. ولحذف خطاب أو إنشاء مسودة منه أو حفظه كنموذج اضغط زر الخيارات ⋮ بجانبه.</p>`
    : `<div class="ml-empty">${ic("mail")}<b>لا توجد خطابات محفوظة بعد</b><p>ابدأ خطاباً جديداً أو من نموذج جاهز، أو صوّر خطاباً ورقياً، أو ارفع ملف PDF أو Word ليصبح قابلاً للتعديل. ويُحفظ كل خطاب في مجلد الجهة المرسل إليها.</p></div>`}`;
  if (M.q) { const q = $("#ml-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}
// اختيار مجلد الخطاب من قائمة المجلدات، أو إنشاء مجلد جديد باسم
const showTitle = () => localStorage.getItem("sanad-ltr-title") === "1";
// الحفظ التلقائي اختياري (مفتاح في الإعدادات)؛ إن كان متوقفاً يُسأل المستخدم عند الخروج: هل تود حفظ المسودة؟
const autoSave = () => localStorage.getItem("sanad-ltr-auto") === "1";
const snapOf = (l) => { const { updated, plain, ...r } = l; return JSON.stringify(r); };
function isDirty() { const l = M.cur; if (!l || M.view !== "edit") return false; const d = $("#ml-doc"); if (d) l.html = d.innerHTML; return snapOf(l) !== M.snap || !M.list.includes(l); }
function revertCur() { const l = M.cur; if (!l || !M.snapObj) return; for (const k of Object.keys(l)) delete l[k]; Object.assign(l, JSON.parse(JSON.stringify(M.snapObj))); }
// يعيد true إن جاز الخروج (حُفظ أو تُرك)، وfalse للبقاء في المحرر
async function askLeave() {
  if (autoSave() || !isDirty()) return true;
  const v = await sheet("هل تود حفظ مسودة الخطاب؟", [{ v: "save", t: "حفظ المسودة", ic: "save" }, { v: "drop", t: "الخروج دون حفظ", ic: "x", danger: true }]);
  if (v === "save") { await save(M.cur); C.toast("حُفظت مسودة الخطاب."); return true; }
  if (v === "drop") { if (M.list.includes(M.cur)) revertCur(); M.cur = null; return true; }
  return false;
}
function syncFolderUI() {
  const l = M.cur, f = $("#ml-folder"), b = $("#ml-fpick b"); if (!l || !f) return;
  f.value = l.folder === UNCAT ? "" : (l.folder || ""); if (b) b.textContent = l.folder && l.folder !== UNCAT ? l.folder : UNCAT;
}
async function pickFolder(l) {
  const names = [...new Set([CIRC, ...M.list.map((x) => x.folder).filter((f) => f && f !== UNCAT && f !== OLD_UNCAT)])];
  const v = await sheet("اختر مجلد الخطاب", [
    ...names.map((f) => ({ v: f, t: f + (f === (l.folder || UNCAT) ? "  ✓" : ""), ic: f === CIRC ? "megaphone" : "folder" })),
    { v: UNCAT, t: "بدون تصنيف", ic: "folder" },
    { v: "+", t: "مجلد جديد…", ic: "pen" }]);
  if (!v) return;
  let nv = v;
  if (v === "+") { nv = (await askText("اسم المجلد الجديد", ""))?.trim(); if (!nv) return; }
  l.folder = nv; l.auto = ""; if (l.key) { M.learn[l.key] = nv; db.setMeta("ltrLearn", M.learn); }
  syncFolderUI(); queueSave("نُقل الخطاب إلى «" + nv + "»");
}
// قائمة النماذج
function drawTemplates() {
  M.cur = null; setTop("tpl"); const ic = C.ico;
  const card = (t, own) => `<div class="ml-card" data-tpl="${t.id}"><button type="button" class="ml-card-main"><span class="ml-card-ic ml-tpl-ic">${ic("doc")}</span><span class="ml-card-t"><b>${escH(t.name || t.title)}</b><small>${own ? `${ic("user")}<span>نموذج خاص</span>` : `${ic("star")}<span>نموذج جاهز</span>`}${tokensOf(t).length ? `<span class="ml-dot">·</span><span>${nW(tokensOf(t).length, ["خانة واحدة", "خانتان", "خانات", "خانة"])} للتعبئة</span>` : ""}</small><span class="ml-snip">${escH(plainOf(t.html).replace(/\n/g, " ").slice(0, 110))}</span></span></button>${own ? `<button type="button" class="ml-kebab" data-tmore="${t.id}" aria-label="خيارات النموذج">${KEBAB}</button>` : ""}</div>`;
  $("#ml-body").innerHTML = `<p class="qz-lead ml-lead">اختر نموذجاً لإنشاء خطاب جديد منه. ولحفظ أي خطاب كنموذج: افتحه ثم اضغط زر الخيارات ⋮ واختر «حفظ كنموذج».</p>
    ${M.tpls.length ? `<h4 class="ml-h">نماذجي</h4><div class="ml-list">${M.tpls.map((t) => card(t, true)).join("")}</div>` : ""}
    <h4 class="ml-h">نماذج جاهزة</h4><div class="ml-list">${BUILTIN.map((t) => card(t, false)).join("")}</div>
    <p class="hint small ml-note">الكلمات بين قوسين مثل {اسم المنشأة} خانات تُعبّأ عند إنشاء الخطاب، ويمكن إضافتها من زر «خانة» في أدوات التنسيق.</p>`;
  $("#ml-body").scrollTop = 0;
}
async function fromTemplate(t) {
  const l = copyOf(t, { title: t.title || t.name, src: "tpl" });
  if (!t.isTpl) { l.sigTitle = localStorage.getItem("sigTitle") || ""; l.sigName = localStorage.getItem("author") || ""; l.folder = UNCAT; }
  M.cur = l; await fillForm(l);
  const d = detectFolder(l); if (l.folder === UNCAT) { l.folder = d.folder; l.key = d.key; l.auto = d.folder; }
  if (autoSave()) await save(l); openEditor(l);
}

/* ---------------- الاستيراد ---------------- */
function prog(msg) { const p = $("#ml-prog"); if (!p) return; p.hidden = !msg; p.innerHTML = msg ? `<span class="ml-spin"></span><span>${escH(msg)}</span>` : ""; }
// ملف PDF نصي: الأسطر بترتيبها من اليمين، والفقرات من المسافات بين الأسطر وقِصَر السطر الأخير
async function pdfLines(f, onP) {
  const lib = await import("../vendor/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
  const pdf = await lib.getDocument({ data: await f.arrayBuffer() }).promise;
  const out = [];
  for (let p = 1; p <= Math.min(pdf.numPages, 12); p++) {
    onP?.(`قراءة الصفحة ${p} من ${pdf.numPages}`);
    const page = await pdf.getPage(p), tc = await page.getTextContent();
    const rows = [];
    for (const it of tc.items) {
      const s = (it.str || "").normalize("NFKC").replace(/[‎‏‪-‮⁦-⁩]/g, ""); if (!s.trim()) continue;
      const h = Math.abs(it.transform[3]) || it.height || 10, y = it.transform[5], x = it.transform[4], w = it.width || 0;
      let r = rows.find((q) => Math.abs(q.y - y) < Math.max(2, h * 0.45));
      if (!r) rows.push((r = { y, h, it: [] }));
      r.it.push({ x, w, s }); r.h = Math.max(r.h, h);
    }
    rows.sort((a, b) => b.y - a.y);
    if (!rows.length) continue;
    for (const r of rows) { r.it.sort((a, b) => b.x - a.x); r.l = Math.min(...r.it.map((i) => i.x)); r.r = Math.max(...r.it.map((i) => i.x + i.w)); r.t = r.it.reduce((t, i, k) => { if (!k) return i.s; const pv = r.it[k - 1], gap = pv.x - (i.x + i.w); return t + (gap > r.h * 0.12 && !/\s$/.test(t) && !/^\s/.test(i.s) ? " " : "") + i.s; }, "").replace(/\s+/g, " ").trim(); }
    const L = Math.min(...rows.map((r) => r.l)), R = Math.max(...rows.map((r) => r.r)), W = R - L || 1;
    const gaps = rows.slice(1).map((r, i) => rows[i].y - r.y).filter((g) => g > 0).sort((a, b) => a - b);
    const hs = rows.map((r) => r.h).sort((a, b) => a - b), hm = hs[hs.length >> 1] || 10;
    const gap = gaps.find((g) => g >= hm * 0.9) || 14; // تباعد الأسطر داخل الفقرة: أصغر فاصل معقول
    rows.forEach((r, i) => {
      const ws = r.t.split(" ").map((t) => ({ t, low: false }));
      const centered = r.l - L > W * 0.18 && R - r.r > W * 0.18;
      ws.br = centered; ws.end = r.l - L > W * 0.25; // سطر قصير ينتهي قبل الحافة اليسرى = آخر الفقرة
      if (i && rows[i - 1].y - r.y > gap * 1.35) out.push([]);
      out.push(ws);
    });
    out.push([]);
  }
  return out;
}
// تكبير الصور الصغيرة يحسّن القراءة الضوئية
async function upscale(src) {
  const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
  if (bmp.width >= 1000) return bmp instanceof HTMLCanvasElement ? bmp : (() => { const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height; c.getContext("2d").drawImage(bmp, 0, 0); return c; })();
  const k = Math.min(1.6, 1400 / bmp.width), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
async function ocrLines(src, onP) { const ocr = await import("./ocr.js"); return ocr.ocrCanvasLines(await ocr.prepareImage(await upscale(src), 2600), onP); }
async function readFile(f, onP) {
  const n = f.name.toLowerCase();
  if (f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/.test(n)) return { lines: await ocrLines(f, onP), src: "ocr" };
  if (n.endsWith(".docx")) {
    if (!window.mammoth) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = new URL("../vendor/mammoth.browser.min.js", import.meta.url).href; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const r = await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() }, { ignoreEmptyParagraphs: false });
    return { html: clean(r.value), src: "docx" };
  }
  if (n.endsWith(".pdf")) {
    let lines = []; try { lines = await pdfLines(f, onP); } catch {}
    const text = lines.map((l) => l.map((w) => w.t).join(" ")).join("\n");
    if (text.replace(/\s/g, "").length > 60 && arabicRatio(text) > 0.3 && !looksGarbled(text)) return { lines, src: "pdf" };
    // ملف مصوّر: قراءة ضوئية صفحة صفحة
    const ocr = await import("./ocr.js");
    const { canvases } = await ocr.pdfPagesToCanvases(f, { maxPages: 6, scale: 2.6, onProgress: onP });
    const out = [];
    for (let i = 0; i < canvases.length; i++) out.push(...(await ocrLines(canvases[i], (m) => onP(`الصفحة ${i + 1} من ${canvases.length}: ${m}`))), []);
    return { lines: out, src: "ocr" };
  }
  if (n.endsWith(".doc")) throw new Error("صيغة .doc القديمة غير مدعومة، يُرجى حفظ الملف بصيغة .docx");
  return { lines: textLines(await f.text()), src: "txt" };
}
// تحديد جزء من الصورة قبل التفريغ: مربع بزوايا تُسحب، ويُقرأ ما بداخله فقط
async function cropBox(src, label = "") {
  const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
  const W = bmp.width, H = bmp.height, k = Math.min(1, 1200 / Math.max(W, H));
  const pv = document.createElement("canvas"); pv.width = Math.round(W * k); pv.height = Math.round(H * k);
  pv.getContext("2d").drawImage(bmp, 0, 0, pv.width, pv.height);
  const r = { x: 0.03, y: 0.03, w: 0.94, h: 0.94 }, MIN = 0.06;
  const d = document.createElement("dialog"); d.className = "confirm-dialog ml-crop";
  d.innerHTML = `<h3>تحديد منطقة التفريغ${escH(label)}</h3>
    <p class="hint small">اسحب زوايا المربع لتحديد الجزء المطلوب، أو حرّك المربع كاملاً. يُفرَّغ ما بداخله فقط.</p>
    <div class="crop-stage"><div class="crop-box"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div>
    <div class="row"><button class="primary" data-v="1">تفريغ المحدد</button><button type="button" data-v="all">الصورة كاملة</button><button type="button" data-v="share">مشاركة المحدد</button><button type="button" data-v="0">إلغاء</button></div>`;
  const stage = d.querySelector(".crop-stage"), box = d.querySelector(".crop-box"); stage.prepend(pv);
  const lay = () => { box.style.left = r.x * 100 + "%"; box.style.top = r.y * 100 + "%"; box.style.width = r.w * 100 + "%"; box.style.height = r.h * 100 + "%"; };
  const cl = (v, a, z) => Math.min(z, Math.max(a, v));
  let drag = null;
  stage.addEventListener("pointerdown", (e) => {
    const h = e.target.closest("[data-h]")?.dataset.h || (e.target.closest(".crop-box") ? "move" : ""); if (!h) return;
    e.preventDefault(); stage.setPointerCapture(e.pointerId); drag = { h, x: e.clientX, y: e.clientY, o: { ...r } };
  });
  stage.addEventListener("pointermove", (e) => {
    if (!drag) return; const b = stage.getBoundingClientRect(), o = drag.o;
    const dx = (e.clientX - drag.x) / b.width, dy = (e.clientY - drag.y) / b.height;
    if (drag.h === "move") { r.x = cl(o.x + dx, 0, 1 - o.w); r.y = cl(o.y + dy, 0, 1 - o.h); }
    else {
      let L = o.x, T = o.y, R = o.x + o.w, B = o.y + o.h;
      if (drag.h.includes("w")) L = cl(L + dx, 0, R - MIN); else R = cl(R + dx, L + MIN, 1);
      if (drag.h.includes("n")) T = cl(T + dy, 0, B - MIN); else B = cl(B + dy, T + MIN, 1);
      r.x = L; r.y = T; r.w = R - L; r.h = B - T;
    }
    lay();
  });
  const end = () => { drag = null; }; stage.addEventListener("pointerup", end); stage.addEventListener("pointercancel", end);
  return new Promise((res) => {
    let out = null;
    const cut = (q) => {
      const sx = Math.round(q.x * W), sy = Math.round(q.y * H), sw = Math.max(1, Math.round(q.w * W)), sh = Math.max(1, Math.round(q.h * H));
      const c = document.createElement("canvas"); c.width = sw; c.height = sh;
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, sw, sh); g.drawImage(bmp, sx, sy, sw, sh, 0, 0, sw, sh);
      return c;
    };
    d.addEventListener("click", async (e) => {
      const b = e.target.closest("button[data-v]"); if (!b) return;
      // مشاركة المحدد: ترسل الصورة مباشرة ولا تغلق النافذة (يبقى التفريغ متاحاً)
      if (b.dataset.v === "share") return shareImage(cut(r));
      if (b.dataset.v !== "0") out = cut(b.dataset.v === "all" ? { x: 0, y: 0, w: 1, h: 1 } : r);
      d.close();
    });
    d.addEventListener("cancel", () => d.close());
    d.addEventListener("close", () => { d.remove(); res(out); });
    document.body.appendChild(d); lay(); d.showModal();
  });
}
// مشاركة صورة الخطاب المحددة مباشرة (كما في shareLetter: مشاركة الجهاز، وإن لم تتوفر يُحفظ الملف)
async function shareImage(canvas) {
  const blob = await new Promise((ok) => canvas.toBlob(ok, "image/jpeg", 0.92));
  if (!blob) return C.toast("تعذّر تجهيز الصورة للمشاركة", 4000);
  const file = new File([blob], "letter-" + Date.now() + ".jpg", { type: "image/jpeg" });
  if (!C.IN_CLAUDE && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "صورة خطاب" }); return; }
    catch (e) { if (e?.name === "AbortError") return; }
  }
  if (await C.download(file.name, blob)) C.toast("المشاركة غير مدعومة هنا، وحُفظت الصورة لإرسالها.", 4500);
}
const isPic = (f) => f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/.test(f.name.toLowerCase());
async function importFiles(files) {
  files = [...files]; if (!files.length) return;
  const imgs = files.filter((f) => f.type.startsWith("image/"));
  let groups = files.map((f) => [f]), asImage = false;
  if (imgs.length === files.length) {
    const tr = await C.askConfirm("هل تريد تفريغ نص الخطاب كتابةً في القالب ليصبح قابلاً للتعديل؟", { title: "تفريغ الخطاب", ok: "نعم، تفريغه نصاً", no: "حفظه صورة" });
    if (tr === null) return;
    asImage = !tr;
  }
  if (imgs.length > 1 && imgs.length === files.length) {
    const one = await C.askConfirm(`اخترت ${imgs.length} صور. هل هي صفحات خطاب واحد؟`, { ok: "خطاب واحد", no: "كل صورة خطاب مستقل" });
    if (one === null) return;
    if (one) groups = [imgs];
  }
  if (asImage) {
    const made = [];
    for (const g of groups) {
      prog("جارٍ تجهيز الصورة…");
      const pics = []; for (const f of g) { try { pics.push(await toJpeg(f)); } catch {} }
      if (!pics.length) continue;
      const l = newLetter({ title: "خطاب مصوّر " + fmtDate(Date.now()), html: "", scan: pics, src: "scan", to: { hon: "", name: "", tail: "" }, greet: "", close: "" });
      await save(l); made.push(l);
    }
    prog("");
    if (made.length === 1) return openEditor(made[0]);
    M.folder = ALL; M.q = ""; drawList(); if (made.length) C.toast(`حُفظت ${made.length} خطابات مصوّرة.`); return;
  }
  const made = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi], tag = groups.length > 1 ? `الخطاب ${gi + 1} من ${groups.length}: ` : "";
    try {
      let lines = [], html = "", src = "", skip = false;
      for (let pi = 0; pi < g.length; pi++) {
        const onP = (m) => prog(tag + (g.length > 1 ? `الصفحة ${pi + 1}: ` : "") + m);
        let r;
        if (isPic(g[pi])) {
          const c = await cropBox(g[pi], g.length > 1 ? ` (الصفحة ${pi + 1})` : groups.length > 1 ? ` (الخطاب ${gi + 1})` : "");
          if (!c) { skip = true; break; }
          r = { lines: await ocrLines(c, onP), src: "ocr" };
        } else r = await readFile(g[pi], onP);
        src = r.src; if (r.html) html += r.html; else lines.push(...r.lines, []);
      }
      if (skip) continue;
      if (lines.length) html += linesHtml(lines);
      if (!plainOf(html).trim()) { C.toast(`تعذّرت قراءة نص من «${g[0].name}»، يُرجى استخدام صورة أوضح.`, 4000); continue; }
      const l = applyParts(newLetter({ html, src, file: g.map((f) => f.name).join("، ") }), true);
      l.sigTitle = l.sigTitle || ""; l.title = guessTitle(l);
      const d = detectFolder(l); l.folder = d.folder; l.key = d.key; l.auto = d.folder;
      made.push(l);
    } catch (e) { C.toast(`تعذّر فتح «${g[0].name}»: ${e.message}`, 4500); }
  }
  prog("");
  if (!made.length) return;
  if (made.length === 1) { await save(made[0]); return openEditor(made[0]); }
  drawReview(made);
}
// شاشة مراجعة الرفع الجماعي: العنوان والمجلد لكل خطاب قبل الحفظ
function drawReview(list) {
  M.review = list; M.cur = null; setTop("review"); const ic = C.ico;
  const fs = [...new Set([CIRC, ...folders(), ...list.map((l) => l.folder)])].filter((f) => f && f !== UNCAT);
  $("#ml-body").innerHTML = `<p class="qz-lead ml-lead">قُرئ ${nW(list.length, ["خطاب واحد", "خطابان", "خطابات", "خطاباً"])}. راجع العنوان والمجلد لكل خطاب، ثم اضغط «حفظ».</p>
    <datalist id="ml-rfl">${fs.map((f) => `<option value="${escH(f)}">`).join("")}</datalist>
    <div class="ml-rev">${list.map((l, i) => `<div class="ml-rv" data-i="${i}">
      <label class="ml-rv-ck"><input type="checkbox" checked data-r="on"><span>${ic("mail")} ${escH(l.file || "")}</span></label>
      <label>العنوان<input type="text" data-r="title" value="${escH(l.title)}" autocomplete="off"></label>
      <label>المجلد<input type="text" data-r="folder" list="ml-rfl" value="${escH(l.folder === UNCAT ? "" : l.folder)}" placeholder="${UNCAT}" autocomplete="off"></label>
      ${l.to?.name ? `<p class="ml-rv-to"><b>المرسل إليه:</b> ${escH(toLine(l.to))}</p>` : `<p class="ml-rv-to muted">لم يُعثر على سطر المخاطَب.</p>`}
      <p class="ml-snip">${escH(plainOf(l.html).replace(/\n/g, " ").slice(0, 160))}</p>
      ${l.html.includes("ml-un") ? `<p class="ml-rv-warn">${ic("alert")} قراءة ضوئية: توجد كلمات مظللة تحتاج إلى مراجعة بعد الحفظ.</p>` : ""}
    </div>`).join("")}</div>
    <div class="ml-rev-acts"><button type="button" id="ml-rsave" class="primary">حفظ الخطابات المحددة (${list.length})</button><button type="button" id="ml-rcancel">إلغاء</button></div>`;
  $("#ml-body").scrollTop = 0;
}
async function saveReview() {
  const box = $("#ml-body"), list = M.review || []; let n = 0;
  for (const el of box.querySelectorAll(".ml-rv")) {
    const l = list[+el.dataset.i]; if (!el.querySelector('[data-r="on"]').checked) continue;
    l.title = el.querySelector('[data-r="title"]').value.trim() || l.title;
    const f = el.querySelector('[data-r="folder"]').value.trim() || UNCAT;
    if (f !== l.folder && l.key) M.learn[l.key] = f;
    l.folder = f; await save(l); n++;
  }
  await db.setMeta("ltrLearn", M.learn);
  M.folder = ALL; M.q = ""; drawList();
  C.toast(n ? `حُفظ ${nW(n, ["خطاب واحد", "خطابان", "خطابات", "خطاباً"])}.` : "لم يُحفظ أي خطاب.", 3500);
}

// صورة الخطاب محفوظة بحجم معقول (JPEG)
async function toJpeg(src) {
  const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
  const k = Math.min(1, 1600 / bmp.width), c = document.createElement("canvas");
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.85);
}
const safePic = (u) => (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(String(u || "")) ? u : "");
// تفريغ خطاب محفوظ صورة إلى نص قابل للتعديل على القالب
async function transcribe(l) {
  const lines = [];
  for (let i = 0; i < l.scan.length; i++) {
    const img = new Image(); img.src = l.scan[i]; await img.decode();
    const c0 = document.createElement("canvas"); c0.width = img.naturalWidth; c0.height = img.naturalHeight; c0.getContext("2d").drawImage(img, 0, 0);
    const c = await cropBox(c0, l.scan.length > 1 ? ` (الصفحة ${i + 1})` : ""); if (!c) return openEditor(l);
    lines.push(...(await ocrLines(c, (m) => { const b = $("#ml-tr"); if (b) b.textContent = (l.scan.length > 1 ? `الصفحة ${i + 1}: ` : "") + m; })), []);
  }
  const html = linesHtml(lines); if (!plainOf(html).trim()) { C.toast("تعذّرت قراءة نص واضح من الصورة.", 4000); return openEditor(l); }
  l.html = html; l.photo = l.scan; delete l.scan; l.src = "ocr";
  applyParts(l, true);
  if (/^خطاب مصوّر/.test(l.title)) l.title = guessTitle(l);
  if (l.folder === UNCAT) { const d = detectFolder(l); l.folder = d.folder; l.key = d.key; }
  await save(l); openEditor(l); C.toast("اكتمل التفريغ، يُرجى مراجعة الكلمات المظللة.");
}

/* ---------------- المحرر ---------------- */
const SVG = (d) => `<svg class="sv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TB = [
  ["bold", '<b class="ml-g ml-lat">B</b>', "عريض"], ["italic", '<i class="ml-g ml-lat">I</i>', "مائل"], ["underline", '<u class="ml-g ml-lat">U</u>', "تسطير"],
  ["|"],
  ["align", SVG('<path d="M4 6h16M4 10h16M4 14h16M9 18h11"/>'), "المحاذاة والضبط"],
  ["lh", SVG('<path d="M11 6h10M11 12h10M11 18h10"/><path d="m3 8 3-3 3 3M3 16l3 3 3-3M6 5v14"/>'), "تباعد الأسطر"],
  ["pg", SVG('<path d="M10 4h11M10 8h11M10 16h11M10 20h11"/><path d="M3 10.5 5.5 12 3 13.5"/><path d="M8 12H3"/>'), "التباعد بين الفقرات"],
  ["mgn", SVG('<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7.5 3v18M16.5 3v18"/><path d="M10.5 9h3M10.5 12h3M10.5 15h3"/>'), "هوامش الصفحة وموضع بداية الخطاب"],
  ["|"],
  ["insertOrderedList", SVG('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5h1.5v4M4 9h3M4 15.5c0-.8.7-1.5 1.5-1.5S7 14.7 7 15.5c0 1-3 1.5-3 3.5h3"/>'), "قائمة مرقمة"],
  ["insertUnorderedList", SVG('<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1.3"/><circle cx="5" cy="12" r="1.3"/><circle cx="5" cy="18" r="1.3"/>'), "قائمة نقطية"],
  ["table", SVG('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>'), "الجدول: إدراج وتعديل"],
  ["|"],
  ["undo", SVG('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), "تراجع"], ["redo", SVG('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'), "إعادة"],
  ["|"],
  // زر «خانة» مخفي مؤقتاً بطلب المستخدم (1.9.97)، والدالة insertField باقية
  // ["field", `<span class="ml-tbt">${SVG('<path d="M8 4c-2 0-2 2-2 4s-2 4-2 4 2 0 2 4 0 4 2 4M16 4c2 0 2 2 2 4s2 4 2 4-2 0-2 4 0 4-2 4"/>')}خانة</span>`, "إدراج خانة تُعبّأ"],
  ["spell", `<span class="ml-tbt">${SVG('<path d="m4 15 4-10 4 10M5.5 11.5h5"/><path d="m13 17 3 3 5-6"/>')}تدقيق</span>`, "تدقيق إملائي"],
  ["article", `<span class="ml-tbt">${SVG('<path d="M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z"/><path d="M8 7h6M8 11h6"/>')}مادة نظامية</span>`, "إدراج مادة نظامية"],
];
/* ---------------- التعميم الجماعي: ورقة واحدة فيها جدول المرسل إليهم بعد التوقيع ---------------- */
const groupsList = async () => (await db.getMeta("recipGroups", []).catch(() => [])) || [];
const groupsSave = (g) => db.setMeta("recipGroups", g);
// نافذة مجموعة: الاسم، وقائمة الجهات كل جهة في سطر (الترتيب حسب السطور)
function groupDialog(g) {
  return new Promise((res) => {
    const d = document.createElement("dialog"); d.className = "confirm-dialog ml-grp";
    d.innerHTML = `<h3>${g ? "تعديل المجموعة" : "مجموعة جديدة"}</h3>
      <label class="ml-grp-l"><span>اسم المجموعة</span><input type="text" class="ml-ask" id="grp-n" placeholder="مثال: مديرات المستشفيات" autocomplete="off"></label>
      <label class="ml-grp-l"><span>الجهات، كل جهة في سطر، والترتيب حسب السطور</span><textarea id="grp-i" rows="9" class="ml-ask" placeholder="مدير مستشفى الملك خالد"></textarea></label>
      <div class="row"><button class="primary" data-v="1">حفظ</button>${g ? '<button data-v="del" class="danger">حذف</button>' : ""}<button data-v="0">إلغاء</button></div>`;
    const n = d.querySelector("#grp-n"), it = d.querySelector("#grp-i");
    n.value = g?.name || ""; it.value = g ? g.items.join("\n") : "";
    let done = false;
    const finish = (v) => {
      if (done) return;
      if (v === "1") {
        const name = n.value.trim(), items = it.value.split("\n").map((x) => x.trim()).filter(Boolean);
        if (!name || !items.length) return C.toast("اكتب اسم المجموعة وجهة واحدة على الأقل.");
        done = true; d.close(); return res({ id: g?.id || uid(), name, items });
      }
      if (v === "del") { done = true; d.close(); return res({ id: g.id, delete: true }); }
      done = true; d.close(); res(null);
    };
    d.addEventListener("click", (e) => { const b = e.target.closest("button[data-v]"); if (b) finish(b.dataset.v); });
    d.addEventListener("cancel", () => finish("0")); d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal(); n.focus();
  });
}
// زر «تعميم جماعي»: اختيار مجموعة تُضاف جدولاً في آخر الورقة، أو إنشاء مجموعة، أو تعديلها
async function circularMenu(l) {
  syncDoc();
  const gs = await groupsList();
  const v = await sheet("التعميم الجماعي: أسماء الجهات في أعلى الورقة", [
    ...gs.map((g) => ({ v: "g:" + g.id, t: `${g.name} (${g.items.length})`, on: l.annex?.gid === g.id })),
    { v: "new", t: "مجموعة جديدة…", ic: "pen" },
    ...(gs.length ? [{ v: "edit", t: "تعديل مجموعة…", ic: "pen" }] : []),
    ...(l.annex ? [{ v: "off", t: "إلغاء ربط المجموعة (يبقى النص كما هو)", ic: "trash", danger: true }] : []),
  ]);
  if (!v) return;
  if (v === "off") return circularOff(l);
  if (v === "new") { const g = await groupDialog(null); if (!g) return; await groupsSave([...gs, g]); return circularMenu(l); }
  if (v === "edit") {
    const pick = await sheet("أي مجموعة تعدّلها؟", gs.map((g) => ({ v: g.id, t: `${g.name} (${g.items.length})` })));
    if (!pick) return;
    const g = gs.find((x) => x.id === pick), r = await groupDialog(g); if (!r) return;
    await groupsSave(r.delete ? gs.filter((x) => x.id !== r.id) : gs.map((x) => (x.id === r.id ? r : x)));
    C.toast(r.delete ? "حُذفت المجموعة." : "حُفظت المجموعة."); return;
  }
  const g = gs.find((x) => "g:" + x.id === v); if (!g) return;
  // نسخة من الجهات وقت الإضافة: تعديل المجموعة لاحقاً لا يغيّر الخطابات المحفوظة
  l.annex = { gid: g.id, name: g.name };
  l.to = { hon: "", name: g.items.join("\n"), tail: "" };
  queueSave(); openEditorKeep(l, true); C.toast(`كُتبت جهات «${g.name}» (${g.items.length}) في أعلى الخطاب.`);
}
function circularOff(l) {
  syncDoc(); delete l.annex;
  queueSave(); openEditorKeep(l, true); C.toast("أُلغي ربط المجموعة، ويبقى نص المرسل إليه كما هو.");
}
// ترتيب أجزاء الخطاب في المحرر مثل ما سيُطبع (التحية والختام قابلان للنقل)
const edOrder = (l, p) => { const g = l.gPos || "mid";
  return { before: (g === "top" ? p.greet : "") + p.to + (g === "mid" ? p.greet : "") + p.doc + (g === "end" ? p.greet : "") + p.close, after: "" }; };
const optsHtml = (arr, v, none, other) => `${none ? `<option value=""${!v ? " selected" : ""}>${none}</option>` : ""}${[...new Set([...(v ? [v] : []), ...arr])].map((x) => `<option${x === v ? " selected" : ""}>${escH(x)}</option>`).join("")}${other ? `<option value="${OTHER}">أخرى…</option>` : ""}`;
function edHtml(l) {
  const fo = allFonts(), fs = folders().filter((f) => f !== UNCAT), to = l.to || DEF_TO(), ic = C.ico;
  const rs = recipients(l.id); M.recips = rs;
  const nTok = tokensOf(l).length;
  const eds = {
    to: `      <div class="ml-to ml-fix">
        <select id="ml-hon" aria-label="لقب المخاطَب">${optsHtml(HONS, to.hon, "دون لقب", 1)}</select>
        <textarea id="ml-toname" rows="1" placeholder="المرسل إليه: الجهة أو المنصب" aria-label="المرسل إليه">${escH(to.name)}</textarea>
        ${rs.length ? `<div class="ml-sugg" id="ml-sugg" role="listbox" aria-label="الجهات السابقة" hidden></div>` : ""}
        <select id="ml-tail" aria-label="ما بعد اسم المخاطَب">${optsHtml(TAILS, to.tail, "دون", 1)}</select>
      </div>
`,
    greet: `      <div class="ml-line ml-fix"><input id="ml-greet" type="text" value="${escH(l.greet)}" placeholder="التحية (اختيارية)" aria-label="التحية" style="${gInStyle(l)}"><button type="button" class="ml-lopt" data-opt="greet" aria-label="خيارات التحية">${SVG('<path d="m6 9 6 6 6-6"/>')}</button></div>
`,
    doc: `      <div id="ml-doc" class="ml-doc" contenteditable="true" dir="rtl" spellcheck="true" data-ph="نص الخطاب…" style="font-size:${l.size}pt${docSty(l)}">${l.html}</div>
`,
    close: `      <div class="ml-line ml-fix"><input id="ml-closing" type="text" value="${escH(l.close)}" placeholder="الختام (اختياري)" aria-label="الختام"><button type="button" class="ml-lopt" data-opt="close" aria-label="خيارات الختام">${SVG('<path d="m6 9 6 6 6-6"/>')}</button></div>`,
  };
  return `<div class="ml-ed">
    <div class="ml-meta">
      <label title="للحفظ والبحث في «خطاباتي»، ولا يظهر في الخطاب"${showTitle() ? "" : " hidden"}><span>عنوان الخطاب</span><input id="ml-title" type="text" value="${escH(l.title)}" placeholder="للحفظ فقط، لا يظهر في الخطاب" autocomplete="off"></label>
      <div class="ml-fold" title="لتنظيم الخطابات المحفوظة بحسب الجهة، ولا يظهر في الخطاب"><span>المجلد</span><button type="button" id="ml-fpick" class="ml-fbtn">${ic("folder")}<b>${escH(l.folder && l.folder !== UNCAT ? l.folder : UNCAT)}</b><small>▾</small></button><input type="hidden" id="ml-folder" value="${escH(l.folder === UNCAT ? "" : l.folder)}"></div>
    </div>
    ${l.scan ? `<div class="ml-trbox"><span>هذا الخطاب محفوظ بصيغة صورة. ولتعديله يمكن تفريغ نصه كتابةً في القالب.</span><button type="button" id="ml-tr" class="primary">📝 تفريغ النص للتعديل</button></div>` : ""}
    ${nTok && !l.scan ? `<div class="ml-fbox" id="ml-fbox"><span>${ic("pen")} في الخطاب ${nW(nTok, ["خانة واحدة", "خانتان", "خانات", "خانة"])} للتعبئة.</span><button type="button" id="ml-fill" class="primary">تعبئة الخانات</button></div>` : ""}
    <div class="ml-tb no-ico" role="toolbar" aria-label="أدوات التنسيق"${l.scan ? " hidden" : ""}>
      <select id="ml-font" aria-label="نوع الخط">${fo.map(([v, t]) => `<option value="${escH(v)}" style="font-family:${escH(v)}"${v === l.font ? " selected" : ""}>${escH(t)}</option>`).join("")}<option value="+">+ إضافة خط من الجهاز…</option></select>
      <select id="ml-size" aria-label="حجم الخط">${SIZES.map((s) => `<option value="${s}"${s === l.size ? " selected" : ""}>${s}</option>`).join("")}</select>
      <label class="ml-color" title="لون الخط"><span class="ml-g ml-lat" style="border-bottom:3px solid #c0392b">A</span><input type="color" id="ml-color" value="#1d4f91" aria-label="لون الخط"></label>
      ${TB.map(([c, h, t]) => (c === "|" ? '<span class="ml-sep"></span>' : `<button type="button" data-c="${c}" title="${t}" aria-label="${t}"${c === "field" || c === "article" || c === "spell" ? ' class="ml-tbw"' : ""}>${h}</button>`)).join("")}
      <input type="file" id="ml-fontfile" accept=".ttf,.otf,.woff,.woff2,font/*" hidden>
    </div>
    ${l.html.includes("ml-un") ? `<p class="ml-unsure" id="ml-unsure"><span>الكلمات المظللة بالأصفر قد تكون قراءتها غير دقيقة، يُرجى مراجعتها وتصحيحها.</span><button type="button" class="link-btn" id="ml-unclear">إزالة التظليل</button></p>` : ""}
    <div class="ml-paper-wrap"><div class="ml-paper" style="font-family:${escH(l.font)};${mgnVars(l)}">
      ${l.scan ? `<div class="ml-scan">${l.scan.map((u) => `<img src="${escH(safePic(u))}" alt="صورة الخطاب">`).join("")}</div>` : `
      ${edOrder(l, eds).before}`}
      <div class="ml-sig ml-fix ml-sig-ed"><input id="ml-sigt" type="text" value="${escH(l.sigTitle)}" placeholder="الصفة" aria-label="الصفة" autocomplete="off"><div class="sig-space"></div><input id="ml-sign" type="text" value="${escH(l.sigName)}" placeholder="الاسم" aria-label="الاسم" autocomplete="name"></div>
      ${edOrder(l, eds).after}
    </div></div>
    <div class="ml-atts" id="ml-atts">${attsHtml(l)}</div>
    <input type="file" id="ml-attfile" accept=".pdf,application/pdf,image/*" multiple hidden>
    <div class="ml-acts">
      <button type="button" id="ml-view" class="ml-view" title="معاينة الخطاب" aria-label="معاينة الخطاب">${ic("eye")}<small>معاينة</small></button>
      <button type="button" id="ml-print" title="طباعة" aria-label="طباعة">${ic("print")}</button>
      <button type="button" id="ml-share" title="إرسال إلى" aria-label="إرسال إلى">${ic("share")}</button>
      <button type="button" id="ml-pdf" class="ml-txt" title="ملف PDF" aria-label="ملف PDF">PDF</button>
      <button type="button" id="ml-word" class="ml-txt" title="ملف Word" aria-label="ملف Word">Word</button>
      <button type="button" id="ml-circ" title="تعميم جماعي" aria-label="تعميم جماعي">${ic("users")}</button>
      <button type="button" id="ml-hf" title="رأس الصفحة والتذييل" aria-label="رأس الصفحة والتذييل">${ic("image")}</button>
      <button type="button" id="ml-astpl" title="حفظ كنموذج" aria-label="حفظ كنموذج">${ic("save")}</button>
      <button type="button" id="ml-dup" title="مسودة من الخطاب" aria-label="مسودة من الخطاب">${ic("copy")}</button>
      <button type="button" id="ml-del" class="ml-del" title="حذف الخطاب" aria-label="حذف الخطاب">${ic("trash")}</button>
    </div>
    <p class="hint small ml-saved" id="ml-saved">${autoSave() ? "يُحفظ الخطاب تلقائياً أثناء الكتابة." : `الحفظ التلقائي متوقف (يُفعّل من الإعدادات). <button type="button" id="ml-savenow" class="link-btn">حفظ المسودة الآن</button>`}</p>
  </div>`;
}
function grow(t) { if (!t) return; t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; }
// قائمتا اللقب و«المحترم» بعرض الكلمة المختارة فقط، لتتسع خانة الجهة
function fitSel(sel) {
  if (!sel) return; const m = document.createElement("span"), cs = getComputedStyle(sel);
  m.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  m.textContent = sel.options[sel.selectedIndex]?.text || ""; document.body.appendChild(m);
  sel.style.width = Math.ceil(m.getBoundingClientRect().width + 10) + "px"; m.remove();
}
function openEditor(l) {
  if (M.cur !== l || M.view !== "edit") { M.snapObj = JSON.parse(JSON.stringify(l)); M.snap = snapOf(l); }
  M.cur = l; setTop("edit"); if (l.html?.includes("ml-sp")) l.html = stripSpell(l.html);
  $("#ml-body").innerHTML = edHtml(l);
  $("#ml-body").scrollTop = 0; $("#ml").scrollTop = 0;
  const top = $("#ml .qz-top"); $("#ml").style.setProperty("--ml-top", (top?.offsetHeight || 60) + "px");
  grow($("#ml-toname")); fitSel($("#ml-hon")); fitSel($("#ml-tail"));
  document.fonts?.ready.then(() => { if (M.cur === l) { fitSel($("#ml-hon")); fitSel($("#ml-tail")); grow($("#ml-toname")); } });
  if (!l.title && l.src === "new") setTimeout(() => $("#ml-title")?.focus(), 50);
  document.fonts?.ready.then(() => { if (M.cur === l) queuePages(); });
}
function queueSave(msg = "حُفظ") {
  const l = M.cur; if (!l) return;
  clearTimeout(M.saveT);
  if (M.view === "edit") queuePages();
  if (M.view === "edit" && !autoSave()) { const s = $("#ml-saved"); if (s && !s.querySelector(".ml-unsaved")) s.insertAdjacentHTML("afterbegin", `<span class="ml-unsaved">تغييرات غير محفوظة · </span>`); return; }
  M.saveT = setTimeout(async () => { await save(l); const s = $("#ml-saved"); if (s) s.textContent = `${msg} ✓`; }, 450);
}
function syncDoc() { const d = $("#ml-doc"); if (d && M.cur) { M.cur.html = d.innerHTML; queueSave(); } }
function keepRange() { const s = getSelection(), d = $("#ml-doc"); if (s.rangeCount && d && d.contains(s.anchorNode)) M.range = s.getRangeAt(0).cloneRange(); }
function useRange() { const d = $("#ml-doc"); if (!d) return null; d.focus({ preventScroll: true }); const s = getSelection(); if (M.range && d.contains(M.range.startContainer)) { s.removeAllRanges(); s.addRange(M.range); } return s.rangeCount ? s.getRangeAt(0) : null; }
const hasSel = (r) => r && !r.collapsed && $("#ml-doc").contains(r.commonAncestorContainer);
async function cmd(c) {
  if (c === "field") return insertField();
  if (c === "article") return insertArticle();
  if (c === "align" || c === "lh" || c === "pg") return paraMenu(c);
  if (c === "spell") return proofread();
  if (c === "mgn") return marginsBox();
  if (c === "table") return tableMenu();
  useRange();
   { document.execCommand("styleWithCSS", false, /^(bold|italic|underline)$/.test(c) ? false : true); document.execCommand(c, false, null); }
  keepRange(); syncDoc();
}
/* ---------------- الجدول: إدراج بحجم مختار، وإضافة الصفوف والأعمدة وحذفها، والعرض والارتفاع ---------------- */
function curCell() { const r = M.range, d = $("#ml-doc"); if (!r || !d?.contains(r.startContainer)) return null; let n = r.startContainer; if (n.nodeType === 3) n = n.parentElement; const c = n.closest("td,th"); return c && d.contains(c) ? c : null; }
const cellAt = (tr, i) => tr.cells[Math.min(i, tr.cells.length - 1)];
async function tableMenu() {
  const cell = curCell();
  if (!cell) {
    const v = await sheet("إدراج جدول (أعمدة × صفوف)", [[2, 2], [2, 3], [3, 3], [3, 5], [4, 4], [4, 6], [5, 5], [6, 8]].map(([c, r]) => ({ v: `${c}x${r}`, t: `${c} أعمدة × ${r} صفوف`.replace(/^2 أعمدة/, "عمودان").replace(/× 2 صفوف/, "× صفّان") }))); if (!v) return;
    const [nc, nr] = v.split("x").map(Number), row = (tag) => `<tr>${`<${tag}><br></${tag}>`.repeat(nc)}</tr>`;
    useRange(); document.execCommand("insertHTML", false, `<table class="ml-tbl"><tbody>${row("th")}${row("td").repeat(nr - 1)}</tbody></table><p><br></p>`);
    keepRange(); return syncDoc();
  }
  const tr = cell.parentElement, tb = cell.closest("table"), ci = cell.cellIndex, rows = [...tb.rows];
  const v = await sheet("تعديل الجدول", [
    { v: "rb", t: "إضافة صف أسفل", ic: "plus" }, { v: "ra", t: "إضافة صف أعلى", ic: "plus" },
    { v: "cb", t: "إضافة عمود قبل (يمين)", ic: "plus" }, { v: "ca", t: "إضافة عمود بعد (يسار)", ic: "plus" },
    { v: "cw", t: "عرض العمود", ic: "pen" }, { v: "rh", t: "ارتفاع الصف", ic: "pen" }, { v: "tw", t: "عرض الجدول", ic: "pen" },
    { v: "hd", t: cell.tagName === "TH" ? "جعل الصف عادياً (دون تظليل)" : "جعل الصف ترويسة مظللة", ic: "pen" },
    { v: "new", t: "إدراج جدول آخر", ic: "plus" },
    ...(rows.length > 1 ? [{ v: "dr", t: "حذف الصف", ic: "trash", danger: true }] : []),
    ...(tr.cells.length > 1 ? [{ v: "dc", t: "حذف العمود", ic: "trash", danger: true }] : []),
    { v: "dt", t: "حذف الجدول", ic: "trash", danger: true },
  ]);
  if (!v) return;
  const blank = (tag) => { const c = document.createElement(tag); c.innerHTML = "<br>"; return c; };
  if (v === "rb" || v === "ra") {
    const n = document.createElement("tr"); for (const c of tr.cells) { const x = blank("td"); if (c.style.width) x.style.width = c.style.width; n.append(x); }
    if (v === "ra" && tr.cells[0]?.tagName === "TH") n.querySelectorAll("td").forEach((x) => x.replaceWith(Object.assign(blank("th"), { style: x.style.cssText })));
    tr.parentElement.insertBefore(n, v === "rb" ? tr.nextSibling : tr);
  } else if (v === "cb" || v === "ca") {
    for (const r of rows) { const ref = cellAt(r, ci); const x = blank(ref?.tagName === "TH" ? "th" : "td"); if (!ref) r.append(x); else r.insertBefore(x, v === "cb" ? ref : ref.nextSibling); }
  } else if (v === "dr") tr.remove();
  else if (v === "dc") { for (const r of rows) if (r.cells.length > 1) cellAt(r, ci)?.remove(); }
  else if (v === "dt") { if (!(await C.askConfirm("هل تريد حذف الجدول كاملاً؟", { ok: "حذف", danger: true }))) return; tb.remove(); }
  else if (v === "new") { M.range = document.createRange(); M.range.setStartAfter(tb); M.range.collapse(true); const p = document.createElement("p"); p.innerHTML = "<br>"; tb.after(p); M.range.setStart(p, 0); return tableMenu(); }
  else if (v === "hd") { const to = cell.tagName === "TH" ? "td" : "th"; for (const c of [...tr.cells]) { const x = document.createElement(to); x.innerHTML = c.innerHTML; x.style.cssText = c.style.cssText; c.replaceWith(x); } }
  else if (v === "cw" || v === "rh" || v === "tw") {
    const opts = v === "rh" ? ["", "24", "30", "36", "48", "60", "80"].map((x) => ({ v: x || "auto", t: x ? `${x} نقطة` : "تلقائي (بحسب النص)" }))
      : (v === "cw" ? ["", "10", "15", "20", "25", "30", "40", "50", "60", "70"] : ["100", "90", "75", "60", "50"]).map((x) => ({ v: x || "auto", t: x ? `${x}٪ من ${v === "cw" ? "عرض الجدول" : "عرض الصفحة"}` : "تلقائي (بحسب النص)" }));
    const w = await sheet(v === "cw" ? "عرض العمود" : v === "rh" ? "ارتفاع الصف" : "عرض الجدول", opts); if (!w) return;
    const val = w === "auto" ? "" : v === "rh" ? w + "pt" : w + "%";
    if (v === "cw") { tb.style.tableLayout = "fixed"; for (const r of rows) { const c = cellAt(r, ci); if (c) c.style.width = val; } if (!val && ![...tb.querySelectorAll("td,th")].some((c) => c.style.width)) tb.style.tableLayout = ""; }
    else if (v === "rh") for (const c of tr.cells) c.style.height = val;
    else { tb.style.width = val; tb.style.marginInline = val && val !== "100%" ? "auto" : ""; }
  }
  tb.querySelectorAll("[style='']").forEach((x) => x.removeAttribute("style")); if (tb.getAttribute("style") === "") tb.removeAttribute("style");
  syncDoc();
}

/* ---------------- التدقيق الإملائي: الكلمات المشكوك فيها تحتها خط متموج، وبالضغط عليها تُصحَّح ---------------- */
const unSpell = (root) => root.querySelectorAll("mark.ml-sp").forEach((m) => m.replaceWith(...m.childNodes));
const stripSpell = (h) => (h || "").replace(/<mark class="ml-sp"[^>]*>([\s\S]*?)<\/mark>/g, "$1");
function proofread() {
  const d = $("#ml-doc"); if (!d) return; unSpell(d); d.normalize();
  if (!C.spell) return C.toast("التدقيق غير متاح الآن.");
  const tw = document.createTreeWalker(d, NodeFilter.SHOW_TEXT), nodes = []; while (tw.nextNode()) nodes.push(tw.currentNode);
  const RX = /([\u0621-\u064A\u064B-\u0652\u0640]+)/;
  let fx; try { fx = C.spell(nodes.flatMap((n) => n.data.split(RX).filter((_, i) => i % 2))); } catch { return C.toast("تعذّر التدقيق، حاول بعد اكتمال تحميل المكتبة."); }
  let n = 0;
  for (const t of nodes) {
    const parts = t.data.split(RX); if (!parts.some((p, i) => i % 2 && fx.has(p))) continue;
    const frag = document.createDocumentFragment();
    parts.forEach((p, i) => { if (i % 2 && fx.has(p)) { const m = document.createElement("mark"); m.className = "ml-sp"; m.dataset.fix = fx.get(p); m.textContent = p; frag.append(m); n++; } else if (p) frag.append(p); });
    t.replaceWith(frag);
  }
  M.cur.html = d.innerHTML; queueSave();
  C.toast(n ? `رُصدت ${nW(n, ["كلمة واحدة", "كلمتان", "كلمات", "كلمة"])} تحتها خط أحمر، اضغط على الكلمة لتصحيحها.` : "لم تُرصد أخطاء إملائية في نص الخطاب.", 4000);
}
async function spellFix(m) {
  const w = m.textContent, fix = m.dataset.fix, d = $("#ml-doc"), same = [...d.querySelectorAll("mark.ml-sp")].filter((x) => x.textContent === w);
  const v = await sheet(`«${w}»`, [{ v: "one", t: `استبدالها بـ «${fix}»`, ic: "pen" }, ...(same.length > 1 ? [{ v: "all", t: `استبدالها بـ «${fix}» في كل الخطاب (${same.length})`, ic: "pen" }] : []), { v: "skip", t: "إبقاؤها كما هي" }, { v: "done", t: "إنهاء التدقيق وإزالة الخطوط" }]);
  if (!v) return;
  if (v === "done") unSpell(d);
  else for (const x of v === "all" ? same : [m]) x.replaceWith(v === "skip" ? w : fix);
  d.normalize(); syncDoc();
}

/* ---------------- حدود صفحات A4: تُحسب من تخطيط ملف PDF نفسه، ويُرسم خط فاصل في موضعها من الورقة ---------------- */
function pdfBreaks(A, pT = 42, pB = 52) {
  const top = A.getBoundingClientRect(), c = top.width / 595.28, u = (841.89 - pT - pB) * c, H = A.scrollHeight;
  const cand = new Set([0]), tw = document.createTreeWalker(A, NodeFilter.SHOW_TEXT), r = document.createRange();
  while (tw.nextNode()) { r.selectNodeContents(tw.currentNode); for (const g of r.getClientRects()) cand.add(Math.ceil(g.bottom - top.top) + 2); }
  A.querySelectorAll("p,li,h1,h2,h3,h4,blockquote,tr,img").forEach((e) => { const g = e.getBoundingClientRect(); cand.add(Math.ceil(g.bottom - top.top) + 1); cand.add(Math.floor(g.top - top.top) - 2); });
  const keep = []; A.querySelectorAll("tr,.ml-sig").forEach((e) => { const g = e.getBoundingClientRect(); if (g.height < u * 0.5) keep.push([g.top - top.top, g.bottom - top.top]); });
  const Q = [...cand].filter((y) => y <= H && !keep.some(([a, b]) => y > a + 3 && y < b - 1)).sort((a, b) => a - b);
  const out = []; let S = 0;
  while (H - S > u) { let D = S; for (const y of Q) if (y > S + u * 0.4 && y <= S + u) D = y; if (D === S) D = Math.floor(S + u); out.push(D); S = D; }
  return out;
}
function pageMarks() {
  const l = M.cur, paper = $(".ml-paper"), stage = $("#pdf-stage"); if (!l || l.scan || !paper || !stage || stage.innerHTML) return;
  paper.querySelectorAll(".ml-pbreak").forEach((x) => x.remove());
  const d = $("#ml-doc"); unSpell(stage);
  stage.innerHTML = pageHtml({ ...l, html: d ? d.innerHTML : l.html });
  try {
    const hf = hfOf(l), A = stage.firstElementChild, ys = pdfBreaks(A, topCm(l, hf) * 28.35, hf ? hf.bot * 28.35 : 52); if (!ys.length) return;
    // العناصر المتقابلة بين ملف PDF والورقة في المحرر
    const pr = [], ed = [], lines = paper.querySelectorAll(":scope > .ml-line");
    for (const e of A.children) {
      if (e.matches("table.ml-x-to")) { pr.push(e); ed.push(paper.querySelector(".ml-to")); }
      else if (e.matches(".ml-doc")) { const ec = d.children; [...e.children].forEach((x, i) => { if (ec[i]) { pr.push(x); ed.push(ec[i]); } }); }
      else if (e.matches(".ml-sig")) { pr.push(e); ed.push(paper.querySelector(".ml-sig")); }
      else if (e.matches("p")) { const first = !pr.some((x) => x.closest(".ml-doc")); pr.push(e); ed.push(first ? lines[0] : lines[lines.length - 1]); }
    }
    const A0 = A.getBoundingClientRect().top, P0 = paper.getBoundingClientRect().top;
    ys.forEach((y, i) => {
      let k = pr.findIndex((x) => x.getBoundingClientRect().bottom - A0 > y); if (k < 0) return;
      const g = pr[k].getBoundingClientRect(), eg = ed[k]?.getBoundingClientRect(); if (!eg) return;
      const f = Math.max(0, Math.min(1, (y - (g.top - A0)) / (g.height || 1)));
      let ey = eg.top - P0 + f * eg.height;
      // يُضبط الخط في منتصف الفراغ بين سطرين في الورقة (أو بين فقرتين)
      if (f >= 0.97 || f <= 0.03) { const nx = f >= 0.97 ? ed[k + 1] : ed[k], pv = f >= 0.97 ? ed[k] : ed[k - 1]; if (nx && pv) ey = (pv.getBoundingClientRect().bottom + nx.getBoundingClientRect().top) / 2 - P0; }
      else { const rr = document.createRange(); rr.selectNodeContents(ed[k]); const ls = [...new Set([...rr.getClientRects()].map((q) => Math.round(q.bottom - P0)))].sort((a, b) => a - b); let best = null; for (const b of ls) if (best == null || Math.abs(b - ey) < Math.abs(best - ey)) best = b; if (best != null) { const nt = [...rr.getClientRects()].map((q) => q.top - P0).filter((t) => t >= best - 2).sort((a, b) => a - b)[0]; ey = nt != null && nt - best < 40 ? (best + Math.max(best, nt)) / 2 + 2 : best + 2; } }
      const m = document.createElement("div"); m.className = "ml-pbreak"; m.style.top = Math.round(ey) + "px";
      m.innerHTML = `<span>نهاية الصفحة ${i + 1} · بداية الصفحة ${i + 2}</span>`; paper.append(m);
    });
  } finally { stage.innerHTML = ""; }
}
/* ---------------- هوامش الصفحة: الأيمن والأيسر بالسنتيمتر، مع خيار التساوي ---------------- */
function marginsBox() {
  const l = M.cur, m0 = mgn(l), paper = $(".ml-paper");
  let sh = shOf(l);
  const show = (r, lf) => { paper?.style.setProperty("--ml-mr", r); paper?.style.setProperty("--ml-ml", lf); paper?.style.setProperty("--ml-sh", sh); };
  const d = document.createElement("dialog"); d.className = "confirm-dialog ml-mgn";
  d.innerHTML = `<h3>هوامش الصفحة</h3>
    <div class="ml-sh"><b>موضع بداية الخطاب</b><small>ينزل النص كاملاً من سطر المرسل إليه («سعادة…») أو يرتفع، بخطوة نصف سنتيمتر.</small>
      <div class="ml-sh-row"><button type="button" data-sh="-1">${SVG('<path d="m6 15 6-6 6 6"/>')} رفع</button><output id="mg-sh"></output><button type="button" data-sh="1">${SVG('<path d="m6 9 6 6 6-6"/>')} تنزيل</button></div></div>
    <p class="hint small"><b>الهامشان الأيمن والأيسر</b> بالسنتيمتر، من ${MGN_MIN} إلى ${MGN_MAX} (عرض الصفحة 21 سم).</p>
    <div class="ml-mgn-row"><label><span>الهامش الأيمن</span><input type="number" id="mg-r" inputmode="decimal" min="${MGN_MIN}" max="${MGN_MAX}" step="0.1"></label><label><span>الهامش الأيسر</span><input type="number" id="mg-l" inputmode="decimal" min="${MGN_MIN}" max="${MGN_MAX}" step="0.1"></label></div>
    <label class="ml-mgn-eq"><input type="checkbox" id="mg-eq"> متساويان من الجهتين</label>
    <div class="row"><button class="primary" data-v="1">حفظ</button><button data-v="def">الافتراضي (${DEF_MGN} سم)</button><button data-v="0">إلغاء</button></div>`;
  const ir = d.querySelector("#mg-r"), il = d.querySelector("#mg-l"), eq = d.querySelector("#mg-eq"), so = d.querySelector("#mg-sh");
  const shTxt = () => { so.textContent = `${!sh ? "دون إزاحة" : `${sh > 0 ? "منزل" : "مرفوع"} ${String(Math.abs(sh)).replace(".", "٫")} سم`}${sh === DEF_SH ? " (الافتراضي)" : ""}`; };
  shTxt();
  ir.value = m0.r; il.value = m0.l; eq.checked = m0.r === m0.l;
  const val = (i) => { const v = parseFloat(String(i.value).replace(/[٠-٩]/g, (c) => "٠١٢٣٤٥٦٧٨٩".indexOf(c)).replace("٫", ".").replace(",", ".")); return Number.isFinite(v) ? Math.round(Math.min(MGN_MAX, Math.max(MGN_MIN, v)) * 10) / 10 : null; };
  const live = (src) => { if (eq.checked) (src === ir ? il : ir).value = src.value; const r = val(ir), lf = val(il); if (r != null && lf != null) show(r, lf); };
  ir.addEventListener("input", () => live(ir)); il.addEventListener("input", () => live(il));
  eq.addEventListener("change", () => { if (eq.checked) { il.value = ir.value; live(ir); } });
  let done = false;
  const finish = (v) => {
    if (done) return; done = true;
    if (v === "1") {
      const r = val(ir), lf = val(il); if (r == null || lf == null) { done = false; return C.toast("أدخل رقماً للهامشين."); }
      l.mr = r; l.ml = eq.checked ? r : lf; l.sh = sh; C.toast(l.mr === l.ml ? `الهامشان ${l.mr} سم من الجهتين.` : `الهامش الأيمن ${l.mr} سم والأيسر ${l.ml} سم.`);
    } else if (v === "def") { delete l.mr; delete l.ml; delete l.sh; C.toast(`أُعيدت الهوامش الافتراضية (${DEF_MGN} سم) وموضع البداية (منزل ${String(DEF_SH).replace(".", "٫")} سم).`); }
    sh = shOf(l);
    if (v === "1" || v === "def") queueSave();
    const m = mgn(l); show(m.r, m.l); d.close(); queuePages();
  };
  d.addEventListener("click", (e) => {
    const k = e.target.closest("button[data-sh]");
    if (k) { sh = Math.round(Math.min(SH_MAX, Math.max(SH_MIN, sh + SH_STEP * +k.dataset.sh)) * 10) / 10; shTxt(); const m = mgn(l); show(val(ir) ?? m.r, val(il) ?? m.l); return; }
    const b = e.target.closest("button[data-v]"); if (b) finish(b.dataset.v);
  });
  d.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input[type=number]")) { e.preventDefault(); finish("1"); } });
  d.addEventListener("cancel", () => finish("0")); d.addEventListener("close", () => d.remove());
  document.body.appendChild(d); d.showModal(); ir.select();
}
function queuePages() { clearTimeout(M.pgT); M.pgT = setTimeout(pageMarks, 700); }

async function insertField() {
  const items = [...FIELD_PICKS.map((f) => ({ v: f, t: f })), { v: "+", t: "اسم آخر…", ic: "pen" }];
  let f = await sheet("إدراج خانة تُعبّأ لاحقاً", items); if (!f) return;
  if (f === "+") { f = await askText("اسم الخانة", "", "مثال: رقم السجل التجاري"); if (!f) return; }
  f = f.replace(/[{}]/g, "").trim().slice(0, 40); if (!f) return;
  useRange(); document.execCommand("insertText", false, `{${f}}`); keepRange(); syncDoc();
  refreshFillBox();
}
function refreshFillBox() {
  const l = M.cur; if (!l) return; const n = tokensOf(l).length, b = $("#ml-fbox");
  if (!n) { b?.remove(); return; }
  const html = `<span>${C.ico("pen")} في الخطاب ${nW(n, ["خانة واحدة", "خانتان", "خانات", "خانة"])} للتعبئة.</span><button type="button" id="ml-fill" class="primary">تعبئة الخانات</button>`;
  if (b) b.innerHTML = html; else $(".ml-tb")?.insertAdjacentHTML("beforebegin", `<div class="ml-fbox" id="ml-fbox">${html}</div>`);
}
// إدراج مادة نظامية: بحث في المكتبة ثم إدراج النص مع اسم النظام ورقم المادة
function insertArticle() {
  if (!C.findArts) return C.toast("المكتبة غير متاحة حالياً.");
  keepRange();
  const d = document.createElement("dialog"); d.className = "confirm-dialog ml-artd";
  d.innerHTML = `<h3>إدراج مادة نظامية</h3><input type="search" class="ml-ask" placeholder="اكتب موضوع المادة أو رقمها، مثال: ترخيص المؤسسة الصحية" autocomplete="off"><div class="ml-arts"><p class="hint small">تظهر النتائج أثناء الكتابة.</p></div>
    <label class="ml-art-mode"><input type="checkbox" checked> صياغة «نصّت المادة (…) من … على أن» قبل النص</label><div class="row"><button data-v="0">إغلاق</button></div>`;
  const inp = d.querySelector("input[type=search]"), box = d.querySelector(".ml-arts"); let res = [], t = 0;
  const run = () => {
    const q = inp.value.trim(); if (q.length < 2) { box.innerHTML = `<p class="hint small">تظهر النتائج أثناء الكتابة.</p>`; return; }
    res = C.findArts(q) || [];
    box.innerHTML = res.length ? res.map((a, i) => `<button type="button" class="ml-art" data-i="${i}"><b>${escH(a.ref)} · ${escH(a.doc)}</b><span>${escH(a.text.replace(/\s+/g, " ").slice(0, 180))}${a.text.length > 180 ? "…" : ""}</span></button>`).join("") : `<p class="hint small">لا توجد نتائج، جرّب كلمات أخرى.</p>`;
  };
  inp.addEventListener("input", () => { clearTimeout(t); t = setTimeout(run, 220); });
  d.addEventListener("click", (e) => {
    if (e.target.closest("button[data-v]")) return d.close();
    const b = e.target.closest(".ml-art"); if (!b) return;
    const a = res[+b.dataset.i], intro = d.querySelector(".ml-art-mode input").checked;
    const txt = escH(a.text.trim()).replace(/\n+/g, "<br>");
    const html = intro ? `<p class="ml-art" style="text-align:justify">${a.page ? `وحيث ورد في ${escH(a.ref)} من ${escH(a.doc)} ما نصه:` : `وحيث نصّت ${escH(a.ref)} من ${escH(a.doc)} على أن:`} «${txt}».</p>` : `<p class="ml-art" style="text-align:justify"><b>${escH(a.ref)} من ${escH(a.doc)}:</b> ${txt}</p>`;
    d.close(); const r = useRange(), doc = $("#ml-doc");
    let blk = r?.startContainer; while (blk && blk.parentNode !== doc) blk = blk.parentNode;
    const tpl = document.createElement("template"); tpl.innerHTML = html; const p = tpl.content.firstElementChild;
    if (blk && blk.nodeType === 1 && blk.textContent.trim()) blk.after(p);
    else if (blk && blk.nodeType === 1) blk.replaceWith(p); else doc.append(p);
    if (!p.nextElementSibling) p.after(Object.assign(document.createElement("p"), { innerHTML: "<br>" }));
    const s = getSelection(), rr = document.createRange(); rr.selectNodeContents(p.nextElementSibling); rr.collapse(true); s.removeAllRanges(); s.addRange(rr);
    keepRange(); syncDoc();
    C.toast(`أُدرجت ${a.ref} في الخطاب.`);
  });
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d); d.showModal(); inp.focus();
}
function setFont(v) {
  const r = useRange();
  if (hasSel(r)) { document.execCommand("styleWithCSS", false, true); document.execCommand("fontName", false, v); syncDoc(); }
  else { M.cur.font = v; $(".ml-paper").style.fontFamily = v; queueSave(); C.toast("غُيّر خط الخطاب كاملاً، ولتغيير جزء منه حدّده أولاً."); }
}
function setSize(pt) {
  const r = useRange(), d = $("#ml-doc");
  if (hasSel(r)) {
    document.execCommand("styleWithCSS", false, false); document.execCommand("fontSize", false, "7");
    d.querySelectorAll('font[size="7"]').forEach((f) => { const s = document.createElement("span"); s.style.fontSize = pt + "pt"; s.append(...f.childNodes); f.replaceWith(s); });
    d.querySelectorAll("span").forEach((s) => { if (s.style.fontSize === "xxx-large" || s.style.fontSize === "-webkit-xxx-large") s.style.fontSize = pt + "pt"; });
    syncDoc();
  } else { M.cur.size = pt; d.style.fontSize = pt + "pt"; queueSave(); C.toast("غُيّر حجم خط نص الخطاب كاملاً، ولتغيير جزء منه حدّده أولاً."); }
}
// تنسيق الفقرات: على الفقرات المحددة، أو على الخطاب كاملاً عند عدم التحديد
const docSty = (l) => `${l.lh ? `;line-height:${l.lh}` : ""}${l.pg != null ? `;--ml-pg:${l.pg}pt` : ""}`;
function blocksIn(r) {
  const d = $("#ml-doc"), out = [];
  for (const b of d.querySelectorAll("p,div,li,h1,h2,h3,h4,blockquote")) { if (b.querySelector("p,div,li,blockquote")) continue; if (r.intersectsNode(b)) out.push(b); }
  return out;
}
function paraBlocks(r) {
  let bs = blocksIn(r); if (bs.length) return bs;
  document.execCommand("formatBlock", false, "p"); const s = getSelection(); return s.rangeCount ? blocksIn(s.getRangeAt(0)) : [];
}
// القوائم: المحاذاة (ومنها الضبط والتوزيع)، وتباعد الأسطر، والتباعد بين الفقرات
function curBlock() { const r = M.range, d = $("#ml-doc"); if (!r || !d?.contains(r.startContainer)) return null; let n = r.startContainer; if (n.nodeType === 3) n = n.parentElement; return n.closest("p,div,li,h1,h2,h3,h4,blockquote") !== d ? n.closest("p,div,li,h1,h2,h3,h4,blockquote") : null; }
async function paraMenu(c) {
  const l = M.cur, b = curBlock(), cs = b ? getComputedStyle(b) : null, sel = hasSel(M.range);
  const ic = { right: "M4 6h16M9 10h11M4 14h16M9 18h11", center: "M4 6h16M7 10h10M4 14h16M7 18h10", left: "M4 6h16M4 10h11M4 14h16M4 18h11", justify: "M4 6h16M4 10h16M4 14h16M9 18h11", dist: "M4 6h16M4 10h16M4 14h16M4 18h16" };
  if (c === "align") {
    const cur = cs ? (cs.textAlignLast === "justify" ? "dist" : cs.textAlign === "start" ? "right" : cs.textAlign) : "";
    const v = await sheet("المحاذاة والضبط", ALIGNS.map(([v, t]) => ({ v, t, on: v === cur, svg: SVG(`<path d="${ic[v]}"/>`) })));
    return v && setAlign(v);
  }
  const lhNow = String(b?.style.lineHeight || l.lh || ""), pgNow = b?.style.marginBottom ? parseFloat(b.style.marginBottom) : l.pg;
  const items = c === "lh" ? LHS.map((v) => ({ v, t: v === "1.0" ? "1.0 (مفرد)" : v === "1.5" ? "1.5 (الافتراضي)" : v === "2.0" ? "2.0 (مزدوج)" : v, on: +(lhNow || DEF_LH) === +v })) : PGS.map(([v, t]) => ({ v, t, on: pgNow != null && +pgNow === +v }));
  const v = await sheet((c === "lh" ? "تباعد الأسطر" : "التباعد بين الفقرات") + (sel ? " (للجزء المحدد)" : " (للخطاب كاملاً)"), items);
  if (v != null) setPara(c, +v);
}
function setAlign(v) {
  const r = useRange(); if (!r || !$("#ml-doc").contains(r.commonAncestorContainer)) return C.toast("ضع المؤشر في الفقرة أو حدّدها أولاً.");
  document.execCommand("styleWithCSS", false, true);
  document.execCommand({ right: "justifyRight", center: "justifyCenter", left: "justifyLeft" }[v] || "justifyFull", false, null);
  for (const b of paraBlocks(getSelection().getRangeAt(0))) { b.style.textAlign = v === "dist" ? "justify" : v; b.style.textAlignLast = v === "dist" ? "justify" : ""; if (!b.getAttribute("style")) b.removeAttribute("style"); }
  keepRange(); syncDoc();
}
function setPara(k, v) {
  const r = useRange(), d = $("#ml-doc");
  if (hasSel(r)) {
    for (const b of paraBlocks(r)) { if (k === "lh") b.style.lineHeight = String(v); else b.style.marginBottom = v + "pt"; }
    keepRange(); return syncDoc();
  }
  M.cur[k] = v; d.querySelectorAll(k === "lh" ? "[style*='line-height']" : "[style*='margin-bottom']").forEach((b) => { if (k === "lh") b.style.lineHeight = ""; else b.style.marginBottom = ""; if (!b.getAttribute("style")) b.removeAttribute("style"); });
  d.style.lineHeight = M.cur.lh ? String(M.cur.lh) : ""; if (M.cur.pg != null) d.style.setProperty("--ml-pg", M.cur.pg + "pt");
  M.cur.html = d.innerHTML; queueSave();
  C.toast(k === "lh" ? "غُيّر تباعد الأسطر في الخطاب كاملاً، ولتغيير جزء منه حدّده أولاً." : "غُيّر التباعد بين الفقرات في الخطاب كاملاً، ولتغيير جزء منه حدّده أولاً.");
}
async function lineOpts(kind) {
  const l = M.cur, greet = kind === "greet", arr = greet ? GREETS : CLOSES, cur = greet ? l.greet : l.close;
  const POS = [["top", "قبل المرسل إليه"], ["mid", "بعد المرسل إليه (الأصل)"], ["end", "بعد المتن"]];
  const curPos = l.gPos || "mid";
  const AL = [["c", "وسط السطر (الأصل)"], ["s", "بداية السطر"], ["x", "بُعد محدد عن البداية (سم)…"]];
  const extra = greet ? [
    { h: "الموضع" }, ...POS.map(([pv, pt]) => ({ v: "\u0003" + pv, t: pt, on: pv === curPos })),
    { h: "المحاذاة" }, ...AL.map(([av, at]) => ({ v: "\u0004" + av, t: at, on: av === "c" ? typeof l.gAl !== "number" : av === "s" ? l.gAl === 0 : false })),
  ] : [];
  const v = await sheet(greet ? "التحية" : "الختام", [{ h: "الصيغة" }, ...arr.map((x) => ({ v: x, t: x, on: x === cur })), { v: "\u0001", t: "كتابة صيغة أخرى", ic: "pen" }, ...extra, { h: "" }, { v: "\u0000", t: greet ? "حذف التحية" : "حذف الختام", ic: "trash", danger: true }]);
  if (v === null) return;
  if (v.startsWith("\u0003")) { l.gPos = v.slice(1); syncDoc(); queueSave(); openEditorKeep(l, true); return; }
  if (v.startsWith("\u0004")) {
    const k = v.slice(1);
    if (k === "c") delete l.gAl;
    else if (k === "s") l.gAl = 0;
    else { const n = parseFloat(await askText("المسافة من بداية السطر بالسم (من 0 إلى 20)", typeof l.gAl === "number" ? String(l.gAl) : "", "مثال: 3")); if (!Number.isFinite(n)) return; l.gAl = Math.min(20, Math.max(0, n)); }
    syncDoc(); queueSave(); openEditorKeep(l, true); return;
  }
  if (v === "\u0001") { const inp = $(greet ? "#ml-greet" : "#ml-closing"); inp.focus(); inp.select(); return; }
  const inp = $(greet ? "#ml-greet" : "#ml-closing");
  const val = v === "\u0000" ? "" : v; inp.value = val;
  l[greet ? "greet" : "close"] = val; queueSave();
}
async function letterMenu(l) {
  const own = !!M.list.find((x) => x.id === l.id);
  const v = await sheet(l.title || "خطاب دون عنوان", [
    ...(M.view !== "edit" ? [{ v: "open", t: "فتح الخطاب للتعديل", ic: "pen" }] : []),
    { v: "view", t: "معاينة الخطاب", ic: "eye" },
    { v: "dup", t: "إنشاء مسودة من الخطاب", ic: "copy" },
    ...(!l.scan ? [{ v: "tpl", t: "حفظ كنموذج", ic: "save" }] : []),
    ...(M.view === "edit" && M.cur === l ? [{ v: "att", t: "إرفاق خطاب أو ملف مدمج", ic: "link" }] : []),
    { v: "move", t: "نقل إلى مجلد", ic: "folder" },
    ...(own ? [{ v: "del", t: "حذف الخطاب", ic: "trash", danger: true }] : []),
  ]);
  if (!v) return;
  if (v === "open") return openEditor(l);
  if (v === "view") return preview(l);
  if (v === "dup") return duplicate(l);
  if (v === "tpl") return saveAsTpl(l);
  if (v === "move") return moveLetter(l);
  if (v === "att") return addAtt();
  if (v === "del") return delLetter(l);
}
async function duplicate(l) { const c = copyOf(l, { title: (l.title || "خطاب") + " (مسودة)", scan: l.scan ? [...l.scan] : undefined }); if (!c.scan) delete c.scan; await save(c); openEditor(c); C.toast("أُنشئت مسودة من الخطاب."); }
async function saveAsTpl(l) {
  const d = $("#ml-doc"); if (d && M.cur === l) l.html = d.innerHTML;
  const name = await askText("اسم النموذج", l.title || "", "مثال: إشعار بمخالفة"); if (!name) return;
  const t = copyOf(l, { isTpl: true, name, src: "tpl" }); await save(t);
  C.toast(`حُفظ النموذج «${name}»، ويظهر في «من نموذج». ويمكن كتابة خانات مثل {اسم المنشأة} لتُعبّأ عند الاستخدام.`, 5000);
}
async function moveLetter(l) {
  const fs = [...new Set([CIRC, ...folders()])].filter((f) => f !== l.folder);
  let v = await sheet("نقل الخطاب إلى مجلد", [...fs.map((f) => ({ v: f, t: f, ic: f === CIRC ? "megaphone" : "folder" })), { v: "+", t: "مجلد جديد…", ic: "pen" }]);
  if (!v) return;
  if (v === "+") { v = await askText("اسم المجلد الجديد", ""); if (!v) return; }
  l.folder = v; if (l.key) { M.learn[l.key] = v; db.setMeta("ltrLearn", M.learn); }
  await save(l); C.toast(`نُقل الخطاب إلى «${v}».`);
  if (M.view === "edit") syncFolderUI(); else drawList();
}
async function delLetter(l) {
  if (!(await C.askConfirm(`هل تريد حذف خطاب «${l.title || "دون عنوان"}»؟ لا يمكن استرجاعه بعد الحذف.`, { ok: "حذف", danger: true }))) return;
  clearTimeout(M.saveT); await remove(l); M.cur = null; C.toast("حُذف الخطاب."); drawList();
}

/* ---------------- التصدير ---------------- */
// الخطاب كاملاً: المخاطَب والتحية والختام والتوقيع بخط عريض 18، والمتن بالحجم المختار
// محاذاة التحية: وسط السطر (الأصل)، أو بداية السطر (0)، أو إبعاد عن البداية بالسم
const gStyle = (l) => (typeof l.gAl === "number" ? `text-align:right;padding-right:${l.gAl}cm` : "text-align:center");
const gInStyle = (l) => (typeof l.gAl === "number" ? `text-align:right;padding-right:${Math.round(l.gAl * 37.8)}px` : "text-align:center");
function docHtml(l, forWord) {
  const d = document.createElement("div"); d.innerHTML = l.scan ? l.scan.map((u) => `<img class="ml-pic" src="${escH(safePic(u))}" alt="">`).join("") : l.html;
  d.querySelectorAll("mark.ml-un, mark.ml-sp").forEach((m) => m.replaceWith(...m.childNodes));
  const fx = `font-weight:bold;font-size:${FIX_SIZE}pt`;
  let to = "", greet = "", close = "";
  if (!l.scan) {
    const tb = l.to || {};
    if (tb.name) to = `<table class="ml-x-to" style="width:100%;border-collapse:collapse;border:none;margin:0 0 8pt"><tr><td style="border:none;padding:0;text-align:right;vertical-align:bottom;${fx}">${tb.name.split("\n").filter((x) => x.trim()).map((x, i) => `<div style="margin:0 0 4pt">${!i && tb.hon ? escH(tb.hon) + " / " : ""}${escH(x.trim())}</div>`).join("")}</td>${tb.tail ? `<td style="border:none;padding:0 12pt 0 0;text-align:left;vertical-align:bottom;white-space:nowrap;width:1%;${fx}">${escH(tb.tail)}</td>` : ""}</tr></table>`;
    if (l.greet) greet = `<p style="${gStyle(l)};margin:0 0 8pt;${fx}">${escH(l.greet)}</p>`;
    if (l.close) close = `<p style="text-align:center;margin:12pt 0 0;${fx}">${escH(l.close)}</p>`;
  }
  const sig = (l.sigTitle || l.sigName) ? (forWord
    ? `<table style="margin:24pt 0 0 0;margin-right:auto;border:none;border-collapse:collapse" align="left"><tr><td style="border:none;text-align:center;${fx}">${escH(l.sigTitle)}<br><br>${escH(l.sigName)}</td></tr></table>`
    : `<div class="ml-sig" style="${fx}"><div class="sig-title">${escH(l.sigTitle) || "&nbsp;"}</div><div class="sig-space"></div><div class="sig-name">${escH(l.sigName) || "&nbsp;"}</div></div>`) : "";
  return { to, greet, body: d.innerHTML, close, sig };
}
const fname = (l) => (l.title || "خطاب").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "خطاب";
// ترتيب أجزاء الخطاب: التحية قبل المرسل إليه أو بعده أو بعد المتن، والختام قبل التوقيع أو بعده
const arrange = (p, l) => { const g = l.gPos || "mid"; return (g === "top" ? p.greet : "") + p.to + (g === "mid" ? p.greet : "") + p.body + (g === "end" ? p.greet : "") + p.close + p.sig; };
const pageHtml = (l) => { const p = docHtml(l); return `<div class="ml-print" dir="rtl" style="font-family:${escH(l.font)};${mgnVars(l)}">${arrange({ ...p, body: `<div class="ml-doc" style="font-size:${l.size}pt${docSty(l)}">${p.body}</div>` }, l)}</div>`; };
/* ---------------- رأس الصفحة والتذييل: صورة واحدة (رأس وتذييل معاً) تتكرر خلف كل صفحة ---------------- */
const HF_W = 1240, HF_H = 1754; // A4 بدقة عالية
const HF_DEF = { s: 1, dx: 0, dy: 0, top: 4.5, bot: 3 }; // s: حجم الصورة من عرض الورقة، dx/dy: الإزاحة من الورقة، top/bot: ارتفاع الرأس والتذييل بالسم
// l.hf === false: الخطاب بدون رأس، وإن لم يكن له رأس خاص فيأخذ نموذج الجهة العام
const hfOf = (l) => { const h = l.hf === false ? null : (l.hf?.src ? l.hf : M.head); return h?.src ? { ...HF_DEF, ...h } : null; };
// هل الصورة بمقاس A4 (الطول/العرض ≈ 1.414)؟
async function isA4(src) { const im = new Image(); im.src = src; await im.decode(); return Math.abs(im.naturalHeight / im.naturalWidth - Math.SQRT2) < 0.04; }
// الورقة كاملة بصورة JPEG، تُبنى عند كل تصدير أو معاينة
const blankSheet = () => { const c = document.createElement("canvas"); c.width = HF_W; c.height = HF_H; const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, HF_W, HF_H); return c.toDataURL("image/jpeg", 0.9); };
async function hfSheet(h) {
  const im = new Image(); im.src = h.src; await im.decode();
  const c = document.createElement("canvas"); c.width = HF_W; c.height = HF_H;
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, HF_W, HF_H);
  const w = HF_W * h.s, ht = im.naturalHeight * w / im.naturalWidth;
  g.drawImage(im, (HF_W - w) / 2 + h.dx * HF_W, h.dy * HF_H, w, ht);
  return c.toDataURL("image/jpeg", 0.9);
}
// صورة مرفوعة: تُصغّر إلى عرض الورقة كحد أقصى لتبقى الذاكرة خفيفة
async function hfPrep(src) {
  const im = new Image(); im.src = src; await im.decode();
  const k = Math.min(1, HF_W / im.naturalWidth), c = document.createElement("canvas");
  c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.9);
}
// من ملف PDF تُؤخذ الصفحة الأولى (ورقة الجهة صفحة واحدة عادةً)
async function hfFromFile(f) {
  if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) { const [p] = await pdfPics(new Uint8Array(await f.arrayBuffer()), HF_W); return p; }
  return hfPrep(await readUrl(f));
}
async function hfDialog(l, g = false) {
  const cur = g ? M.head : (l.hf === false ? null : (l.hf?.src ? l.hf : M.head));
  const h = { ...HF_DEF, ...(cur || {}) };
  const own = !g && !!l.hf?.src;
  const d = document.createElement("dialog"); d.className = "confirm-dialog ml-hf";
  d.innerHTML = `<h3>${g ? "نموذج الجهة" : "رأس الصفحة والتذييل"}</h3>
    <p class="hint small">${g ? "صورة ورقة الجهة تكون خلفية كل خطاباتك، وتتكرر خلف كل صفحة. إذا كان مقاسها A4 توضع كاملةً خلف الصفحة، ويبدأ كل خطاب في صفحته الثانية بعد نهاية الأولى دون تداخل. اسحب الصورة لتضعها في مكانها، والخطوط المتقطعة تبيّن حدّ المتن." : "صورة ورقة الجهة (رأسها وتذييلها معاً) تتكرر خلف كل صفحة. اسحب الصورة لتضعها في مكانها، والخطوط المتقطعة تبيّن حدّ المتن."}</p>
    <div class="hf-sheet" id="hf-sheet"><i class="hf-line" id="hf-lt"></i><i class="hf-line" id="hf-lb"></i></div>
    <div class="hf-ctl">
      <label><span>حجم الصورة <output id="hf-so"></output></span><input type="range" id="hf-s" min="50" max="150" step="1"></label>
      <div class="hf-nums">
        <label><span>ارتفاع الرأس (سم)</span><input type="number" id="hf-t" min="0" max="12" step="0.5" inputmode="decimal"></label>
        <label><span>ارتفاع التذييل (سم)</span><input type="number" id="hf-b" min="0" max="12" step="0.5" inputmode="decimal"></label>
      </div>
      <button type="button" id="hf-fit" class="link-btn">ملائم للورقة وإعادة الوضع</button>
    </div>
    <input type="file" id="hf-file" accept="image/*,application/pdf" hidden>
    <div class="row"><button class="primary" data-v="1">حفظ</button><button type="button" id="hf-pick"></button>${g ? (M.head ? '<button type="button" data-v="del" class="danger">إزالة النموذج</button>' : "") : (own ? '<button type="button" data-v="del" class="danger">إزالة</button>' : M.head ? '<button type="button" data-v="del" class="danger">بدون رأس لهذا الخطاب</button>' : "")}<button type="button" data-v="0">إلغاء</button></div>`;
  const q = (x) => d.querySelector(x), sheet = q("#hf-sheet"), img = document.createElement("img");
  img.alt = ""; img.draggable = false; sheet.prepend(img);
  const layout = () => {
    img.hidden = !h.src;
    if (h.src) { img.src = h.src; img.style.width = h.s * 100 + "%"; img.style.left = ((1 - h.s) / 2 + h.dx) * 100 + "%"; img.style.top = h.dy * 100 + "%"; }
    q("#hf-lt").style.top = (h.top / 29.7) * 100 + "%"; q("#hf-lb").style.top = ((29.7 - h.bot) / 29.7) * 100 + "%";
    q("#hf-s").value = Math.round(h.s * 100); q("#hf-so").textContent = Math.round(h.s * 100) + "%";
    q("#hf-pick").textContent = h.src ? "تغيير الصورة" : "رفع صورة أو PDF";
  };
  q("#hf-t").value = h.top; q("#hf-b").value = h.bot;
  // السحب: الصورة تتحرك مع الإصبع أو المؤشر
  let drag = null;
  img.addEventListener("pointerdown", (e) => { e.preventDefault(); img.setPointerCapture(e.pointerId); drag = { x: e.clientX, y: e.clientY, dx: h.dx, dy: h.dy }; });
  img.addEventListener("pointermove", (e) => { if (!drag) return; const r = sheet.getBoundingClientRect(); h.dx = drag.dx + (e.clientX - drag.x) / r.width; h.dy = drag.dy + (e.clientY - drag.y) / r.height; layout(); });
  const end = () => { drag = null; }; img.addEventListener("pointerup", end); img.addEventListener("pointercancel", end);
  q("#hf-s").addEventListener("input", (e) => { h.s = +e.target.value / 100; layout(); });
  q("#hf-t").addEventListener("input", (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { h.top = Math.min(12, Math.max(0, v)); layout(); } });
  q("#hf-b").addEventListener("input", (e) => { const v = parseFloat(e.target.value); if (Number.isFinite(v)) { h.bot = Math.min(12, Math.max(0, v)); layout(); } });
  q("#hf-fit").addEventListener("click", () => { h.s = 1; h.dx = 0; h.dy = 0; layout(); });
  const file = q("#hf-file");
  q("#hf-pick").addEventListener("click", () => file.click());
  file.addEventListener("change", async () => {
    const f = file.files?.[0]; file.value = ""; if (!f) return;
    try {
      h.src = await hfFromFile(f); h.s = 1; h.dx = 0; h.dy = 0; layout();
      if (await isA4(h.src)) C.toast("الصورة بمقاس A4، فوُضعت كاملةً خلف الصفحة.", 4000);
    }
    catch (e) { C.toast("تعذّر قراءة الملف: " + e.message, 4000); }
  });
  d.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-v]"); if (!b) return;
    const saveG = async (v) => { M.head = v; await db.setMeta("ltrHead", v); drawList(); };
    if (b.dataset.v === "1") {
      const v = h.src ? { src: h.src, s: h.s, dx: h.dx, dy: h.dy, top: h.top, bot: h.bot } : null;
      if (g) { saveG(v); C.toast(v ? "حُفظ نموذج الجهة، وتظهر صورته خلفية خطاباتك." : "أُزيل نموذج الجهة.", 4500); }
      else if (v) { l.hf = v; queueSave("حُفظ رأس الصفحة والتذييل."); C.toast("حُفظ رأس الصفحة والتذييل، وسيظهر في الخطاب وملف PDF والطباعة.", 4000); }
      else { if (M.head) l.hf = false; else delete l.hf; queueSave(); }
    } else if (b.dataset.v === "del") {
      if (g) { saveG(null); C.toast("أُزيل نموذج الجهة."); }
      else if (M.head) { l.hf = false; queueSave("لن يظهر رأس الصفحة في هذا الخطاب."); }
      else { delete l.hf; queueSave("أُزيل رأس الصفحة والتذييل."); C.toast("أُزيل رأس الصفحة والتذييل."); }
    }
    else return;
    d.close();
  });
  d.addEventListener("cancel", () => d.close()); d.addEventListener("close", () => d.remove());
  document.body.appendChild(d); layout(); d.showModal();
}
async function makePdf(l) {
  const stage = $("#pdf-stage");
  stage.classList.remove("tpl");
  stage.innerHTML = pageHtml(l);
  C.toast("جارٍ إنشاء ملف PDF…", 8000);
  try {
    const ex = await import("../vendor/export.bundle.js");
    await document.fonts?.ready;
    const hf = hfOf(l);
    const page = hf || shOf(l) ? { dataUrl: hf ? await hfSheet(hf) : blankSheet(), top: topCm(l, hf) * 28.35, bottom: hf ? hf.bot * 28.35 : 52 } : undefined;
    return await ex.buildPdf(stage.firstElementChild, { onProgress: (m) => C.toast(m, 8000), page });
  } finally { stage.innerHTML = ""; }
}
/* ---------------- المرفقات المدمجة: خطاب من «خطاباتي» أو ملف PDF أو صورة، قبل الخطاب أو بعده في ملف PDF واحد ---------------- */
const attSort = (l) => { const a = l.atts || []; return { before: a.filter((x) => x.pos === "before"), after: a.filter((x) => x.pos !== "before") }; };
function attsHtml(l) {
  const a = l.atts || [], ic = C.ico;
  const kind = (x) => (x.kind === "letter" ? "خطاب من خطاباتي" : x.kind === "img" ? "صورة" : `ملف PDF${x.pages ? ` · ${nW(x.pages, ["صفحة واحدة", "صفحتان", "صفحات", "صفحة"])}` : ""}`);
  return `<div class="ml-atts-h"><b>${ic("link")} المرفقات المدمجة</b><button type="button" id="ml-attadd" class="ml-attadd">${ic("plus")} إرفاق خطاب أو ملف</button></div>
    ${a.length ? `<div class="ml-atts-l">${a.map((x) => `<div class="ml-att" data-att="${x.id}"><span class="ml-att-ic">${ic(x.kind === "letter" ? "mail" : x.kind === "img" ? "image" : "file")}</span><span class="ml-att-t"><b>${escH(x.name || "مرفق")}</b><small>${kind(x)}</small></span><button type="button" class="ml-att-pos" data-apos="${x.id}" title="تغيير موضع المرفق">${x.pos === "before" ? "قبل خطابي" : "بعد خطابي"}</button><button type="button" class="ml-att-x" data-adel="${x.id}" aria-label="إزالة المرفق">${ic("x")}</button></div>`).join("")}</div>
    <p class="hint small">تُدمج المرفقات مع الخطاب في ملف PDF واحد عند الحفظ أو الإرسال أو الطباعة. اضغط «قبل خطابي» أو «بعد خطابي» لتغيير موضع المرفق.</p>`
    : `<p class="hint small">يمكن إرفاق خطاب آخر أو ملف PDF أو صورة ليُدمج مع هذا الخطاب في ملف PDF واحد، قبل خطابي أو بعد خطابي.</p>`}`;
}
function drawAtts() { const b = $("#ml-atts"); if (b && M.cur) b.innerHTML = attsHtml(M.cur); }
async function addAtt() {
  const l = M.cur; if (!l) return;
  const v = await sheet("إرفاق مدمج", [{ v: "letter", t: "خطاب من «خطاباتي»", ic: "mail" }, { v: "file", t: "ملف PDF أو صورة من الجهاز", ic: "upload" }]); if (!v) return;
  if (v === "file") return $("#ml-attfile").click();
  const others = M.list.filter((x) => x.id !== l.id && !(l.atts || []).some((a) => a.ref === x.id));
  if (!others.length) return C.toast("لا توجد خطابات أخرى محفوظة لإرفاقها.");
  const id = await sheet("اختر الخطاب المرفق", others.slice(0, 60).map((x) => ({ v: x.id, t: `${x.title || "خطاب دون عنوان"} · ${x.folder || UNCAT}`, ic: "mail" }))); if (!id) return;
  const r = others.find((x) => x.id === id), pos = await askPos(); if (!pos) return;
  (l.atts ||= []).push({ id: uid(), kind: "letter", ref: id, name: r.title || "خطاب دون عنوان", pos }); drawAtts(); queueSave("أُرفق الخطاب");
}
const askPos = () => sheet("موضع المرفق في ملف PDF", [{ v: "after", t: "بعد خطابي", ic: "download" }, { v: "before", t: "قبل خطابي", ic: "upload" }]);
const readUrl = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(f); });
async function attFiles(files) {
  const l = M.cur; if (!l || !files.length) return;
  const pos = await askPos(); if (!pos) return;
  let n = 0;
  for (const f of files) {
    try {
      if (f.size > 25 * 1024 * 1024) { C.toast(`الملف «${f.name}» أكبر من 25 ميجا.`, 4000); continue; }
      if (/pdf$/i.test(f.type) || /\.pdf$/i.test(f.name)) {
        const data = await readUrl(f); let pages = 0;
        try { const { PDFDocument } = await import("../vendor/pdf-lib.esm.min.js"); pages = (await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: true })).getPageCount(); } catch {}
        (l.atts ||= []).push({ id: uid(), kind: "pdf", data, pages, name: f.name.replace(/\.pdf$/i, ""), pos });
      } else if (/^image\//.test(f.type)) {
        (l.atts ||= []).push({ id: uid(), kind: "img", data: await toJpeg(f), name: f.name.replace(/\.[a-z0-9]+$/i, ""), pos });
      } else { C.toast(`الملف «${f.name}» ليس PDF أو صورة.`, 4000); continue; }
      n++;
    } catch (e) { C.toast(`تعذّرت قراءة «${f.name}».`, 4000); }
  }
  if (n) { drawAtts(); queueSave(n > 1 ? `أُرفقت ${n} ملفات` : "أُرفق الملف"); }
}
const urlBytes = (u) => { const b = atob(u.slice(u.indexOf(",") + 1)), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const attLetter = async (a) => M.list.find((x) => x.id === a.ref) || (await db.get("letters", a.ref).catch(() => null));
// صفحات ملف PDF صوراً (للمعاينة، أو لملف محمي لا تُنسخ صفحاته)
async function pdfPics(bytes, w = 1240) {
  const lib = await import("../vendor/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
  const pdf = await lib.getDocument({ data: bytes }).promise, out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const pg = await pdf.getPage(p), v0 = pg.getViewport({ scale: 1 }), vp = pg.getViewport({ scale: w / v0.width }), c = document.createElement("canvas");
    c.width = Math.round(vp.width); c.height = Math.round(vp.height); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    await pg.render({ canvasContext: g, viewport: vp }).promise; out.push(c.toDataURL("image/jpeg", 0.88));
  }
  return out;
}
// ملف PDF واحد: المرفقات «قبل» ثم الخطاب ثم المرفقات «بعد»
async function mergedPdf(l) {
  const own = await makePdf(l); if (!l.atts?.length) return own;
  C.toast("جارٍ دمج المرفقات…", 8000);
  const { PDFDocument } = await import("../vendor/pdf-lib.esm.min.js");
  const out = await PDFDocument.create(), W = 595.28, H = 841.89; let miss = 0;
  const addImg = async (u) => { const im = await out.embedJpg(urlBytes(u)), m = 28, k = Math.min((W - 2 * m) / im.width, (H - 2 * m) / im.height), pg = out.addPage([W, H]); pg.drawImage(im, { x: (W - im.width * k) / 2, y: (H - im.height * k) / 2, width: im.width * k, height: im.height * k }); };
  const addPdf = async (bytes) => {
    try { const src = await PDFDocument.load(bytes, { ignoreEncryption: true }); if (src.isEncrypted) throw 0; (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p)); }
    catch { for (const u of await pdfPics(bytes)) await addImg(u); }
  };
  const piece = async (a) => {
    if (a.kind === "pdf") return addPdf(urlBytes(a.data));
    if (a.kind === "img") return addImg(a.data);
    const r = await attLetter(a); if (!r) { miss++; return; }
    return addPdf(new Uint8Array(await (await makePdf(r)).arrayBuffer()));
  };
  const { before, after } = attSort(l);
  for (const a of before) await piece(a);
  await addPdf(new Uint8Array(await own.arrayBuffer()));
  for (const a of after) await piece(a);
  if (miss) C.toast(`لم يُعثر على ${nW(miss, ["خطاب مرفق واحد", "خطابين مرفقين", "خطابات مرفقة", "خطاباً مرفقاً"])} (ربما حُذف).`, 4000);
  return new Blob([await out.save()], { type: "application/pdf" });
}
async function exportPdf(l) { try { const b = await mergedPdf(l); if (await C.download(fname(l) + ".pdf", b)) C.toast("حُفظ ملف PDF."); } catch (e) { C.toast("تعذّر إنشاء ملف PDF: " + e.message, 4000); } }
async function exportWord(l) {
  if (l.scan) return C.toast("هذا الخطاب محفوظ صورة، يمكن تصديره PDF أو تفريغ نصه أولاً.", 4000);
  if (l.atts?.length) C.toast("المرفقات المدمجة تُضم في ملف PDF فقط، وملف Word للخطاب وحده.", 4000);
  const p = docHtml(l, true);
  const fam = (allFonts().find(([v]) => v === l.font)?.[1]) || "Sakkal Majalla";
  const fam2 = fam === "Khalid Art" ? "Sakkal Majalla" : fam;
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escH(l.title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page WordSection1{size:595.3pt 841.9pt;margin:${Math.max(10, 70 + shOf(l) * 28.35).toFixed(1)}pt ${(mgn(l).r * 28.35).toFixed(1)}pt 60pt ${(mgn(l).l * 28.35).toFixed(1)}pt;}div.WordSection1{page:WordSection1;}
body{direction:rtl;font-family:"${fam2}";font-size:${l.size}pt;line-height:${l.lh ? Math.round(l.lh * 100) : 150}%;}p{margin:0 0 ${l.pg ?? 6}pt 0;direction:rtl;}
table{border-collapse:collapse;direction:rtl;}td,th{border:1pt solid #444;padding:4pt 6pt;}th{background:#eef3f3;}</style></head>
<body dir="rtl" lang="AR-SA"><div class="WordSection1" dir="rtl">${arrange(p, l)}</div></body></html>`;
  if (await C.download(fname(l) + ".doc", new Blob(["﻿" + html], { type: "application/msword" }))) C.toast("حُفظ ملف Word.");
}
// الطباعة: صفحات ملف PDF نفسه (الرأس والمرفقات كما في المعاينة) في نافذة طباعة الجهاز،
// ومنها تُختار طابعة الشبكة (واي فاي) أو أي طابعة يعرّفها الجوال (بلوتوث عبر تطبيق الطابعة)، أو الحفظ PDF
async function printLetter(l) {
  if (C.IN_CLAUDE) { C.toast("الطباعة المباشرة غير متاحة هنا، وسيُجهَّز ملف PDF بدلاً منها.", 4000); return exportPdf(l); }
  C.toast("جارٍ تجهيز الخطاب للطباعة…", 2500);
  let pics; try { pics = await pdfPics(new Uint8Array(await (await mergedPdf(l)).arrayBuffer()), 1240); }
  catch (e) { return C.toast("تعذّر تجهيز الطباعة: " + e.message, 4000); }
  const pa = $("#print-area");
  pa.innerHTML = pics.map((u) => `<img class="pr-pg" src="${u}" alt="">`).join("");
  pa.classList.add("pr-pages");
  const st = document.createElement("style"); st.textContent = "@page{size:A4;margin:0}"; document.head.append(st);
  const old = document.title; document.title = fname(l);
  const done = () => { st.remove(); pa.classList.remove("pr-pages"); document.title = old; removeEventListener("afterprint", done); };
  addEventListener("afterprint", done);
  await Promise.all([...pa.querySelectorAll("img")].map((i) => i.decode().catch(() => {})));
  window.print(); setTimeout(() => { if (document.title !== old) done(); }, 60000);
}
async function shareLetter(l) {
  let blob; try { blob = await mergedPdf(l); } catch (e) { return C.toast("تعذّر إنشاء ملف PDF: " + e.message, 4000); }
  const file = new File([blob], fname(l) + ".pdf", { type: "application/pdf" });
  if (!C.IN_CLAUDE && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: l.title || "خطاب" }); return; }
    catch (e) { if (e?.name === "AbortError") return; }
  }
  if (await C.download(file.name, blob)) C.toast("المشاركة غير مدعومة هنا، وحُفظ ملف PDF لإرساله.", 4500);
}

/* ---------------- المعاينة: الخطاب كما سيُطبع، ومنها الإرسال والطباعة ---------------- */
let PV = null, PV_SEQ = 0;
// المعاينة هي ملف PDF نفسه صفحةً صفحة، فلا يختلف شكلها عمّا سيُرسل أو يُطبع
function preview(l) {
  PV = l; const d = $("#ml-doc"); if (d && M.cur === l) l.html = d.innerHTML;
  $("#mlv-title").textContent = l.title || "خطاب دون عنوان";
  const pg = $("#mlv-page"), my = ++PV_SEQ;
  pg.classList.add("mlv-real"); pg.innerHTML = `<p class="mlv-wait">جارٍ تجهيز المعاينة…</p>`;
  $("#mlv").showModal(); fitPreview();
  (async () => {
    try {
      const pdf = await mergedPdf(l); if (my !== PV_SEQ) return;
      const pics = await pdfPics(new Uint8Array(await pdf.arrayBuffer()), 1240); if (my !== PV_SEQ) return;
      pg.innerHTML = pics.map((u, i) => `<img class="mlv-pdfpg" alt="صفحة ${i + 1}" src="${u}">`).join("");
      fitPreview();
    } catch (e) { if (my === PV_SEQ) { pg.innerHTML = `<p class="mlv-wait">تعذّر تجهيز المعاينة: ${escH(e.message)}</p>`; fitPreview(); } }
  })();
}
async function previewAtts(l, pg, A) {
  const { before, after } = attSort(l);
  const block = async (a) => {
    const d = document.createElement("div"); d.className = "mlv-att"; // المرفق يُدمج كما هو دون عنوان أو اسم (طلب المستخدم)
    try {
      if (a.kind === "img") d.insertAdjacentHTML("beforeend", `<img src="${escH(safePic(a.data))}" alt="">`);
      else if (a.kind === "pdf") for (const u of await pdfPics(urlBytes(a.data), 794)) d.insertAdjacentHTML("beforeend", `<img src="${u}" alt="">`);
      else { const r = await attLetter(a); d.insertAdjacentHTML("beforeend", r ? `<div class="mlv-att-l">${pageHtml(r)}</div>` : `<p class="hint">لم يُعثر على الخطاب المرفق.</p>`); }
    } catch { d.insertAdjacentHTML("beforeend", `<p class="hint">تعذّر عرض المرفق.</p>`); }
    return d;
  };
  for (const a of before) A.before(await block(a));
  let last = A; for (const a of after) { const b = await block(a); last.after(b); last = b; }
  await Promise.all([...pg.querySelectorAll("img")].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
  if (PV === l) fitPreview();
}
function fitPreview() {
  const box = $("#mlv-scroll"), pg = $("#mlv-page"); if (!box || !pg) return;
  const k = Math.min(1, (box.clientWidth - 24) / 794);
  pg.style.transform = `scale(${k})`; pg.parentElement.style.height = Math.ceil(Math.max(1123, pg.scrollHeight) * k) + "px"; pg.parentElement.style.width = Math.ceil(794 * k) + "px";
}

/* المرسل إليه من الجهات السابقة: قائمة تظهر تحت خانة المرسل إليه عند الضغط عليها، وتُصفّى بما يُكتب */
function pickRecip(l, r) {
  l.to = { ...r.to }; $("#ml-hon").innerHTML = optsHtml(HONS, l.to.hon, "دون لقب", 1); $("#ml-tail").innerHTML = optsHtml(TAILS, l.to.tail, "دون", 1);
  const n = $("#ml-toname"); n.value = l.to.name; fitSel($("#ml-hon")); fitSel($("#ml-tail")); grow(n);
  if (r.folder && r.folder !== UNCAT) { l.folder = r.folder; syncFolderUI(); }
  queueSave(); C.toast(r.folder && r.folder !== UNCAT ? "وُضعت الجهة في رأس الخطاب، ونُقل الخطاب إلى مجلدها." : "وُضعت الجهة في رأس الخطاب.");
}
function showSugg() {
  const box = $("#ml-sugg"), n = $("#ml-toname"); if (!box || !n || !M.recips?.length) return;
  const q = norm(n.value.trim()), hits = M.recips.map((r, i) => ({ r, i })).filter(({ r }) => !q || norm(r.line).includes(q) || norm(r.folder).includes(q)).slice(0, 12);
  if (!hits.length || (hits.length === 1 && norm(hits[0].r.to.name) === q)) { box.hidden = true; return; }
  box.innerHTML = `<div class="ml-sugg-h">الجهات السابقة</div>` + hits.map(({ r, i }) => `<button type="button" data-rc="${i}" role="option"><b>${escH(r.line)}</b>${r.folder && r.folder !== UNCAT ? `<small>${escH(r.folder)}</small>` : ""}</button>`).join("");
  box.hidden = false;
}
const hideSugg = () => { const b = $("#ml-sugg"); if (b) b.hidden = true; };

/* ---------------- الأحداث ---------------- */
function bind() {
  const dlg = $("#ml"), body = $("#ml-body");
  $("#ml-close").addEventListener("click", async () => { if (await askLeave()) dlg.close(); });
  const back = async () => {
    if (M.view === "review") { if (!(await C.askConfirm("هل تريد إلغاء حفظ الخطابات المقروءة؟", { ok: "إلغاء الحفظ", danger: true }))) return; return drawList(); }
    clearTimeout(M.saveT);
    if (!autoSave() && M.view === "edit") { if (await askLeave()) drawList(); return; }
    const l = M.cur; if (l) save(l).then(drawList); else drawList();
  };
  $("#ml-up").addEventListener("click", back);
  $("#ml-more")?.addEventListener("click", () => { const l = M.cur; if (l) { const d = $("#ml-doc"); if (d) l.html = d.innerHTML; letterMenu(l); } });
  dlg.addEventListener("cancel", (e) => { if (M.view !== "list") { e.preventDefault(); back(); } });
  dlg.addEventListener("close", () => { if (M.cur && (autoSave() || M.view !== "edit")) save(M.cur); });
  body.addEventListener("change", async (e) => {
    const t = e.target, l = M.cur;
    if (t.id === "ml-cam" || t.id === "ml-file") { const fs = [...t.files]; t.value = ""; return importFiles(fs); }
    if (!l) return;
    if (t.id === "ml-attfile") { const fs = [...t.files]; t.value = ""; return attFiles(fs); }
    if (t.id === "ml-fontfile") { const f = t.files[0]; t.value = ""; if (!f) return; const v = await addFont(f); if (!v) return; openEditorKeep(l); $("#ml-font").value = v; setFont(v); return; }
    if (t.id === "ml-font") { if (t.value === "+") { t.value = l.font; return $("#ml-fontfile").click(); } return setFont(t.value); }
    if (t.id === "ml-size") return setSize(+t.value);
    if ((t.id === "ml-hon" || t.id === "ml-tail") && t.value === OTHER) {
      const hon = t.id === "ml-hon", k = hon ? "hon" : "tail", cur = l.to?.[k] || "";
      const v = (await askText(hon ? "اللقب" : "ما بعد اسم المخاطَب", (hon ? HONS : TAILS).includes(cur) ? "" : cur, hon ? "مثال: سعادة الأستاذ" : "مثال: سلمه الله"))?.replace(/\s+/g, " ").trim().slice(0, 40);
      if (v) l.to = { ...l.to, [k]: v };
      t.innerHTML = optsHtml(hon ? HONS : TAILS, l.to?.[k] || "", hon ? "دون لقب" : "دون", 1);
      fitSel(t); grow($("#ml-toname")); return queueSave();
    }
    if (t.id === "ml-hon" || t.id === "ml-tail") { fitSel(t); grow($("#ml-toname")); l.to = { ...l.to, [t.id === "ml-hon" ? "hon" : "tail"]: t.value }; return queueSave(); }
    if (t.id === "ml-toname") return autoFolder(l);
  });
  // المجلد يتبع المرسل إليه ما لم يُغيَّر يدوياً
  function autoFolder(l) {
    if (!(l.folder === UNCAT || (l.auto && l.folder === l.auto))) return;
    const d = detectFolder(l); if (d.folder === UNCAT) return;
    l.folder = d.folder; l.key = d.key; l.auto = d.folder; syncFolderUI(); queueSave(`حُفظ في مجلد «${d.folder}»`);
  }
  body.addEventListener("focusin", (e) => { if (e.target.id === "ml-toname") showSugg(); });
  body.addEventListener("focusout", (e) => { if (e.target.id === "ml-toname") setTimeout(hideSugg, 150); });
  // قائمة الجهات تختفي عند التمرير حتى لا تبقى فوق شريط الأدوات
  document.addEventListener("scroll", (e) => { if (!e.target.closest?.("#ml-sugg")) hideSugg(); }, true);
  // pointerdown حتى لا تفقد الخانة التركيز قبل الاختيار
  body.addEventListener("pointerdown", (e) => { const b = e.target.closest("#ml-sugg [data-rc]"); if (!b) return; e.preventDefault(); const r = M.recips?.[+b.dataset.rc]; hideSugg(); if (r && M.cur) pickRecip(M.cur, r); });
  body.addEventListener("input", (e) => {
    const t = e.target, l = M.cur;
    if (t.id === "ml-q") { M.q = t.value; return drawList(); }
    if (!l) return;
    if (t.id === "ml-doc" || t.closest?.("#ml-doc")) return syncDoc();
    if (t.id === "ml-title") { l.title = t.value.trim(); return queueSave(); }
    if (t.id === "ml-toname") { grow(t); l.to = { ...l.to, name: t.value.trim() }; showSugg(); return queueSave(); }
    if (t.id === "ml-greet") { l.greet = t.value.trim(); return queueSave(); }
    if (t.id === "ml-closing") { l.close = t.value.trim(); return queueSave(); }
    if (t.id === "ml-color") { useRange(); document.execCommand("styleWithCSS", false, true); document.execCommand("foreColor", false, t.value); return syncDoc(); }
    if (t.id === "ml-sigt" || t.id === "ml-sign") {
      const v = t.value.trim(), tt = t.id === "ml-sigt";
      l[tt ? "sigTitle" : "sigName"] = v; localStorage.setItem(tt ? "sigTitle" : "author", v);
      return queueSave();
    }
  });
  // أزرار التنسيق لا تسحب التركيز من الخطاب (يبقى التحديد)
  body.addEventListener("pointerdown", (e) => { if (e.target.closest(".ml-tb button")) e.preventDefault(); });
  document.addEventListener("selectionchange", () => { if (M.cur) keepRange(); });
  body.addEventListener("paste", (e) => {
    if (!e.target.closest?.("#ml-doc")) return;
    const h = e.clipboardData?.getData("text/html"); if (!h) return;
    e.preventDefault(); document.execCommand("insertHTML", false, clean(h)); syncDoc();
  });
  body.addEventListener("click", async (e) => {
    if (e.target.closest("#ml-savenow") && M.cur) { const d = $("#ml-doc"); if (d) M.cur.html = d.innerHTML; await save(M.cur); return C.toast("حُفظت مسودة الخطاب."); }
    const t = e.target;
    const c = t.closest(".ml-tb button[data-c]"); if (c) return cmd(c.dataset.c);
    const sp = t.closest("#ml-doc mark.ml-sp"); if (sp) return spellFix(sp);
    if (t.closest("#ml-attadd")) return addAtt();
    const ap = t.closest("[data-apos]"); if (ap) { const a = M.cur?.atts?.find((x) => x.id === ap.dataset.apos); if (a) { a.pos = a.pos === "before" ? "after" : "before"; drawAtts(); queueSave(); } return; }
    const ad = t.closest("[data-adel]"); if (ad) { const a = M.cur?.atts?.find((x) => x.id === ad.dataset.adel); if (a && (await C.askConfirm(`هل تريد إزالة المرفق «${a.name || "مرفق"}» من هذا الخطاب؟`, { ok: "إزالة", danger: true }))) { M.cur.atts = M.cur.atts.filter((x) => x !== a); drawAtts(); queueSave("أُزيل المرفق"); } return; }
    if (t.closest("#ml-fpick") && M.cur) return pickFolder(M.cur);
    if (t.closest("#ml-blank")) { const l = newLetter(); if (autoSave()) await save(l); return openEditor(l); }
    if (t.closest("#ml-tpl")) return drawTemplates();
    if (t.closest("#ml-head")) return hfDialog(null, true);
    if (t.closest("#ml-fdrop")) {
      const cnt = new Map(); M.list.forEach((l) => cnt.set(l.folder || UNCAT, (cnt.get(l.folder || UNCAT) || 0) + 1));
      const fl = [...cnt.keys()].sort((a, b) => (a === UNCAT) - (b === UNCAT) || (b === CIRC) - (a === CIRC) || cnt.get(b) - cnt.get(a) || a.localeCompare(b, "ar"));
      const v = await sheet("عرض الخطابات", [{ v: "\u0000", t: `كل الخطابات (${M.list.length})`, ic: "mail", on: M.folder === ALL }, ...fl.map((f) => ({ v: f, t: `${f} (${cnt.get(f)})`, ic: f === CIRC ? "megaphone" : "folder", on: f === M.folder }))]);
      if (v == null) return; M.folder = v; return drawList();
    }
    const km = t.closest("[data-more]"); if (km) { const l = M.list.find((x) => x.id === km.dataset.more); if (l) letterMenu(l); return; }
    const tm = t.closest("[data-tmore]");
    if (tm) {
      const tp = M.tpls.find((x) => x.id === tm.dataset.tmore); if (!tp) return;
      const v = await sheet(tp.name || tp.title, [{ v: "use", t: "إنشاء خطاب من النموذج", ic: "pen" }, { v: "ren", t: "تغيير اسم النموذج", ic: "tag" }, { v: "del", t: "حذف النموذج", ic: "trash", danger: true }]);
      if (v === "use") return fromTemplate(tp);
      if (v === "ren") { const n = await askText("اسم النموذج", tp.name); if (n) { tp.name = n; await save(tp); drawTemplates(); } return; }
      if (v === "del" && (await C.askConfirm(`هل تريد حذف النموذج «${tp.name}»؟`, { ok: "حذف", danger: true }))) { await remove(tp); C.toast("حُذف النموذج."); drawTemplates(); }
      return;
    }
    const tc = t.closest("[data-tpl] .ml-card-main");
    if (tc) { const id = tc.parentElement.dataset.tpl, tp = M.tpls.find((x) => x.id === id) || BUILTIN.find((x) => x.id === id); if (tp) return fromTemplate(tp); return; }
    const card = t.closest(".ml-card[data-id] .ml-card-main"); if (card) { const l = M.list.find((x) => x.id === card.parentElement.dataset.id); if (l) openEditor(l); return; }
    if (t.closest("#ml-bk")) return C.onBackup?.();
    if (t.closest("#ml-rsave")) return saveReview();
    if (t.closest("#ml-rcancel")) return back();
    if (t.closest("#ml-ren")) {
      const old = M.folder, nv = await askText("اسم المجلد", old); if (!nv || nv === old) return;
      for (const l of M.list.filter((x) => x.folder === old)) { l.folder = nv; if (l.key) M.learn[l.key] = nv; await db.put("letters", l); }
      for (const k in M.learn) if (M.learn[k] === old) M.learn[k] = nv;
      await db.setMeta("ltrLearn", M.learn); M.folder = nv; C.toast(`غُيّر اسم المجلد إلى «${nv}».`); return drawList();
    }
    if (t.closest("#ml-unclear")) { $("#ml-doc").querySelectorAll("mark.ml-un").forEach((m) => m.replaceWith(...m.childNodes)); $("#ml-unsure").remove(); return syncDoc(); }
    const l = M.cur; if (!l) return;
    const lo = t.closest(".ml-lopt"); if (lo) return lineOpts(lo.dataset.opt);
    if (t.closest("#ml-fill")) { const d = $("#ml-doc"); if (d) l.html = d.innerHTML; if (await fillForm(l)) { autoFolder(l); await save(l); openEditorKeep(l, true); C.toast("عُبّئت الخانات."); } return; }
    if (t.closest("#ml-tr")) { const b = t.closest("#ml-tr"); if (b.disabled) return; b.disabled = true; try { await transcribe(l); } catch (err) { b.disabled = false; C.toast("تعذّر التفريغ: " + err.message, 4000); } return; }
    if (t.closest("#ml-view")) return preview(l);
    if (t.closest("#ml-pdf")) return exportPdf(l);
    if (t.closest("#ml-word")) return exportWord(l);
    if (t.closest("#ml-print")) return printLetter(l);
    if (t.closest("#ml-share")) return shareLetter(l);
    if (t.closest("#ml-circ")) return circularMenu(l);
    if (t.closest("#ml-hf")) return hfDialog(l);
    if (t.closest("#ml-astpl")) return saveAsTpl(l);
    if (t.closest("#ml-dup")) { const d = $("#ml-doc"); if (d) l.html = d.innerHTML; await save(l); return duplicate(l); }
    if (t.closest("#ml-del")) return delLetter(l);
  });
  // أزرار المعاينة
  const v = $("#mlv");
  v.addEventListener("click", (e) => {
    const l = PV; if (e.target.closest("#mlv-close")) return v.close(); if (!l) return;
    if (e.target.closest("#mlv-share")) return shareLetter(l);
    if (e.target.closest("#mlv-print")) { v.close(); return printLetter(l); }
    if (e.target.closest("#mlv-pdf")) return exportPdf(l);
    if (e.target.closest("#mlv-word")) return exportWord(l);
    if (e.target.closest("#mlv-edit")) { v.close(); if (M.cur !== l) openEditor(l); }
  });
  addEventListener("resize", () => { if (v.open) fitPreview(); });
  // تصحيح كلمة مظللة يزيل تظليلها
  body.addEventListener("keyup", () => { const s = getSelection(); const m = s.anchorNode?.parentElement?.closest?.("mark.ml-un"); if (m && $("#ml-doc")?.contains(m)) m.classList.add("ml-un-fixed"); });
}
// إعادة رسم المحرر مع الإبقاء على النص وموضع التمرير
function openEditorKeep(l, fromModel) { const d = $("#ml-doc"); if (d && !fromModel) l.html = d.innerHTML; const sc = $("#ml").scrollTop; openEditor(l); $("#ml").scrollTop = sc; }

export async function openLetters(ctx) {
  if (!C) { C = ctx; bind(); }
  await loadAll();
  $("#ml").showModal();
  if (M.cur) openEditor(M.cur); else { M.folder = ""; M.q = ""; drawList(); }
}
