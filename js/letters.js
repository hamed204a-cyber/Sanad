// «خطاباتي»: كتابة الخطابات وتنظيمها في مجلدات حسب الجهة المرسل إليها — كل شيء محفوظ على الجهاز فقط
import { db } from "./db.js";
import { fileToText, arabicRatio, looksGarbled } from "./extract.js";

let C = null; // أدوات التطبيق: toast, esc, ico, download, askConfirm, IN_CLAUDE, onBackup
const $ = (s, r = document) => r.querySelector(s);
const M = { list: [], cur: null, folder: "", q: "", fonts: [], learn: {}, range: null, saveT: 0, ready: false };
const UNCAT = "بدون تصنيف", CIRC = "التعاميم";

/* ---------------- الخطوط ---------------- */
const FONTS = [
  ["Majalla, 'Sakkal Majalla', serif", "سكّاكل مجلّة"],
  ["'Traditional Arabic', 'Noto Naskh Arabic', 'Amiri', serif", "نسخ تقليدي"],
  ["'Noto Sans Arabic', Tahoma, Arial, sans-serif", "عادي بسيط"],
  ["'Times New Roman', 'Noto Naskh Arabic', serif", "تايمز"],
  ["KhalidArt, Majalla, serif", "خالد الفني"],
];
const SIZES = [12, 14, 16, 18, 20, 24, 28, 32];
const DEF_FONT = FONTS[0][0], DEF_SIZE = 18;
const allFonts = () => [...FONTS, ...M.fonts.map((f) => [`'${f.fam}', Majalla, serif`, f.name])];

async function loadFonts() {
  M.fonts = (await db.getMeta("ltrFonts", [])) || [];
  for (const f of M.fonts) { try { const ff = new FontFace(f.fam, f.data); await ff.load(); document.fonts.add(ff); } catch {} }
}
async function addFont(file) {
  const name = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[_-]+/g, " ").trim().slice(0, 40) || "خط";
  const fam = "ml-" + name.replace(/[^\p{L}\p{N}]+/gu, "-");
  const data = await file.arrayBuffer();
  try { const ff = new FontFace(fam, data.slice(0)); await ff.load(); document.fonts.add(ff); }
  catch { return C.toast("ملف الخط غير صالح، اختر ملف TTF أو OTF", 3500); }
  M.fonts = M.fonts.filter((f) => f.fam !== fam); M.fonts.push({ name, fam, data });
  await db.setMeta("ltrFonts", M.fonts);
  C.toast(`تمت إضافة الخط، «${name}» صار في قائمة الخطوط`);
  return `'${fam}', Majalla, serif`;
}

/* ---------------- التطبيع والمجلدات ---------------- */
const norm = (s) => String(s || "").replace(/[ًٌٍَُِّْـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").replace(/\s+/g, " ").trim().toLowerCase();
const HON = /^(?:إلى\s+|الى\s+)?(?:صاحب\s+السمو\s+الملكي|صاحب\s+السمو|صاحب\s+المعالي|صاحب\s+الفضيلة|صاحبة\s+السمو|معالي|سعادة|سعاده|المكرمة|المكرم|المكرّم|المكرّمة|فضيلة|حضرة|الأستاذة|الأستاذ|الاستاذة|الاستاذ|الدكتورة|الدكتور|السادة|السيدة|السيد|الأخت|الأخ|الاخ|الاخت)(?=[\s/:،.]|$)\s*[/:،.]?\s*/;
const TAIL = /\s*(?:المحترمون|المحترمين|المحترمات|المحترمة|المحترم|حفظه\s+الله|حفظها\s+الله|حفظهم\s+الله|وفقه\s+الله|وفقها\s+الله|سلمه\s+الله|يحفظه\s+الله|رعاه\s+الله|أيده\s+الله|دامت\s+توفيقاته|،|,|\.).*$/;
const ROLE = /^(?:المدير\s+العام|مدير\s+عام|مديرة\s+عام|المدير\s+التنفيذي|مدير\s+تنفيذي|المشرف\s+العام|مشرف\s+عام|نائب\s+المدير\s+العام|مساعد\s+المدير\s+العام|وكيل\s+الوزارة|وكيل|وكيلة|نائب|نائبة|مساعد|مساعدة|مدير|مديرة|المدير|رئيس|رئيسة|الرئيس|مشرف|مشرفة|المشرف|المسؤول|مسؤول|مسؤولة|قائد|قائدة|أمين|امين)(?:\s|$)\s*/;
function entityOf(s) {
  let t = String(s || "").replace(/[‎‏‪-‮]/g, "").replace(TAIL, "").replace(/[\/\\:]+/g, " ").replace(/\s+/g, " ").trim();
  for (let i = 0; i < 4; i++) { const n = t.replace(ROLE, ""); if (n === t) break; t = n.trim(); }
  if (/^لل/.test(t)) t = "ال" + t.slice(2);
  return t.replace(/^(?:في|ب)\s+/, "").trim().slice(0, 70);
}
// الجهة من رأس الخطاب: بعد «سعادة/ المكرم/ معالي…»، والتعاميم مجلد خاص
function detectFolder(text) {
  const lines = String(text || "").split(/\n/).map((l) => l.trim()).filter(Boolean).slice(0, 14);
  const head = norm(lines.join(" "));
  if (/(^|\s)تعميم(\s|$)/.test(norm(lines.slice(0, 6).join(" "))) || /(الي|ل)\s*(جميع|كافه)\s/.test(head)) return { folder: CIRC, key: "" };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/^[-•\s]+/, "");
    const m = l.match(HON); if (!m) continue;
    let rest = l.slice(m[0].length).trim();
    // «سعادة/ فلان» ثم سطر «مدير …»: الوظيفة في السطر التالي أدل على الجهة
    const next = lines[i + 1] || "";
    if (ROLE.test(next.replace(/^[-•\s]+/, ""))) rest = next;
    else if (!rest || rest.replace(TAIL, "").trim().length < 3) rest = next;
    const ent = entityOf(rest);
    if (ent.length >= 3) { const key = norm(ent); return { folder: M.learn[key] || matchFolder(ent), key }; }
  }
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
// سطر المخاطَب كاملاً («سعادة مدير عام … المحترم») من خطاب
function salutationOf(plain) {
  for (const l of String(plain || "").split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 14)) {
    const m = l.match(HON); if (m && entityOf(l.slice(m[0].length)).length >= 3) return l.replace(/\s+/g, " ").slice(0, 160);
  }
  return "";
}
// الجهات اللي أُرسل لها سابقاً: قائمة جاهزة يُختار منها المخاطَب
function recipients(exceptId) {
  const seen = new Map();
  for (const l of M.list) {
    if (l.id === exceptId) continue;
    const s = salutationOf(l.plain); if (!s) continue;
    const k = norm(s); if (!seen.has(k)) seen.set(k, { line: s, folder: l.folder || UNCAT });
  }
  return [...seen.values()].sort((a, b) => a.folder.localeCompare(b.folder, "ar") || a.line.localeCompare(b.line, "ar"));
}
function setRecipient(r) {
  const d = $("#ml-doc"), l = M.cur; if (!d || !l) return;
  const p = [...d.children].slice(0, 12).find((e) => HON.test(e.textContent.trim()));
  const html = `<b>${escH(r.line)}</b>`;
  if (p) { p.innerHTML = html; p.style.textAlign = "right"; } else d.insertAdjacentHTML("afterbegin", `<p style="text-align:right">${html}</p>`);
  if (r.folder && r.folder !== UNCAT) { l.folder = r.folder; const f = $("#ml-folder"); if (f) f.value = r.folder; }
  syncDoc(); C.toast("تم وضع الجهة في رأس الخطاب، ونُقل لمجلدها");
}
function folders() { const s = new Map(); for (const l of M.list) s.set(l.folder || UNCAT, (s.get(l.folder || UNCAT) || 0) + 1); return [...s.keys()]; }
function guessTitle(text) {
  const lines = String(text || "").split(/\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of lines.slice(0, 25)) { const m = l.match(/^(?:الموضوع|الموضوع\s*\/|بشأن|الموضوع:)\s*[:\/]?\s*(.{3,})/); if (m) return m[1].replace(/[.،]+$/, "").slice(0, 90); }
  const body = lines.find((l) => l.length > 12 && !HON.test(l) && !/السلام عليكم|بسم الله|المحترم|^الرقم|^التاريخ|^المشفوعات|المملكة العربية|^وزارة/.test(l));
  return (body || "خطاب بدون عنوان").slice(0, 70);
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
        } else if (!(k === "dir" || k === "align" || (n.tagName === "FONT" && /^(color|face|size)$/.test(k)) || (/^T[DH]$/.test(n.tagName) && /^(colspan|rowspan)$/.test(k)) || (k === "class" && /^ml-(un|tbl)$/.test(a.value)))) n.removeAttribute(a.name);
      }
    }
  };
  walk(t.content);
  return t.innerHTML;
}
const escH = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// أسطر النص المقروء ← فقرات، والكلمات المشكوك فيها مظللة
function linesHtml(lines, merge = true) {
  // أسطر الفقرة الواحدة تُدمج (المتن)، والسطور الخاصة بالقالب تبقى مستقلة
  const special = (raw) => /^(?:السلام عليكم|بسم الله|وتقبلوا|وتقبل|ولكم|والله الموفق|وفق الله|وبالله التوفيق|الموضوع|بشأن|الرقم|التاريخ|المشفوعات|المرفقات|تعميم)/.test(raw) || HON.test(raw) || /(?:المحترم|المحترمين|حفظه الله|وفقه الله)\s*$/.test(raw);
  const paras = []; let cur = null;
  for (const l of lines) {
    if (!l.length) { cur = null; continue; }
    const raw = l.map((w) => w.t).join(" ");
    if (special(raw) || !merge) { paras.push({ ws: l, raw }); cur = null; continue; }
    if (cur) { cur.ws = cur.ws.concat(l); cur.raw += " " + raw; } else { cur = { ws: l, raw, body: true }; paras.push(cur); }
  }
  return paras.map(({ ws, raw }) => {
    let s = ws.map((w) => (w.low ? `<mark class="ml-un">${escH(w.t)}</mark>` : escH(w.t))).join(" ");
    // على القالب الجاهز: المخاطَب والموضوع عريض، والتحية والختام في الوسط، والمتن مضبوط
    let st = "text-align:justify";
    if (/^(?:السلام عليكم|بسم الله|وتقبلوا|وتقبل|ولكم|والله الموفق|وفق الله|وبالله التوفيق)/.test(raw)) st = "text-align:center";
    else if (HON.test(raw) || /(?:المحترم|حفظه الله|وفقه الله)\s*$/.test(raw) || /^(?:الموضوع|بشأن)\s*[:\/]?/.test(raw) || /^تعميم/.test(raw)) { st = "text-align:right"; s = `<b>${s}</b>`; }
    else if (/^(?:الرقم|التاريخ|المشفوعات|المرفقات)/.test(raw)) st = "text-align:right";
    return `<p style="${st}">${s}</p>`;
  }).join("");
}
const textLines = (text) => String(text || "").split("\n").map((l) => (l.trim() ? l.trim().split(/\s+/).map((t) => ({ t, low: false })) : []));
const plainOf = (html) => { const d = document.createElement("div"); d.innerHTML = html; d.querySelectorAll("p,div,li,tr,br,h1,h2,h3,h4").forEach((e) => e.append("\n")); return d.textContent.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim(); };

const STARTER = `<p><b>سعادة / </b>&nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; &nbsp; <b>المحترم</b></p><p style="text-align:center">السلام عليكم ورحمة الله وبركاته، وبعد:</p><p><br></p><p><br></p><p style="text-align:center">وتقبلوا تحياتي وتقديري،،،</p>`;

/* ---------------- التخزين ---------------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
async function loadAll() {
  if (M.ready) return;
  M.list = ((await db.getAll("letters").catch(() => [])) || []).sort((a, b) => b.updated - a.updated);
  M.learn = (await db.getMeta("ltrLearn", {})) || {};
  await loadFonts();
  M.ready = true;
}
async function save(l) {
  l.updated = Date.now(); l.plain = plainOf(l.html);
  await db.put("letters", l);
  M.list = [l, ...M.list.filter((x) => x.id !== l.id)];
}
function newLetter(o = {}) {
  return { id: uid(), title: "", folder: UNCAT, key: "", html: STARTER, font: DEF_FONT, size: DEF_SIZE, sigTitle: localStorage.getItem("sigTitle") || "", sigName: localStorage.getItem("author") || "", created: Date.now(), updated: Date.now(), src: "new", ...o };
}

/* ---------------- الواجهة: القائمة ---------------- */
const fmtDate = (t) => { try { return new Date(t).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "long", year: "numeric" }); } catch { return new Date(t).toISOString().slice(0, 10); } };
const nW = (n, w) => (n === 1 ? w[0] : n === 2 ? w[1] : n >= 3 && n <= 10 ? `${n} ${w[2]}` : `${n} ${w[3]}`);
function setTop(edit) {
  $("#ml-up").hidden = !edit; $("#ml-ttl").hidden = !!edit;
  $("#ml .qz-top").classList.toggle("in-ed", !!edit);
  $("#ml-sub").textContent = edit ? "" : M.list.length ? nW(M.list.length, ["خطاب واحد", "خطابان", "خطابات", "خطاباً"]) : "";
}
function words(q) { return norm(q).split(" ").filter((w) => w.length > 1).map((w) => w.replace(/^(و?ال)(?=.{3})/, "").replace(/(?<=.{3})ه$/, "")); }
function snippet(l, ws) {
  const p = l.plain || (l.scan ? "خطاب محفوظ صورة، افتحه وفرّغه كتابة متى ما احتجت." : ""); if (!ws.length) return escH(p.replace(/\n/g, " ").slice(0, 120));
  const np = norm(p.replace(/\n/g, " ")), i = Math.max(0, np.indexOf(ws.find((w) => np.includes(w)) || "") - 40);
  let s = escH(p.replace(/\n/g, " ").slice(i, i + 150));
  return (i ? "… " : "") + s;
}
function drawList() {
  M.cur = null; setTop(false);
  const ws = words(M.q);
  const cnt = new Map(); M.list.forEach((l) => cnt.set(l.folder || UNCAT, (cnt.get(l.folder || UNCAT) || 0) + 1));
  const fl = [...cnt.keys()].sort((a, b) => (a === UNCAT) - (b === UNCAT) || (b === CIRC) - (a === CIRC) || cnt.get(b) - cnt.get(a) || a.localeCompare(b, "ar"));
  if (M.folder && !cnt.has(M.folder)) M.folder = "";
  const hits = M.list.filter((l) => (!M.folder || (l.folder || UNCAT) === M.folder) && (!ws.length || ws.every((w) => norm(`${l.title} ${l.folder} ${l.plain}`).includes(w))));
  const ic = C.ico;
  $("#ml-body").innerHTML = `
    <div class="ml-new">
      <label class="ml-act"><input type="file" id="ml-cam" accept="image/*" capture="environment" hidden><span class="ml-act-ic">${ic("camera")}</span><b>تصوير خطاب</b><small>يقرأ النص ويجهّزه للتعديل</small></label>
      <label class="ml-act"><input type="file" id="ml-file" accept=".pdf,.docx,.txt,image/*,application/pdf" multiple hidden><span class="ml-act-ic">${ic("upload")}</span><b>رفع ملف</b><small>PDF أو Word أو صور</small></label>
      <button type="button" class="ml-act" id="ml-blank"><span class="ml-act-ic">${ic("pen")}</span><b>خطاب جديد</b><small>صفحة فاضية بالترويسة</small></button>
    </div>
    <div id="ml-prog" class="ml-prog" hidden></div>
    ${M.list.length ? `<input type="search" id="ml-q" class="chk-q ml-q" placeholder="ابحث في خطاباتك بالعنوان أو أي كلمة…" value="${escH(M.q)}" autocomplete="off">
    <div class="ml-folders">${[["", M.list.length, "كل الخطابات"], ...fl.map((f) => [f, cnt.get(f), f])].map(([f, n, t]) => `<button type="button" class="ml-chip${f === M.folder ? " on" : ""}" data-f="${escH(f)}">${f ? ic(f === CIRC ? "megaphone" : "folder") : ""}<span>${escH(t)}</span><small>${n}</small></button>`).join("")}</div>
    ${M.folder && M.folder !== UNCAT ? `<div class="ml-fbar"><span>${ic("folder")} ${escH(M.folder)}</span><button type="button" id="ml-ren" class="link-btn">تغيير اسم المجلد</button></div>` : ""}
    <div class="ml-list">${hits.map((l) => `<button type="button" class="ml-card" data-id="${l.id}"><span class="ml-card-ic">${ic("mail")}</span><span class="ml-card-t"><b>${escH(l.title || "خطاب بدون عنوان")}</b><small>${ic("folder")}<span>${escH(l.folder || UNCAT)}</span><span class="ml-dot">·</span><span>${fmtDate(l.updated)}</span></small><span class="ml-snip">${snippet(l, ws)}</span></span></button>`).join("") || `<p class="hint">ما لقيت خطاب بهذي الكلمات${M.folder ? " في هذا المجلد" : ""}.</p>`}</div>
    <p class="hint small ml-note">${ic("lock")} خطاباتك محفوظة في جهازك فقط، وتدخل في <button type="button" class="link-btn" id="ml-bk">النسخة الاحتياطية</button> للتطبيق.</p>`
    : `<div class="ml-empty">${ic("mail")}<b>ما عندك خطابات للحين</b><p>صوّر خطاب ورقي أو ارفع ملف PDF أو Word، ويصير نموذج جاهز تعدّل عليه. وكل خطاب ينحفظ تلقائياً في مجلد الجهة اللي رايح لها.</p></div>`}`;
  if (M.q) { const q = $("#ml-q"); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
}

/* ---------------- الاستيراد ---------------- */
function prog(msg) { const p = $("#ml-prog"); if (!p) return; p.hidden = !msg; p.innerHTML = msg ? `<span class="ml-spin"></span><span>${escH(msg)}</span>` : ""; }
async function readFile(f, onP) {
  const n = f.name.toLowerCase();
  if (f.type.startsWith("image/") || /\.(jpe?g|png|webp|heic)$/.test(n)) {
    const ocr = await import("./ocr.js");
    return { lines: await ocr.ocrCanvasLines(await ocr.prepareImage(f), onP), src: "ocr" };
  }
  if (n.endsWith(".docx")) {
    if (!window.mammoth) await new Promise((res, rej) => { const s = document.createElement("script"); s.src = new URL("../vendor/mammoth.browser.min.js", import.meta.url).href; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    const r = await window.mammoth.convertToHtml({ arrayBuffer: await f.arrayBuffer() });
    return { html: clean(r.value), src: "docx" };
  }
  if (n.endsWith(".pdf")) {
    let text = ""; try { text = await fileToText(f, onP); } catch {}
    if (text.replace(/\s/g, "").length > 60 && arabicRatio(text) > 0.3 && !looksGarbled(text)) return { lines: textLines(text), src: "pdf", flat: true };
    // ملف مصوّر: قراءة ضوئية صفحة صفحة
    const ocr = await import("./ocr.js");
    const { canvases } = await ocr.pdfPagesToCanvases(f, { maxPages: 6, onProgress: onP });
    const lines = [];
    for (let i = 0; i < canvases.length; i++) lines.push(...(await ocr.ocrCanvasLines(await ocr.prepareImage(canvases[i]), (m) => onP(`صفحة ${i + 1} من ${canvases.length}: ${m}`))), []);
    return { lines, src: "ocr" };
  }
  if (n.endsWith(".doc")) throw new Error("صيغة .doc القديمة غير مدعومة، احفظ الملف بصيغة .docx");
  return { lines: textLines(await f.text()), src: "txt" };
}
async function importFiles(files) {
  files = [...files]; if (!files.length) return;
  const imgs = files.filter((f) => f.type.startsWith("image/"));
  let groups = files.map((f) => [f]);
  let asImage = false;
  if (imgs.length === files.length) {
    const tr = await C.askConfirm("تبي أفرّغ كلام الخطاب كتابة في القالب الجاهز عشان تقدر تعدّل عليه؟", { title: "تفريغ الخطاب", ok: "إيه، فرّغه كتابة", no: "لا، احفظه صورة" });
    if (tr === null) return;
    asImage = !tr;
  }
  if (imgs.length > 1 && imgs.length === files.length) {
    const one = await C.askConfirm(`اخترت ${imgs.length} صور. هل هي صفحات خطاب واحد؟`, { ok: "خطاب واحد", no: "كل صورة خطاب" });
    if (one === null) return;
    if (one) groups = [imgs];
  }
  if (asImage) {
    const made = [];
    for (const g of groups) {
      prog("تجهيز الصورة...");
      const pics = []; for (const f of g) { try { pics.push(await toJpeg(f)); } catch {} }
      if (!pics.length) continue;
      const l = newLetter({ title: "خطاب مصوّر " + fmtDate(Date.now()), html: "", scan: pics, src: "scan" });
      await save(l); made.push(l);
    }
    prog("");
    if (made.length === 1) return openEditor(made[0]);
    M.folder = ""; M.q = ""; drawList(); if (made.length) C.toast(`تم حفظ ${made.length} خطابات مصوّرة`); return;
  }
  const made = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi], tag = groups.length > 1 ? `الخطاب ${gi + 1} من ${groups.length}: ` : "";
    try {
      let lines = [], html = "", src = "", flat = false;
      for (let pi = 0; pi < g.length; pi++) {
        const r = await readFile(g[pi], (m) => prog(tag + (g.length > 1 ? `الصفحة ${pi + 1}: ` : "") + m));
        src = r.src; if (r.html) html += r.html; else { lines.push(...r.lines, []); if (r.flat) flat = true; }
      }
      if (lines.length) html += linesHtml(lines, !flat);
      if (!plainOf(html).trim()) { C.toast(`ما قدرت أقرأ نص من «${g[0].name}»، جرّب صورة أوضح`, 4000); continue; }
      const plain = plainOf(html), d = detectFolder(plain);
      const l = newLetter({ title: guessTitle(plain), folder: d.folder, key: d.key, html, src, auto: d.folder });
      await save(l); made.push(l);
    } catch (e) { C.toast(`تعذّر فتح «${g[0].name}»، ${e.message}`, 4500); }
  }
  prog("");
  if (!made.length) return;
  if (made.length === 1) return openEditor(made[0]);
  const fs = [...new Set(made.map((l) => l.folder))];
  M.folder = ""; M.q = ""; drawList();
  C.toast(`تمت إضافة ${made.length} خطابات، ووُزّعت على ${fs.length === 1 ? "مجلد واحد" : fs.length === 2 ? "مجلدين" : fs.length + " مجلدات"}`, 4000);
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
  const ocr = await import("./ocr.js"), lines = [];
  for (let i = 0; i < l.scan.length; i++) {
    const img = new Image(); img.src = l.scan[i]; await img.decode();
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
    lines.push(...(await ocr.ocrCanvasLines(await ocr.prepareImage(c), (m) => { const b = $("#ml-tr"); if (b) b.textContent = (l.scan.length > 1 ? `الصفحة ${i + 1}: ` : "") + m; })), []);
  }
  const html = linesHtml(lines); if (!plainOf(html).trim()) { C.toast("ما قدرت أقرأ نص واضح من الصورة", 4000); return openEditor(l); }
  const plain = plainOf(html), d = detectFolder(plain);
  l.html = html; l.photo = l.scan; delete l.scan; l.src = "ocr";
  if (/^خطاب مصوّر/.test(l.title)) l.title = guessTitle(plain);
  if (l.folder === UNCAT) { l.folder = d.folder; l.key = d.key; }
  await save(l); openEditor(l); C.toast("تم التفريغ، راجع الكلمات المظللة");
}

/* ---------------- المحرر ---------------- */
const SVG = (d) => `<svg class="sv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TB = [
  ["bold", '<b class="ml-g">غ</b>', "عريض"], ["italic", '<i class="ml-g">م</i>', "مائل"], ["underline", '<u class="ml-g">ت</u>', "تسطير"],
  ["|"],
  ["justifyRight", SVG('<path d="M4 6h16M9 10h11M4 14h16M9 18h11"/>'), "محاذاة لليمين"], ["justifyCenter", SVG('<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>'), "توسيط"],
  ["justifyLeft", SVG('<path d="M4 6h16M4 10h11M4 14h16M4 18h11"/>'), "محاذاة لليسار"], ["justifyFull", SVG('<path d="M4 6h16M4 10h16M4 14h16M4 18h16"/>'), "ضبط"],
  ["|"],
  ["insertOrderedList", SVG('<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 5h1.5v4M4 9h3M4 15.5c0-.8.7-1.5 1.5-1.5S7 14.7 7 15.5c0 1-3 1.5-3 3.5h3"/>'), "قائمة مرقمة"],
  ["insertUnorderedList", SVG('<path d="M10 6h10M10 12h10M10 18h10"/><circle cx="5" cy="6" r="1.3"/><circle cx="5" cy="12" r="1.3"/><circle cx="5" cy="18" r="1.3"/>'), "قائمة نقطية"],
  ["table", SVG('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>'), "إدراج جدول"],
  ["|"],
  ["undo", SVG('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'), "تراجع"], ["redo", SVG('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'), "إعادة"],
];
function edHtml(l) {
  const fo = allFonts(), fs = folders().filter((f) => f !== UNCAT);
  return `<div class="ml-ed">
    <div class="ml-meta">
      ${(() => { const rs = recipients(l.id); M.recips = rs; return rs.length && !l.scan ? `<label>المرسل إليه (من الجهات اللي أرسلت لها سابقاً)<select id="ml-to"><option value="">اختر الجهة…</option>${[...new Set(rs.map((r) => r.folder))].map((f) => `<optgroup label="${escH(f)}">${rs.map((r, i) => (r.folder === f ? `<option value="${i}">${escH(r.line)}</option>` : "")).join("")}</optgroup>`).join("")}</select></label>` : ""; })()}
      <label>عنوان الخطاب<input id="ml-title" type="text" value="${escH(l.title)}" placeholder="مثال: طلب تزويدنا بتقرير الجولة" autocomplete="off"></label>
      <label>المجلد (الجهة المرسل إليها)<input id="ml-folder" type="text" list="ml-fl" value="${escH(l.folder === UNCAT ? "" : l.folder)}" placeholder="${UNCAT}" autocomplete="off"><datalist id="ml-fl">${[CIRC, ...fs.filter((f) => f !== CIRC)].map((f) => `<option value="${escH(f)}">`).join("")}</datalist></label>
    </div>
    ${l.scan ? `<div class="ml-trbox"><span>هذا الخطاب محفوظ صورة. تبي تعدّل عليه؟ أفرّغه لك كتابة في القالب الجاهز.</span><button type="button" id="ml-tr" class="primary">📝 فرّغه كتابة للتعديل</button></div>` : ""}
    <div class="ml-tb no-ico" role="toolbar" aria-label="أدوات التنسيق"${l.scan ? " hidden" : ""}>
      <select id="ml-font" aria-label="الخط">${fo.map(([v, t]) => `<option value="${escH(v)}" style="font-family:${escH(v)}"${v === l.font ? " selected" : ""}>${escH(t)}</option>`).join("")}<option value="+">+ تحميل خط من جهازك…</option></select>
      <select id="ml-size" aria-label="حجم الخط">${SIZES.map((s) => `<option value="${s}"${s === l.size ? " selected" : ""}>${s}</option>`).join("")}</select>
      <label class="ml-color" title="لون الخط"><span class="ml-g" style="border-bottom:3px solid #c0392b">أ</span><input type="color" id="ml-color" value="#1d4f91" aria-label="لون الخط"></label>
      ${TB.map(([c, h, t]) => (c === "|" ? '<span class="ml-sep"></span>' : `<button type="button" data-c="${c}" title="${t}" aria-label="${t}">${h}</button>`)).join("")}
      <input type="file" id="ml-fontfile" accept=".ttf,.otf,.woff,.woff2,font/*" hidden>
    </div>
    ${l.html.includes("ml-un") ? `<p class="ml-unsure" id="ml-unsure"><span>الكلمات المظللة بالأصفر قد تكون قراءتها غير دقيقة، راجعها وصححها.</span><button type="button" class="link-btn" id="ml-unclear">إزالة التظليل</button></p>` : ""}
    <div class="ml-paper-wrap"><div class="ml-paper">
      ${l.scan ? `<div class="ml-scan">${l.scan.map((u) => `<img src="${escH(safePic(u))}" alt="صورة الخطاب">`).join("")}</div>` : `<div id="ml-doc" class="ml-doc" contenteditable="true" dir="rtl" spellcheck="true" style="font-family:${escH(l.font)};font-size:${l.size}px">${l.html}</div>`}
      <div class="ml-sig"><div class="sig-title">${escH(l.sigTitle) || "&nbsp;"}</div><div class="sig-space"></div><div class="sig-name">${escH(l.sigName) || "&nbsp;"}</div></div>
    </div></div>
    <div class="fd-sign-in ml-sign-in"><label>الصفة<input id="ml-sigt" type="text" value="${escH(l.sigTitle)}" placeholder="مثال: مدير إدارة الالتزام" autocomplete="off"></label><label>الاسم<input id="ml-sign" type="text" value="${escH(l.sigName)}" placeholder="اسم من يوقّع الخطاب" autocomplete="name"></label></div>
    <div class="ml-acts">
      <button type="button" id="ml-view" class="primary ml-view">👁️ معاينة الخطاب</button>
      <button type="button" id="ml-share">📤 إرسال إلى</button><button type="button" id="ml-print">🖨️ طباعة</button><button type="button" id="ml-pdf">📄 PDF</button><button type="button" id="ml-word">📝 Word</button>
      <button type="button" id="ml-del" class="ml-del">🗑️ حذف الخطاب</button>
    </div>
    <p class="hint small ml-saved" id="ml-saved">${l.src === "new" ? "" : "يُحفظ تلقائياً أول بأول."}</p>
  </div>`;
}
function openEditor(l) {
  M.cur = l; setTop(true);
  $("#ml-body").innerHTML = edHtml(l);
  $("#ml-body").scrollTop = 0; $("#ml").scrollTop = 0;
  const top = $("#ml .qz-top"); $("#ml").style.setProperty("--ml-top", (top?.offsetHeight || 60) + "px");
  if (!l.title && l.src === "new") setTimeout(() => $("#ml-title")?.focus(), 50);
}
function queueSave(msg = "تم الحفظ") {
  const l = M.cur; if (!l) return;
  clearTimeout(M.saveT);
  M.saveT = setTimeout(async () => { await save(l); const s = $("#ml-saved"); if (s) s.textContent = `${msg} ✓`; }, 450);
}
function syncDoc() { const d = $("#ml-doc"); if (d && M.cur) { M.cur.html = d.innerHTML; queueSave(); } }
function keepRange() { const s = getSelection(), d = $("#ml-doc"); if (s.rangeCount && d && d.contains(s.anchorNode)) M.range = s.getRangeAt(0).cloneRange(); }
function useRange() { const d = $("#ml-doc"); if (!d) return null; d.focus({ preventScroll: true }); const s = getSelection(); if (M.range && d.contains(M.range.startContainer)) { s.removeAllRanges(); s.addRange(M.range); } return s.rangeCount ? s.getRangeAt(0) : null; }
const hasSel = (r) => r && !r.collapsed && $("#ml-doc").contains(r.commonAncestorContainer);
function cmd(c) {
  useRange();
  if (c === "table") {
    const row = (tag) => `<tr>${`<${tag}><br></${tag}>`.repeat(3)}</tr>`;
    document.execCommand("insertHTML", false, `<table class="ml-tbl"><tbody>${row("th")}${row("td")}${row("td")}</tbody></table><p><br></p>`);
  } else { document.execCommand("styleWithCSS", false, /^(bold|italic|underline)$/.test(c) ? false : true); document.execCommand(c, false, null); }
  keepRange(); syncDoc();
}
function setFont(v) {
  const r = useRange();
  if (hasSel(r)) { document.execCommand("styleWithCSS", false, true); document.execCommand("fontName", false, v); syncDoc(); }
  else { M.cur.font = v; $("#ml-doc").style.fontFamily = v; queueSave(); C.toast("تم تغيير خط الخطاب كامل، ولتغيير جزء حدده أولاً"); }
}
function setSize(px) {
  const r = useRange(), d = $("#ml-doc");
  if (hasSel(r)) {
    document.execCommand("styleWithCSS", false, false); document.execCommand("fontSize", false, "7");
    d.querySelectorAll('font[size="7"]').forEach((f) => { const s = document.createElement("span"); s.style.fontSize = px + "px"; s.append(...f.childNodes); f.replaceWith(s); });
    d.querySelectorAll("span").forEach((s) => { if (s.style.fontSize === "xxx-large" || s.style.fontSize === "-webkit-xxx-large") s.style.fontSize = px + "px"; });
    syncDoc();
  } else { M.cur.size = px; d.style.fontSize = px + "px"; queueSave(); C.toast("تم تغيير حجم خط الخطاب كامل، ولتغيير جزء حدده أولاً"); }
}

/* ---------------- التصدير ---------------- */
function docHtml(l, forWord) {
  const d = document.createElement("div"); d.innerHTML = l.scan ? l.scan.map((u) => `<img class="ml-pic" src="${escH(safePic(u))}" alt="">`).join("") : l.html;
  d.querySelectorAll("mark.ml-un").forEach((m) => m.replaceWith(...m.childNodes));
  const sig = (l.sigTitle || l.sigName) ? (forWord
    ? `<p style="margin-top:30pt;text-align:left"><b>${escH(l.sigTitle)}</b></p><p style="text-align:left">&nbsp;</p><p style="text-align:left">${escH(l.sigName)}</p>`
    : `<div class="ml-sig"><div class="sig-title">${escH(l.sigTitle) || "&nbsp;"}</div><div class="sig-space"></div><div class="sig-name">${escH(l.sigName) || "&nbsp;"}</div></div>`) : "";
  return { body: d.innerHTML, sig };
}
const fname = (l) => (l.title || "خطاب").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "خطاب";
async function makePdf(l) {
  const stage = $("#pdf-stage"), { body, sig } = docHtml(l);
  stage.classList.remove("tpl");
  stage.innerHTML = `<div class="ml-print" dir="rtl"><div class="ml-doc" style="font-family:${escH(l.font)};font-size:${l.size}px">${body}</div>${sig}</div>`;
  C.toast("جاري إنشاء ملف PDF...", 8000);
  try {
    const ex = await import("../vendor/export.bundle.js");
    await document.fonts?.ready;
    return await ex.buildPdf(stage.firstElementChild, { onProgress: (m) => C.toast(m, 8000) });
  } finally { stage.innerHTML = ""; }
}
async function exportPdf(l) { try { const b = await makePdf(l); if (await C.download(fname(l) + ".pdf", b)) C.toast("تم حفظ ملف PDF"); } catch (e) { C.toast("تعذّر إنشاء PDF: " + e.message, 4000); } }
async function exportWord(l) {
  if (l.scan) return C.toast("هذا الخطاب صورة، صدّره PDF أو فرّغه كتابة أولاً", 4000);
  const { body, sig } = docHtml(l, true);
  const fam = l.font.split(",")[0].replace(/'/g, "").trim();
  const fam2 = fam === "Majalla" ? "Sakkal Majalla" : fam === "KhalidArt" ? "Sakkal Majalla" : fam;
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${escH(l.title)}</title>
<!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View><w:Zoom>100</w:Zoom></w:WordDocument></xml><![endif]-->
<style>@page WordSection1{size:595.3pt 841.9pt;margin:70pt 56pt 60pt 56pt;}div.WordSection1{page:WordSection1;}
body{direction:rtl;font-family:"${fam2}";font-size:${Math.round(l.size * 0.75)}pt;line-height:150%;}p{margin:0 0 6pt 0;direction:rtl;}
table{border-collapse:collapse;direction:rtl;}td,th{border:1pt solid #444;padding:4pt 6pt;}th{background:#eef3f3;}</style></head>
<body dir="rtl" lang="AR-SA"><div class="WordSection1" dir="rtl">${body}${sig}</div></body></html>`;
  if (await C.download(fname(l) + ".doc", new Blob(["﻿" + html], { type: "application/msword" }))) C.toast("تم حفظ ملف Word");
}
function printLetter(l) {
  if (C.IN_CLAUDE) { C.toast("الطباعة المباشرة غير متاحة هنا، بيتجهز لك ملف PDF", 4000); return exportPdf(l); }
  const { body, sig } = docHtml(l);
  $("#print-area").innerHTML = `<div class="ml-print" dir="rtl"><div class="ml-doc" style="font-family:${escH(l.font)};font-size:${l.size}px">${body}</div>${sig}</div>`;
  const old = document.title; document.title = fname(l);
  window.print(); setTimeout(() => { document.title = old; }, 1000);
}
async function shareLetter(l) {
  let blob; try { blob = await makePdf(l); } catch (e) { return C.toast("تعذّر إنشاء PDF: " + e.message, 4000); }
  const file = new File([blob], fname(l) + ".pdf", { type: "application/pdf" });
  if (!C.IN_CLAUDE && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: l.title || "خطاب" }); return; }
    catch (e) { if (e?.name === "AbortError") return; }
  }
  if (await C.download(file.name, blob)) C.toast("المشاركة غير مدعومة هنا، حُفظ ملف PDF لترسله", 4500);
}

/* ---------------- المعاينة: الخطاب كما سيُطبع، ومنها الإرسال والطباعة ---------------- */
function preview(l) {
  const { body, sig } = docHtml(l);
  $("#mlv-title").textContent = l.title || "خطاب بدون عنوان";
  $("#mlv-page").innerHTML = `<div class="ml-print" dir="rtl"><div class="ml-doc" style="font-family:${escH(l.font)};font-size:${l.size}px">${body}</div>${sig}</div>`;
  const v = $("#mlv"); v.showModal(); fitPreview();
}
function fitPreview() {
  const box = $("#mlv-scroll"), pg = $("#mlv-page"); if (!box || !pg) return;
  const k = Math.min(1, (box.clientWidth - 24) / 794);
  pg.style.transform = `scale(${k})`; pg.parentElement.style.height = Math.ceil(Math.max(1123, pg.scrollHeight) * k) + "px"; pg.parentElement.style.width = Math.ceil(794 * k) + "px";
}

/* ---------------- نافذة إدخال نص بسيطة ---------------- */
function askText(title, val) {
  return new Promise((res) => {
    const d = document.createElement("dialog"); d.className = "confirm-dialog";
    d.innerHTML = `<h3></h3><input type="text" class="ml-ask"><div class="row"><button class="primary" data-v="1">حفظ</button><button data-v="0">إلغاء</button></div>`;
    d.querySelector("h3").textContent = title; const i = d.querySelector("input"); i.value = val || "";
    d.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { d.close(); res(b.dataset.v === "1" ? i.value.trim() : null); } });
    i.addEventListener("keydown", (e) => { if (e.key === "Enter") { d.close(); res(i.value.trim()); } });
    d.addEventListener("cancel", () => res(null)); d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal(); i.select();
  });
}

/* ---------------- الأحداث ---------------- */
function bind() {
  const dlg = $("#ml"), body = $("#ml-body");
  $("#ml-close").addEventListener("click", () => dlg.close());
  const back = () => { clearTimeout(M.saveT); const l = M.cur; if (l) save(l).then(drawList); else drawList(); };
  $("#ml-up").addEventListener("click", back);
  dlg.addEventListener("cancel", (e) => { if (M.cur) { e.preventDefault(); back(); } });
  dlg.addEventListener("close", () => { if (M.cur) save(M.cur); });
  body.addEventListener("change", async (e) => {
    const t = e.target;
    if (t.id === "ml-cam" || t.id === "ml-file") { const fs = [...t.files]; t.value = ""; return importFiles(fs); }
    if (t.id === "ml-fontfile") { const f = t.files[0]; t.value = ""; if (!f) return; const v = await addFont(f); if (!v) return; const l = M.cur; openEditorKeep(l); $("#ml-font").value = v; setFont(v); return; }
    if (t.id === "ml-font") { if (t.value === "+") { t.value = M.cur.font; return $("#ml-fontfile").click(); } return setFont(t.value); }
    if (t.id === "ml-size") return setSize(+t.value);
    if (t.id === "ml-to") { const r = M.recips?.[+t.value]; if (t.value !== "" && r) setRecipient(r); t.value = ""; return; }
    if (t.id === "ml-folder") {
      const v = t.value.trim() || UNCAT, l = M.cur; l.folder = v;
      if (l.key) { M.learn[l.key] = v; db.setMeta("ltrLearn", M.learn); }
      return queueSave("نُقل الخطاب إلى المجلد");
    }
  });
  body.addEventListener("input", (e) => {
    const t = e.target, l = M.cur;
    if (t.id === "ml-q") { M.q = t.value; return drawList(); }
    if (!l) return;
    if (t.id === "ml-doc" || t.closest?.("#ml-doc")) return syncDoc();
    if (t.id === "ml-title") { l.title = t.value.trim(); return queueSave(); }
    if (t.id === "ml-color") { useRange(); document.execCommand("styleWithCSS", false, true); document.execCommand("foreColor", false, t.value); return syncDoc(); }
    if (t.id === "ml-sigt" || t.id === "ml-sign") {
      const v = t.value.trim(), tt = t.id === "ml-sigt";
      l[tt ? "sigTitle" : "sigName"] = v; localStorage.setItem(tt ? "sigTitle" : "author", v);
      $(`#ml-body .ml-sig .${tt ? "sig-title" : "sig-name"}`).textContent = v || " ";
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
    const t = e.target;
    const c = t.closest(".ml-tb button[data-c]"); if (c) return cmd(c.dataset.c);
    if (t.closest("#ml-blank")) { const l = newLetter(); await save(l); return openEditor(l); }
    const ch = t.closest(".ml-chip"); if (ch) { M.folder = ch.dataset.f; return drawList(); }
    const card = t.closest(".ml-card"); if (card) { const l = M.list.find((x) => x.id === card.dataset.id); if (l) openEditor(l); return; }
    if (t.closest("#ml-bk")) return C.onBackup?.();
    if (t.closest("#ml-ren")) {
      const old = M.folder, nv = await askText("اسم المجلد", old); if (!nv || nv === old) return;
      for (const l of M.list.filter((x) => x.folder === old)) { l.folder = nv; if (l.key) M.learn[l.key] = nv; await db.put("letters", l); }
      for (const k in M.learn) if (M.learn[k] === old) M.learn[k] = nv;
      await db.setMeta("ltrLearn", M.learn); M.folder = nv; C.toast(`تم، المجلد صار «${nv}»`); return drawList();
    }
    if (t.closest("#ml-unclear")) { $("#ml-doc").querySelectorAll("mark.ml-un").forEach((m) => m.replaceWith(...m.childNodes)); $("#ml-unsure").remove(); return syncDoc(); }
    const l = M.cur; if (!l) return;
    if (t.closest("#ml-tr")) { const b = t.closest("#ml-tr"); if (b.disabled) return; b.disabled = true; try { await transcribe(l); } catch (err) { b.disabled = false; C.toast("تعذّر التفريغ: " + err.message, 4000); } return; }
    if (t.closest("#ml-view")) { const d = $("#ml-doc"); if (d) l.html = d.innerHTML; return preview(l); }
    if (t.closest("#ml-pdf")) return exportPdf(l);
    if (t.closest("#ml-word")) return exportWord(l);
    if (t.closest("#ml-print")) return printLetter(l);
    if (t.closest("#ml-share")) return shareLetter(l);
    if (t.closest("#ml-del")) {
      if (!(await C.askConfirm(`تحذف خطاب «${l.title || "بدون عنوان"}»؟ ما تقدر ترجعه بعد الحذف.`, { ok: "احذف", danger: true }))) return;
      clearTimeout(M.saveT); await db.del("letters", l.id); M.list = M.list.filter((x) => x.id !== l.id); M.cur = null; C.toast("تم حذف الخطاب"); return drawList();
    }
  });
  // أزرار المعاينة
  const v = $("#mlv");
  v.addEventListener("click", (e) => {
    const l = M.cur; if (e.target.closest("#mlv-close")) return v.close(); if (!l) return;
    if (e.target.closest("#mlv-share")) return shareLetter(l);
    if (e.target.closest("#mlv-print")) { v.close(); return printLetter(l); }
    if (e.target.closest("#mlv-pdf")) return exportPdf(l);
    if (e.target.closest("#mlv-word")) return exportWord(l);
    if (e.target.closest("#mlv-edit")) return v.close();
  });
  addEventListener("resize", () => { if (v.open) fitPreview(); });
  // تصحيح كلمة مظللة يزيل تظليلها
  body.addEventListener("keyup", () => { const s = getSelection(); const m = s.anchorNode?.parentElement?.closest?.("mark.ml-un"); if (m && $("#ml-doc")?.contains(m)) m.classList.add("ml-un-fixed"); });
}
// بعد إضافة خط: إعادة رسم المحرر بالخط الجديد في القائمة مع الإبقاء على النص
function openEditorKeep(l) { const d = $("#ml-doc"); if (d) l.html = d.innerHTML; const sc = $("#ml").scrollTop; openEditor(l); $("#ml").scrollTop = sc; }

export async function openLetters(ctx) {
  if (!C) { C = ctx; bind(); }
  await loadAll();
  $("#ml").showModal();
  if (M.cur) openEditor(M.cur); else drawList();
}
