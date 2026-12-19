import { db } from "./db.js";
import { SearchIndex, splitArticles, highlight, cleanText, tokenize, origMatcher, toWesternDigits, norm as tnorm } from "./text.js";
import { SYSTEM_PROMPT, buildUserPrompt, buildOfflineMemo, verifyRefs, renderMarkdown, articleLabel, relevantExcerpt, bestClause, textParas, anchorClause, penaltyText } from "./legal.js";
import { fileToText, arabicRatio, looksGarbled } from "./extract.js";
import { classify, pinsFor, CATEGORIES } from "./classify.js";
import { annexesFor } from "./annexmap.js";
import { dialect } from "./dialect.js";
import { SCENES, TR_GUIDE } from "./train.js";
import { CHK_SEC } from "./chkdata.js";
import { talk, follow, guard, ambiguous, greeting, articleRef, STARTERS, chatter, intent } from "./chat.js";
import { ico, icoOf, watchIcons } from "./icons.js";
import { GROUPS, FACILITIES, VIOLATIONS, MUNI_CLASSES, SIZES, SAR, computeFine, fineMarkdown, guessViolation, insertFine } from "./fines.js";

import { validOrigIndex, validLibrary, BACKUP_META, BACKUP_PREFS, encodeBackup, decodeBackup, validateBackup } from "./audit.js";

const APP_VERSION = "1.10.50";
// سجل واحد للصفحات والنوافذ والصفحات الداخلية. كل إيماءة تعود خطوة واحدة فقط.
const DLG = { open: [], depth: 0, ok: true, inner: new Map() };
const VW = { current: "search", trail: [] };
const NAV = { level: 0, pending: false, scheduled: false };
try { history.replaceState({ ...(history.state || {}), sanadNav: 0 }, ""); } catch { DLG.ok = false; }
function dlgSteps(d) { return DLG.inner.get(d) || []; }
function dlgInner(d, undo, tag = "") {
  if (!d.open || !DLG.open.includes(d)) return;
  const steps = dlgSteps(d); steps.push({undo, tag}); DLG.inner.set(d, steps); dlgSync();
}
function dlgInnerBack(d) {
  if (DLG.open.at(-1) !== d) return;
  navBackStep(); // الزر الداخلي يعمل حتى إذا تعذر سجل المتصفح
}
function dlgClearInner(d) { DLG.inner.delete(d); dlgSync(); }
function dlgDesired() { return DLG.open.reduce((n,d)=>n+1+dlgSteps(d).length,0); }
function navDesired() { DLG.depth = dlgDesired(); return VW.trail.length + DLG.depth + (TA.pushed ? 1 : 0); }
function viewStep(view) {
  if (view === VW.current) return;
  if (view === "search") VW.trail.length = 0; // زر الرئيسية الصريح يعيد إلى الجذر
  else VW.trail.push({view: VW.current, y: window.scrollY || 0});
  VW.current = view;
  dlgSync();
}
function showAfterDialogs(view) {
  if (!DLG.open.length) return show(view);
  const suspended=DLG.open.map(d=>({d,steps:[...dlgSteps(d)],y:d.scrollTop}));
  const previous={view:VW.current,y:window.scrollY||0,restore:()=>{
    for(const {d,steps,y} of suspended){if(!d.isConnected)continue;d.showModal();if(steps.length)DLG.inner.set(d,steps);d.scrollTop=y;}
    dlgSync();
  }};
  VW.trail.push(previous); VW.current=view;
  for(const {d} of suspended.slice().reverse())d.close();
  show(view,true); dlgSync();
}
function dlgSync() {
  if (!DLG.ok || NAV.pending) return;
  const wanted = navDesired();
  try {
    while (NAV.level < wanted) { history.pushState({ sanadNav: NAV.level + 1 }, ""); NAV.level++; }
    // نؤجل تقليص السجل حتى نهاية الحدث: قد تُغلق نافذة وتفتح أخرى في الحدث نفسه.
    if (NAV.level > wanted && !NAV.scheduled) {
      NAV.scheduled = true;
      queueMicrotask(() => { NAV.scheduled = false; if (NAV.pending || !DLG.ok) return;
        const n = navDesired() - NAV.level;
        if (n < 0) { NAV.pending = true; try { history.go(n); } catch { NAV.pending = false; DLG.ok = false; } }
        else dlgSync();
      });
    }
  } catch { DLG.ok = false; }
}
function unregisterDialog(d) {
  const i = DLG.open.indexOf(d); if (i < 0) return;
  DLG.open.splice(i, 1); DLG.inner.delete(d); dlgSync();
}
function navBackStep() {
  const d = DLG.open.at(-1), inner = d && dlgSteps(d);
  if (d) {
    if (inner?.length) inner.pop().undo();
    else if (d.dispatchEvent(new Event("cancel", {cancelable:true})) && d.open) d.close();
  } else if (TA.pushed) { TA.pushed = false; tilesArrange(false, true); }
  else if (VW.trail.length) {
    const prev = VW.trail.pop(); VW.current = prev.view; show(prev.view,true);
    window.scrollTo({top:prev.y}); prev.restore?.();
  }
  dlgSync();
}
{
  const sm = HTMLDialogElement.prototype.showModal, cl = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = function () {
    sm.call(this);
    if (DLG.open.includes(this)) return;
    DLG.open.push(this);
    if (!this.__dlgL) { this.__dlgL = 1; this.addEventListener("close", () => { if (!this.open) unregisterDialog(this); }); }
    dlgSync();
  };
  HTMLDialogElement.prototype.close = function (...args) { const r = cl.apply(this,args); if (!this.open) unregisterDialog(this); return r; };
  addEventListener("popstate", (event) => {
    const previous = NAV.level;
    NAV.level = Math.max(0, Number(event.state?.sanadNav) || 0);
    if (NAV.pending) { NAV.pending = false; dlgSync(); return; }
    if (NAV.level < previous && navDesired()) navBackStep();
    else dlgSync(); // لا نفتح صفحات منتهية عند زر التقدم
  });
}
// أيقونة المشاركة المتعارف عليها (ثلاث نقاط موصولة)
// تمييز العدد بالعربية: w = [مفرد ١، مثنى ٢، جمع ٣–١٠، مفرد منصوب ١١–٩٩، مفرد ١٠٠ وما فوق]
function nW(n, w, num = String) { n = Number(n) || 0; const m = n % 100;
  if (n === 1) return w[0]; if (n === 2) return w[1];
  return `${num(n)} ${m >= 3 && m <= 10 ? w[2] : m >= 11 ? w[3] : w[4]}`; }
const SHARE_IC = '<svg class="ic-share" viewBox="0 0 24 24" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>';
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const state = {
  docs: new Map(),      // id -> doc
  articles: [],
  byId: new Map(),
  index: new SearchIndex(),
  results: [],          // [{article, score, terms, on}]
  memo: null,           // {id, facts, md, refs, mode, model, createdAt, saved}
  abort: null,
  importQueue: [],
  pending: null,        // استيراد بانتظار الحفظ
  intake: [],           // صفحات الشكوى: [{name, canvas}]
  attachments: [],      // صور الشكوى المرفقة بالمذكرة
  category: null,
};

/* ---------------- أدوات عامة ---------------- */
function toast(msg, ms = 2200) {
  const t = $("#toast");
  // «عنوان، تفصيل» يُعرض سطرين: العنوان بارز والتفصيل تحته
  const [h, ...rest] = String(msg).split("، "); t.textContent = "";
  if (rest.length) { const b = document.createElement("b"), sm = document.createElement("span"); b.textContent = h; sm.textContent = rest.join("، "); t.append(b, sm); t.classList.add("two"); }
  else { t.textContent = msg; t.classList.remove("two"); }
  t.classList.add("show");
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("show"), ms);
}
const settings = {
  get key() { return localStorage.getItem("apiKey") || ""; },
  get model() { return localStorage.getItem("model") || "claude-opus-5-5"; },
  get topk() { return parseInt(localStorage.getItem("topk") || "4", 10); },
};
// صورة مرفقة: يُقبل رابط بيانات الصورة فقط
const safeImg = (u) => (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(String(u || "")) ? u : "");
// رابط خارجي في المكتبة: http/https فقط
const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "")) ? u : "");
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
/* ---- بيئة Claude (عند فتح التطبيق من رابط claude.ai) ---- */
const IN_CLAUDE = typeof window.claude?.use === "function";
const cap = { downloads: null, sample: null };
if (IN_CLAUDE) {
  window.claude.use("downloads").then((d) => { cap.downloads = d; }).catch(() => {});
  window.claude.use("sample").then((s) => { cap.sample = s; updateAiHint(); }).catch(() => {});
}
function askConfirm(msg, o = {}) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "confirm-dialog" + (o.danger ? " danger" : "");
    d.innerHTML = `${o.title ? "<h3></h3>" : ""}<p></p><div class="row"><button class="primary" data-v="1"></button><button data-v="0"></button></div>`;
    if (o.title) d.querySelector("h3").textContent = o.title;
    d.querySelector("p").textContent = msg;
    d.querySelector('[data-v="1"]').textContent = o.ok || "نعم";
    d.querySelector('[data-v="0"]').textContent = o.no || "إلغاء";
    d.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { d.close(); resolve(b.dataset.v === "1"); } });
    // مع زر ثانٍ له معنى (o.no) يكون الخروج بـEsc إلغاءً للعملية كلها (null)
    d.addEventListener("cancel", () => resolve(o.no ? null : false));
    d.addEventListener("close", () => d.remove());
    document.body.appendChild(d); d.showModal();
    if (o.danger) d.querySelector('[data-v="0"]').focus();
  });
}
async function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  if (IN_CLAUDE) {
    const dl = cap.downloads || await window.claude.use("downloads").catch(() => null);
    if (!dl) { toast("الحفظ غير متاح في هذا العرض", 4000); return false; }
    try { await dl.save({ filename: name, data: blob }); return true; }
    catch (e) {
      if (e?.code === "declined") toast("تم إلغاء الحفظ");
      else if (e?.code === "host_unavailable") toast("هذا التطبيق لا يدعم حفظ الملفات هنا، افتح الرابط من المتصفح", 5000);
      else toast("تعذّر الحفظ (" + (e?.code || e?.message || "") + ")", 4000);
      return false;
    }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return true;
}
// المادة برقمها في نظام معيّن (من فهرس «النظام|الرقم»)
function artBy(docId, num) { return state.byKey?.get(docId + "|" + num) || null; }
function shortTitle(t, n = 28) { return t && t.length > n ? t.slice(0, n - 1) + "…" : t || ""; }

/* ---------------- التنقل ---------------- */
function show(view, fromPop) {
  if (!fromPop) viewStep(view);
  // بطاقات الإعدادات المنسدلة ترجع مطوية عند مغادرة الإعدادات
  if (view !== "settings") setSettingsOpen(null);
  document.querySelectorAll(".tabs button").forEach((b) => { const on = b.dataset.view === view; b.classList.toggle("active", on); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", on); });
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === "view-" + view));
  const foot = document.querySelector(".app-foot"); if (foot) foot.hidden = !(view === "search" || view === "settings");
  if (view === "library") renderLibrary();
  if (view === "history") renderHistory();
  if (view === "fines") renderFines();
  if (view === "settings") renderShare();
  try { sessionStorage.setItem("view", view); } catch {}
  window.scrollTo({ top: 0 });
}
document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => show(b.dataset.view)));
// حاسبة الغرامات صارت أيقونة في الرئيسية (لا تبويب)، ومنها زر للرجوع للرئيسية
$("#fn-open").addEventListener("click", () => show("fines"));
document.addEventListener("click", (e) => { if (e.target.closest("[data-home]")) show("search"); });
// الأيقونة الأخيرة تأخذ العرض كاملاً إذا كان عدد الأيقونات الظاهرة فردياً
// مفاتيح «خطاباتي» في الإعدادات (تعمل قبل فتح «خطاباتي» أول مرة)
[["#ltr-show-title", "sanad-ltr-title"], ["#ltr-auto", "sanad-ltr-auto"]].forEach(([id, k]) => { const c = $(id); if (!c) return; c.checked = localStorage.getItem(k) === "1"; c.addEventListener("change", () => localStorage.setItem(k, c.checked ? "1" : "0")); });
const ST_ICO = [["المظهر", "palette"], ["خطاباتي", "mail"], ["أيقونات", "grid"], ["أدوات", "settings"], ["شارك", "share"], ["قفل", "lock"], ["الصياغة", "sparkles"], ["بيانات المفتش", "user"], ["نموذج المذكرة", "image"], ["خط التطبيق", "pen"], ["بدون إنترنت", "wifi"], ["النسخ الاحتياطي", "archive"], ["تثبيت", "download"], ["عن سند", "info"], ["راسلنا", "chat"]];
// قسم إعدادات واحد فقط يبقى مفتوحاً. الانتقال أو الضغط على المفتوح يطوي الكل.
function setSettingsOpen(target) {
  document.querySelectorAll("#view-settings > .card.st-fold").forEach(c=>{
    const open=c===target;
    c.classList.toggle("st-open",open);
    c.querySelector(":scope > .st-h")?.setAttribute("aria-expanded",String(open));
  });
}
// بطاقات الإعدادات: أيقونة صغيرة قبل العنوان، وعنوان البطاقة يفتح محتواها منسدلاً، وترجع مطوية عند الخروج من الإعدادات
document.querySelectorAll("#view-settings > .card").forEach((c) => {
  const h = c.querySelector(":scope > h3"); if (!h) return;
  const ic = ST_ICO.find(([k]) => h.textContent.includes(k))?.[1] || "settings";
  h.innerHTML = `<span class="st-ic">${ico(ic)}</span><span class="st-t">${h.innerHTML}</span>`; h.dataset.ico = "1";
  c.classList.add("st-fold"); h.classList.add("st-h"); h.tabIndex = 0; h.setAttribute("role", "button"); h.setAttribute("aria-expanded", "false");
  const tg = () => {
    const open=!c.classList.contains("st-open");
    setSettingsOpen(open?c:null);
    if(open)requestAnimationFrame(()=>{if(c.classList.contains("st-open"))h.scrollIntoView({block:"nearest",behavior:"instant"});});
  };
  h.addEventListener("click", tg);
  h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tg(); } });
});
// العريضة: البلاطة الأولى دائماً (تتبع الترتيب: أي بلاطة توضع أولاً تمتد)، والباقي يُزدوج، والأخيرة تمتد إن بقيت وحدها
function tilesFix() { const t = [...document.querySelectorAll(".home-tiles .tile")].filter((x) => !x.hidden && !x.classList.contains("tile-off"));
  t.forEach((x) => x.classList.remove("tile-wide")); if (!t.length) return;
  t[0].classList.add("tile-wide"); const rest = t.slice(1); if (rest.length % 2) rest[rest.length - 1].classList.add("tile-wide"); }
// ترتيب الأيقونات بيد المستخدم: وضع ترتيب، تضغط أيقونة ثم أخرى فيتبادلان، والترتيب محفوظ على الجهاز
const TILE_KEY = "sanad-tile-order";
const TILE_OFF = "sanad-tile-off";
// ترحيل تفضيلات الأيقونتين إلى دليل واحد: لا يُخفى إذا كانت إحداهما ظاهرة.
function roundTilePrefs() {
  try {
    const order = JSON.parse(localStorage.getItem(TILE_KEY) || "[]");
    const off = JSON.parse(localStorage.getItem(TILE_OFF) || "[]");
    if (!Array.isArray(order) || !Array.isArray(off)) return;
    const oldAsk = "ask-open", guide = "chk-open", marker = "sanad-round-tile-v1";
    if (localStorage.getItem(marker) && !order.includes(oldAsk) && !off.includes(oldAsk)) return;
    const hideGuide = off.includes(guide), hideAsk = off.includes(oldAsk);
    // الدليل أول أيقونة عريضة عند التحديث، وبقية الترتيب يبقى كما هو.
    const migratedOrder = [guide, ...new Set(order.filter(id => id !== guide && id !== oldAsk))];
    const migratedOff = [...new Set(off.filter(id => id !== guide && id !== oldAsk))];
    if (hideGuide && hideAsk) migratedOff.push(guide);
    if (order.length) localStorage.setItem(TILE_KEY, JSON.stringify(migratedOrder));
    if (off.length) localStorage.setItem(TILE_OFF, JSON.stringify(migratedOff));
    localStorage.setItem(marker, "1");
  } catch {}
}
function tilesOrder() {
  roundTilePrefs();
  // مرة واحدة فقط: تبادل المكانين حتى للترتيب المحفوظ، دون تغيير الإخفاء أو باقي الأيقونات.
  try {
    if (!localStorage.getItem("sanad-fine-device-swap-v1")) {
      const saved=JSON.parse(localStorage.getItem(TILE_KEY)||"[]");
      if(Array.isArray(saved)&&saved.length) {
        const order=[...new Set([...saved,...TILE_DEF.filter(id=>!saved.includes(id))])];
        localStorage.setItem(TILE_KEY,JSON.stringify(order.map(id=>id==="devices-open"?"fn-open":id==="fn-open"?"devices-open":id)));
      }
      localStorage.setItem("sanad-fine-device-swap-v1","1");
    }
  } catch {}
  const box = document.querySelector(".home-tiles"); let ids = [];
  try { ids = JSON.parse(localStorage.getItem(TILE_KEY) || "[]"); } catch {}
  ids.forEach((id) => { const t = document.getElementById(id); if (t && t.parentElement === box) box.appendChild(t); });
  // أيقونة جديدة لم تكن في الترتيب المحفوظ تنتقل لآخر القائمة (لا تبقى أولها وحدها)
  if (ids.length) [...box.querySelectorAll(".tile")].filter((t) => !ids.includes(t.id)).forEach((t) => box.appendChild(t));
}
const TILE_DEF = [...document.querySelectorAll(".home-tiles .tile")].map((t) => t.id);
tilesOrder();
const TA = { on: false, pick: null, pushed: false };
function tilesArrange(on, fromBack) {
  if (TA.on && !on) toast("تم حفظ ترتيب الأيقونات");
  // خطوة في السجل: سحب الرجوع في الجوال يُنهي الترتيب بدل الخروج من الصفحة
  if (on && !TA.on) { TA.pushed = true; dlgSync(); }
  if (!on && TA.pushed) { TA.pushed = false; dlgSync(); }
  TA.on = on; TA.pick?.classList.remove("ta-pick"); TA.pick = null;
  const box = document.querySelector(".home-tiles"); box.classList.toggle("arranging", on);
  const bar = document.querySelector(".tile-arr-bar");
  bar.innerHTML = on ? `<span class="ta-hint">اضغط على الأيقونة لحظة ثم اسحبها إلى مكانها، أو اضغط أيقونتين لتبديل موضعيهما. والتمرير يعمل كالمعتاد، وللخروج اسحب للرجوع أو اضغط خارج الأيقونات.</span><div class="ta-acts"><button type="button" id="ta-done" class="ta-btn ta-done"><svg class="sv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12 5 5 9-10"/></svg>حفظ الترتيب</button><button type="button" id="ta-reset" class="ta-btn ta-reset"><svg class="sv" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7L4 8.6"/><path d="M4 4v4.6h4.6"/></svg>الترتيب الأصلي</button></div>`
    : `<button type="button" id="tile-arr" class="link-btn tile-arr-btn">🔄 ترتيب الأيقونات</button>`;
  if (on) bar.scrollIntoView({ block: "nearest", behavior: "smooth" });
}
function tilesSave() { localStorage.setItem(TILE_KEY, JSON.stringify([...document.querySelectorAll(".home-tiles .tile")].map((t) => t.id))); }
document.querySelector(".home-tiles").addEventListener("click", (e) => {
  // الضغطة المطوّلة أو السحب ينتهيان بنقرة: لا تفتح الأيقونة ولا تُحسب تبديلاً
  if (TA.eat) { TA.eat = false; e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (!TA.on) return;
  const t = e.target.closest(".tile"); e.preventDefault(); e.stopImmediatePropagation(); if (!t) return;
  if (!TA.pick) { TA.pick = t; t.classList.add("ta-pick"); return; }
  if (TA.pick === t) { t.classList.remove("ta-pick"); TA.pick = null; return; }
  const a = TA.pick, b = t, mark = document.createElement("i");
  a.replaceWith(mark); b.replaceWith(a); mark.replaceWith(b);
  a.classList.remove("ta-pick"); TA.pick = null; tilesSave(); tilesFix();
  [a, b].forEach((x) => { x.classList.add("ta-swapped"); setTimeout(() => x.classList.remove("ta-swapped"), 500); });
}, true);
document.querySelector(".tile-arr-bar").addEventListener("click", (e) => {
  if (e.target.closest("#tile-arr")) return tilesArrange(true);
  if (e.target.closest("#ta-done")) return tilesArrange(false);
  if (e.target.closest("#ta-reset")) { localStorage.removeItem(TILE_KEY); TA.pick?.classList.remove("ta-pick"); TA.pick = null; const box = document.querySelector(".home-tiles"); TILE_DEF.forEach((id) => { const t = document.getElementById(id); if (t) box.appendChild(t); }); tilesFix(); toast("أُعيدت الأيقونات إلى ترتيبها الأصلي"); }
});
// كما في الجوال: ضغطة مطوّلة على أيقونة تُدخل وضع الترتيب فتهتز الأيقونات، ثم تُسحب الأيقونة إلى مكانها
{
  const box = document.querySelector(".home-tiles");
  let hold = null, drag = null;
  const tileAt = (x, y) => document.elementsFromPoint(x, y).find((n) => n.classList?.contains("tile") && n.parentElement === box && n !== drag?.el && !n.hidden);
  const place = (e) => { const d = drag; d.el.style.transform = ""; const r = d.el.getBoundingClientRect();
    d.el.style.transform = `translate(${e.clientX - d.ox - r.left}px, ${e.clientY - d.oy - r.top}px) scale(1.06)`; };
  const begin = (el, e) => { const r = el.getBoundingClientRect(); drag = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top, moved: false }; };
  box.addEventListener("contextmenu", (e) => { if (e.target.closest(".tile")) e.preventDefault(); });
  box.addEventListener("pointerdown", (e) => {
    const t = e.target.closest(".tile"); if (!t || (e.pointerType === "mouse" && e.button)) return;
    // السحب يبدأ بعد ضغطة قصيرة ثابتة فقط؛ تحريك الإصبع قبلها تمرير عادي للصفحة
    clearTimeout(hold?.tm);
    hold = { x: e.clientX, y: e.clientY, tm: setTimeout(() => { hold = null; if (!TA.on) tilesArrange(true); navigator.vibrate?.(25); TA.eat = true; begin(t, e); t.classList.add("ta-grab"); }, TA.on ? 280 : 480) };
  });
  document.addEventListener("pointermove", (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) { clearTimeout(hold.tm); hold = null; }
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved) { if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 8) return;
      drag.moved = true; TA.eat = true; TA.pick?.classList.remove("ta-pick"); TA.pick = null; drag.el.classList.add("ta-drag"); }
    const o = tileAt(e.clientX, e.clientY);
    if (o) { const all = [...box.children]; all.indexOf(o) > all.indexOf(drag.el) ? o.after(drag.el) : o.before(drag.el); tilesFix(); }
    place(e);
  });
  const end = () => { clearTimeout(hold?.tm); hold = null; if (!drag) return;
    const d = drag; drag = null; d.el.classList.remove("ta-grab"); if (!d.moved) return;
    d.el.classList.remove("ta-drag"); d.el.style.transform = ""; tilesSave(); tilesFix();
    d.el.classList.add("ta-swapped"); setTimeout(() => d.el.classList.remove("ta-swapped"), 500); setTimeout(() => { TA.eat = false; }, 350); };
  document.addEventListener("pointerup", end); document.addEventListener("pointercancel", end);
  // أثناء السحب لا تتمرر الصفحة
  document.addEventListener("touchmove", (e) => { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });
  // الضغط في أي مكان خارج الأيقونات وشريطها يُنهي الترتيب ويحفظه
  document.addEventListener("click", (e) => { if (TA.on && !e.target.closest(".home-tiles, .tile-arr-bar")) tilesArrange(false); }, true);
}
// إظهار الأيقونات وإخفاؤها من الإعدادات (المخفية بيد المستخدم تأخذ .tile-off، و hidden تبقى لما يخفيه التطبيق نفسه مثل الكاميرا)
const tilesOff = () => { try { return new Set(JSON.parse(localStorage.getItem(TILE_OFF) || "[]")); } catch { return new Set(); } };
function tilesVis() {
  const off = tilesOff();
  document.querySelectorAll(".home-tiles .tile").forEach((t) => t.classList.toggle("tile-off", off.has(t.id)));
  const box = $("#tile-vis"); if (!box) return;
  box.innerHTML = [...document.querySelectorAll(".home-tiles .tile")].filter((t) => !t.hidden || off.has(t.id)).map((t) => `<label class="tv-row"><span class="tv-ic">${t.querySelector(".tile-ic")?.innerHTML || ""}</span><span class="tv-t">${esc(t.querySelector("b")?.textContent || "")}</span><input type="checkbox" class="tv-sw" data-tile="${t.id}"${off.has(t.id) ? "" : " checked"}></label>`).join("");
  tilesFix();
}
$("#tile-vis")?.addEventListener("change", (e) => {
  const c = e.target.closest("[data-tile]"); if (!c) return; const off = tilesOff();
  if (c.checked) off.delete(c.dataset.tile); else off.add(c.dataset.tile);
  localStorage.setItem(TILE_OFF, JSON.stringify([...off])); tilesVis();
  toast(c.checked ? "ستظهر الأيقونة في الصفحة الرئيسية" : "أُخفيت الأيقونة من الصفحة الرئيسية");
});
tilesVis(); new MutationObserver(tilesFix).observe(document.querySelector(".home-tiles"), { attributes: true, subtree: true, attributeFilter: ["hidden"] });

// السحب للأسفل يخفي الأشرطة الثابتة في الأعلى، والسحب للأعلى يعيدها (الصفحة الرئيسية وكل نافذة تتمرر بنفسها)
const HDR = new WeakMap();
// شريط البحث في المكتبة: يأخذ .stuck حين يلتصق بالأعلى (يُلوَّن في المظهر الزجاجي فقط)
const sqwStuck = () => { const q = document.querySelector(".lib-sqw"); if (!q || !q.offsetParent) return; const t = parseFloat(getComputedStyle(q).top) || 0; q.classList.toggle("stuck", scrollY > 0 && q.getBoundingClientRect().top <= t + 1); };
addEventListener("scroll", sqwStuck, { passive: true }); addEventListener("resize", sqwStuck, { passive: true });
document.addEventListener("transitionend", (e) => { if (e.target.classList?.contains("lib-sqw")) sqwStuck(); });
document.addEventListener("scroll", (e) => {
  const tg = e.target === document ? document.documentElement : e.target;
  const host = tg === document.documentElement ? tg : tg.tagName === "DIALOG" ? tg : null; if (!host) return;
  const y = tg.scrollTop, last = HDR.get(tg) ?? y, d = y - last;
  if (Math.abs(d) < 6 && y > 4) return; HDR.set(tg, y);
  host.classList.toggle("hdr-hide", d > 0 && y > 70);
}, { capture: true, passive: true });
document.addEventListener("toggle", (e) => {
  const d = e.target; if (d.tagName !== "DIALOG") return; d.classList.remove("hdr-hide");
  // ارتفاع شريط العنوان: تلتصق تحته الأشرطة الثابتة الأخرى في النافذة
  const top = d.open && d.querySelector(".qz-top"); if (top) requestAnimationFrame(() => d.style.setProperty("--qzh", top.offsetHeight + "px"));
}, true);
document.addEventListener("click", (e) => { if (e.target.closest(".tabs button")) document.documentElement.classList.remove("hdr-hide"); }, true);

function updateNet() {
  const on = navigator.onLine;
  const n = $("#net"), r = OFF.st;
  const ready = r && r.total > 0 && r.have === r.total;
  n.textContent = (on ? "متصل" : "بدون إنترنت") + (ready ? " · جاهز ✓" : r && !on ? " · ناقص" : "");
  n.title = ready ? "التطبيق محفوظ كاملاً على الجهاز ويعمل بدون إنترنت" : r ? `محفوظ ${r.have} من ${r.total} ملف، افتح الإعدادات لإكمال التحميل` : "حالة الاتصال";
  n.classList.toggle("off", !on);
  updateAiHint();
  offlineCard();
}
/* ---- الجاهزية بدون إنترنت: يسأل ملف الخدمة كم ملفاً من ملفات التطبيق محفوظ على الجهاز ---- */
const OFF = { st: null, busy: false, tries: 0, error: false };
function swAsk(t) {
  if (!("serviceWorker" in navigator)) return Promise.resolve(null);
  return new Promise(resolve=>{
    let done=false, port=null;
    const finish=x=>{if(done)return;done=true;clearTimeout(tm);port?.close();resolve(x)};
    // تبدأ المهلة قبل انتظار التسجيل، وليس بعده.
    const tm=setTimeout(()=>finish(null),t==="offline-refill"?180000:8000);
    navigator.serviceWorker.ready.then(reg=>{
      if(done)return;
      const w=navigator.serviceWorker.controller||reg.active;
      if(!w)return finish(null);
      const ch=new MessageChannel();port=ch.port1;
      port.onmessage=e=>finish(e.data);w.postMessage({t},[ch.port2]);
    }).catch(()=>finish(null));
  });
}
async function offlineCheck() {
  const r=await swAsk("offline-status");
  if(!r){OFF.error=true;updateNet();return;}
  OFF.error=false;OFF.st=r;updateNet();
  if(r.have<r.total&&navigator.onLine&&OFF.tries++<6)setTimeout(offlineCheck,5000);
}
const fmtMB = (b) => (b / 1048576).toLocaleString("en-US", { maximumFractionDigits: 1 }) + " ميجابايت";
async function offlineCard() {
  const el = $("#off-status"); if (!el) return;
  const r = OFF.st, btn = $("#off-refill");
  el.innerHTML = !r ? (OFF.error ? "تعذّر فحص الملفات. أعد المحاولة عند توفر الاتصال." : "جاري فحص الملفات المحفوظة…") : r.have === r.total
    ? `<b class="ok">✓ جاهز للعمل بدون إنترنت</b><br>كل ملفات التطبيق محفوظة على الجهاز (${r.total} ملف)، ومعها المكتبة وصور التدريب.`
    : `<b class="no">⚠ محفوظ ${r.have} من ${r.total} ملف</b><br>اتصل بالإنترنت واضغط «إعادة تحميل ملفات التطبيق» قبل الخروج للميدان.`;
  btn.disabled = OFF.busy || !navigator.onLine;
  btn.textContent = OFF.busy ? "جاري التحميل…" : "إعادة تحميل ملفات التطبيق";
  const sz = $("#off-size"); if (!sz || !navigator.storage?.estimate) return;
  try {
    const [e, p] = await Promise.all([navigator.storage.estimate(), navigator.storage.persisted?.() ?? false]);
    sz.textContent = `المساحة المستخدمة: ${fmtMB(e.usage || 0)}${e.quota ? ` من ${fmtMB(e.quota)} متاحة للتطبيق` : ""}. ${p ? "البيانات محمية من المسح التلقائي." : "قد يمسح المتصفح البيانات إذا امتلأت مساحة الجهاز، ثبّت التطبيق على الشاشة الرئيسية لحمايتها، واحتفظ بنسخة احتياطية."}`;
  } catch {}
}
window.addEventListener("online", updateNet);
window.addEventListener("offline", updateNet);

/* ---------------- المكتبة ---------------- */
// وثائق محمية: تُعرض بعنوانها فقط مهما كانت النسخة المحفوظة على الجهاز (حتى لو حُفظت قبل إضافة علامة الحماية)
const LOCKED_DOCS = new Set(["pol-compl"]);
// الأدلة الإرشادية متاحة للبحث والمكتبة والجولة، لا تدخل في التكييف النظامي الآلي.
const GUIDANCE_ONLY = new Set(["guide-mpox", "guide-deaths"]);
async function loadLibrary() {
  let [docs, arts] = await Promise.all([db.getAll("docs"), db.getAll("articles")]);
  for (const d of docs) if (LOCKED_DOCS.has(d.id)) { d.locked = true; d.count = 0; }
  arts = arts.filter((a) => !LOCKED_DOCS.has(a.docId));
  state.docs = new Map(docs.map((d) => [d.id, d]));
  arts.sort((a, b) => (a.docId === b.docId ? a.seq - b.seq : a.docId < b.docId ? -1 : 1));
  state.articles = arts;
  state.byId = new Map(arts.map((a) => [a.id, a]));
  state.byKey = new Map(); for (const a of arts) { const k = a.docId + "|" + a.num; if (!state.byKey.has(k)) state.byKey.set(k, a); }
  state.index.build(arts, new Map(docs.map((d) => [d.id, d.title])));
  $("#lib-empty").hidden = arts.length > 0;
  fillQsScope(docs);
  const nf = (n) => String(n);
  $("#st-laws").textContent = nf(docs.filter((d) => !d.id.startsWith("annex-")).length);
  $("#st-annex").textContent = nf(docs.filter((d) => d.id.startsWith("annex-")).length);
  $("#st-arts").textContent = nf(arts.length);
  if (arts.length) try { localStorage.setItem("sanad-lib-counts", JSON.stringify([$("#st-arts").textContent, $("#st-annex").textContent, $("#st-laws").textContent])); } catch {}
  renderPins(); renderRecent();
}
// منتقي النطاق (اختيار متعدد): يُحدَّد نظام أو أكثر ومرفق أو أكثر ويُبحث فيها وحدها (لا تحديد = الكل).
// يُستعمل لخانة البحث السريع (qs) ولخانة التكييف (ds)، ولكلٍّ اختياره المحفوظ
function scopePicker(px, key, onChange) {
  const el = (n) => $(`#${px}-scope-${n}`);
  try { localStorage.removeItem(key); } catch {}
  const P = { set: new Set(JSON.parse(sessionStorage.getItem(key) || "[]")), wide: false };
  P.fill = (docs) => {
    const axNum = (d) => +(d.id.match(/^annex-(\d+)/)?.[1] || 0);
    const laws = docs.filter((d) => !d.locked && !d.id.startsWith("annex-")).sort((a, b) => a.title.localeCompare(b.title, "ar"));
    const annexes = docs.filter((d) => d.id.startsWith("annex-")).sort((a, b) => axNum(a) - axNum(b) || a.title.localeCompare(b.title, "ar"));
    for (const id of [...P.set]) if (!state.docs.has(id)) P.set.delete(id);
    const item = (d) => `<label class="qs-sc-item"><input type="checkbox" value="${esc(d.id)}"${P.set.has(d.id) ? " checked" : ""}><span>${esc(d.title)}</span></label>`;
    el("list").innerHTML =
      (laws.length ? `<div class="qs-sc-group" data-g="laws"><b>الأنظمة واللوائح والسياسات</b>${laws.map(item).join("")}</div>` : "") +
      (annexes.length ? `<div class="qs-sc-group" data-g="annexes"><b>المرفقات</b>${annexes.map(item).join("")}</div>` : "");
    P.label();
  };
  P.label = () => {
    const n = P.set.size, btn = el("btn"), open = !el("panel").hidden;
    const names = [...P.set].map((id) => state.docs.get(id)?.title || id);
    const txt = !n ? (P.wide ? "البحث في: كل الأنظمة والمرفقات، بالكلمات فقط" : "البحث في: كل الأنظمة والمرفقات")
      : n === 1 ? `البحث في: ${names[0]}`
      : `البحث في ${n} مصادر: ${names.slice(0, 2).join("، ")}${n > 2 ? "…" : ""}`;
    // القائمة مفتوحة: زر «إغلاق» واضح في المكان الذي فُتحت منه
    btn.innerHTML = `<span class="sc-lbl">${esc(txt)}</span>${open ? `<span class="sc-x">${ico("x")}إغلاق</span>` : `<span class="sc-arw">${ico("back", "chev")}</span>`}`;
    el("sum").textContent = !n ? (P.wide ? "بالكلمات فقط، بدون تصنيف المخالفة" : "البحث في كل الأنظمة والمرفقات") : `محدد: ${n} ${n === 1 ? "مصدر" : n === 2 ? "مصدران" : n <= 10 ? "مصادر" : "مصدراً"}`;
    btn.classList.toggle("on", n > 0 || P.wide);
    if (px === "qs") $("#qs-filter")?.classList.toggle("on", n > 0 || P.wide);
    btn.closest(".qs-scope").classList.toggle("open", open);
    el("panel").querySelector(".sc-wide")?.classList.toggle("on", !n && P.wide);
  };
  P.toggle = (open) => {
    el("panel").hidden = !open; el("btn").setAttribute("aria-expanded", String(open)); P.label();
    const r = el("btn").getBoundingClientRect();
    // عند الفتح: تُرفع القائمة لأعلى الشاشة فيظهر «إغلاق» و«تم» معاً؛ وعند الإغلاق يبقى زرها ظاهراً
    if (open && r.bottom + el("panel").offsetHeight > innerHeight - 70) el("btn").scrollIntoView({ block: "start", behavior: "smooth" });
    if (!open && r.top < 70) el("btn").scrollIntoView({ block: "center", behavior: "smooth" });
  };
  P.sync = () => { for (const cb of el("list").querySelectorAll("input")) cb.checked = P.set.has(cb.value); };
  P.save = () => { try { sessionStorage.setItem(key, JSON.stringify([...P.set])); } catch {} P.label(); onChange(); };
  P.only = (ids, wide = false) => { P.set = new Set(ids.filter((id) => state.docs.has(id))); P.wide = wide && !P.set.size; P.sync(); P.save(); };
  P.get = () => (P.set.size ? P.set : null);
  el("btn").addEventListener("click", () => P.toggle(el("panel").hidden));
  el("done").addEventListener("click", () => P.toggle(false));
  el("list").addEventListener("change", (e) => {
    const cb = e.target.closest("input[type=checkbox]"); if (!cb) return;
    if (cb.checked) P.set.add(cb.value); else P.set.delete(cb.value);
    if (P.set.size) P.wide = false;
    P.save();
  });
  el("panel").addEventListener("click", (e) => {
    const b = e.target.closest("[data-sc]"); if (!b) return;
    const g = b.dataset.sc;
    if (g === "none") { P.set.clear(); P.wide = false; }
    else if (g === "wide") { P.set.clear(); P.wide = true; }
    else for (const cb of el("list").querySelectorAll(`[data-g="${g}"] input`)) if (!cb.closest("label").hidden) P.set.add(cb.value);
    P.sync(); P.save();
  });
  el("find").addEventListener("input", (e) => {
    const t = qsNorm(e.target.value.trim());
    for (const l of el("list").querySelectorAll(".qs-sc-item")) l.hidden = !!t && !qsNorm(l.textContent).includes(t);
  });
  return P;
}
function qsNorm(x) { return x.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[ً-ْـ]/g, ""); }
const QS = scopePicker("qs", "qsScope2", () => { if ($("#qs-input").value.trim()) runQuick(); });
const DS = scopePicker("ds", "dsScope", () => { if (state.lastQ && !$("#results-wrap").hidden) $("#btn-search").click(); });
function fillQsScope(docs) { QS.fill(docs); DS.fill(docs.filter((d) => !GUIDANCE_ONLY.has(d.id))); }

async function loadBundled(force = false) {
  try {
    // المكتبة المدمجة تتغير مع إصدار التطبيق فقط: إن كانت مكتوبة لهذا الإصدار فلا داعي لقراءة الملف (3.6 ميجا) عند كل فتح
    if (!force && (await db.getMeta("bundledApp", "")) === APP_VERSION && (await db.getMeta("bundledVersion", 0)) > 0) return false;
    const res = await fetch("data/library.json");
    if (!res.ok) return false;
    const lib = await res.json();
    if (!validLibrary(lib)) return false;
    const have = await db.getMeta("bundledVersion", 0);
    if (!force && have >= lib.version && (await db.getMeta("bundledApp", "")) === APP_VERSION) return false;
    // كتابة كل الوثائق في معاملة واحدة (أسرع بكثير من معاملة لكل وثيقة)
    await db.saveDocuments((lib.docs || []).map((d) => [{ id: d.id, title: d.title, ref: d.ref || "", url: d.url || "", pub: d.pub || "", mode: d.mode || "", note: d.note || "", locked: !!d.locked, source: "bundled", addedAt: Date.now() }, d.articles]));
    await db.setMeta("bundledVersion", lib.version);
    await db.setMeta("bundledApp", APP_VERSION);
    return (lib.docs || []).length;
  } catch { return false; }
}

// وثيقة محمية: داخلية للجهة، فلا تُحمَّل نصوصها في التطبيق ويُدَلّ على مصدرها الرسمي
const LOCK_NOTE = "غير مضمّنة في التطبيق. لتفعيلها: أضف نسختك منها إلى المكتبة من «إضافة نظام» بعنوان يتضمن «سياسة الالتزام»، ويستند إليها التطبيق تلقائياً في مسار الإجراء بالتدريب وإجراءات تحصيل الغرامة.";
// سياسة الالتزام لا يُضمَّن شيء من نصها في التطبيق؛ إن أضافها المستخدم للمكتبة يُستند إليها تلقائياً
const POL_NOTE = "خطوات الإجراء والإثبات وفق «سياسة الالتزام والضبط والإنفاذ» غير مضمّنة في التطبيق. لتفعيلها أضف نسختك منها إلى المكتبة («إضافة نظام»)، ويستند إليها التطبيق تلقائياً.";
const polDoc = () => [...state.docs.values()].find((d) => !d.locked && d.source !== "bundled" && /سياسة\s*الالتزام/.test(d.title));
function polArt(secs) {
  const d = polDoc(); if (!d) return null;
  const arts = state.articles.filter((a) => a.docId === d.id);
  for (const s of secs) {
    const re = new RegExp("(^|[^\\d.\\/-])" + s.replace(/[./]/g, "[./-]") + "(?![\\d])");
    const a = arts.find((x) => re.test(String(x.label || "")) || re.test(x.text)); if (a) return a;
  }
  return arts[0] || null;
}
function renderLibrary() {
  const docs = [...state.docs.values()].sort((a, b) => a.title.localeCompare(b.title, "ar"));
  $("#lib-stats").textContent = `${docs.length} نظام/لائحة · ${nW(state.articles.length, ["مادة واحدة", "مادتان", "مواد", "مادة", "مادة"])}`;
  const box = $("#docs");
  if (!docs.length) { box.innerHTML = `<p class="hint">لا توجد أنظمة بعد. أضفها من الأسفل.</p>`; return; }
  // المرفقات محفوظة صفحةً صفحة (وقد تُجزّأ الصفحة الطويلة: «2 ج1»، «2 ج2»)، فيُعدّ عدد الصفحات لا الأجزاء
  const pages = new Map();
  for (const a of state.articles) { const d = state.docs.get(a.docId); if (d?.mode !== "pages") continue;
    if (!pages.has(a.docId)) pages.set(a.docId, new Set()); pages.get(a.docId).add(String(a.num ?? a.label ?? "").split(" ")[0]); }
  box.innerHTML = docs.map((d) => {
    const n = d.mode === "pages" ? nW(pages.get(d.id)?.size || d.count, ["صفحة واحدة", "صفحتان", "صفحات", "صفحة", "صفحة"]) : nW(d.count, ["مادة واحدة", "مادتان", "مواد", "مادة", "مادة"]);
    // المصدر ظاهر تحت كل وثيقة: الجهة المصدرة، ورابط الملف الذي حُمّل منه إن كان محفوظاً
    const u = safeUrl(d.url), host = u ? new URL(u).hostname.replace(/^www\./, "") : "";
    const src = "", srcLine = d.source !== "bundled" ? "المصدر: ملف أضفته أنت من جهازك"
      : `المصدر: ${esc(d.pub || "وزارة الصحة")}${u ? ` · <a href="${esc(u)}" target="_blank" rel="noopener">حُمّل من ${esc(host)} ↗</a>` : " · رابط التحميل غير محفوظ"}`;
    return `
    <div class="doc-wrap" data-id="${esc(d.id)}">
      <div class="doc-item${d.locked ? " is-lock" : d.id.startsWith("annex-") ? " is-annex" : ""}"><div class="doc-info">
        <div class="doc-t"><b>${esc(d.title)}</b>${d.locked ? ' <span class="chip prot">🔒 محمي</span>' : d.source !== "bundled" ? ' <span class="chip">أضفته أنت</span>' : ""}</div>
        ${d.ref ? `<div class="meta doc-ref">${esc(d.ref).replace(/\u2066(.*?)\u2069/g, '<span class="nw" dir="ltr">$1</span>')}</div>` : ""}
        ${docNote(d) ? `<div class="doc-note">⚠️ ${esc(docNote(d))}</div>` : ""}
        <div class="meta doc-src">${srcLine}</div>
        ${d.locked ? `<div class="doc-lock">${LOCK_NOTE}</div></div>`
          : `<div class="meta doc-n">${n}${src}</div></div>
        <div class="acts"><button data-act="view">المواد</button>${d.url ? `<button data-act="offline" hidden>حفظ بدون إنترنت</button>` : ""}<button data-act="del">حذف</button></div>`}
      </div>
      <div class="doc-arts" hidden></div>
    </div>`; }).join("");
  // خانة البحث تلتصق تحت الشريط العلوي (وتحت التبويبات حين تكون في الأعلى على الشاشات العريضة)
  const tb = document.querySelector(".topbar"), tabs = document.querySelector(".tabs");
  const tabsTop = tabs && getComputedStyle(tabs).position === "sticky" ? tabs.offsetHeight : 0;
  document.documentElement.style.setProperty("--lib-top", ((tb?.offsetHeight || 0) + tabsTop) + "px");
  libFilter();
  syncOfflineBtns();
}
// زر «حفظ الملف كاملاً للعمل بدون إنترنت» في بطاقة الوثيقة: يظهر فقط إن كان للوثيقة ملف في orig/
async function syncOfflineBtns() {
  let map;
  try { map=await origIndex(); } catch { for(const b of document.querySelectorAll("#docs [data-act=offline]")){b.hidden=true;} return; }
  for(const w of document.querySelectorAll("#docs .doc-wrap")){
    const b=w.querySelector('[data-act="offline"]');if(!b)continue;
    const d=state.docs.get(w.dataset.id),local=d?.url&&map[d.url]?"orig/"+map[d.url]:"";
    if(!local){b.hidden=true;continue;}
    b.hidden=false;b.dataset.local=local;
    await origButton(b,local);
  }
}

// بحث المكتبة: يصفّي البطاقات بالاسم والنبذة ورقم المرفق
function libFilter() {
  const q = qsNorm($("#lib-q").value.trim()).replace(/[()«»،,:؛]/g, " ").replace(/\s+/g, " ").trim();
  // جذع تقريبي للكلمة: بلا «ال» وبلا لاحقة الجمع أو التأنيث (المخدرات ← مخدر)
  const stem = (x) => x.replace(/^(وال|بال|لل|ال)/, "").replace(/(ات|ه|ي|ين|ون)$/, "") || x;
  const words = q ? q.split(" ").filter((x) => !/^(ال)?مرفق$/.test(x)).map((x) => /^\d+$/.test(x) ? x : stem(x)) : [];
  const annexOnly = /(^|\s)(ال)?مرفق(\s|$)/.test(q);
  const cards = [...document.querySelectorAll("#docs .doc-wrap")].map((w) => {
    const d = state.docs.get(w.dataset.id) || {}, ax = (d.id || "").match(/^annex-(\d+)/)?.[1];
    return { w, ax, t: qsNorm(d.title || ""), r: qsNorm(d.ref || "") };
  });
  const hit = (c, inRef) => (!annexOnly || c.ax) && words.every((x) => /^\d+$/.test(x)
    ? (c.ax ? c.ax === x : new RegExp(`(^|[^\\d])${x}([^\\d]|$)`).test(c.t))
    : c.t.includes(x) || (inRef && c.r.includes(x)));
  // الاسم أولاً؛ وإن لم يطابق اسمٌ بُحث في النبذة أيضاً (رقم المرسوم أو الجهة)
  const byTitle = cards.some((c) => hit(c, false));
  let n = 0;
  for (const c of cards) { const ok = !q || hit(c, !byTitle); c.w.hidden = !ok; if (ok) n++; }
  const el = $("#lib-qn"); el.hidden = !q;
  el.textContent = n ? nW(n, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"]) : "لا توجد نتيجة مطابقة، جرّب كلمة أخرى.";
}
$("#lib-q").addEventListener("input", libFilter);
$("#docs").addEventListener("click", async (e) => {
  const btn = e.target.closest("button"); const wrap = e.target.closest(".doc-wrap");
  if (!wrap) return;
  const id = wrap.dataset.id;
  if (btn?.dataset.act === "del") {
    if (!(await askConfirm(`سيُحذف «${state.docs.get(id)?.title}» وجميع مواده من هذا الجهاز.`, { title: "هل أنت متأكد من الحذف؟", ok: "نعم، احذف", danger: true }))) return;
    await db.deleteDocument(id); await loadLibrary(); renderLibrary(); toast("تم الحذف");
    return;
  }
  if (btn?.dataset.act === "offline") {
    const local=btn.dataset.local;if(!local)return;
    await origAction(local,state.docs.get(id)?.title||"الأصل",btn);
    return;
  }
  if (btn?.dataset.act === "view") {
    const list = wrap.querySelector(".doc-arts");
    if (!list.hidden) { list.hidden = true; return; }
    const arts = state.articles.filter((a) => a.docId === id);
    list.innerHTML = arts.map((a) => `<div class="a" data-aid="${esc(a.id)}"><b>${esc(articleLabel(a))}</b>، ${esc(a.text.slice(0, 110))}${a.text.length > 110 ? "…" : ""}</div>`).join("");
    list.hidden = false;
    return;
  }
  const art = e.target.closest("[data-aid]");
  if (art) openArticle(state.byId.get(art.dataset.aid));
});

/* ---------------- استيراد الملفات ---------------- */
function setImpStatus(msg, warn = false) { const s = $("#imp-status"); s.textContent = msg; s.classList.toggle("warn", warn); }

$("#imp-file").addEventListener("change", (e) => {
  state.importQueue = [...e.target.files];
  e.target.value = "";
  nextImport();
});

async function nextImport() {
  const file = state.importQueue.shift();
  if (!file) return;
  setImpStatus(`جاري قراءة «${file.name}»...`);
  try {
    const ocr = await import("./ocr.js");
    const prog = (m) => setImpStatus(`«${file.name}»: ${m}`);
    let text;
    if (file.type.startsWith("image/")) {
      text = await ocr.ocrImageFile(file, prog);
    } else {
      text = await fileToText(file, prog);
      if (file.name.toLowerCase().endsWith(".pdf") && (arabicRatio(text) < 0.3 || text.trim().length < 50 || looksGarbled(text))) {
        prog("النص داخل الملف مصوّر أو غير سليم، جاري القراءة الضوئية داخل الجهاز...");
        const r = await ocr.ocrPdf(file, { maxPages: 400, onProgress: prog });
        text = r.text;
      }
    }
    if (text.trim().length < 30) {
      setImpStatus(`لم يُستخرج نص من «${file.name}».`, true);
      return nextImport();
    }
    const title = $("#imp-title").value.trim() || file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ");
    preparePreview(text, title);
  } catch (err) {
    setImpStatus(`تعذّرت قراءة «${file.name}»: ${err.message}`, true);
    nextImport();
  }
}

$("#imp-parse-text").addEventListener("click", () => {
  const text = $("#imp-text").value;
  if (text.trim().length < 20) return toast("الصق نص النظام أولاً");
  preparePreview(text, $("#imp-title").value.trim() || "نظام بدون عنوان");
});

function chunkText(text) {
  const paras = cleanText(text).split(/\n\s*\n|\n(?=\S)/).filter((p) => p.trim());
  const out = []; let buf = "";
  for (const p of paras) {
    if ((buf + "\n" + p).length > 900 && buf) { out.push(buf); buf = p; } else buf = buf ? buf + "\n" + p : p;
  }
  if (buf) out.push(buf);
  return out.map((t, i) => ({ num: i + 1, label: String(i + 1), text: t, chunk: true }));
}

function preparePreview(text, title) {
  let { articles, preamble } = splitArticles(text);
  let chunked = false;
  if (articles.length < 2) { articles = chunkText(text); chunked = true; }
  state.pending = { title, ref: $("#imp-ref").value.trim(), articles, preamble };
  $("#imp-title").value = title;
  $("#imp-summary").innerHTML = chunked
    ? `<span class="hint warn">لم أتعرّف على ترقيم المواد في «${esc(title)}»، فقسّمت النص إلى ${articles.length} مقطعاً. يفضّل أن يبدأ كل سطر مادة بعبارة «المادة ...».</span>`
    : `تم التعرّف على <b>${articles.length}</b> مادة في «${esc(title)}». راجع العناوين ثم احفظ.`;
  $("#imp-list").innerHTML = articles.map((a) => `<li><b>${esc(articleLabel(a))}</b>، ${esc(a.text.slice(0, 90))}…</li>`).join("");
  $("#imp-preview").hidden = false;
  setImpStatus("");
}

$("#imp-save").addEventListener("click", async () => {
  const p = state.pending; if (!p) return;
  const title = $("#imp-title").value.trim() || p.title;
  const existing = [...state.docs.values()].find((d) => d.title === title && !d.locked);
  if (existing && !(await askConfirm(`يوجد نظام بنفس الاسم «${title}». استبداله؟`))) return;
  const id = existing?.id || "u-" + uid();
  await db.saveDocument({ id, title, ref: $("#imp-ref").value.trim() || p.ref, source: "user", addedAt: Date.now() }, p.articles);
  state.pending = null;
  $("#imp-preview").hidden = true; $("#imp-title").value = ""; $("#imp-ref").value = ""; $("#imp-text").value = "";
  await loadLibrary(); renderLibrary();
  toast(`تم حفظ «${title}»`);
  nextImport();
});
$("#imp-cancel").addEventListener("click", () => { state.pending = null; $("#imp-preview").hidden = true; nextImport(); });

/* ---------------- البحث ---------------- */
// التصنيف: الآلي، أو ما اختاره المستخدم يدوياً لهذه الواقعة
function catsFor(text) {
  // سطر «أثناء الجولة…» من قائمة الزيارة يذكر نوع المنشأة (عيادة، مستشفى…)، فلا يدخل في التصنيف؛ يُصنَّف نص البنود فقط
  const body = dialect(text.replace(/^أثناء الجولة التفتيشية[^\n]*\n?/, ""));
  const res = classify(body.trim() ? body : text);
  const f = state.forcedCat && state.forcedText === text.trim() ? CATEGORIES.find((c) => c.id === state.forcedCat) : null;
  if (!f) return res;
  const top = Math.max(4, (res[0]?.score || 0) + 1);
  return [{ id: f.id, name: f.name, annexes: f.annexes, docs: f.docs || [], pins: f.pins || [], score: top, hits: [], clear: true, forced: true, confidence: 1 },
    ...res.filter((r) => r.id !== f.id).map((r) => ({ ...r, clear: false }))];
}

function runSearch(q, append = false, limit = 30) {
  q = dialect(q);
  // النطاق: مصادر محددة (واحد أو أكثر)، أو الكل مع تقديم الأنسب، أو الكل شاملاً بلا أولوية
  const F = DS.get(), wide = !F && DS.wide, inF = (id) => (!F || F.has(id)) && !GUIDANCE_ONLY.has(id);
  if (!append) { state.lastQ = q; state.limit = limit; }
  const cats = catsFor(q);
  // الشامل: كل الوثائق بوزن متساوٍ وعدد نتائج أكبر؛ الافتراضي: كل الوثائق مع تقديم الأنسب لنوع المخالفة
  // مرفقات النشاط، ويُقدَّم منها ما يخص نوع المخالفة الأرجح (مثلاً: التبليغ ← مرفق الأمراض المعدية قبل مرفق المختبر)
  const catAx = new Set(cats[0]?.annexes || []);
  const pref = annexesFor(q).map(String), rk = (x) => { const i = pref.indexOf(String(x)); return i < 0 ? 99 : i; };
  const ax = F ? [...F].filter((id) => id.startsWith("annex-")).map((id) => id.slice(6)).sort((a, b) => (catAx.has(+b) - catAx.has(+a)) || rk(a) - rk(b)).slice(0, 4)
    : annexesFor(q).filter((n) => state.docs.has("annex-" + n)).sort((a, b) => catAx.has(b) - catAx.has(a)).slice(0, 4);
  let boost = null;
  if (!wide) {
    boost = new Map(cats.slice(0, 2).flatMap((c) => [...c.annexes.map((n) => ["annex-" + n, 1.35]), ...c.docs.map((d) => [d, 1.35])]));
    for (const n of ax) boost.set("annex-" + n, 1.7); // المرفق الخاص بالنشاط المذكور في الواقعة
  }
  const legalScope = new Set([...state.docs.keys()].filter(inF));
  let found = state.index.search(q, { limit: wide ? limit * 2 : limit, docIds: legalScope, boostDocs: boost });
  // المواد النظامية الأساسية لنوع المخالفة الأرجح (الحظر والعقوبة) تُقدَّم دائماً
  // الوقائع المحددة المعروفة (صيدلي في صيدليتين، صرف بلا وصفة، إفشاء سر…) ← المادة الحاكمة لها أولاً
  const qx0 = append ? null : qsExpand(q), byId = (id) => artBy(...id.split(":"));
  const exact = qx0 ? [...qx0.targets].map(byId) : [];
  const softArts = qx0 ? [...qx0.soft].map(byId).filter((a) => a && inF(a.docId)) : [];
  const pinned = [...exact, ...pinsFor(cats, q).filter(([doc, num]) => !qx0?.drop.has(doc + ":" + num))
    .map(([doc, num]) => artBy(doc, num))]
    .filter((a, i, arr) => a && inF(a.docId) && arr.indexOf(a) === i);
  // أقرب مادة من كل مرفق مختص بالنشاط (حتى لو لم تتصدر الترتيب العام)
  const picks = [];
  if (!append) for (const [i, n] of ax.slice(0, 3).entries()) {
    const id = "annex-" + n;
    if (!inF(id)) continue;
    // من صفحات المرفق الأقرب: تُقدَّم الصفحة التي فيها بند بعينه يطابق الواقعة
    const ttl = state.docs.get(id)?.title || "";
    const hit = state.index.search(q, { limit: 8, docIds: new Set([id]) })
      .map((h, k) => { const c = bestClause(h.article.text, q, ttl); return { ...h, k, cs: c ? c.s : 0, ok: c && c.s >= c.need ? 1 : 0 }; })
      .sort((a, b) => b.ok - a.ok || b.cs - a.cs || a.k - b.k).slice(0, 2);
    const arts = hit.length ? hit.filter((h, j) => j === 0 || h.score >= hit[0].score * 0.8) : [];
    const list = arts.length ? arts : [{ article: state.articles.find((a) => a.docId === id), terms: [] }];
    for (const [j, h] of list.entries()) if (h.article) picks.push({ article: h.article, score: null, terms: h.terms || [], pinned: true, annex: true, onDef: i < 2 && j === 0 && arts.length > 0 });
  }
  // مرفق نشاط بلا مواد نظامية مثبّتة: تُقترح مادة العقوبة العامة في نظام المؤسسات الصحية الخاصة (غير محددة؛ للمراجعة)
  if (picks.length && cats[0]?.id !== "pharmacy" && !pinned.some((a) => a.docId.startsWith("law-")) && inF("law-phi")) {
    const p21 = artBy("law-phi", 21);
    if (p21) picks.push({ article: p21, score: null, terms: [], pinned: true, penalty: true, onDef: false });
  }
  // مخالفة صيدلية: مادة العقوبة في نظام المنشآت والمستحضرات الصيدلانية (للمراجعة)
  if (!append && cats[0]?.id === "pharmacy" && cats[0].clear && inF("law-pharm")) {
    const p37 = artBy("law-pharm", 37);
    if (p37 && !picks.some((p) => p.article === p37)) picks.push({ article: p37, score: null, terms: [], pinned: true, penalty: true, onDef: false });
  }
  // نوع مخالفة واضح بمرفقات خاصة به (مثل التبليغ ← مرفق الأمراض المعدية/المواليد): أقرب مادة منها إن لم يُلتقط مرفق
  const own = cats[0]?.clear && cats[0].annexes.length && cats[0].annexes.length <= 3 ? cats[0].annexes.map((n) => "annex-" + n).filter((id) => state.docs.has(id) && inF(id)) : [];
  if (!append && own.length && !picks.some((p) => own.includes(p.article.docId))) {
    const h = state.index.search(q, { limit: 1, docIds: new Set(own) })[0];
    if (h) picks.unshift({ article: h.article, score: null, terms: h.terms, pinned: true, annex: true, onDef: true });
  }
  const pinIds = new Set([...pinned.map((a) => a.id)]);
  const all = [...pinned.map((a) => ({ article: a, score: null, terms: [], pinned: true, onDef: true })), ...picks.filter((p) => !pinIds.has(p.article.id) && pinIds.add(p.article.id)),
    ...softArts.filter((a) => !pinIds.has(a.id) && pinIds.add(a.id)).map((a) => ({ article: a, score: null, terms: [], pinned: true, onDef: false, soft: true }))];
  // واقعة محددة بمادتها (مثل صرف دواء بلا وصفة): مرفق النشاط لا يُحدَّد إلا إذا ذُكر ما يخصه (مخدر/مؤثر عقلي…)
  const noAx = !!qx0?.drop.has("annex") && !/مخدر|مؤثر|موثر|منوم|مهدئ|مهدي|ترامادول|كبتاجون|مورفين|عقلي|نفسي/.test(q);
  if (noAx) for (const p of all) if (p.annex) p.onDef = false;
  if (!append && all.length) found = [...all, ...found.filter((r) => !pinIds.has(r.article.id))];
  // ما استُبعد صراحةً لهذه الواقعة (مثل حظر الصرف على الصيدلي في واقعة طبيب) لا يُعرض ولو غير محدد
  if (qx0?.drop.size) found = found.filter((r) => r.pinned || !qx0.drop.has(r.article.docId + ":" + r.article.num));
  if (!append) {
    const k = settings.topk;
    // تحديد الأقرب صلة فقط افتراضياً (حتى لا يتشعب التكييف إلى ما لا يخدم الشكوى)
    const rest = found.filter((r) => !r.pinned);
    const top = rest[0]?.score || 0;
    const used = found.filter((r) => r.pinned && r.onDef).length;
    const restOn = new Set(rest.filter((r, i) => (!exact.length || (i === 0 && r.article.docId.startsWith("annex-") && !noAx)) && i < Math.max(used ? 0 : 1, k - used) && (i === 0 || r.score >= top * 0.6)).map((r) => r.article.id));
    // غير المحدد: لا يُعرض إلا ما ورد فيه لفظ من الواقعة نفسها (لا مرادفه فقط) وكانت صلته قريبة من الأعلى، وبعدد محدود
    let extra = 0;
    const shown = found.filter((r) => {
      if (r.pinned || restOn.has(r.article.id)) return true;
      if (r.exact === 0 || r.score < top * 0.35) return false;
      if (r.nq > 2 && r.exact < 2 && r.score < top * 0.6) return false;
      return ++extra <= 8;
    });
    state.results = shown.map((r) => ({ ...r, on: r.pinned ? !!r.onDef : restOn.has(r.article.id) }));
  } else {
    const have = new Set(state.results.map((r) => r.article.id));
    const add = found.filter((r) => !have.has(r.article.id)).slice(0, 10).map((r, i) => ({ ...r, on: i < 3 }));
    // ما يُضاف من البحث الإضافي يظهر أولاً حتى لا يضيع أسفل القائمة
    state.results = state.results.filter((r) => r.pinned).concat(add, state.results.filter((r) => !r.pinned));
    toast(add.length ? `أُضيفت ${nW(add.length, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"])}` : "لا نتائج جديدة");
  }
  renderResults();
}

$("#btn-search").addEventListener("click", () => {
  const q = $("#facts").value.trim();
  if (!q) return toast("اكتب الواقعة أولاً");
  if (state.loading) return toast("لحظات... جاري تجهيز المكتبة");
  if (!state.articles.length) return toast("المكتبة فارغة، أضف الأنظمة أولاً");
  const bad = factsCheck(q); if (bad) { toast(bad, 4500); $("#facts").focus(); return; }
  runSearch(q);
  showClassification(q);
  $("#results-wrap").hidden = false; $("#ty-home").hidden = true;
  $("#results-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
});
// الواقعة جملة مفهومة لا تقل عن خمس كلمات، وأغلب كلماتها معروفة في المكتبة، حتى يكون التكييف صحيحاً
function factsCheck(q) {
  const words = q.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  if (words.length < 5) return "صِف الواقعة بجملة واضحة لا تقل عن خمس كلمات: من؟ ماذا حدث؟ وأين؟";
  const d = dialect(q), kn = (t) => t.filter((x) => state.index.df(x) > 0).length;
  const raw = tokenize(d), fixed = tokenize(state.index.correct(d)), k1 = kn(raw), k2 = kn(fixed);
  if (!((k1 >= 3 && k1 >= raw.length * 0.6) || (k2 >= 3 && k2 >= fixed.length * 0.85))) return "لم تُفهم الواقعة. اكتبها بكلمات واضحة، مثل: صيدلية تصرف مضادات حيوية دون وصفة طبية";
  return "";
}
// مسح الواقعة يمسح التكييف ونتائجه والمذكرة فوراً، ولا يبقى محفوظاً للعودة (المذكرات المحفوظة تبقى في المحفوظات)
function tyReset() {
  state.results = []; state.category = null; state.sugAnnex = []; state.lastQ = ""; state.forcedCat = null;
  if (!$("#output-wrap").hidden) { state.memo = null; setEditing(false); $("#output").innerHTML = ""; $("#output-wrap").hidden = true; }
  $("#results").innerHTML = ""; $("#results-wrap").hidden = true; $("#cls").hidden = true; $("#cls").innerHTML = "";
  $("#ty-home").hidden = false; resumeSave();
}
$("#facts").addEventListener("input", () => { if (!$("#facts").value.trim() && (state.results.length || !$("#results-wrap").hidden || !$("#cls").hidden || !$("#output-wrap").hidden)) tyReset(); });
$("#ty-home .ty-chips").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  $("#facts").value = b.dataset.q; $("#btn-search").click();
});
$("#scope-note").addEventListener("click", (e) => {
  const d = e.target.closest("[data-scope-doc]"); if (d) { DS.only([d.dataset.scopeDoc]); return; }
  const b = e.target.closest("[data-scope]"); if (!b) return;
  const v = b.dataset.scope;
  DS.only([], v === "__wide");
});
$("#btn-more").addEventListener("click", () => {
  if (!state.lastQ) return;
  const keep = new Map(state.results.map((r) => [r.article.id, r.on])), n = state.results.length;
  runSearch(state.lastQ, false, (state.limit || 30) + 30);
  state.results.forEach((r) => { if (keep.has(r.article.id)) r.on = keep.get(r.article.id); else r.on = false; });
  renderResults();
  toast(state.results.length > n ? `أُضيفت ${nW(state.results.length - n, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"])} (غير محددة)` : "لا توجد نتائج أخرى");
});
$("#btn-extra").addEventListener("click", () => { const q = $("#extra-q").value.trim(); if (q) runSearch(q, true); });
$("#extra-q").addEventListener("keydown", (e) => { if (e.key === "Enter") $("#btn-extra").click(); });

function scopeNote() {
  const F = DS.get();
  const counts = new Map();
  for (const r of state.results) counts.set(r.article.docId, (counts.get(r.article.docId) || 0) + 1);
  const from = [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => `${esc(state.docs.get(id)?.title.replace(/:.*/, "") || id)} (${n})`).join("، ");
  const scope = F ? (F.size === 1 ? "«" + esc(state.docs.get([...F][0])?.title || "") + "» فقط" : `${F.size} مصادر محددة فقط: ` + [...F].map((id) => "«" + esc(state.docs.get(id)?.title.replace(/:.*/, "") || id) + "»").join("، "))
    : DS.wide ? "كل الأنظمة والمرفقات (" + state.docs.size + ")، بالكلمات فقط بدون تصنيف المخالفة"
    : "كل الأنظمة والمرفقات (" + state.docs.size + ")، مع تقديم الأقرب لنوع المخالفة";
  // تنبيه واضح متى حُصر البحث في مصادر محددة، وخاصة إن كانت الواقعة أقرب لمرفق آخر
  const sug = (state.sugAnnex || []).filter((id) => !F?.has(id));
  const off = F && sug.length && !(state.sugAnnex || []).some((id) => F.has(id));
  const warn = F ? `<div class="scope-warn"><b>⚠ البحث محصور في ${F.size === 1 ? "«" + esc(state.docs.get([...F][0])?.title.replace(/:.*/, "") || "") + "»" : F.size + " مصادر"} فقط</b>`
    + `<span>${off ? `واقعتك أقرب إلى «${esc(state.docs.get(sug[0])?.title || "")}»، والمواد المنطبقة قد لا تظهر هنا.` : "قد لا تظهر المواد المنطبقة من الأنظمة والمرفقات الأخرى."}</span>`
    + `<div class="row wrap"><button type="button" class="primary" data-scope="">ابحث في كل الأنظمة والمرفقات</button>${off ? `<button type="button" data-scope-doc="${esc(sug[0])}">ابحث في ${esc(state.docs.get(sug[0])?.title.replace(/:.*/, "") || "")}</button>` : ""}</div></div>` : "";
  $("#scope-note").innerHTML = warn + `<b>نطاق البحث:</b> ${scope}${F ? "" : DS.wide ? ' <button type="button" class="annex" data-scope="">رجوع للبحث العادي</button>' : ' <button type="button" class="annex" data-scope="__wide">بحث بالكلمات فقط</button>'}`
    + (from ? `<div class="muted">النتائج من: ${from}</div>` : "");
}

// شريط «قالب تكييف» الثابت أسفل الشاشة يبيّن عدد المواد المحددة التي ستُبنى عليها المذكرة
function offCount(n) {
  const sm = $("#btn-offline small"); if (sm) sm.textContent = n ? `${nW(n, ["مادة واحدة محددة", "مادتان محددتان", "مواد محددة", "مادة محددة", "مادة محددة"])} · بدون إنترنت` : "حدّد مادة واحدة على الأقل";
}
function renderResults() {
  const box = $("#results");
  const sel = state.results.filter((r) => r.on).length;
  $("#results-meta").textContent = `${nW(state.results.length, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"])} · المحدد ${sel}`;
  offCount(sel);
  scopeNote();
  $("#btn-more").hidden = !state.results.length;
  if (!state.results.length) { box.innerHTML = `<p class="hint">لا توجد مواد مطابقة. جرّب كلمات أخرى أو صياغة أبسط.</p>`; return; }
  box.innerHTML = state.results.map((r, i) => {
    const d = state.docs.get(r.article.docId);
    return `<div class="res ${r.on ? "on" : ""}" data-i="${i}">
      <input type="checkbox" ${r.on ? "checked" : ""} aria-label="اختيار المادة">
      <div class="body">
        <div class="head"><b>${esc(articleLabel(r.article))}</b>${r.annex ? '<span class="tag">المرفق المختص بالنشاط</span>' : r.penalty ? '<span class="tag">مادة العقوبة، راجِعها</span>' : r.soft ? '<span class="tag">للاستئناس</span>' : r.pinned ? '<span class="tag">مادة أساسية</span>' : ""}<span class="doc">${esc(d?.title || "")}</span></div>
        <p class="txt">${highlight(esc(r.article.text), r.terms)}</p>
        <button class="more" type="button">عرض النص كاملاً</button><button class="more sheet" type="button">الورقة</button>${origUrl(r.article) ? `<button class="more orig" type="button">الأصل</button>` : ""}
      </div></div>`;
  }).join("");
  updateAiHint();
}

$("#results").addEventListener("click", (e) => {
  const card = e.target.closest(".res"); if (!card) return;
  const r = state.results[+card.dataset.i];
  if (e.target.classList.contains("orig")) return openOrig(r.article);
  if (e.target.classList.contains("sheet")) return openSheet(r.article, r.terms, "", $("#facts").value.trim());
  if (e.target.classList.contains("more")) { card.classList.toggle("open"); e.target.textContent = card.classList.contains("open") ? "إخفاء" : "عرض النص كاملاً"; return; }
  r.on = e.target.matches("input") ? e.target.checked : !r.on;
  card.classList.toggle("on", r.on);
  card.querySelector("input").checked = r.on;
  $("#results-meta").textContent = `${nW(state.results.length, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"])} · المحدد ${state.results.filter((x) => x.on).length}`;
  offCount(state.results.filter((x) => x.on).length);
});

function selectedRefs() {
  return state.results.filter((r) => r.on).map((r, i) => ({ ref: "R" + (i + 1), article: r.article, hint: r.hint || "" }));
}

function updateAiHint() {
  const h = $("#ai-hint"), b = $("#btn-ai");
  if (!h) return;
  if (cap.sample) { h.textContent = "عبر حسابك في Claude (مجاني أو مدفوع، ضمن حدود خطتك)، ستُرسل الواقعة والمواد المحددة فقط (يُطلب إذنك أول مرة)."; b.disabled = false; return; }
  if (!settings.key) {
    b.querySelector("b").textContent = "صياغة مجانية"; b.querySelector("small").textContent = "عبر Claude · مذكرة نظامية";
    h.textContent = navigator.onLine ? "ينسخ التطبيق الطلب ويفتح Claude: الصقه هناك، ثم انسخ الرد والصقه هنا واضغط «اعتماد الرد»." : "لا يوجد اتصال بالإنترنت، استخدم القالب الآن.";
    b.disabled = !navigator.onLine; return;
  }
  b.querySelector("b").textContent = "صياغة بالذكاء الاصطناعي"; b.querySelector("small").textContent = "مذكرة بصياغة نظامية";
  if (!navigator.onLine) { h.textContent = "لا يوجد اتصال بالإنترنت، استخدم القالب الآن، وأعد الصياغة عند الاتصال."; b.disabled = true; }
  else { h.textContent = "ستُرسل الواقعة والمواد المحددة فقط."; b.disabled = false; }
}

/* ---------------- المذكرة ---------------- */
function snapshotRefs(refs) {
  return refs.map((r) => {
    const d = state.docs.get(r.article.docId) || {};
    return { ref: r.ref, articleId: r.article.id, docTitle: d.title || "", docRef: d.ref || "", label: r.article.label, unit: r.article.unit || "", hint: r.hint || "", chunk: !!r.article.chunk, page: !!r.article.page, pagesRef: r.article.pagesRef || "", text: r.article.text };
  });
}
function refMapFrom(snap) {
  return new Map(snap.map((s) => [s.ref, { ...s, title: `${articleLabel(s)}، ${s.docTitle}`, short: `${articleLabel(s).replace("المادة", "م")} · ${shortTitle(s.docTitle, 22)}` }]));
}

function renderMemo(streaming = false) {
  const m = state.memo; if (!m) return;
  const out = $("#output");
  out.innerHTML = renderMarkdown(m.md, refMapFrom(m.refs));
  out.classList.toggle("cursor", streaming);
  $("#out-meta").textContent = (m.mode === "ai" ? "صياغة: " + m.model : "قالب بدون إنترنت") + (m.saved ? " · محفوظة" : "");
  renderEvidence();
}

function showVerify() {
  const m = state.memo, v = $("#verify");
  if (!m || m.mode !== "ai") { v.hidden = true; return; }
  const r = verifyRefs(m.md, m.refs);
  v.hidden = false;
  if (r.unknown.length) {
    v.className = "verify bad";
    v.textContent = `⚠ تحذير: وردت إحالات غير موجودة ضمن المواد المرسلة (${r.unknown.join("، ")}). لا تعتمد عليها قبل التحقق.`;
  } else if (!r.used.length) {
    v.className = "verify bad";
    v.textContent = "⚠ لم تتضمن المذكرة إحالات موثقة إلى المواد. راجعها بعناية.";
  } else {
    v.className = "verify";
    v.textContent = `✓ تحقّق آلي: جميع الإحالات (${r.used.length}) تطابق مواد موجودة فعلاً في المكتبة.` + (r.unused.length ? ` لم يُستند إلى: ${r.unused.join("، ")}.` : "");
  }
}

function startMemo(mode, refs) {
  const facts = $("#facts").value.trim();
  state.memo = { id: uid(), facts, md: "", refs: snapshotRefs(refs), mode, model: mode === "ai" ? settings.model : "", createdAt: Date.now(), saved: false,
    attachments: $("#cmp-attach")?.checked ? state.attachments.slice() : [], category: state.category?.name || "",
    ...facMemo(), evidence: [] };
  setEditing(false);
  $("#output-wrap").hidden = false;
  $("#verify").hidden = true;
  $("#output-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
  initFine(facts);
  return facts;
}

/* ---------------- حاسبة الغرامات (صفحة مستقلة) ---------------- */
const fn = { group: "", q: "", open: "", opts: {}, basket: (() => { try { const b = JSON.parse(localStorage.getItem("fnBasket") || "[]"); return Array.isArray(b) ? b : []; } catch { return []; } })() };
const fnNorm = (t) => (t || "").replace(/[ً-ْـ]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
const fnRange = (r) => r.review ? "يحتاج تحققاً" : r.conditional ? `قيمة محتملة: ${SAR(r.exact)} ريال` : r.exact != null ? `${SAR(r.exact)} ريال (استرشادي)`
  : r.max ? (r.min ? `${SAR(r.min)} – ${SAR(r.max)} ريال` : `حتى ${SAR(r.max)} ريال`) : "إجراء، بلا غرامة";
$("#fn-groups").innerHTML = [`<button data-g="" class="on">الكل</button>`, ...GROUPS.map((g) => `<button data-g="${g.id}">${esc(g.short)}</button>`)].join("");
$("#fn-groups").addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  fn.group = b.dataset.g; $("#fn-groups").querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); renderFines();
});
$("#fn-q").addEventListener("input", (e) => { fn.q = e.target.value; renderFines(); });
function fnDefaults(v) {
  if (v.kind === "muni") return { cls: 2, size: "l", count: 1, times: 1 };
  if (v.kind === "phi20") return { facility: "" };
  if (v.subs) return { sub: 0 };
  return {};
}
function fnInputs(v, o) {
  const sel = (k, opts, lab) => `<label class="hint">${lab}<select data-k="${k}">${opts.map(([val, t]) => `<option value="${val}"${String(o[k]) === String(val) ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
  if (v.kind === "phi20") return sel("facility", [["", "— اختر نوع المنشأة —"], ...FACILITIES.map((f) => [f.id, f.name])], "نوع المنشأة");
  if (v.kind === "muni") return `<div class="fn-grid">${sel("cls", MUNI_CLASSES.map((c) => [c.n, c.name]), "تصنيف البلدية")}${sel("size", SIZES.map((x) => [x.id, `${x.name} (${x.pct}%)`]), "حجم المنشأة")}
    <label class="hint">العدد (${esc(v.unit)})<input type="number" min="1" max="100000" step="1" data-k="count" value="${esc(o.count)}"></label>
    ${sel("times", v.grave ? [[1, "أول مرة"], [2, "تكرار"]] : [[1, "أول مرة"], [2, "المرة الثانية"], [3, "المرة الثالثة فأكثر"]], "مرات الارتكاب")}</div>
    <p class="hint small">${esc(MUNI_CLASSES[Math.max(1,Math.min(5,Math.floor(+o.cls||2)))-1].hint)}</p>`;
  if (v.subs) return sel("sub", v.subs.map((t, i) => [i, t]), "الفعل المرتكب");
  return "";
}
function fnBody(v) {
  const o = fn.opts[v.id] ||= fnDefaults(v), r = computeFine(v.id, o);
  const res = r.need ? `<p class="fn-need">اختر نوع المنشأة لعرض الغرامة.</p>`
    : `<div class="fn-amount"><span>${r.review ? "الحساب معلّق" : r.conditional ? "قيمة مشروطة" : "قيمة مرجعية استرشادية"}</span><b>${fnRange(r)}</b>${r.prison ? `<em>و/أو ${esc(r.prison)}</em>` : ""}</div>
      <ul class="fn-lines">${r.lines.map((l) => `<li${l.startsWith("  ") ? ' class="sub"' : ""}>${esc(l.trim())}</li>`).join("")}</ul>`;
  return `<div class="fn-body">${fnInputs(v, o)}${res}
    <p class="fn-src"><b>السند:</b> ${esc(r.src)}<br><b>الجهة المختصة:</b> ${esc(r.body)}</p>
    <div class="row wrap"><button class="primary" data-act="add"${r.need || r.review ? " disabled" : ""}>＋ اجمعها مع مخالفات أخرى</button>${state.memo ? `<button data-act="memo"${r.need || r.review ? " disabled" : ""}>إدراج في المذكرة</button>` : ""}</div></div>`;
}
function renderFines() {
  const q = fnNorm(fn.q).trim().split(/\s+/).filter((w) => w.length > 1);
  const list = VIOLATIONS.filter((v) => (!fn.group || v.group === fn.group) && (!q.length || q.every((w) => fnNorm(`${v.name} ${v.code} ${v.words || ""} ${(v.subs || []).join(" ")}`).includes(w))));
  const html = GROUPS.filter((g) => list.some((v) => v.group === g.id)).map((g) => `<div class="card fn-group"><h3>${esc(g.name)}</h3>${
    list.filter((v) => v.group === g.id).map((v) => {
      const r = computeFine(v.id, fn.opts[v.id] || fnDefaults(v));
      const tag = v.kind === "phi20" ? "حسب نوع المنشأة" : r && !r.need ? fnRange(r) : "";
      return `<div class="fn-item${fn.open === v.id ? " open" : ""}" data-id="${v.id}"><button class="fn-head" type="button"><span class="fn-code">${esc(v.code)}</span><span class="fn-name">${esc(v.name)}</span><span class="fn-tag">${esc(tag)}</span></button>${fn.open === v.id ? fnBody(v) : ""}</div>`;
    }).join("")}</div>`).join("");
  $("#fn-list").innerHTML = html || `<div class="card"><p class="hint">لا توجد مخالفة مطابقة.</p></div>`;
  renderBasket();
}
function fnResult(id) { return computeFine(id, fn.opts[id] || fnDefaults(VIOLATIONS.find((v) => v.id === id))); }
function toMemo(texts) {
  if (!texts.length) return toast("لا يوجد بند موثق قابل للإدراج");
  if (!state.memo) return toast("أنشئ مذكرة من صفحة التكييف أولاً");
  for (const t of texts) state.memo.md = insertFine(state.memo.md, t);
  if (!$("#output-edit").hidden) $("#output-edit").value = state.memo.md;
  renderMemo(); toast("أُدرجت العقوبة في القسم «رابعاً» من المذكرة");
}
$("#fn-list").addEventListener("click", (e) => {
  const it = e.target.closest(".fn-item"); if (!it) return;
  const id = it.dataset.id;
  if (e.target.closest(".fn-head")) { fn.open = fn.open === id ? "" : id; renderFines(); if (fn.open) $(`.fn-item[data-id="${id}"]`).scrollIntoView({ block: "nearest", behavior: "smooth" }); return; }
  const act = e.target.closest("[data-act]")?.dataset.act; if (!act) return;
  const r = fnResult(id); if (!r || r.need || r.review) return;
  if (act === "add") { fn.basket.push({ id, o: { ...fn.opts[id] } }); localStorage.setItem("fnBasket", JSON.stringify(fn.basket)); renderBasket(); toast(`أُضيفت إلى «قائمة المخالفات الاسترشادية» أسفل الصفحة (${fn.basket.length})`, 3000); }
  if (act === "memo") toMemo([fineMarkdown(r)]);
});
$("#fn-list").addEventListener("change", (e) => {
  const k = e.target.dataset.k, it = e.target.closest(".fn-item"); if (!k || !it) return;
  fn.opts[it.dataset.id][k] = e.target.value; renderFines();
});
function basketResults() { return fn.basket.map((b,i) => ({ r: b && b.id ? computeFine(b.id, b.o || {}) : null, i })).filter(x => x.r && !x.r.need); }
function renderBasket() {
  const entries = basketResults();
  $("#fn-basket").hidden = !fn.basket.length;
  $("#fn-to-memo").hidden = !state.memo;
  if (!fn.basket.length) return;
  $("#fn-basket-items").innerHTML = entries.map(({r,i}) => `<div class="fn-bi"><span>${esc(r.v.code)}، ${esc(r.v.name)}</span><b>${esc(fnRange(r))}</b><button data-i="${i}" aria-label="حذف">✕</button></div>`).join("") || '<p class="hint">بنود قديمة تحتاج إعادة اختيار.</p>';
  // لا تُجمع العقوبات البديلة أو المشروطة وكأنها قرار أو مبلغ واجب السداد.
  $("#fn-total").innerHTML = `<span>ملخص استرشادي</span><b>${entries.length} بند</b><em>لا يُحسب إجمالي غرامات؛ تختلف شروط الاستحقاق والاختصاص والعقوبات البديلة، ولا تمثل القائمة قراراً نظامياً.</em>`;
}
$("#fn-basket-items").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-i]"); if (!b) return;
  const i = +b.dataset.i, entry=fn.basket[i];
  if (!entry || !(await askConfirm("حذف هذا البند من القائمة؟"))) return;
  const at=fn.basket.indexOf(entry); if (at<0) return;
  fn.basket.splice(at, 1); localStorage.setItem("fnBasket", JSON.stringify(fn.basket)); renderBasket();
});
$("#fn-clear").addEventListener("click", async () => { if (!(await askConfirm("مسح جميع بنود القائمة؟", {danger:true}))) return; fn.basket = []; localStorage.removeItem("fnBasket"); renderBasket(); });
$("#fn-copy").addEventListener("click", async () => {
  const txt = basketResults().map(({r}) => `${r.v.name}: ${fnRange(r)}\n${r.lines.map((l) => "- " + l.trim()).join("\n")}\nالسند: ${r.src}`).join("\n\n") + "\n\n" + $("#fn-total").innerText;
  await copyText(txt, "نُسخت");
});
$("#fn-to-memo").addEventListener("click", () => toMemo(basketResults().filter(({r})=>!r.review).map(({r})=>fineMarkdown(r)).filter(Boolean)));
function initFine(facts) {
  const g = guessViolation(facts, catsFor(facts)[0]?.id);
  fn.open = g.violation; fn.group = ""; fn.q = "";
  const v = VIOLATIONS.find((x) => x.id === g.violation);
  if (!v) return;
  fn.opts[v.id] = { ...fnDefaults(v), /* نوع المنشأة يؤكده المتعلم يدوياً */ ...(g.sub != null && v.subs ? { sub: g.sub } : {}) };
}
$("#fine-open").addEventListener("click", () => {
  $("#fn-q").value = ""; $("#fn-groups").querySelectorAll("button").forEach((x) => x.classList.toggle("on", !x.dataset.g));
  show("fines");
  setTimeout(() => $(`.fn-item[data-id="${fn.open}"]`)?.scrollIntoView({ block: "center" }), 50);
});
renderFines();

$("#btn-offline").addEventListener("click", () => {
  const refs = selectedRefs();
  if (!refs.length) return toast("حدد مادة واحدة على الأقل");
  const facts = startMemo("offline", refs);
  // صياغة المواد المقصودة بالواقعة المحددة (مثل «ترخيص كلا المؤسستين ساري المفعول») توجّه الاقتباس إلى البند المنطبق
  const cat0 = catsFor(facts)[0], fc = state.index.correct(facts), qh = qsExpand(fc).q.slice(fc.length).trim();
  state.memo.md = buildOfflineMemo(facts, refs, state.docs, cat0 && qh ? { ...cat0, hint: [cat0.hint, qh].filter(Boolean).join(" ") } : cat0);
  renderMemo();
});

$("#btn-ai").addEventListener("click", async () => {
  const refs = selectedRefs();
  if (!refs.length) return toast("حدد مادة واحدة على الأقل");
  if (cap.sample) return runSample(refs);
  if (!settings.key) return freeDraft();
  const facts = startMemo("ai", refs);
  const ai = await import("../vendor/ai.bundle.js");
  state.abort = new AbortController();
  $("#btn-stop").hidden = false; $("#btn-ai").disabled = true;
  let pendingRender = false;
  renderMemo(true);
  try {
    const res = await ai.streamTayyeef({
      apiKey: settings.key, model: settings.model, system: SYSTEM_PROMPT,
      user: buildUserPrompt(facts, refs, state.docs), signal: state.abort.signal,
      onText: (t) => {
        state.memo.md += t;
        if (!pendingRender) { pendingRender = true; requestAnimationFrame(() => { pendingRender = false; renderMemo(true); }); }
      },
    });
    state.memo.model = res.model || state.memo.model;
    if (res.stopReason === "refusal") state.memo.md += "\n\n> تعذّر على النموذج إكمال الصياغة لهذا الطلب. جرّب إعادة صياغة الواقعة أو استخدم القالب.";
    if (res.stopReason === "max_tokens") state.memo.md += "\n\n> توقفت الصياغة لبلوغ الحد الأقصى للطول.";
  } catch (err) {
    const ai2 = await import("../vendor/ai.bundle.js");
    const msg = ai2.describeError(err);
    state.memo.md += (state.memo.md ? "\n\n" : "") + "> " + msg;
    toast(msg, 4000);
  } finally {
    state.abort = null;
    $("#btn-stop").hidden = true; updateAiHint();
    renderMemo(false); showVerify();
  }
});
$("#btn-stop").addEventListener("click", () => state.abort?.abort());

// الصياغة المجانية التلقائية عبر حساب Claude للمستخدم (داخل claude.ai)
const SAMPLE_ERR = {
  not_granted: "لم يُسمح للتطبيق باستخدام Claude. استخدم القالب أو «الصياغة المجانية» اليدوية.",
  rate_limited: "تم بلوغ حد الاستخدام مؤقتاً، حاول بعد قليل.",
  session_expired: "انتهت الجلسة، سجّل الدخول إلى Claude مجدداً.",
  prompt_too_large: "الطلب طويل جداً، قلّل عدد المواد المحددة.",
  refused: "تعذّر إكمال الصياغة لهذا الطلب. أعد صياغة الواقعة أو استخدم القالب.",
  sampling_disabled: "Claude غير متاح لهذا الحساب.",
};
async function runSample(refs) {
  const facts = startMemo("ai", refs);
  state.memo.model = "Claude (حسابك)";
  state.abort = new AbortController();
  $("#btn-stop").hidden = false; $("#btn-ai").disabled = true;
  state.memo.md = "";
  $("#output").innerHTML = `<p class="muted">جاري التفكير والصياغة… (قد يستغرق دقيقة)</p>`;
  const input = SYSTEM_PROMPT + "\n\n---\n\n" + buildUserPrompt(facts, refs, state.docs) +
    "\n\nاكتب المذكرة مباشرة بصيغة Markdown دون أي مقدمة أو تعليق خارجها.";
  let pending = false;
  try {
    const res = await cap.sample(input, {
      modelTier: "complex", cache: false, signal: state.abort.signal,
      onText: ({ text }) => {
        state.memo.md = text;
        if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; renderMemo(true); }); }
      },
    });
    state.memo.md = res.text;
    if (res.truncated) state.memo.md += "\n\n> توقفت الصياغة لبلوغ الحد الأقصى للطول.";
  } catch (e) {
    if (e?.code === "refused") state.memo.md = "";
    else state.memo.md = e?.text || state.memo.md || "";
    if (e?.code !== "cancelled") {
      const msg = SAMPLE_ERR[e?.code] || "تعذّر الاتصال بـ Claude، أعد المحاولة.";
      state.memo.md += (state.memo.md ? "\n\n" : "") + "> " + msg;
      toast(msg, 4500);
      if (["not_granted", "sampling_disabled", "not_declared", "capability_disabled"].includes(e?.code)) { cap.sample = null; }
    }
  } finally {
    state.abort = null;
    $("#btn-stop").hidden = true; updateAiHint();
    renderMemo(false); showVerify();
  }
}

// الوضع المجاني: نسخ طلب التكييف للصقه في أي محادثة ذكاء اصطناعي مجانية، ثم لصق الرد هنا
async function freeDraft() {
  $(".free-box").open = true;
  if (!(await copyPrompt())) return;
  const w = window.open("https://claude.ai/new", "_blank");
  if (!w) toast("تم نسخ الطلب. افتح تطبيق Claude والصقه في محادثة جديدة", 5000);
  $("#paste-wrap").scrollIntoView({ behavior: "smooth", block: "center" });
}
$("#btn-copy-prompt").addEventListener("click", () => copyPrompt());
async function copyPrompt() {
  const refs = selectedRefs();
  if (!refs.length) { toast("حدد مادة واحدة على الأقل"); return false; }
  const text = SYSTEM_PROMPT + "\n\n---\n\n" + buildUserPrompt($("#facts").value.trim(), refs, state.docs);
  state.freeRefs = refs;
  let copied = true;
  copied = await clip(text);
  if (!copied) { const ta = $("#paste-result"); $("#paste-wrap").hidden = false; ta.value = text; ta.select(); toast("انسخ النص المحدد يدوياً، ثم امسحه والصق الرد مكانه", 6000); return false; }
  $("#paste-wrap").hidden = false;
  toast("تم نسخ الطلب. الصقه في محادثة Claude المجانية ثم الصق الرد في الخانة أدناه", 5000);
  return true;
}
$("#btn-paste-apply").addEventListener("click", () => {
  const md = $("#paste-result").value.trim();
  if (!md) return toast("الصق رد الذكاء الاصطناعي أولاً");
  const refs = state.freeRefs || selectedRefs();
  startMemo("ai", refs);
  state.memo.model = "محادثة خارجية";
  state.memo.md = md;
  renderMemo(); showVerify();
  $("#paste-result").value = ""; $("#paste-wrap").hidden = true;
});

function setEditing(on) {
  const ta = $("#output-edit");
  if (on) { ta.value = state.memo?.md || ""; }
  else if (!ta.hidden && state.memo) { state.memo.md = ta.value; state.memo.saved = false; renderMemo(); showVerify(); }
  ta.hidden = !on; $("#output").hidden = on;
  $("#btn-edit").textContent = on ? "إنهاء التعديل" : "تعديل";
}
$("#btn-edit").addEventListener("click", () => setEditing($("#output-edit").hidden));

function currentMd() { if (!$("#output-edit").hidden) setEditing(false); return state.memo?.md || ""; }
function plain(md) { return md.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#+\s*/gm, "").replace(/^>\s?/gm, ""); }

$("#btn-copy").addEventListener("click", async () => {
  const md = currentMd(); if (!md) return;
  const m = state.memo;
  const model = buildFinalModel();
  const text = plain(model.md).replace(/⟦([^⟧]+)⟧/g, "[$1]") + (model.annex.length ? "\n\nملحق: المقتطفات المنطبقة من المواد المستند إليها\n" + model.annex.map((a) => `\n[${a.n}] ${a.head}\n${a.text}`).join("\n") : "");
  await copyText(text);
});

$("#btn-save").addEventListener("click", async () => {
  const md = currentMd(); if (!md) return;
  state.memo.saved = true;
  if (state.memo.dupOf) state.memo.facts = $("#facts").value.trim() || state.memo.facts;
  Object.assign(state.memo, facMemo());
  await db.put("history", { ...state.memo });
  if (state.memo.facInfo) facStore(state.memo.facInfo, true);
  if ((state.evidence || []).length && (state.memo.evidence || []).length) { state.evidence = []; evPendingSave(); }
  renderMemo(); toast("تم الحفظ في المحفوظات");
});

/* ---------------- المذكرة النهائية: طباعة / Word / PDF ---------------- */
const DISCLAIMER = "أُعدّت هذه المذكرة استناداً إلى نصوص الأنظمة واللوائح المشار إليها، ويلزم التحقق من سريانها وتعديلاتها قبل الاعتماد الرسمي.";
// المطبوع لا يحمل اسم التطبيق: ترويسة الفرع أعلى الصفحة، والاسم بخط باهت صغير أسفلها
const CREDIT = "مشاعل محمد العنزي";
const BANNER_URL = "img/letterhead.png";
let bannerCache = null;
async function loadBanner() {
  if (TPL) return TPL.head || null; // نموذج الجهة: ترويسته (أعلى الصفحة حتى بداية النص) هي ترويسة ملف Word
  if (bannerCache) return bannerCache;
  const blob = await (await fetch(BANNER_URL)).blob();
  const dataUrl = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(blob); });
  const img = new Image(); img.src = dataUrl; await img.decode();
  return (bannerCache = { dataUrl, width: img.naturalWidth, height: img.naturalHeight });
}

function memoNo(m) { return new Date(m.createdAt).toISOString().slice(0, 10).replace(/-/g, "") + "-" + m.id.slice(-4).toUpperCase(); }
function dateLine(ts) {
  const d = new Date(ts);
  const h = d.toLocaleDateString("ar-SA-u-ca-islamic-umalqura-nu-latn", { year: "numeric", month: "long", day: "numeric" });
  const g = d.toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "long", day: "numeric" });
  return `${h} الموافق ${g}`;
}

function buildFinalModel() {
  const md0 = currentMd(), m = state.memo;
  // إزالة العنوان والتاريخ من بداية قالب المذكرة (يظهران في الترويسة)
  let md = md0.replace(/^\s*#\s+[^\n]*\n/, "").replace(/^\s*\*\*التاريخ:\*\*[^\n]*\n/m, "");
  const order = [];
  md = md.replace(/\[(R\d+)\]/g, (x, id) => {
    if (!m.refs.some((r) => r.ref === id)) return "⟦؟⟧";
    let n = order.indexOf(id); if (n < 0) { order.push(id); n = order.length - 1; }
    return `⟦${n + 1}⟧`;
  });
  const annex = order.map((id, i) => {
    const r = m.refs.find((x) => x.ref === id);
    return { n: i + 1, head: `${articleLabel(r)}، ${r.docTitle}${r.docRef ? " (" + r.docRef + ")" : ""}${r.pagesRef ? ` [ص ${r.pagesRef}]` : ""}`, text: (() => { const c = r.hint && anchorClause(r.text, r.hint); if (c) return c.part ? `… ${c.key} …` : (c.lead ? c.lead + " … " : "") + c.key.replace(/^[-•]\s+/, "");
      // مادة العقوبة: البند الذي يُحيل إلى المادة المخالَفة المستشهد بها من النظام نفسه (كما في متن المذكرة)، لا بند يشاركها كلمة
      const cited = m.refs.filter((x) => x !== r && x.docTitle === r.docTitle).map((x) => x.label);
      return (cited.length && penaltyText(r.text, m.facts, cited, true)) || relevantExcerpt(r.text, m.facts, 3); })() };
  });
  const author = localStorage.getItem("author") || "", org = localStorage.getItem("org") || "";
  return {
    title: "مذكرة تكييف نظامي",
    subtitle: org,
    meta: [["رقم المذكرة", memoNo(m)], ["التاريخ", dateLine(m.createdAt)], ...facMeta(m), ["تصنيف الموضوع", m.category || ""], ["الموضوع", m.facts.replace(/\s+/g, " ").slice(0, 160) + (m.facts.length > 160 ? "…" : "")]],
    md, annex,
    signature: { title: localStorage.getItem("sigTitle") || "", name: author },
    attachments: m.attachments || [],
    evidence: m.evidence || [],
    disclaimer: DISCLAIMER,
    credit: CREDIT,
  };
}

function finalHtml(model) {
  const meta = Object.fromEntries(model.meta);
  const rest = model.meta.filter(([k, v]) => v && k !== "رقم المذكرة" && k !== "التاريخ");
  return `<div class="final-doc">
    ${TPL ? (TPL.head ? `<img class="fd-banner" src="${TPL.head.dataUrl}" alt="">` : "") : `<img class="fd-banner" src="${BANNER_URL}" alt="">`}
    <div class="fd-refline"><div><b>رقم المذكرة:</b> ${esc(meta["رقم المذكرة"] || "")}</div><div><b>التاريخ:</b> ${esc(meta["التاريخ"] || "")}</div></div>
    <div class="fd-head"><div class="fd-title">${esc(model.title)}</div></div>
    ${rest.length ? `<table class="fd-meta">${rest.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>` : ""}
    <div class="fd-body">${renderMarkdown(model.md)}</div>
    ${model.annex.length ? `<div class="fd-annex"><h3>ملحق: المقتطفات المنطبقة من المواد المستند إليها</h3>${model.annex.map((a) => `<div class="annex-item"><div class="ai-head"><span class="fn">${a.n}</span><b>${esc(a.head)}</b></div><p>${esc(a.text).replace(/\n+/g, "<br>")}</p></div>`).join("")}</div>` : ""}
    <div class="fd-sig"><div class="sig-title">${esc(model.signature.title) || "&nbsp;"}</div><div class="sig-space"></div><div class="sig-name">${esc(model.signature.name) || "&nbsp;"}</div></div>
    <div class="fd-credit">${esc(model.credit)}</div>
    ${model.attachments.length ? `<div class="fd-attach"><h3>مرفق: الشكوى الأصلية كما وردت</h3>${model.attachments.map((a) => `<img src="${esc(safeImg(a.dataUrl))}" alt="${esc(a.name)}">`).join("")}</div>` : ""}
    ${model.evidence.length ? `<div class="fd-attach fd-ev"><h3>مرفق: صور المخالفة</h3>${model.evidence.map((a) => `<img src="${esc(safeImg(a.dataUrl))}" alt="${esc(a.name)}">`).join("")}</div>` : ""}
  </div>`;
}

function fileBase() { const m = state.memo; return `Takyeef-${new Date(m.createdAt).toISOString().slice(0, 10)}-${m.id.slice(-4).toUpperCase()}`; }

async function exportWord() {
  if (!state.memo) return;
  toast("جاري إنشاء ملف Word...");
  try {
    const ex = await import("../vendor/export.bundle.js");
    const model = buildFinalModel(); model.banner = await loadBanner().catch(() => null);
    if (model.evidence.length) { model.attachTitle = model.attachments.length ? "مرفقات: الشكوى الأصلية وصور المخالفة" : "مرفق: صور المخالفة"; model.attachments = [...model.attachments, ...model.evidence]; }
    if (await download(fileBase() + ".docx", await ex.buildDocx(model))) toast("تم حفظ ملف Word");
  } catch (err) { toast("تعذّر إنشاء ملف Word: " + err.message, 4000); }
}

async function makePdf() {
  const stage = $("#pdf-stage");
  // نموذج الجهة: الصفحة كاملة خلف كل صفحة من المذكرة، والنص بين هامشيه (بالنقطة)
  const page = TPL ? { dataUrl: TPL.img, top: TPL.top * 72 / 25.4, bottom: TPL.bottom * 72 / 25.4 } : null;
  stage.classList.toggle("tpl", !!page);
  stage.innerHTML = finalHtml(buildFinalModel());
  toast("جاري إنشاء ملف PDF...", 8000);
  try {
    const ex = await import("../vendor/export.bundle.js");
    await ensurePdfFont();
    await document.fonts?.ready;
    const banner = page ? null : await loadBanner().catch(() => null);
    return await ex.buildPdf(stage.firstElementChild, { banner, page, footerName: CREDIT, onProgress: (m) => toast(m, 8000) });
  } finally { stage.innerHTML = ""; }
}
async function exportPdf() {
  if (!state.memo) return;
  try {
    const blob = await makePdf();
    if (await download(fileBase() + ".pdf", blob)) toast(IN_CLAUDE ? "تم حفظ PDF، افتحه واطبعه من جهازك" : "تم حفظ ملف PDF");
  } catch (err) { toast("تعذّر إنشاء PDF: " + err.message, 4000); }
}
// مشاركة المذكرة ملف PDF (واتساب، البريد…)؛ إن لم يدعم الجهاز مشاركة الملفات يُحفظ الملف بدلاً منها
async function sharePdf() {
  if (!state.memo) return;
  let blob;
  try { blob = await makePdf(); } catch (err) { return toast("تعذّر إنشاء PDF: " + err.message, 4000); }
  const file = new File([blob], fileBase() + ".pdf", { type: "application/pdf" });
  if (!IN_CLAUDE && navigator.canShare?.({ files: [file] })) {
    const go = () => navigator.share({ files: [file], title: "مذكرة تكييف نظامي" });
    try { await go(); toast("تمت المشاركة"); return; }
    catch (e) {
      if (e?.name === "AbortError") return toast("أُلغيت المشاركة");
      // إنشاء الملف يأخذ ثواني فتنتهي صلاحية اللمسة عند بعض المتصفحات: لمسة جديدة تكفي
      if (e?.name === "NotAllowedError") {
        if (!(await askConfirm("ملف المذكرة جاهز.", { ok: "مشاركة" }))) return;
        try { await go(); toast("تمت المشاركة"); return; } catch (e2) { if (e2?.name === "AbortError") return toast("أُلغيت المشاركة"); }
      }
    }
  }
  if (await download(file.name, blob)) toast("المشاركة غير مدعومة هنا، حُفظ ملف PDF لترسله", 4500);
}

// الطباعة على نموذج الجهة تمر عبر ملف PDF (النموذج صفحة كاملة لا تُطبع خلف صفحات HTML بدقة)
async function printTplPdf() {
  let blob; try { blob = await makePdf(); } catch (err) { return toast("تعذّر إنشاء PDF: " + err.message, 4000); }
  if (!IN_CLAUDE && !/android|iphone|ipad|ipod/i.test(navigator.userAgent)) {
    const u = URL.createObjectURL(blob), f = document.createElement("iframe");
    f.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0";
    f.onload = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch { open(u, "_blank"); } setTimeout(() => { f.remove(); URL.revokeObjectURL(u); }, 60000); };
    f.src = u; document.body.appendChild(f); return;
  }
  if (await download(fileBase() + ".pdf", blob)) toast("حُفظت المذكرة على نموذجك ملف PDF، افتحه واطبعه من جهازك", 5000);
}
function printFinal() {
  if (!state.memo) return;
  if (TPL) return printTplPdf();
  if (IN_CLAUDE) { toast("الطباعة المباشرة غير متاحة هنا، سيُنشأ ملف PDF جاهز للطباعة", 4000); return exportPdf(); }
  $("#print-area").innerHTML = finalHtml(buildFinalModel());
  const old = document.title; document.title = fileBase();
  window.print();
  setTimeout(() => { document.title = old; }, 1000);
}

function openFinal() {
  if (!state.memo || !currentMd()) return;
  $("#fd-sig-title").value = localStorage.getItem("sigTitle") || "";
  $("#fd-sig-name").value = localStorage.getItem("author") || "";
  $("#fd-paper").innerHTML = finalHtml(buildFinalModel());
  $("#final-dialog").showModal();
}

$("#btn-final").addEventListener("click", openFinal);
// الصفة والاسم يُكتبان عند كل مذكرة (ويُحفظان للمرة القادمة)، والمعاينة تتحدث فوراً
for (const [id, key] of [["#fd-sig-title", "sigTitle"], ["#fd-sig-name", "author"]]) {
  $(id).addEventListener("input", (e) => {
    localStorage.setItem(key, e.target.value.trim());
    if (key === "author" && $("#set-author")) $("#set-author").value = e.target.value.trim();
    if (key === "sigTitle" && $("#set-sigtitle")) $("#set-sigtitle").value = e.target.value.trim();
    const sig = $("#fd-paper .fd-sig"); if (!sig) return;
    sig.querySelector(key === "author" ? ".sig-name" : ".sig-title").textContent = e.target.value.trim() || "\u00a0";
  });
}
$("#btn-word").addEventListener("click", exportWord);
$("#btn-pdf").addEventListener("click", exportPdf);
$("#fd-print").addEventListener("click", () => { $("#final-dialog").close(); printFinal(); });
$("#fd-pdf").addEventListener("click", exportPdf);
$("#fd-word").addEventListener("click", exportWord);
$("#fd-share").addEventListener("click", sharePdf);
$("#fd-close").addEventListener("click", () => $("#final-dialog").close());

$("#output").addEventListener("click", (e) => {
  const chip = e.target.closest("[data-ref]"); if (!chip || !state.memo) return;
  const s = state.memo.refs.find((r) => r.ref === chip.dataset.ref);
  // المادة نفسها من المكتبة متى وُجدت، ليظهر معها زر «الأصل» (الملف الرسمي)
  const full = s && state.byId.get(s.articleId);
  if (s) openArticle(full || { label: s.label, chunk: s.chunk, page: s.page, text: s.text }, s.docTitle + (s.docRef ? "، " + s.docRef : ""));
});

/* ---------------- الشكاوى الورقية: تصوير / رفع ← قراءة ← تصنيف ---------------- */
async function addIntakeFiles(files) {
  const ocr = await import("./ocr.js");
  const status = $("#cmp-status");
  $("#cmp-panel").hidden = false;
  for (const f of files) {
    try {
      if (f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf")) {
        status.textContent = "تجهيز صفحات الملف...";
        const { canvases } = await ocr.pdfPagesToCanvases(f, { maxPages: 15, onProgress: (m) => (status.textContent = m) });
        canvases.forEach((c, i) => state.intake.push({ name: `${f.name}، ص${i + 1}`, canvas: c }));
      } else {
        const bmp = await createImageBitmap(f);
        const c = document.createElement("canvas");
        const sc = Math.min(1, 2600 / bmp.width);
        c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
        c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
        state.intake.push({ name: f.name, canvas: c });
      }
    } catch (err) { toast("تعذّر فتح الملف: " + err.message, 4000); }
  }
  state.attachments = state.intake.map((p) => ({ name: p.name, ...ocr.canvasToJpeg(p.canvas) }));
  $("#cmp-thumbs").innerHTML = state.attachments.map((a) => `<img src="${esc(safeImg(a.dataUrl))}" alt="${esc(a.name)}">`).join("");
  status.textContent = `${state.intake.length} صفحة جاهزة.`;
  if ($("#cmp-copytext").checked) readIntake();
}

async function readIntake() {
  if (!state.intake.length) return toast("أضف صورة الشكوى أولاً");
  const ocr = await import("./ocr.js");
  const status = $("#cmp-status"), btn = $("#cmp-read");
  btn.disabled = true;
  try {
    const parts = [];
    for (let i = 0; i < state.intake.length; i++) {
      const pre = await ocr.prepareImage(state.intake[i].canvas);
      parts.push(await ocr.ocrCanvas(pre, (m) => (status.textContent = `الصفحة ${i + 1} من ${state.intake.length}: ${m}`)));
    }
    const text = parts.join("\n\n").trim();
    if ($("#cmp-copytext").checked && text) {
      const f = $("#facts");
      f.value = f.value.trim() ? f.value.trim() + "\n\n" + text : text;
    }
    status.textContent = text ? "تمت القراءة. راجع النص في خانة الواقعة وصحّح أي كلمة غير دقيقة." : "لم يُقرأ نص واضح؛ جرّب صورة أوضح وإضاءة أفضل.";
    showClassification(text || $("#facts").value);
  } catch (err) {
    status.textContent = "تعذّرت القراءة: " + err.message;
  } finally { btn.disabled = false; }
}

function showClassification(text) {
  const res = catsFor(text);
  // تعادل ضعيف (كلمة واحدة لكل تصنيف): لا يُقترح تصنيف ولا يُكتب في المذكرة، ويختاره المفتش من القائمة
  const weak = res.length > 1 && !res[0].forced && !res[0].clear && res[1].score === res[0].score;
  const box = $("#cls");
  state.category = weak ? null : res[0] || null; state.sugAnnex = [];
  const act = annexesFor(text).filter((n) => state.docs.has("annex-" + n)).slice(0, 4);
  const short = (n) => esc((state.docs.get("annex-" + n)?.title || "").replace(/^المرفق \(\d+\):\s*/, "").slice(0, 34));
  const annexBtns = [...new Set([...act, ...res.flatMap((r) => r.annexes)])]
    .filter((n) => state.docs.has("annex-" + n)).slice(0, 8)
    .map((n, i, all) => { if (!i) state.sugAnnex = (act.length ? act : all.slice(0, 1)).map((x) => "annex-" + x); return n; })
    .map((n) => `<button type="button" class="annex${act.includes(n) ? " act" : ""}" data-doc="annex-${n}" title="${short(n)}">المرفق ${n}${act.includes(n) ? " · " + short(n) : ""}</button>`).join("");
  if (!res.length && !act.length) { box.hidden = true; if (!$("#results-wrap").hidden || state.results.length) scopeNote(); return; }
  box.innerHTML = `<div><b>التصنيف المقترح:</b> ${weak ? "— لم يتضح من الواقعة، اختره من القائمة" : res.length ? "" : "—"}${(weak ? [] : res).map((r) => `<span class="cat">${esc(r.name)} <small>${Math.round(r.confidence * 100)}٪</small></span>`).join("")}</div>
    <div style="margin-top:4px"><select id="cat-pick" aria-label="تغيير التصنيف"><option value="">${res[0]?.forced ? "✓ تصنيف يدوي، تغيير" : "التصنيف غير دقيق؟ اختر الصحيح"}</option>${CATEGORIES.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}<option value="__auto">↺ الرجوع للتصنيف الآلي</option></select></div>
    <div style="margin-top:4px"><b>ابحث في:</b> <button type="button" class="annex" data-doc="">كل الأنظمة والمرفقات</button><button type="button" class="annex" data-doc="__wide">بالكلمات فقط</button>${annexBtns ? " أو مرفق محدد: " + annexBtns : ""}</div>`;
  box.hidden = false;
  if (state.results.length) scopeNote();
}

$("#cmp-camera").addEventListener("change", (e) => { addIntakeFiles([...e.target.files]); e.target.value = ""; });
$("#cmp-file").addEventListener("change", (e) => { addIntakeFiles([...e.target.files]); e.target.value = ""; });
$("#cmp-read").addEventListener("click", readIntake);
$("#cmp-clear").addEventListener("click", () => {
  state.intake = []; state.attachments = [];
  $("#cmp-thumbs").innerHTML = ""; $("#cmp-status").textContent = ""; $("#cmp-panel").hidden = true;
});
$("#cls").addEventListener("change", (e) => {
  if (e.target.id !== "cat-pick" || !e.target.value) return;
  const t = $("#facts").value.trim();
  if (e.target.value === "__auto") state.forcedCat = null; else { state.forcedCat = e.target.value; state.forcedText = t; }
  $("#btn-search").click();
});
$("#cls").addEventListener("click", (e) => {
  const b = e.target.closest("[data-doc]"); if (!b) return;
  const d = b.dataset.doc;
  DS.only(d && d !== "__wide" ? [d] : [], d === "__wide");
  $("#btn-search").click();
});

/* ---------------- البحث السريع: المادة مباشرة ---------------- */
// الترتيب: المواد الأساسية لنوع المخالفة، ثم أدق بند من المرفق المختص، ثم بقية النتائج
// وثائق تسري في تاريخ لاحق: تُعرض للاستئناس مع تنبيه، ويزول التنبيه تلقائياً عند نفاذها
const EFFECTIVE = { "law-cp": "2027-05-26" };
const pendingDoc = (id) => !!EFFECTIVE[id] && Date.now() < Date.parse(EFFECTIVE[id] + "T00:00:00");
const docNote = (d) => (EFFECTIVE[d.id] && !pendingDoc(d.id) ? "" : d.note || "");
function quickResults(q, n = 12, scope = null) {
  const cats = classify(q);
  const out = [], seen = new Set();
  const inScope = (a) => !scope || scope.has(a.docId);
  const add = (a, tag, clause) => { if (a && inScope(a) && !seen.has(a.id)) { seen.add(a.id); out.push({ a, tag, clause }); } };
  const found = state.index.search(q, { limit: 40, docIds: scope });
  const hitIds = new Set(found.slice(0, 15).map((r) => r.article.id));
  // المواد المثبّتة تُعرض إذا كان التصنيف واضحاً (أو ظهرت أصلاً في نتائج البحث)
  // الأقرب نصاً للبحث أولاً، ومواد العقوبة بعد مواد الحظر
  const rank = new Map(found.map((r, k) => [r.article.id, k]));
  const pins = pinsFor(cats, q).slice(0, 5).map(([doc, num]) => artBy(doc, num))
    .filter((a) => a && (cats[0]?.clear || hitIds.has(a.id)))
    .map((a) => ({ a, pen: PENALTY_TAG.test(a.text) }))
    .sort((A, B) => A.pen - B.pen || (rank.get(A.a.id) ?? 99) - (rank.get(B.a.id) ?? 99));
  const annexOut = [];
  const catAx = new Set(cats[0]?.annexes || []);
  // داخل النطاق: المرفقات المحددة، والأنسب منها للمخالفة أولاً
  const pref = annexesFor(q).map(String), rk = (x) => { const i = pref.indexOf(x); return i < 0 ? 99 : i; };
  const ax = scope ? [...scope].filter((id) => id.startsWith("annex-")).map((id) => id.slice(6)).sort((a, b) => rk(a) - rk(b)).slice(0, 2)
    : annexesFor(q).filter((x) => state.docs.has("annex-" + x)).sort((a, b) => catAx.has(b) - catAx.has(a)).slice(0, 2);
  for (const x of ax) {
    const id = "annex-" + x, ttl = state.docs.get(id).title;
    const best = state.index.search(q, { limit: 8, docIds: new Set([id]) })
      .map((h, k) => ({ h, k, c: bestClause(h.article.text, q, ttl) }))
      .sort((A, B) => (B.c?.s || 0) - (A.c?.s || 0) || A.k - B.k)[0];
    if (best) annexOut.push({ a: best.h.article, c: best.c && best.c.s >= 2 ? best.c : null, strong: best.c && best.c.item && best.c.s >= best.c.need });
  }
  // بند محدد قوي من المرفق هو الجواب المباشر فيُقدَّم
  for (const o of annexOut.filter((o) => o.strong)) add(o.a, "البند المنطبق", o.c);
  for (const p of pins) add(p.a, p.pen ? "عقوبة" : "مادة أساسية");
  for (const o of annexOut) add(o.a, "المرفق المختص", o.c);
  for (const r of found) { if (out.length >= n) break; add(r.article, GUIDANCE_ONLY.has(r.article.docId) ? "مرجع استرشادي" : ""); }
  return out.slice(0, n);
}
const PENALTY_TAG = /يعاقب|يُعاقب|بغرامة|غرامة مالية/;
// الجملة الواحدة الأقرب للبحث داخل المادة. كل كلمة بوزن ندرتها في المكتبة
// («الصيدلية» أثقل من «درجة»)، فالجملة التي تجمع الكلمات النادرة هي الجواب
// كلمات وصف المخالفة (رفض، امتناع…) لا ترد في النص النظامي الذي يذكر الالتزام نفسه، فلا وزن لها
const QS_GENERIC = new Set(tokenize("مخالفة مخالف المخالفة مخالفات اشتراطات الاشتراطات شروط منشأة المنشأة مؤسسة عدم وجود يوجد توفر توفير لا يوجد رفض يرفض ترفض رفضت رفضوا الرفض امتناع امتنع يمتنع تمتنع الامتناع"));
// جملة تنشئ التزاماً أو حظراً هي جواب المخالفة، لا جملة الوصف أو التعريف
const QS_NORM = /(^|\s)(يلتزم|تلتزم|يجب|لا يجوز|يحظر|يُحظر|يمنع|يُمنع|يشترط|يلزم|على (المؤسسة|المستشفى|الممارس|المنشأة|الصيدلي)|(البس|ارتد|ارتدِ|ارتدي|استخدم)(?=\s)|قم ب)/;
function qsWant(q) {
  const ix = state.index, N = ix.docs.length || 1;
  const want = [...new Set(tokenize(q).filter((t) => !QS_GENERIC.has(t)))];
  const w = new Map();
  for (const t of want) { let df = ix.df(t); if (!df && t.length >= 4) for (const k of ix.post.keys()) if (k.startsWith(t)) df += ix.df(k); w.set(t, Math.log(1 + N / (df + 1))); }
  return { match: origMatcher(q), w, total: [...w.values()].reduce((x, y) => x + y, 0) || 1, ix };
}
function qsSentences(text) {
  // أسطر PDF المقطوعة تُوصل ما لم ينتهِ السطر بعلامة نهاية، ودون تجاوز طول الجملة المعقول
  const out = []; let cur = "";
  const flush = () => { if (cur.trim()) out.push(cur.trim()); cur = ""; };
  for (const l of text.replace(/\|/g, " ").split("\n").map((x) => x.trim()).filter(Boolean)) {
    if (/^(?:\d{1,2}|[أبجدهوز])\s*[-–)/.]/.test(l) || cur.length > 220) flush();
    cur += (cur ? " " : "") + l;
    if (/[.:؛؟]$/.test(l)) flush();
  }
  flush();
  // وتُفصل البنود المتتالية في سطر واحد («1 - … 2 - …») ليُعرض البند المطابق وحده
  return out.flatMap((x) => x.split(/(?<=[.؛؟])\s+(?=\S{3})|\s+(?=\d{1,2}\s?[-–]\s)/)).map((x) => x.trim()).filter((x) => x.length > 12);
}
function qsCover(text, W) {
  const hit = new Map();
  for (const w of tokenize(text)) { const m = W.match(w); if (m && (!hit.has(m[0]) || hit.get(m[0]) < 1)) hit.set(m[0], m[1] ? 0.6 : 1); }
  let s = 0; for (const [t, f] of hit) s += (W.w.get(t) || 0) * f;
  return Math.min(1, s / W.total);
}
// جملة مشوّهة من القراءة الآلية (أرقام متناثرة، علامات تنصيص، «ء» ملتصقة بآخر الكلمة، جدول مدموج) لا تُقدَّم جواباً
function qsQuality(x) {
  let q = 1;
  if (/[“”"]/.test(x)) q -= 0.15;
  if ((x.match(/[\d٠-٩]/g) || []).length > 6) q -= 0.15;
  q -= 0.12 * Math.min(2, (x.match(/[ًتةمنهلرك]ء(?=[\s،.:]|$)/g) || []).length);
  if (x.length > 200) q -= 0.1;
  return Math.max(0.4, q);
}
function qsSentence(text, W) {
  let best = { x: "", s: 0, raw: 0 };
  // بند تحت تمهيد ينتهي بنقطتين («يحظر على الصيدلي:») يُقرأ ويُعرض مع تمهيده
  let lead = "";
  const units = [];
  for (const x of qsSentences(text)) {
    const isItem = /^(?:\d{1,2}|[أبجدهوز])\s?[-–).]\s/.test(x);
    const isLead = /:$/.test(x) && x.length < 90;
    if (isItem && lead && !isLead) units.push(lead + " " + x);
    else { units.push(x); if (isLead) lead = x; else if (!isItem) lead = ""; }
  }
  for (const x of units) {
    const ar = (x.match(/[؀-ۿ]/g) || []).length / (x.replace(/\s/g, "").length || 1);
    if (ar < 0.6) continue;
    // كل كلمة من البحث تُحسب مرة واحدة: بوزنها كاملاً إن وردت بلفظها، و60٪ إن وردت بمرادف
    const hit = new Map();
    for (const w of tokenize(x)) { const m = W.match(w); if (m && (!hit.has(m[0]) || hit.get(m[0]) < 1)) hit.set(m[0], m[1] ? 0.6 : 1); }
    let s = 0; for (const [t, f] of hit) s += (W.w.get(t) || 0) * f;
    s = Math.min(1, s / W.total);
    const raw = s;
    if (s && QS_NORM.test(x)) s += 0.12;
    s *= qsQuality(x);
    // عند التساوي تبقى الجملة الأسبق في الصفحة: أول ما يرد بعد العنوان هو القاعدة عادةً
    if (s > best.s + 1e-6) best = { x, s, raw };
  }
  return best;
}
// تنظيف المقتطف المعروض: حذف الكلمات اللاتينية الشاردة من القراءة الآلية، وقصّه على حدّ كلمة
function qsTidy(x, max) {
  let t = x.replace(/\S*(www\.|https?:)\S*/g, " ").replace(/(^|\s)[A-Za-z][A-Za-z!?.'’]*(?=\s|$)/g, " ").replace(/\s+([،.:؛])/g, "$1").replace(/\s{2,}/g, " ").trim();
  if (t.length > max) t = t.slice(0, max).replace(/\s+\S*$/, "") + " …";
  return t;
}
// ترتيب البحث السريع: الأقرب نصاً أولاً (جملة فيها أكثر كلمات البحث)، ثم الترتيب النظامي.
// المواد العامة التي لا تحوي شيئاً من كلمات البحث لا تُعرض ما دام هناك نص مطابق.
function quickRank(q, list, n = 5, targets = null, scoped = false) {
  const first = targets?.size ? [...targets][0] : null; // المادة الحاكمة للواقعة المحددة تتقدم عند التقارب
  const W = qsWant(q), clear = !!classify(q)[0]?.clear;
  const scored = list.map((o, k) => {
    // البند المحدد من المرفق إن كان بقوة أفضل جملة في الصفحة، وإلا فالجملة الأقرب نفسها
    const cs = o.clause ? qsSentence(o.clause.text, W) : null, as = qsSentence(o.a.text, W);
    // يُقارن البند بالصفحة بتغطية الكلمات وحدها (دون ترجيح صيغة الالتزام)
    const useClause = cs && cs.raw >= as.raw - 1e-6;
    const sent = useClause ? cs : as;
    // الدرجة: الجملة أولاً، ثم وجود الكلمات في المادة كلها، مع ترجيح المرفق المختص والمواد الأساسية لنوع المخالفة
    const whole = qsCover(o.a.text, W);
    // صفحة موضوعها كلمة البحث (في عنوانها أو تتكرر فيها) أولى من صفحة ذكرتها عرضاً
    const headHit = qsCover(o.a.text.slice(0, 200), W), freq = tokenize(o.a.text).filter((t) => W.match(t)?.[0] && W.w.get(W.match(t)[0])).length;
    const topic = 0.08 * headHit + (freq >= 6 ? 0.06 : freq >= 3 ? 0.03 : 0);
    const bonus = (targets?.has(o.a.docId + ":" + o.a.num) && sent.raw >= 0.3 ? 0.6 + (o.a.docId + ":" + o.a.num === first ? 0.12 : 0) : 0) + (o.tag === "البند المنطبق" ? 0.3 : o.tag && clear ? 0.2 : o.tag ? 0.1 : 0);
    return { ...o, clause: useClause ? o.clause : null, k, sent, tb: targets?.has(o.a.docId + ":" + o.a.num) && sent.raw >= 0.3 ? 0.6 : 0, cov: 0.75 * sent.s + 0.25 * whole + topic + bonus - Math.min(0.08, sent.x.length / 4000) };
  });
  // حدّ الإبقاء يُحسب دون ترجيح المادة المقصودة بالمعنى، كي لا تُقصي بقية النتائج القريبة
  const top = Math.max(0, ...scored.map((o) => o.cov - o.tb));
  // في نطاق محدد لا تُعرض مادة لا يرد فيها شيء من كلمات البحث (أو مرادف بعيد فقط)
  // مواد الواقعة المحددة تُعرض متى ورد فيها شيء من الواقعة، ولو لم تبلغ حدّ الإبقاء العام
  const isT = (o) => targets?.has(o.a.docId + ":" + o.a.num) && o.sent.raw >= 0.15;
  let keep = top > 0 ? scored.filter((o) => o.tb || isT(o) || o.cov >= top * 0.6) : scored;
  // إن أسقط الشرط المشدد كل النتائج في نطاق محدد، تُعرض نتائج الفهرس كما تُعرض بدون نطاق
  if (scoped) { const strict = keep.filter((o) => o.tb || o.sent.raw >= 0.3); keep = strict.length ? strict : scored; }
  // عند التقارب: مادة الحظر قبل العقوبة، والنظام والمرفق قبل سياسة الإجراءات، ثم الترتيب النظامي
  // المادة الحاكمة للواقعة المحددة ليست «عقوبة» تُؤخَّر حتى لو كانت مادة عقوبة (م28/6: امتنع عن علاج مريض)
  const pen = (o) => (o.a.docId + ":" + o.a.num === first ? 0 : o.tag === "عقوبة" || PENALTY_TAG.test(o.sent.x) ? 1 : 0), pol = (o) => (o.a.docId.startsWith("pol-") ? 1 : 0);
  const band = (o) => Math.round(o.cov * 20);
  keep.sort((A, B) => band(B) - band(A) || pen(A) - pen(B) || pol(A) - pol(B) || A.k - B.k);
  let pens = 0;
  const out = keep.filter((o) => !pen(o) || pens++ < 1);
  // نوع المخالفة واضح: المادة الأساسية النظامية (مثل م16 للإسعاف) تظهر في أول نتيجتين ولو كان المرفق أدق لفظاً
  if (clear) {
    const pi = out.findIndex((o) => o.tag === "مادة أساسية" && o.sent.raw >= 0.45);
    const pin = pi < 0 ? scored.find((o) => o.tag === "مادة أساسية" && o.sent.raw >= 0.45) : null;
    if (pi > 1) out.splice(1, 0, out.splice(pi, 1)[0]);
    else if (pin) out.splice(1, 0, pin);
  }
  // الواقعة المحددة: مادتها الحاكمة هي الجواب الأول متى طابق نصها الواقعة
  const fi = first ? out.findIndex((o) => o.a.docId + ":" + o.a.num === first && o.sent.raw >= 0.3) : -1;
  if (fi > 0) out.unshift(out.splice(fi, 1)[0]);
  return out.slice(0, n);
}
function quickLabel(o) {
  const d = state.docs.get(o.a.docId), t = d?.title || "";
  const c = o.clause;
  if (c?.item) return (`البند (${c.item}) من `) + (c.art ? `المادة (${c.art}) من ${t}` : c.head ? `«${c.head}»، ${t}` : `${articleLabel(o.a)} من ${t}`);
  return `${articleLabel(o.a)} من ${t}`;
}
// معانٍ لا تُفهم من الألفاظ وحدها: «يعمل في عيادتين» = العمل في مؤسسة صحية أخرى غير المرخَّص عليها (الندب)
const QS_PLACES = "(عياد|مستشف|مجمع|مستوصف|منشأ|منشا|مؤسس|مكان|جه|صيدلي|مركز)";
const QS_EXPAND = [
  // غياب غرف العزل (سالبة الضغط أو غيرها) ← الإلزام: مرفق الغسيل الكلوي إن ذُكر، وإلا لائحة المؤسسات الصحية الخاصة م11 (لا إرشادات الدليل الوطني)
  //   النفي قريب من «غرفة»: «لا توجد فيه غرف عزل»، «بدون غرفة ضغط سالب»، «غرف العزل غير متوفرة»؛ لا «لا تلبس الكمامة عند دخول غرفة العزل»
  { re: /(غسيل|غسل|كلوي|الكلى)[^]*?(?:(?:^|\s)(عدم|لا|ليس|ليست|ما|بدون|بلا|نقص|يفتقر|تفتقر)\s(?:(?:يوجد|توجد|تتوفر|يتوفر|توفر|توفير|وجود|فيه|فيها|به|بها|لديه|لديها|لديهم|عنده|عندها|عندهم|في|المستشفى|المنشأ[ةه]|المركز|القسم)\s){0,3}(?:ال)?(?:غرف|غرفه|غرفة)\s(?:\S+\s?){0,1}(?:عزل|العزل|ضغط|الضغط|سالب|سلبي)|(?:غرف|غرفه|غرفة)\s(?:ال)?(?:عزل|ضغط)\S*\s(?:\S+\s){0,2}(?:غير متوفر|غير موجود|ناقص|معدوم|مفقود))|(?:(?:^|\s)(عدم|لا|ليس|ليست|ما|بدون|بلا|نقص|يفتقر|تفتقر)\s(?:(?:يوجد|توجد|تتوفر|يتوفر|توفر|توفير|وجود|فيه|فيها|به|بها|لديه|لديها|لديهم|عنده|عندها|عندهم|في|المستشفى|المنشأ[ةه]|المركز|القسم)\s){0,3}(?:ال)?(?:غرف|غرفه|غرفة)\s(?:\S+\s?){0,1}(?:عزل|العزل|ضغط|الضغط|سالب|سلبي)|(?:غرف|غرفه|غرفة)\s(?:ال)?(?:عزل|ضغط)\S*\s(?:\S+\s){0,2}(?:غير متوفر|غير موجود|ناقص|معدوم|مفقود))[^]*?(غسيل|غسل|كلوي|الكلى)/,
    add: "غرفة ضغط سالب بوحدات الغسيل داخل المستشفيات للمراكز المستقلة غرفة ضغط سالب أو غرفة مجهزة بهيبا فلتر",
    target: [["annex-45", 25], ["annex-45", 10]] },
  { re: /(?:(?:^|\s)(عدم|لا|ليس|ليست|ما|بدون|بلا|نقص|يفتقر|تفتقر)\s(?:(?:يوجد|توجد|تتوفر|يتوفر|توفر|توفير|وجود|فيه|فيها|به|بها|لديه|لديها|لديهم|عنده|عندها|عندهم|في|المستشفى|المنشأ[ةه]|المركز|القسم)\s){0,3}(?:ال)?(?:غرف|غرفه|غرفة)\s(?:\S+\s?){0,1}(?:عزل|العزل|ضغط|الضغط|سالب|سلبي)|(?:غرف|غرفه|غرفة)\s(?:ال)?(?:عزل|ضغط)\S*\s(?:\S+\s){0,2}(?:غير متوفر|غير موجود|ناقص|معدوم|مفقود))/,
    add: "يجب توفير غرفة عزل سالبة الضغط للأمراض المنقولة عن طريق الهواء مطابقة لمواصفات الوزارة يجب أن يجهز المستشفى بالأجهزة والمعدات اللازمة وغرف للعزل",
    target: [["reg-phi", 11], ["law-phi", 11]] },
  // ——— نظام الوقاية من متلازمة العوز المناعي المكتسب (م/41 لعام 1438هـ): يُقدَّم على قواعد الامتناع والسرية العامة
  { re: /^(?=.*((^|[\s،.(«])(و|ف|ب|ل)?(ال)?(إيدز|ايدز|أيدز)|نقص (ال)?مناع[ةه]|العوز المناعي|HIV|hiv))(?=.*(رفض|يرفض|ترفض|رفضت|امتنع|يمتنع|تمتنع|ما رضي|مارضي|ما يعالج|ما عالج))/,
    add: "لا يجوز لأي جهة صحية الامتناع عن تقديم الرعاية الطبية اللازمة لأي مصاب بسبب إصابته عدم رفض التدخلات الجراحية او التخدير او التنظير او علاج الإسنان",
    target: [["law-hiv", 4], ["law-hiv", 21], ["law-hiv", 23, null, "soft"]], drop: [["reg-hp", 5], ["law-hp", 5]], noAnnex: true },
  { re: /^(?=.*((^|[\s،.(«])(و|ف|ب|ل)?(ال)?(إيدز|ايدز|أيدز)|نقص (ال)?مناع[ةه]|العوز المناعي|HIV|hiv))(?=.*(سر|سري[ةه]|أفش|افش|إفشاء|افشاء|نشر|فضح|كشف (اسم|إصاب|اصاب|حال|مرض)|أخبر|اخبر|بلغ (جه[ةه]|ال)?(عمل|مدرس[ةه]|اهل|أهل)))/,
    add: "على جميع العاملين في الجهات الصحية وغيرها المحافظة على سرية المعلومات الخاصة بالمصاب ولا يجوز إفشاء هذه المعلومات عدم كشف حالة الاصابة في مكان العمل أو التعليم",
    target: [["law-hiv", 16], ["law-hiv", 24, null, "soft"]], drop: [["law-hp", 21], ["law-hp", 5]], noAnnex: true },
  { re: /^(?=.*((^|[\s،.(«])(و|ف|ب|ل)?(ال)?(إيدز|ايدز|أيدز)|نقص (ال)?مناع[ةه]|العوز المناعي|HIV|hiv))(?=.*(فصل|فصلو|طرد|منع\S* من (ال)?(عمل|دراس|تعليم|مدرس)|حرم\S* من (ال)?(عمل|دراس|تعليم)))/,
    add: "لا يجوز منع المصاب من التمتع بالحقوق المقرة له بموجب الأنظمة أو منعه من حق متابعة تعليمه أو فصله من عمله بسبب مرضه",
    target: [["law-hiv", 8], ["law-hiv", 21], ["law-hiv", 23, null, "soft"]], noAnnex: true },
  { re: /^(?=.*((^|[\s،.(«])(و|ف|ب|ل)?(ال)?(إيدز|ايدز|أيدز)|نقص (ال)?مناع[ةه]|العوز المناعي|HIV|hiv))(?=.*(فحص|اختبار|تحليل))(?=.*(إجبار|اجبار|يجبر|تجبر|إلزام|الزام|يلزم|تلزم|يشترط|تشترط|شرط|فرض|يفرض|تفرض|بدون موافق|دون موافق))/,
    add: "لا يجوز فرض اختبار الإيدز إلا في الحالات الآتية",
    target: [["law-hiv", 9], ["law-hiv", 23, null, "soft"]], noAnnex: true },
  { re: /^(?=.*((^|[\s،.(«])(و|ف|ب|ل)?(ال)?(إيدز|ايدز|أيدز)|نقص (ال)?مناع[ةه]|العوز المناعي|HIV|hiv))(?=.*(تمييز|يميز|تميز|وصم|إهان|اهان|كرام|عنصري|يحتقر|استغلال|حامل|اجهاض|إجهاض|حضان))/,
    add: "يحظر كل فعل أو امتناع يشكل تمييزاً ضد المصابين ويؤدي إلى الحط من كرامتهم أو الانتقاص من حقوقهم",
    target: [["law-hiv", 21], ["law-hiv", 6], ["law-hiv", 24, null, "soft"]], noAnnex: true },
  // ——— نظام تداول بدائل حليب الأم (م/49 لعام 1425هـ): تُقدَّم مواده على قواعد الإعلانات والهدايا العامة
  { re: /^(?=.*(حليب|بدائل|بديل لحليب|فورمولا|اغذي[ةه] (ال)?رضع|أغذي[ةه] (ال)?رضع))(?=.*(هدي[ةه]|هدايا|عمول|مكافا|مكافأ|فلوس|مبلغ|نسب[ةه]|يتقاضى|تتقاضى|رحل[ةه]|سفر[ةه]|مؤتمر|ندو[ةه]|دور[ةه]|دورات|منح[ةه]|عشاء))(?=.*(طبيب|دكتور|ممرض|ممرض[ةه]|ممارس|موظف|عامل|منسوب|اخصائي|أخصائي|قابل[ةه]|استشاري))/,
    add: "يحظر على العاملين الصحيين وأعضاء أسرهم قبول أي مكافأة مالية أو عينية قد تقدم لهم من المنتجين والموردين والموزعين لبدائل حليب الأم لا يجوز لأي فرد من منسوبي مؤسسات الرعاية الصحية الاستفادة من إسهامات قد تقدم له من شركات المنتجات حضور الدورات أو الندوات أو المنح الدراسية",
    target: [["law-bms", 16], ["law-bms", 17], ["law-bms", 21, null, "soft"]], drop: [["law-hp", 12], ["law-hp", 29], ["law-hp", 19]], noAnnex: true },
  { re: /^(?=.*(حليب (ال)?(اطفال|أطفال|رضع|رضيع|صناعي|اصطناعي)|بدائل|بديل لحليب|بديل (ال)?حليب|فورمولا))(?=.*(علب|علب[ةه]|عبو[ةه]|عبوات|ملصق|بطاق[ةه]|غلاف|كرتون))(?=.*(صور[ةه] طفل|صور[ةه] (ال)?اطفال|صور[ةه] (ال)?أطفال|صور (ال)?(اطفال|أطفال)|ملحوظ[ةه] مهم[ةه]|بدون بيانات|ناقص[ةه] (ال)?بيانات|المكونات|(ال)?سن (ال)?مناسب|(ال)?عمر (ال)?مناسب))/,
    add: "يجب وضع بطاقة على كل عبوة بطريقة واضحة تسهل قراءتها وفهمها وتصعب إزالتها ويجب ألا تحمل البطاقة أو العبوة أي صورة للأطفال وأن يكتب على العبوة السن المناسب للاستعمال",
    target: [["law-bms", 10], ["law-bms", 11], ["law-bms", 20, null, "soft"]], drop: [["law-hp", 5], ["law-hp", 19], ["law-hp", 21], ["law-hp", 31], ["law-hp", 32]], noAnnex: true },
  { re: /^(?=.*(حليب|بدائل|بديل لحليب|فورمولا|اغذي[ةه] (ال)?رضع|أغذي[ةه] (ال)?رضع))(?=.*(عين[ةه]|عينات|مجان|مخفض|ببلاش|بدون مقابل|هدي[ةه] من|تبرع))(?!.*(ايتام|أيتام|دار (ال)?تربي[ةه]))/,
    add: "على مؤسسات الرعاية الصحية عدم قبول أي عينة مجانية أو مخفضة الأسعار من حليب الأطفال الرضع وأغذيتهم تقديم المنتجين والموردين والموزعين للأمهات ولمؤسسات الرعاية الصحية أي عينة من هذه المنتجات",
    target: [["law-bms", 13], ["law-bms", 5], ["law-bms", 21, null, "soft"]], noAnnex: true },
  { re: /^(?=.*(حليب|بدائل|بديل لحليب|فورمولا|اغذي[ةه] (ال)?رضع|أغذي[ةه] (ال)?رضع|رضاعات|زجاجات (ال)?(ارضاع|إرضاع|رضاع[ةه])|حلمات))(?=.*(اعلان|إعلان|اعلانات|إعلانات|بوستر|ملصق|لوح[ةه]|دعاي|ترويج|(ي|ت)?روج|بروشور|منشور|كتيب|نشر[ةه]|يوزع|توزع|توزيع|معروض|يعرض|تعرض|عرض))/,
    add: "يحظر الإعلان والترويج بأي شكل من الأشكال لبدائل حليب الأم وأغذية الرضع استخدام مؤسسات الرعاية الصحية للترويج لهذه المنتجات أو الإعلان عنها أو عرضها أو توزيعها",
    target: [["law-bms", 5], ["law-bms", 21, null, "soft"]], drop: [["law-phi", 31], ["annex-10", 1], ["annex-10", 3], ["law-hp", 10], ["law-hp", 29], ["law-phi", 21], ["law-phi", 10], ["law-phi", 14]], noAnnex: true },
  { re: /^(?=.*(حليب|بدائل|بديل لحليب|فورمولا))(?=.*(مندوب|موظف (ال)?شرك[ةه]|موظفين (ال)?شرك[ةه]|موظفي (ال)?شرك[ةه]|عامل (ال)?شرك[ةه]|من (ال)?شرك[ةه]|تابع(ين|[ةه])? (ل|ال)?شرك[ةه]))(?=.*(يعمل|تعمل|يشتغل|تشتغل|يداوم|تداوم|موجود|موجودة|داخل|جناح|قسم|حضان[ةه]|ولاد[ةه]|توليد|مواليد|امومه|أموم[ةه]))/,
    add: "يحظر على مؤسسات الرعاية الصحية استخدام موظفي المنتجين لبدائل حليب الأم ومورديها والموزعين لها واستخدام عمالهم للعمل في مجال رعاية الأمومة والطفولة",
    target: [["law-bms", 9], ["law-bms", 21, null, "soft"]], noAnnex: true },
  { re: /^(?=.*(رضاع[ةه] (ال)?طبيعي[ةه]|الرضاع[ةه]|رضاعه))(?=.*(لا يوجد|لا توجد|ما فيه|ما فيها|ما في|مافي|مافيه|عدم|بدون|غير موجود|ما عندهم|ما يدعمون|لا يشجع|لا تشجع|ما يشجعون))/,
    add: "على مؤسسات الرعاية الصحية اتخاذ التدابير الملائمة لتشجيع الرضاعة الطبيعية وحمايتها من خلال تقديم المشورة والمعلومات والتدريب للعاملين الصحيين توفير عيادة لدعم الرضاعة الطبيعية",
    target: [["law-bms", 12], ["reg-phi", 11], ["law-bms", 21, null, "soft"]], noAnnex: true },
  // أكياس أو حاويات النفايات ممتلئة أو غير مقفلة ← المرفق (4) 5-5: تقفل عند الامتلاء إلى ثلاثة أرباع حجمها
  { re: /^(?=.*(كيس|اكياس|أكياس|حاوي|حاويات|سل[ةه]))(?=.*(نفاي|مخلفات|زبال))(?=.*(ممتلئ|مليان|مليانه|مليئ|فايض|فائض|طافح|غير مقفل|مو مقفل|مفتوح|ما ?(قفل|تقفل|يقفل)|بدون (قفل|اغلاق|إغلاق)|ثلاث[ةه] ارباع|ثلاث[ةه] أرباع))/,
    add: "تقفل الأكياس بإحكام داخل القسم الذي أنتج النفايات عند الامتلاء إلى ثلاثة أرباع حجمها وتقفل حاويات النفايات الحادة عند الامتلاء إلى الحد المسموح به",
    target: [["annex-4", 22], ["tbl-muni9", 4, null, "soft"]] },
  // احتجاز المريض أو المولود أو الجثة أو أصل الهوية مقابل المستحقات ← لائحة المؤسسات 1/30
  { re: /(احتجز|احتجاز|يحتجز|تحتجز|حجز|حجزو|رفض\S* (تسليم|يسلم|تسلم)|ما (سلم|يسلم|تسلم)|(اخذ|أخذ|اخذو|أخذوا|احتفظ|تحتفظ|يحتفظ)\S*( ب)?(أصل|اصل)? ?(ال)?(هوي|اقام|إقام|جواز|الأوراق الثبوتي|الاوراق الثبوتي))[^.]{0,40}(مريض|مولود|طفل|جث[ةه]|جثمان|متوفى|ميت|هوي[ةه]|اقام[ةه]|إقام[ةه]|جواز|حتى|لين|مقابل|فاتور|يسدد|يدفع|مستحقات|مبلغ|حساب)/,
    add: "لا يحق لأي مؤسسة صحية الاحتفاظ بأصل الأوراق الثبوتية أو احتجاز المرضى أو المواليد أو جثث المتوفين لديهم مقابل مستحقات مالية عليهم",
    target: [["reg-phi", 30], ["law-phi", 21, null, "soft"]], drop: [["law-phi", 7]], noAnnex: true },
  // وفاة أو حادث جنائي لم تبلغ عنه المنشأة ← المؤسسات م30 (التبليغ الفوري لأقرب سلطة أمن ومديرية الشؤون الصحية)
  { re: /^(?=.*(وفا[ةه]|توفي|توفى|متوفى|مات|جنائي|جنائي[ةه]|طعن|طلق ناري|اعتداء))(?=.*((لم|ما|عدم|بدون|دون|ولم) ?(ت|ي)?(بلغ|بلّغ|ابلاغ|إبلاغ|تبليغ|الإبلاغ|الابلاغ|يتم الإبلاغ|يتم الابلاغ)|(الجهات|السلطات|الشرطة) (الأمني|الامني)))/,
    add: "يجب على المؤسسة الصحية الخاصة أن تبلغ فوراً أقرب سلطة أمن مختصة ومديرية الشؤون الصحية بالمنطقة عن أي حادث جنائي أو وفاة تحدث للمرضى",
    target: [["law-phi", 30], ["law-hp", 20, /(طبيب|تقرير|شهاد)/, "soft"], ["law-phi", 21, null, "soft"]], drop: [["law-hp", 26], ["law-hp", 27], ["law-hp", 34]], noAnnex: /^(?!.*(مواليد|مولود))/ },
  // الأسعار غير معلنة أو غير معتمدة ← المؤسسات م7 (قبل ضوابط العروض والتخفيضات في المرفق 10)
  { re: /^(?!.*(عرض|عروض|خصم|تخفيض|اعلان|إعلان))(?=.*(سعر|اسعار|أسعار|الأسعار|الاسعار|تسعير))(?=.*(معلن|يعلن|تعلن|لوح[ةه]|مكان بارز|معتمد|اعلى|أعلى|زياد|زائد|بيان|تقرير تقريبي|تكلف))/,
    add: "على كل مؤسسة صحية خاصة تحديد أسعار الخدمات وتعتمدها الوزارة وضع الأسعار في مكان بارز وبخط واضح أسعار الخدمات الصحية المعتمدة",
    target: [["law-phi", 7], ["reg-phi", 7], ["law-phi", 21, null, "soft"]], drop: [["annex-10", 1], ["annex-10", 3]], noAnnex: true },
  // ترخيص المنشأة (لا الممارس) منتهٍ: الاستمرار في التشغيل دون التجديد (لائحة المؤسسات م19)، وللصيدلية التجديد قبل ثلاثة أشهر (لائحة الصيدلة م7)
  { re: /^(?!.*(ممارس|طبيب|دكتور|ممرض|فني|اخصائي|أخصائي|موظف|الصيدلي |صيدلي |عامل))(?=.*(ترخيص|رخص))(?=.*(منتهي|انته|خلصان|خالص|ما جدد|ماجدد|لم يجدد|لم تجدد|بدون تجديد|ما تجدد))(?=.*صيدلي[هة])/,
    add: "تجديد ترخيص الصيدلية قبل انتهاء مدته بثلاثة أشهر", target: [["reg-pharm", 7], ["law-pharm", 2]], noAnnex: true },
  { re: /^(?!.*(ممارس|طبيب|دكتور|ممرض|فني|اخصائي|أخصائي|موظف|صيدلي|عامل))(?=.*(ترخيص|رخص))(?=.*(منتهي|انته|خلصان|خالص|ما جدد|ماجدد|لم يجدد|لم تجدد|بدون تجديد|ما تجدد))(?=.*(منشا|منشأ|مؤسس|عياد|مستوصف|مجمع|مستشف|مختبر|مركز))/,
    add: "الاستمرار بتشغيل المؤسسة الصحية بعد انتهاء مدة الترخيص دون البدء في إجراءات التجديد", target: [["reg-phi", 19], ["law-phi", 4], ["law-phi", 21, null, "soft"]], noAnnex: true },
  // جهاز التعقيم (الأوتوكلاف) غير موجود/معطّل: نظام مكافحة العدوى (لائحة المؤسسات م3) والدليل الوطني (التعقيم بالبخار ص448) وتجهيزات العيادة (المرفق 2)
  { re: /(اوتوكلاف|أوتوكلاف|جهاز (ال)?تعقيم|اجهز[هة] (ال)?تعقيم|(ال)?تعقيم (خربان|معطل|متعطل|عطلان|واقف|متوقف|مو شغال|ما يشتغل|ما يعمل|لا يعمل|غير شغال))/,
    add: "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى جهاز تعقيم أوتوكلاف تتطلب تعقيم بعد استخدام أي مريض",
    target: [["reg-phi", 3], ["annex-3", 448], ["annex-2", 1, null, "soft"]] },
  // سلامة الحريق: لا نص عقابي خاص في الأنظمة الصحية؛ المرجع اشتراطات السلامة (المرفق 1) وفي غرفة النفايات (المرفق 4 م8)،
  //   وفي المنشآت التي لها مرفق خاص يُقدَّم مرفقها
  { re: /(طفاي|اطفاء|إطفاء|حريق|حرائق|الدفاع المدني|مخرج (ال)?طوارئ|مخارج (ال)?طوارئ|سلم (ال)?طوارئ|خط[ةه] (ال)?[اإ]خلاء|كاشف (ال)?دخان|انذار (ال)?حريق)/,
    add: "أدوات السلامة والحماية ضد الحريق ونظام مكافحة الحريق واشتراطات الدفاع المدني",
    target: [["annex-4", 25, /نفاي|زبال|مخلفات/], ["annex-44", 8, /تغذي|مطبخ/], ["annex-45", 24, /غسيل|كلوي|كلى/], ["annex-42", 3, /معمل|تركيبات/], ["annex-18", 17, /مستشفى|مستشفي|مستشفيات/], ["annex-1", 6, /^(?!.*(نفاي|زبال|مخلفات|تغذي|مطبخ|غسيل|كلوي|معمل|تركيبات))/], ["annex-1", 5, /اخلاء|إخلاء|هروب|مخرج|مخارج|سلم/]] },
  // استشاري أو نائب أول في عدة مؤسسات: الحد الأقصى ثلاث (اللائحة م8/2-ب)
  { re: new RegExp(`(استشاري|نائب اول|نائب أول)[^.]{0,30}((ثلاث|ثلاثة|اربع|أربع|خمس|عدة|عده|اكثر من|أكثر من) ?${QS_PLACES}|${QS_PLACES}\\S*(ين|تين))`),
    add: "يجوز للطبيب الاستشاري أو الطبيب النائب أول العمل في ثلاث مؤسسات صحية كحد أقصى", target: [["reg-phi", 8]] },
  // صرف أو بيع دواء بلا وصفة ← «يحظر على الصيدلي أن يصرف أي دواء إلا بوصفة طبية» (مزاولة المهن م23)
  { re: /(بدون|دون|بلا|من غير|بغير) (ال)?(وصف|روشت)/,
    add: "يحظر على الصيدلي أن يصرف أي دواء إلا بوصفه طبية", target: [["law-hp", 23], ["law-hp", 28], ["reg-pharm", 16, null, "soft"]], noAnnex: true }, // اللائحة م23 لا تتناول الصرف دون وصفة (قرار 2026-12)
  // ممارس (مرخص) يعمل في منشأة غير مرخصة أو ملغى ترخيصها ← المخالفة الأصل على المنشأة: لا تشغيل إلا بترخيص (المؤسسات م4) وعقوبتها (م20)؛
  //   والممارس: لا يعمل في مؤسسة أخرى إلا وترخيصها ساري (لائحة المؤسسات 2/8-أ-1)، ويحظر عليه مساعدة من يمارس بصورة غير مشروعة (مزاولة م14/أ) وعقوبتها (م28/7)
  { re: new RegExp((() => {
      const who = "(ممارس|طبيب|طبيبه|طبيبة|دكتور|دكتوره|ممرض|ممرضه|ممرضة|صيدلي|صيدلانية|فني|فنية|اخصائي|أخصائي|اخصائيه|أخصائية|معالج|معالجة|قابله|قابلة|جراح|استشاري|موظف|كادر)";
      const place = "(منشأ|منشا|عياد|مستوصف|مجمع|مستشفى|مستشفي|مركز|مختبر|مؤسس|موسس|محل|صالون|مشغل|استراح|شق[هة]|بيت|منزل)";
      const unl = "(غير (مرخصه|مرخصة|مرخص|نظاميه|نظامية|نظامي)|(ليس لها|ما لها|مالها|ما عندها|ماعندها|ليس لديها|بدون|دون|بلا|من غير) (ال)?(ترخيص|رخص|تصريح)(?! ?(ال)?(مهني|مزاول|ممارس|هيئ|من (ال)?هيئ))|(ترخيصها|رخصتها|ترخيصه|رخصته) (منته|ملغ|موقوف|مسحوب|ما ?جدد)|(ملغى|ملغي|مسحوب|منتهي|موقوف) (ترخيصها|ترخيصه)|مغلق|مقفل|بالشمع)";
      return `${who}\\S*[^.]{0,40}${place}\\S*( \\S+)?\\s${unl}`;
    })()),
    add: "لا يجوز افتتاح أي مؤسسة صحية خاصة أو تشغيلها إلا بعد الحصول على التراخيص اللازمة يعاقب كل من قام بفتح مؤسسة صحية خاصة دون ترخيص لا يجوز تشغيل الممارس الصحي على مؤسسة صحية أخرى إلا أن يكون ترخيص كلا المؤسستين ساري المفعول تقديم مساعدة لأي شخص يمارس مهنة صحية بصورة غير مشروعة",
    target: [["law-phi", 4], ["law-phi", 20], ["reg-phi", 8], ["law-hp", 14], ["law-hp", 28],
      ["reg-hp", 3, /(ملغ|مسحوب|موقوف|منته|مغلق|مقفل|بالشمع)/, "soft"]],
    drop: [["law-hp", 2], ["law-phi", 8], ["law-phi", 21], ["law-hp", 23], ["reg-pharm", 10], ["reg-hp", 14], ["law-hp", 12]], noAnnex: true },
  // ترخيص المنشأة (لا الممارس) منتهٍ ← لا يجوز الاستمرار بالتشغيل بعد انتهاء الترخيص دون البدء في التجديد (لائحة المؤسسات 1/19)،
  //   ولا تشغيل إلا بعد الحصول على التراخيص (المؤسسات م4). مواد ترخيص الممارس لا تنطبق هنا
  { re: /^(?![\s\S]*(ممارس|طبيب|دكتور|ممرض|صيدلي(?![هة])|صيدلاني|فني|اخصائي|أخصائي|موظف|عامل))[\s\S]*(عياد|مجمع|مستوصف|مستشف|منشأ|منشا|مؤسس|مختبر|مركز)[^.]{0,40}(ترخيص|رخص)\S*[^.]{0,25}(منتهي|انتهى|انتهت|انتهاء|منتهى|غير ساري|لم يجدد|لم يتم تجديد|ما جدد|بدون تجديد)|^(?![\s\S]*(ممارس|طبيب|دكتور|ممرض|صيدلي(?![هة])|فني|اخصائي|أخصائي))[\s\S]*(عياد|مجمع|مستوصف|مستشف|منشأ|منشا|مؤسس|مختبر|مركز)[^.]{0,40}(انتهى|انتهت|انتهاء) (ال)?(ترخيص|رخص)/,
    add: "لا يجوز الاستمرار بتشغيل المؤسسة الصحية بعد انتهاء مدة الترخيص دون البدء في إجراءات التجديد لا يجوز افتتاح أي مؤسسة صحية خاصة أو تشغيلها إلا بعد الحصول على التراخيص اللازمة",
    target: [["reg-phi", 19], ["law-phi", 4]], drop: [["reg-phi", 8], ["law-hp", 2], ["law-hp", 28], ["law-phi", 8], ["reg-hp", 3]] },
  // ترخيص الممارس منتهٍ ← على المؤسسة إيقافه حتى التجديد (لائحة المؤسسات الخاصة 1/8)، ومدة الترخيص سنتان (لائحة المزاولة 2/2)
  { re: /(ترخيص|رخص|الترخيص|الرخص)\S*[^.]{0,25}(منتهي|انتهى|انتهت|انتهاء|منتهى|غير ساري|غير ساريه|غير سارية|لم يجدد|لم يتم تجديد|ما جدد|بدون تجديد|ملغي|ملغى)|(انتهى|انتهت|انتهاء) (ال)?(ترخيص|رخص)/,
    add: "تلتزم المؤسسة الصحية في حال انتهاء ترخيص الممارس بإيقافه عن العمل حتى تجديد الترخيص يحظر ممارسة أي مهنة صحية إلا بعد الحصول على ترخيص زاول المهن الصحية دون ترخيص",
    target: [["reg-phi", 8], ["law-hp", 2], ["law-hp", 28], ["law-phi", 21], ["reg-hp", 3, null, "soft"]], drop: [["law-phi", 4], ["law-phi", 20]] },
  // منشأة تشغّل ممارساً بلا ترخيص ← حظر التشغيل على المؤسسة (المؤسسات م8) وعقوبتها (م21) أولاً، ثم حظر المزاولة وعقوبتها
  // ——— الصيدليات: وقائع لها مادة خاصة في نظام المنشآت والمستحضرات الصيدلانية، تُقدَّم على قواعد المؤسسات والمهن العامة
  { re: /صيدلي[ةه][^.]{0,50}(صيادل|صيدلي(?![ةه])|فني)\S*[^.]{0,30}(غير مرخص|بدون ترخيص|دون ترخيص|بلا ترخيص|ما عند\S* ترخيص|ليس لدي\S* ترخيص|لا يحمل ترخيص)|(صيادل[ةه]|فني (ال)?صيدل\S*|فنيي (ال)?صيدل\S*)[^.]{0,30}(غير مرخص|بدون ترخيص|دون ترخيص|بلا ترخيص)/,
    add: "لا يجوز للمنشأة الصيدلية تشغيل الصيادلة أو فنيي الصيدلة غير المرخص لهم لا يجوز للمنشأة الصيدلية تشغيل الصيادلة أو فنيي الصيدلة إلا بعد حصولهم على ترخيص مزاولة المهنة",
    target: [["law-pharm", 10], ["reg-pharm", 10], ["law-hp", 2, null, "soft"]], drop: [["law-phi", 8], ["law-phi", 4], ["law-phi", 20], ["law-phi", 21]], noAnnex: true },
  { re: /صيدلي[ةه]\S*[^.]{0,40}((بدون|دون|بلا|قبل|من غير|ما عندها|ليس لها) (ال)?(حصول على )?(ال)?(ترخيص|رخص)|غير مرخص[ةه])|(فتح|افتتاح|افتتح|افتُتحت|افتتحت|فتحت)\S*[^.]{0,20}صيدلي[ةه][^.]{0,30}(بدون|دون|قبل|بلا) (ال)?(حصول على )?(ال)?(ترخيص|رخص)/,
    add: "لا يسمح بفتح منشأة صيدلية إلا بعد الحصول على الترخيص اللازم من الوزارة باسم مالك المنشأة تمنح الوزارة تراخيص الصيدليات",
    target: [["law-pharm", 2], ["reg-pharm", 2], ["law-pharm", 37, null, "soft"]], drop: [["law-phi", 4], ["law-phi", 20], ["law-phi", 8], ["law-hp", 2], ["law-hp", 28]] },
  { re: /(مستحضر|دواء|ادوي[ةه]|أدوي[ةه]|مكمل|منتج|عشب)\S*[^.]{0,40}(غير (مسجل|مسجله|مسجلة)|(قبل|بدون|دون|من غير) (ال)?تسجيل)/,
    add: "يحظر تداول المستحضرات الصيدلانية والعشبية قبل تسجيلها لدى الوزارة يحظر استيراد أو تداول أو حيازة أي مستحضر صيدلاني غير مسجل",
    target: [["law-pharm", 19], ["reg-pharm", 19]], noAnnex: true },
  { re: /(صيدل|مستحضر|دواء|ادوي|أدوي)[^.]{0,50}(غير (مسعر|مسعره|مسعرة)|(بدون|قبل|دون) (ال)?تسعير|(ب)?سعر (مختلف|اعلى|أعلى|اغلى|أغلى|يختلف)|يختلف عن (ال)?سعر|فوق (ال)?سعر)/,
    add: "يحظر بيع المستحضرات الصيدلانية قبل تسعيرها من الجهة المختصة لا يجوز عرض المستحضرات الصيدلانية للبيع بسعر مختلف عما هو مسجل لدى الهيئة العامة للغذاء والدواء",
    target: [["law-pharm", 14], ["reg-pharm", 13]], noAnnex: true },
  { re: /^(?=.*صيدلي[ةه]|.*صيدليات|.*منشأ[ةه] صيدل)(?=.*(منفع|هدايا|هدي[ةه]|عمول|مكافا|مكافأ))(?=.*(شرك[ةه]|شركات|مستودع|وكيل|وكلاء|موزع))/,
    add: "يحظر على المنشآت الصيدلية الحصول على أي منفعة مادية أو عينية من شركات أو وكلاء أو موزعين أو مستودعات الأدوية",
    target: [["reg-pharm", 13], ["law-hp", 12, null, "soft"]], noAnnex: true },
  { re: /(تشغ|يشغ|شغل|مشغل|توظ|يوظ|وظف|تعين|يعين|تعيين|استقد|تستعين|متعاقد|تتعاقد)\S*[^.]{0,40}((بدون|دون|بلا|من غير|بغير|ليس لدي\S*|ما عند\S*|ماعند\S*) (ال)?(ترخيص|رخص|تصنيف)|غير (مرخص|مصنف))/,
    add: "لا يجوز للمؤسسة الصحية الخاصة تشغيل الأطباء أو غيرهم من الممارسين الصحيين إلا بعد حصولهم على ترخيص من الوزارة بمزاولة المهنة يحظر ممارسة أي مهنة صحية إلا بعد الحصول على ترخيص",
    target: [["law-phi", 8], ["law-phi", 21], ["law-hp", 2], ["law-hp", 28]], drop: [["law-phi", 4], ["law-phi", 20]] },
  // ممارس (لا منشأة) يعمل بلا ترخيص ← حظر المزاولة (مزاولة م2) وعقوبتها (م28/1)، وحظر تشغيله على المؤسسة (المؤسسات م8) وعقوبتها (م21)
  // ——— الممارس: نشر مقاطع العمليات، وانتحال لقب أو تخصص
  { re: /(نشر|ينشر|تنشر|صور|يصور|تصور|تصوير|بث|يبث|نزل|ينزل)\S*[^.]{0,70}(عملي[ةه]|عمليات|جراح[ةه]|الاجراء العلاجي|الإجراء العلاجي|اجراءات علاجي|إجراءات علاجي)/,
    add: "يحظر على الممارس الصحي تصوير أو نشر العمليات الجراحية أو الإجراءات العلاجية ما لم تتوافر موافقة خطية من المريض موافقة المؤسسة الصحية",
    target: [["reg-hp", 5], ["law-hp", 21, null, "soft"]], noAnnex: true },
  { re: /(لقب|ألقاب|القاب|يكتب|كتب|يسمي نفسه|مسمى|اللوح[ةه]|الوصف)\S*[^.]{0,40}(استشاري|استشارى|بروفيسور|بروفسور|بروف|أستاذ|استاذ|أخصائي|اخصائي|دكتوراه)[^.]{0,40}(وهو|وهي|بينما|مع انه|مع أنه|مصنف|غير مصنف|لم يحصل|ما حصل|ما عنده)/,
    add: "يحظر على الممارس الصحي أن يسجل على اللوحات أو البطاقات أو الوصفات الطبية أو الإعلانات ألقابا علمية أو تخصصات لم يحصل عليها",
    target: [["law-hp", 10]], noAnnex: true },
  { re: new RegExp(`(ممارس|طبيب|طبيبه|طبيبة|دكتور|ممرض|صيدلي|فني|اخصائي|أخصائي|اخصائيه|أخصائية|اختصاصي|موظف|موظفه|موظفة|معالج|عامل|عامله|عاملة|قابله|قابلة|جراح|مسعف)[^.]{0,40}((بدون|دون|بلا|من غير|بغير|ما عند\\S*|ماعند\\S*|ليس لدي\\S*|لا يحمل|ما يحمل) (ال)?(ترخيص|رخص|تصنيف)|غير (مرخص|مصنف))`),
    add: "يحظر ممارسة أي مهنة صحية إلا بعد الحصول على ترخيص بذلك من الوزارة زاول المهن الصحية دون ترخيص لا يجوز للمؤسسة الصحية الخاصة تشغيل الممارسين الصحيين إلا بعد حصولهم على ترخيص",
    target: [["law-hp", 2], ["law-hp", 28], ["law-phi", 8], ["law-phi", 21]], drop: [["law-phi", 4], ["law-phi", 20]] },
  // منشأة (لا ممارس) تعمل بلا ترخيص ← لا يجوز افتتاح مؤسسة أو تشغيلها إلا بترخيص (المؤسسات م4) وعقوبة الفتح دون ترخيص (م20)
  { re: /(مستوصف|عياد|مجمع|مستشفى|مستشفي|مركز|مختبر|منشأ|منشا|مؤسس|موسس|محل|مشغل|صالون)\S*[^.]{0,40}((بدون|دون|بلا|من غير|بغير|ما عند\S*|ماعند\S*|ليس لدي\S*|ليس لها|ما لها|مالها) (ال)?(ترخيص|رخص)|غير (مرخص|مرخصه|مرخصة))/,
    add: "لا يجوز افتتاح أي مؤسسة صحية خاصة أو تشغيلها إلا بعد استكمال جميع الشروط والحصول على الترخيص يعاقب كل من قام بفتح مؤسسة صحية خاصة دون ترخيص",
    target: [["law-phi", 4], ["law-phi", 20]], drop: [["law-hp", 2], ["law-hp", 28], ["law-phi", 8]] },
  // تقرير طبي أو إجازة مرضية أو شهادة صحية غير صحيحة (تزوير، بلا كشف، مبالغ فيها، بيعها)
  // ← حظر تسهيل حصول المريض على ميزة غير مستحقة (مزاولة م14/د) وحظر التقارير غير الصحيحة (اللائحة 1/14)،
  //   والدقة والموضوعية في التقارير (م15، اللائحة 1/15)، وعقوبتها غرامة حتى 50 ألفاً (م29)، والمساءلة التأديبية (م31)
  { re: new RegExp((() => {
      const bad = "(زور|يزور|تزور|زورت|تزوير|مزور|مزوره|مزورة|غير صحيح|غير صحيحه|غير صحيحة|غير حقيقي|وهمي|وهميه|وهمية|كاذب|كاذبه|كاذبة|مزيف|مزيفه|مزيفة|مبالغ فيه|مبالغ فيها|(بدون|دون|بلا|من غير) (كشف|فحص|معاينه|معاينة|ما يشوف|ما يكشف)|(لم|ما) ?(يكشف|كشف|يفحص|فحص|يشوف|شاف|يعاين)|(^|\\s)(يبيع|تبيع|باع|بيع|يتاجر|تتاجر|يتاجرون)\\s|(يبيع|تبيع|باع|بيع|يصدر|تصدر|أصدر|اصدر|يعطي|تعطي|اعطى|أعطى)[^.]{0,15}(مقابل|بفلوس|بمبلغ|بدون|دون|بلا))";
      const obj = "(تقرير|تقارير|إجاز|اجاز|سكليف|عذر|اعذار|أعذار|شهاد\\S* (صحي|طبي|لياق|مرضي|وفا|ميلاد)|لياقه|لياقة)";
      return `${bad}[^.]{0,40}${obj}|${obj}\\S*[^.]{0,40}${bad}`;
    })()),
    add: "يحظر على الممارس الصحي إصدار تقارير غير صحيحة أو مبالغ فيها بغرض حصول المريض على إجازة مرضية أو شهادة صحية تسهيل حصول المريض على أي ميزة أو فائدة غير مستحقة الدقة والموضوعية التقارير الطبية",
    target: [["reg-hp", 14], ["law-hp", 14], ["law-hp", 29], ["law-hp", 15], ["reg-hp", 15], ["law-hp", 31],
      ["law-hp", 20, /وفا/], ["reg-hp", 20, /وفا/], ["law-hp", 28, /وفا/]],
    drop: [["law-hp", 20, /^(?![\s\S]*وفا)/], ["reg-hp", 20, /^(?![\s\S]*وفا)/], ["law-hp", 28, /^(?![\s\S]*وفا)/], ["law-hp", 11], ["law-phi", 12], ["law-phi", 30],
      ["law-hp", 2], ["law-phi", 4], ["law-phi", 8], ["law-phi", 20]], noAnnex: true },
  // رفض علاج مريض أو الكشف عليه دون سبب (غير إسعافي) ← «امتنع عن علاج مريض دون سبب مقبول» (مزاولة م28/6)
  // واحترام حقوق المرضى (اللائحة 1/5)؛ وإن كانت المنشأة هي الممتنعة: «الامتناع عن تقديم خدمة دون مبرر نظامي» (جدول 9/3/4)
  { re: /^(?![\s\S]*(طوار|طارئ|اسعاف|إسعاف|حرج|حادث|انعاش|إنعاش|نزيف|غيبوب|جلط|ولادة|ولاده))[\s\S]*(رفض|امتنع|يمتنع|تمتنع|يرفض|ترفض|ما رضي|مارضي)\S*[^.]{0,30}(علاج|يعالج|تعالج|معالج|الكشف|يكشف|تكشف|فحص|يفحص|تفحص|استقبال|يستقبل|تستقبل|استقبل|خدم|تنويم|ينوم|موعد|تطعيم)/,
    add: "امتنع عن علاج مريض دون سبب مقبول احترام حقوق المرضى",
    target: [["law-hp", 28], ["reg-hp", 5], ["law-hp", 5], ["tbl-muni9", 8, /(عياد|مستوصف|مستشفى|مستشفي|مجمع|مركز|منشأ|منشا|مؤسس|صيدلي|مختبر|الاستقبال)/]],
    drop: [["law-phi", 16], ["reg-phi", 16], ["law-hp", 8], ["law-phi", 21]], noAnnex: true },
  // إفشاء سر المريض بأي صورة (نشر صورته، الحديث عن حالته، الاطلاع على ملفه، التواصل الاجتماعي)
  // ← حفظ الأسرار (مزاولة م21) وسرية الملف الطبي (اللائحة 1/21)، والمساءلة التأديبية (م31) وعقوباتها (م32)
  { re: new RegExp([
      "(إفشاء|افشاء|أفشى|افشى|كشف|نشر|تسريب|سرب)[^.]{0,20}(?:^|\\s|ال|و|ب)(سر|سره|سرها|سري|أسرار|اسرار|معلومات|بيانات|خصوصي\\S*)(?=\\s|$|[.،؛])",
      "(نشر|ينشر|تنشر|صور|يصور|تصور|تصوير|صوّر|سجل مقطع|فيديو|مقطع)\\S*[^.]{0,30}(مريض|المريض|مريضه|مريضة|المريضه|المريضة|المرضى|مرضى)",
      "(تكلم|تحدث|حكى|حكت|يتكلم|يتحدث|يحكي|تحكي|تكلمت|تحدثت|ذكر)[^.]{0,30}(حال|مرض|تشخيص|معلومات|ملف|اسم)\\S*[^.]{0,15}(مريض|المريض|مريضه|مريضة|المرضى)",
      "(اطلع|اطلاع|يطلع|تطلع|اطلعت|فتح|يفتح|تفتح|صور|سرب)\\S*[^.]{0,20}(ملف|ملفات|سجل|سجلات|تقرير|تقارير)\\S*[^.]{0,15}(مريض|المريض|المرضى|مرضى|طبي|الطبي|الطبيه|الطبية)",
      "(?=.*(مريض|مريضه|مريضة|المرضى|مرضى))(?=.*(سناب|تويتر|انستقرام|انستغرام|تيك ?توك|واتس|التواصل الاجتماعي|السوشل|قروب))",
    ].join("|")),
    add: "يجب على الممارس الصحي أن يحافظ على الأسرار التي علم بها عن طريق مهنته ولا يجوز له إفشاؤها يعد الملف الطبي والمعلومات المدونة فيه من الملفات السرية",
    target: [["law-hp", 21], ["reg-hp", 21], ["reg-hp", 5, /(صور|تصوير|مقطع|فيديو|سناب|تيك)/], ["law-hp", 31], ["law-hp", 32]], drop: [["law-hp", 19], ["law-hp", 5]] },
  // سوء تعامل الممارس مع المريض أو مرافقه (صراخ، إهانة، ألفاظ، استهزاء، تنمر، عنف…)
  // ← احترام كرامة الإنسان (مزاولة م5) وحقوق المرضى ودليل الأخلاقيات (اللائحة 1/5، 2/5)، والمساءلة التأديبية (م31) وعقوباتها (م32)
  { re: /^(?=[\s\S]*(مريض|مرضى|مرافق|مراجع|ذوي|اهل|أهل|طفل|مسن|حامل|والد|والدة))(?=[\s\S]*(سوء|بسوء|إساء|اساء|أساء|صرخ|يصرخ|تصرخ|زعق|يزعق|شتم|يشتم|(^|\s)(سب|سبه|سبها|سبهم)(\s|$)|اهان|أهان|يهين|تهين|إهان|استهز|يستهزئ|تستهزئ|سخر|يسخر|تسخر|تنمر|تلفظ|ألفاظ|الفاظ|جارح|بذي|عنصري|تحقير|يحتقر|تحتقر|طرد|ضرب|يضرب|تضرب|عنف|تحرش|يتحرش|تجاهل|يتجاهل|تتجاهل|بأسلوب|باسلوب|أسلوب سيء|اسلوب سيء|غير لائق))/,
    add: "يزاول الممارس الصحي مهنته في نطاق احترام حق الإنسان في سلامته وكرامته على الممارس الصحي احترام حقوق المرضى وذويهم دليل أخلاقيات مزاولة المهنة خروجا على مقتضيات مهنته أو آدابها",
    target: [["law-hp", 5], ["reg-hp", 5], ["law-hp", 31], ["law-hp", 32]], drop: [["law-hp", 19], ["law-hp", 21]] },
  // ممارس يتجاوز تخصصه أو صلاحياته الإكلينيكية أو إمكاناته (في غير حالة الضرورة)
  // ← حظر عمل يجاوز الاختصاص والإمكانات (مزاولة م9/ب) وعقوبته (م28 فقرة 7)، والعمل وفق جدول الصلاحيات (اللائحة 2/8)،
  //   وامتيازات المؤسسة (لائحة المؤسسات 6/8–9/8)؛ وإن سمحت المنشأة بذلك فالبند البلدي 9/3/5، وأثناء العمليات الإجراء 27.5
  { re: /^(?![\s\S]*(بدون|دون|بلا|غير) (ترخيص|مرخص))[\s\S]*((يتجاوز|تتجاوز|تجاوز|تجاوزت|يتعدى|تتعدى|تعدى|تعدت|خارج|غير|خلاف|يخالف|تخالف|فوق|اكبر من|أكبر من|ليس من|ليست من|مو من|مب من|ما هو من|ما هي من)\s?(حدود |نطاق )?(ال)?(تخصص|اختصاص|امتياز|صلاحي|امكان|إمكان)|(ليس|ليست|مو|مب|ما هو|ما هي|غير) (من )?(ال)?(اختصاص|تخصص)(ه|ها)?)/,
    add: "في غير حالة الضرورة يجاوز اختصاصه أو إمكاناته جدول الصلاحيات والامتيازات الإكلينيكية المعتمدة إبراز الصلاحيات كتابيا",
    target: [["law-hp", 9], ["law-hp", 28], ["reg-hp", 9], ["reg-phi", 8],
      ["tbl-muni9", 9, /(سمح|تسمح|يسمح|سماح|تمكين|مكنت|تكلف|يكلف|كلفت|تكليف)/]],
    drop: [["law-hp", 2], ["law-phi", 4], ["law-phi", 20], ["law-phi", 8], ["law-hp", 7], ["reg-phi", 14, /^(?![\s\S]*(عملي|جراح))/]],
    // مرفقات الامتيازات الإكلينيكية لا تُرجَّح إلا إذا ذُكرت الامتيازات أو الصلاحيات أو العمليات
    noAnnex: /^(?![\s\S]*(امتياز|صلاحي|عملي|جراح))/ },
  // وصف مضاد حيوي أو دواء أو علاج دون داعٍ طبي (زكام وفيروسات، بإفراط، لكل مريض، بلا فحص)
  // ← بذل العناية اليقظة وفق الأصول العلمية (مزاولة م26) والتشخيص بالعناية اللازمة (م15)، والمساءلة التأديبية (م31) وعقوباتها (م32)؛
  //   وإن ترتب ضرر: الخطأ في العلاج (م27/1) واختصاص الهيئة الصحية الشرعية (م34)
  { re: new RegExp((() => {
      const unn = "(بدون|دون|بلا|من غير|بغير) (أي )?(داع|دواع|حاج|سبب|مبرر|ضرور|استطباب|تشخيص|فحص|كشف)|غير (ضروري|لازم|مبرر|مناسب|مطلوب)|(لا|ما) ?(يحتاج|تحتاج|يحتاجه|تحتاجه|يستدعي|تستدعي|له داعي|لها داعي|لهم داعي)|بكثر|بإفراط|بافراط|عشوائي|إسراف|اسراف|إفراط|افراط|لكل (مريض|المرضى|مراجع)|لجميع (المرضى|المراجعين)";
      const drug = "(مضاد|مضادات|انتي ?بيوتك|أنتي ?بيوتك|دواء|أدوية|ادوية|إبر|ابر|ابره|إبرة|كورتيزون|مسكن|مسكنات|مغذي|محاليل)";
      const viral = "(زكام|رشح|نزل[هة] برد|برد|انفلونز|إنفلونز|فيروس|كحه|كحة|سعال)";
      return `${drug}\\S*[^.]{0,40}(${unn})|(${unn})[^.]{0,40}${drug}|(مضاد|مضادات)\\S*[^.]{0,40}${viral}|${viral}\\S*[^.]{0,40}(مضاد|مضادات)`;
    })()),
    add: "يجب أن يستهدف العمل الطبي دائما مصلحة المريض ألا يقوم بإجراء أي عمل طبي لا يحقق فائدة للمريض وصف أدوية أو فحوصات لا لزوم لها",
    target: [["law-hp", 9], ["reg-hp", 9], ["law-hp", 28],
      ["law-hp", 27, /(ضرر|تضرر|حساسي|تحسس|مضاعف|تسمم|مات|توفي|وفاة|تدهور|تنوم|نوم في|العناية المركزة)/], ["law-hp", 34, /(ضرر|تضرر|حساسي|تحسس|مضاعف|تسمم|مات|توفي|وفاة|تدهور|تنوم|العناية المركزة)/]],
    drop: [["law-hp", 23, /^(?![\s\S]*صيدل)/], ["reg-hp", 23, /^(?![\s\S]*صيدل)/], ["reg-pharm", 14], ["law-hp", 14], ["reg-hp", 14],
      ["law-hp", 27, /^(?![\s\S]*(ضرر|تضرر|حساسي|تحسس|مضاعف|تسمم|مات|توفي|وفاة|تدهور|تنوم|العناية المركزة))/], ["law-hp", 34, /^(?![\s\S]*(ضرر|تضرر|حساسي|تحسس|مضاعف|تسمم|مات|توفي|وفاة|تدهور|تنوم|العناية المركزة))/]], noAnnex: true },
  // صيدلي في أكثر من صيدلية: الندب بين الصيدليات (لائحة المنشآت الصيدلانية 9/10) وحظر الإدارة في أكثر من منشأة (مزاولة المهن م23)
  { re: new RegExp(`(صيدل|صيادل)[^.]{0,40}((صيدليتين|منشأتين|منشاتين|فرعين|مكانين)|(اكثر|أكثر) من (صيدلي|منشأ|منشا|فرع|مكان)|(صيدلية|منشأة|فرع|مكان) (ثاني|ثانية|ثانيه|اخرى|أخرى)|(ثلاث|اربع|أربع|عدة|عده) (صيدليات|منشآت|فروع))`),
    add: "يجوز ندب الصيادلة وفنيي الصيدلة بين الصيدليات يحظر على الصيدلي أن يكون مديرا مسئولا في أكثر من منشأة صيدلية", target: [["law-hp", 23], ["reg-pharm", 10]] },
  { re: new RegExp(`(عيادتين|مستشفيين|مستشفين|مجمعين|مستوصفين|منشأتين|منشاتين|مؤسستين|مكانين|جهتين|صيدليتين|مركزين)|(اكثر|أكثر) من ${QS_PLACES}|(عياده|عيادة|مستشفى|مجمع|مستوصف|منشأة|مكان|جهة|صيدلية|مركز) (ثاني|ثانية|ثانيه|اخرى|أخرى|ثانٍ)|(ثلاث|ثلاثة|اربع|أربع|خمس|عدة|عده) ${QS_PLACES}`),
    add: "تشغيل الممارس الصحي الذي لديه ترخيص مزاولة مهنة على مؤسسة صحية أخرى الندب", target: [["reg-phi", 8]] },
  // مبنى الصيدلية وتجهيزاتها (ثلاجة، تكييف، رفوف، أرضية…) ← المواصفات الفنية للصيدليات (لائحة المنشآت الصيدلانية م3)
  { re: /(صيدل)[^.]{0,40}(ثلاج|تبريد|تكييف|مكيف|حرار|رفوف|ارفف|أرفف|اضاء|إضاء|ارضي|أرضي|مساح|دورات المياه|حمام|سقف|تسريب|رطوب|جدران|لوحه|لوحة)|(ثلاج|تكييف|مكيف|رفوف|ارفف|اضاء|إضاء|ارضي|أرضي|سقف|تسريب|رطوب)[^.]{0,40}(صيدل)/,
    add: "يشترط في الصيدليات توفر جميع المواصفات الفنية حسب المرفق", target: [["reg-pharm", 3]] },
  // مبنى المؤسسة الصحية (أرضية، سقف، تسريب، إضاءة، تكييف، دورات مياه، مداخل ذوي الإعاقة) ← لائحة المؤسسات م3 والمرفق (1)
  { re: /^(?!.*(عزل|عدوى|عدوي|تعقيم|معقم|تنظيف|نظاف|ممسح|يمسح|مسح|مطهر|تطهير|نفاي|زبال|مخلفات|ثلاجه الموتى|صيدل))(?=.*(ارضي|أرضي|سقف|جدار|جدران|تسريب|رطوب|تشقق|مكسر|متكسر|اضاء|إضاء|تكييف|مكيف|تهوي|مصعد|منحدر|ذوي الاعاقه|ذوي الإعاقة|دورات المياه|حمامات|المبنى|المبني))/,
    add: "يجب أن تتوفر في مبنى المؤسسة الصحية المعايير والشروط الالتزام بالمواصفات الفنية والهندسية وفق كود البناء السعودي",
    target: [["reg-phi", 3]] },
  // أثاث العيادة وتجهيزاتها الناقصة (كراسي، سرير، ستائر، ميزان، مكتب…) ← لائحة المؤسسات م3/5 والمرفق (2)
  { re: /^(?!.*(تعقيم|معقم|اوتوكلاف|أوتوكلاف|اسعاف|إسعاف)).*(عياد|مستوصف|مجمع|مركز)[^.]{0,30}(لا يوجد|ليس لديه|ناقص|نقص|بدون|ما فيه|مافيه)[^.]{0,15}(كرسي|كراسي|سرير|ستائر|ستاره|ستارة|ميزان|مكتب|اثاث|أثاث|تجهيزات|اجهزه|أجهزة|جهاز)/,
    add: "يجب أن تتوفر بالعيادة المرافق والأثاث والتجهيزات اللازمة وفقاً للقوائم", target: [["reg-phi", 3, null, "soft"], ["annex-2", 1, null, "soft"]] },
  // عدم تعاون المنشأة مع المفتشين أو منعهم ← التعاون مع المفتشين وتسهيل مهامهم (لائحة المؤسسات 4/17) ولجان التفتيش (النظام م17)، وعقوبتها (م21)؛
  //   وفي الصيدليات حق التفتيش وضبط المخالفات (نظام المنشآت الصيدلانية م35)
  { re: /(عدم|ما|مو|ماهي?|لم|بدون|رفض\S*|يرفض|ترفض|امتن\S*|تمتنع|يمتنع)\s?(ال)?(تعاون|يتعاون|تتعاون|متعاون|تسهيل|تمكين|يمكن|تمكن|يخلي|تخلي|دخول|يدخل|يدخلون|اطلاع|الاطلاع|يطلع)[^.]{0,30}(مفتش|التفتيش|الفريق|اللجن|السجل|الملفات)|(منع|منعو|منعوا|يمنع|تمنع|طرد|طردو|عرقل|اعاق|أعاق|يعيق|تعيق)\S*[^.]{0,15}(ال)?(مفتش|التفتيش|فريق|لجن)|(مفتش|التفتيش|فريق التفتيش)[^.]{0,30}(ما تعاون|ما تعاونو|رفض|منع|ما سمح|ما خلو|ما خلوه|عدم تعاون)|(عدم|ما|مو|لم|غير)\s?(ال)?(تعاون|يتعاون|تتعاون|متعاون|متعاونه|متعاونة)\S*\s(ال)?(منشأ|منشا|مؤسس|موسس|عياد|صيدل|مستشف|مجمع|مستوصف|مختبر|مركز|مسؤول|مدير)|(منشأ|منشا|مؤسس|عياد|صيدل|مستشف|مجمع|مستوصف|مختبر|مركز|مسؤول|مدير)\S*\s(\S+\s)?(غير متعاون|ما تعاون|ما يتعاون|ما تتعاون|لم يتعاون|لم تتعاون|رفض التعاون|رفضت التعاون|ترفض التعاون|يرفض التعاون)/,
    add: "على المؤسسات الصحية التعاون مع المفتشين وتسهيل مهامهم لجان للتفتيش على المؤسسات الصحية الخاصة حق التفتيش على المنشآت الصيدلية",
    target: [["reg-phi", 17], ["law-pharm", 35, /صيدل/], ["law-phi", 17], ["law-phi", 21]], drop: [["law-hp", 23], ["reg-hp", 23], ["reg-phi", 3], ["law-phi", 3]], noAnnex: true },
  // ——— وقائع الممارسة (أسئلة «حاورني» الحوارية) ———
  // تجارب على المرضى ← العمليات التجريبية وغير المسبوقة خطأ مهني (مزاولة م27/3)، وإجراءات العمليات
  { re: /(تجارب|تجربه|تجريبي|تجريبيه)[^.]{0,30}(مريض|مرضى|المرضى|انسان|إنسان|بشر)|(مريض|مرضى|المرضى)[^.]{0,30}(تجارب|تجريبي)/,
    add: "إجراء العمليات الجراحية التجريبية وغير المسبوقة على الإنسان بالمخالفة للقواعد المنظمة لذلك الخطأ المهني الصحي",
    target: [["law-hp", 27], ["law-hp", 31, null, "soft"]], noAnnex: true },
  // عمل طبي بلا موافقة المريض ← لا عمل طبي إلا برضاه (مزاولة م19) والموافقة قبل العمل الطبي أو الجراحي (اللائحة 1/19)، وعقوبتها (م28/7)
  { re: /^(?![\s\S]*(وزار|الجه[ةه]|الهيئ|مديري|الشؤون|البلدي|اخصاب|إخصاب|اجن[ةه]|أجن[ةه]|انابيب|أنابيب|(^|\s)(ال)?عقم|اسرار|أسرار|سر |معلومات|بيانات|تصوير|صور|نشر|اعلان|إعلان|عرض))[\s\S]*(بدون|دون|بلا|من غير|بغير|ما اخذ|ما أخذ|ما خذ|لم ياخذ|لم يأخذ)( اخذ| أخذ)? (ال)?(موافق|رضا|رضى|اذن|إذن|توقيع|اقرار|إقرار)/,
    add: "يجب ألا يجرى أي عمل طبي لمريض إلا برضاه أو بموافقة من يمثله تؤخذ موافقة المريض البالغ العاقل قبل القيام بالعمل الطبي أو الجراحي",
    target: [["law-hp", 19], ["reg-hp", 19], ["law-hp", 28]], noAnnex: true },
  // لا طبيب مناوب ← استمرار المناوب حتى تسليم المناوبة (لائحة المزاولة 2/7)، وطاقم الطوارئ على مدار الساعة (لائحة المؤسسات 11) والمرفق 14
  { re: /^(?![\s\S]*(توفي|وفا[ةه]|(^|\s)مات(\s|$)|ضرر|تضرر|نزيف|مضاعفات))[\s\S]*(مناوب|مناوبه|مناوبة|مناوبات|مناوبين)/,
    add: "على الممارس الصحي الذي يعمل بنظام المناوبات الاستمرار في تقديم الرعاية حتى يتم تسليم المناوبة على مدار الساعة",
    target: [["reg-phi", 11, /(مستشف|طوارئ|اسعاف|إسعاف|العناي)/], ["reg-hp", 8, /^(?![\s\S]*(مستشف|العناي))[\s\S]*(ترك|غادر|غاب|غياب|تاخر|تأخر|طلع|خرج|نام|نايم|قبل التسليم|ما سلم|بدون تسليم|لا يرد|ما يرد|مافيه|ما فيه|لا يوجد|بدون)|(ترك|غادر|غاب|تاخر|تأخر|نام|نايم|قبل التسليم|ما سلم|بدون تسليم)/], ["annex-14", 1, /(مستشف|العناي)/, "soft"]] },
  // وفاة أو ضرر بعد عمل طبي، أو دواء خطأ، أو نسيان أداة ← الخطأ المهني الصحي والتعويض (مزاولة م27)، والهيئة الصحية الشرعية
  //   تنظر الأخطاء التي ينتج عنها وفاة أو تلف عضو (م34)، وبذل العناية اليقظة (م26)، والمساءلة التأديبية (م31)
  { re: new RegExp((() => {
      const harm = "(?<![ء-ي])(توفي|توفيت|وفا[ةه]|الوفا[ةه]|مات|موت|وفا[ةه]|تضرر|ضرر|اضرار|أضرار|مضاعفات|عاه[ةه]|شلل|اتلف|أتلف|تلف|بتر|نزيف|غيبوب[ةه])(?![ء-ي])";
      const act = "(عملي|جراح|علاج|دواء|ادوي|أدوي|جرع|تخدير|بنج|ولاد|توليد|تشخيص|ابر|إبر|حقن|اجرى|أجرى|يجري|طبيب|دكتور|ممرض|مستشف|مستوصف|عياد)";
      const err = "(دواء|جرع[ةه]|ابر[ةه]|إبر[ةه]|حقن[ةه]|علاج|تشخيص|عملي[ةه]|دم|فصيل[ةه])\\S*\\s(خطأ|خاطئ|خاطئه|خاطئة|غير مناسب|غير صحيح|زائد|زياده|زيادة)|خطأ (طبي|في (ال)?(تشخيص|علاج|دواء|جرع|عملي|تخدير))|(نسي|ترك)\\S*[^.]{0,20}(شاش|مقص|اداه|أداة|اداة|ابر[ةه]|جسم غريب)|(اهمال|إهمال|تقصير)\\S*[^.]{0,20}(طبي|مريض|علاج|متابع)";
      return `${act}[^.]{0,60}${harm}|${harm}[^.]{0,40}${act}|${err}`;
    })()),
    add: "الخطأ المهني الصحي الذي يصدر من الممارس الصحي ويترتب عليه ضرر للمريض يلتزم بالتعويض الخطأ في العلاج أو نقص المتابعة بذل عناية يقظة",
    target: [["law-hp", 27], ["law-hp", 34, /(توفي|وفا[ةه]|(^|\s)(مات|موت|تلف|بتر|شلل|عاه[ةه])(\s|$))/], ["law-hp", 26, null, "soft"], ["law-hp", 31, null, "soft"]],
    drop: [["law-hp", 34, /^(?![\s\S]*(توفي|وفا[ةه]|(^|\s)(مات|موت|تلف|بتر|شلل|عاه[ةه])(\s|$)))/], ["law-hp", 19, /^(?![\s\S]*(موافق|رضا|اذن|إذن))/], ["law-hp", 2], ["law-hp", 23], ["reg-hp", 23]] },
  // رفض علاج مريض أو قطعه أو تركه في الطوارئ ← المساعدة لمن في حالة خطرة (مزاولة م8)، لا اعتذار في الحالات الخطرة أو العاجلة (م16)
  //   وضوابط الاعتذار (اللائحة 16)، والرعاية العاجلة واستمرار المناوب حتى التسليم (اللائحة 7)، وعقوبة الامتناع عن العلاج (م28/6)
  { re: /^(?![\s\S]*(تقرير|تقارير|ملف|تسليم|نسخ[ةه]|فاتور|اجاز|إجاز|سكليف|كتاب[ةه]))[\s\S]*(رفض|يرفض|ترفض|رفضت|يرفضون|امتنع|يمتنع|تمتنع|امتنعت|اعتذر|يعتذر|تعتذر)\S*[^.]{0,20}(يعالج|تعالج|علاج|معالج|استقبال|يستقبل|تستقبل|يسعف|تسعف|اسعاف|إسعاف|مريض|حال[ةه])|(قطع|يقطع|اوقف|أوقف|يوقف|وقف|ترك|يترك|تخلى|تخلي)\S* (ال)?(علاج|مريض)|(طرد|يطرد|رد|يرد|ردو)\S* (ال)?(مريض|حال[ةه])/,
    add: "يجب على الممارس الصحي الذي يعلم أن مريضا في حالة خطرة أن يقدم له المساعدة في غير الحالات الخطرة أو العاجلة أن يعتذر عن علاج مريض لأسباب مقبولة امتنع عن علاج مريض دون سبب مقبول تلتزم المؤسسة الصحية الخاصة بتقديم العلاج الإسعافي لجميع الحالات الطارئة الخطرة دون مطالبة مالية",
    target: [["law-phi", 16, /(مستشف|مستوصف|مجمع|عياد|منشا|منشأ|مؤسس|مركز)/], ["law-hp", 16], ["law-hp", 8, /^(?![\s\S]*(مستشف|مستوصف|مجمع|عياد|منشا|منشأ|مؤسس|مركز))/], ["law-hp", 28], ["reg-hp", 16, null, "soft"], ["reg-hp", 8, /(طوارئ|اسعاف|إسعاف|عاجل|خطر|مناوب)/, "soft"]],
    drop: [["reg-hp", 12], ["law-hp", 8, /(مستشف|مستوصف|مجمع|عياد|منشا|منشأ|مؤسس|مركز)/]] },
  // عمولة أو نسبة أو تحويل المرضى لجهة معيّنة ← حظر العمولة والمنفعة وتوجيه المرضى (مزاولة م12) وعقوبتها (م29)
  { re: /(نسب[ةه]|عمول|مكافا|مكافأ|منفع[ةه]|هدايا|هديه|هدية|فلوس|مبلغ)\S*[^.]{0,30}(صيدل|مختبر|مستشف|شرك|عياد|مندوب|تحويل|يحول|احال|أحال|وصف)|(صيدل|مختبر|شرك|مندوب)\S*[^.]{0,30}(نسب[ةه]|عمول|منفع[ةه]|هدايا|هديه|هدية)|(حول|يحول|تحول|حوّل|تحويل|احال|أحال|يحيل|وجه|يوجه|توجيه)\S* (ال)?(مريض|مرضى|مراجع)\S*[^.]{0,20}(عيادت|عياد[ةه] (خاص|ثاني|اخرى|أخرى)|صيدلي[ةه] (معين|محدد)|مختبر (معين|محدد)|مستشفى (معين|محدد)|مكان (معين|محدد)|الخاص)/,
    add: "يحظر على الممارس الصحي طلب عمولة أو مكافأة أو قبولها أو أخذها الحصول على أي منفعة لقاء الترويج أو توجيه المرضى إلى صيدلية معينة أو مستشفى أو مختبر محدد",
    target: [["law-hp", 12], ["law-hp", 29], ["reg-hp", 12, null, "soft"]], drop: [["reg-hp", 13], ["reg-hp", 14]], noAnnex: true },
  // فحص مريضة دون ممرضة أو مرافق (خلوة) ← مراعاة العادات والتقاليد واحترام الكرامة (مزاولة م5) وحقوق المرضى (اللائحة 1/5)
  { re: /(يعالج|يفحص|فحص|كشف|معاين)\S*[^.]{0,20}(مريض[ةه]|امرأ[ةه]|امرا[ةه]|حرم[ةه]|بنت|سيد[ةه]|مراجع[ةه])[^.]{0,25}(بدون|دون|بلا|من غير|بغير|ما في|مافي|لا يوجد) (وجود |حضور )?(ال)?(ممرض|محرم|مرافق|احد|أحد)|خلو[ةه]/,
    add: "يزاول الممارس الصحي مهنته في نطاق احترام كرامة الإنسان مراعيا في عمله العادات والتقاليد السائدة في المملكة احترام حقوق المرضى وذويهم وفقا للمبادئ الشرعية",
    target: [["law-hp", 5], ["reg-hp", 5], ["law-hp", 31, null, "soft"]], noAnnex: true },
  // شهادة أو مؤهل مزوّر ← تقديم بيانات غير صحيحة للحصول على الترخيص (مزاولة م28/2)، وحظر المزاولة بلا ترخيص (م2)
  { re: /(مزور|مزوره|مزورة|تزوير|مزيف|مزيفه|مزيفة|مضروب|مضروبه)/,
    add: "قدم بيانات غير مطابقة للحقيقة أو استعمل طرقا غير مشروعة كان من نتيجتها منحه ترخيصا بمزاولة المهن الصحية تهم التزوير",
    target: [["law-hp", 28], ["law-hp", 2]], noAnnex: true },
  // عدوى انتقلت لمريض داخل المنشأة ← نظام مكافحة العدوى (لائحة المؤسسات 3) والتزام الممارس بمعاييرها (لائحة المزاولة 3/10)
  { re: /(عدوى|عدوي|عدوه|التهاب|فيروس|بكتيري)[^.]{0,30}(انتقل|انتقلت|اصيب|أصيب|التقط|من المستشف|من العياد|من المستوصف|داخل)|(انتقل|انتقلت|اصيب|أصيب|التقط)\S*[^.]{0,20}(عدوى|عدوي|عدوه)/,
    add: "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى الالتزام بمعايير مكافحة العدوى المعتمدة",
    target: [["reg-phi", 3], ["reg-hp", 11], ["law-phi", 3, null, "soft"]] },
];
// يعيد البحث موسَّعاً بالمعنى، والمواد المقصودة به
function qsExpand(q) {
  let x = q; const targets = new Set(), soft = new Set(), drop = new Set();
  q = q.replace(/[\u064B-\u0652\u0640]/g, "");
  for (const e of QS_EXPAND) if (e.re.test(q)) {
    x += " " + e.add; for (const [d, n, need, w] of e.target) if (!need || need.test(q)) (w === "soft" ? soft : targets).add(d + ":" + n);
    for (const [d, n, need] of e.drop || []) if (!need || need.test(q)) drop.add(d + ":" + n);
    if (e.noAnnex === true || (e.noAnnex instanceof RegExp && e.noAnnex.test(q))) drop.add("annex");
    break;
  }
  return { q: x, targets, soft, drop };
}
// المرفقات العامة (تنطبق على كل المنشآت)؛ والباقي خاص بنشاطه
const ANNEX_GENERAL = new Set([1, 2, 3, 4, 7, 8, 9, 10, 11, 13, 14, 16, 17, 20, 21, 22, 23, 66]);
// المرفق «خاص» بالواقعة إذا ذُكر نشاطه: من خريطة المرفقات، أو من كلمتي عنوانه («تجميع العينات»، «الغسيل الكلوي»)
const qsBare = (w) => w.replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/^(ال|لل|بال|وال)/, "");
function annexOwn(q) {
  const own = new Set(annexesFor(q).map(String)), words = new Set(q.split(/\s+/).map(qsBare));
  for (const [id, d] of state.docs) {
    const m = /^annex-(\d+)$/.exec(id); if (!m || ANNEX_GENERAL.has(+m[1])) continue;
    const core = (d.title.split(/[):]\s*/).pop() || "").replace(/^(مراكز|مركز|نشاط|وحدة|وحدات|نظام)\s+/, "").split(/\s+/).slice(0, 2).map(qsBare).filter((w) => w.length >= 3);
    if (core.length && core.every((w) => words.has(w) || [...words].some((x) => x.length >= 4 && (x.startsWith(w.slice(0, 4)))))) own.add(m[1]);
  }
  return own;
}
// منطق المساعد السريع نفسه (يستخدمه «حاورني» أيضاً)
// حشو السؤال الحواري («طيب مثلاً»، «وش الحكم لو»، «افرض إن») لا يدخل في البحث
const QS_FILLER = /^(طيب|طب|يعني|مثلا|مثلاً|سؤال|عندي سؤال|استفسار|لو سمحت|ابي اعرف|أبي أعرف|ابغى اعرف|ودي اعرف|بغيت اعرف|ممكن تقول(لي)?|قل لي|قول لي|وش|ايش|إيش|ما الحكم|الحكم|حكم|النظام|العقوبة|العقوبه|المخالفة|المخالفه|كيف|اتصرف|أتصرف|لو|اذا|إذا|في حال|في حالة|افرض|فرضا|فرضاً|ان|إن|انه|إنه|اللي|الي)\s+/;
function qsStrip(q) {
  let s = String(q || "").trim().replace(/[؟?!]+$/, ""), t;
  while ((t = s.replace(QS_FILLER, "")) !== s && t.split(/\s+/).length >= 2) s = t;
  return s;
}
function qsCompute(q0, scope = null, n = 4) {
  const q = state.index.correct(dialect(qsStrip(q0)));
  const qx = qsExpand(q);
  // مرفق خاص بنشاط معيّن (مراكز التغذية، الغسيل الكلوي…) لا يظهر إلا إذا ذُكر نشاطه في الواقعة —
  //   حتى لا تجرّ كلمة عامة («طفاية»، «مغسلة») مرفق منشأة أخرى إلى سؤال عن عيادة أو صيدلية
  const own = annexOwn(q);
  const foreign = (a) => { const m = /^annex-(\d+)$/.exec(a.docId); return m && !ANNEX_GENERAL.has(+m[1]) && !own.has(m[1]); };
  let list = quickResults(qx.q, 12, scope).filter((o) => !qx.drop.has(o.a.docId + ":" + o.a.num));
  if (list.some((o) => !foreign(o.a))) list = list.filter((o) => !foreign(o.a));
  for (const id of [...qx.targets, ...qx.soft]) {
    const [d, k] = id.split(":"), a0 = artBy(d, k), a = a0 && (!scope || scope.has(a0.docId)) ? a0 : null;
    if (a && !list.some((o) => o.a.id === a.id)) list.push({ a, tag: "مادة أساسية" });
  }
  return { q, top: quickRank(qx.q, list, n, qx.targets, !!scope) };
}
let qsTimer = null;
// البحث السريع يحتاج ثلاث كلمات على الأقل، مع إبقاء حدود حاورني والتكييف كما هي.
const qsWords = (t) => String(t || "").trim().split(/[\s،,؟?.!]+/).filter((w) => w.length >= 2 || /\d/.test(w)).length;
const QS_MIN_WORDS = 3;
// احسب الكلمات الفعلية والأرقام، لا علامات الترقيم وحدها.
const qsHomeWords = (t) => (String(t || "").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) || []).length;
function runQuick() {
  const q0 = $("#qs-input").value.trim(), box = $("#qs-results");
  $("#qs-home").hidden = q0.length >= 3 && state.articles.length > 0;
  { const ht = document.querySelector(".home-tiles"); if (ht) ht.hidden = $("#qs-home").hidden; }
  if (q0.length < 3 || !state.articles.length) { box.innerHTML = ""; state.qs = []; return; }
  if (qsHomeWords(q0) < QS_MIN_WORDS) { box.innerHTML = `<p class="qs-warn" role="alert">اكتب وصف الواقعة بثلاث كلمات على الأقل (كتبت ${qsHomeWords(q0)}).</p>`; state.qs = []; return; }
  // اللهجة الدارجة (كتابةً أو صوتاً) تُحوَّل لألفاظ الأنظمة قبل التصحيح والبحث
  const scope = QS.get(), { q, top } = qsCompute(q0, scope, 4);
  state.qsQuery = q; state.qs = top;
  state.qsTerms = tokenize(q).filter((t) => t.length >= 3);
  const fix = q !== q0 ? `<p class="hint qs-fix">بحثتُ عن: <b>${esc(q)}</b></p>` : "";
  box.innerHTML = fix + (state.qs.length ? state.qs.map((o, i) => {
    const ex = qsTidy(o.sent.x || (o.clause ? o.clause.text : relevantExcerpt(o.a.text, q, 1)), i ? 90 : 200);
    return `<div class="qs-item${i ? " more" : " answer"}" data-i="${i}">
      <div class="head"><b>${esc(quickLabel(o))}</b>${pendingDoc(o.a.docId) ? '<span class="tag pend">للاستئناس · لم يُعمل به بعد</span>' : ""}<button type="button" class="pin-star${isPinned(o.a) ? " on" : ""}" data-act="pin" aria-label="تثبيت المادة" title="تثبيت المادة">${isPinned(o.a) ? "★" : "☆"}</button>${!i && !pendingDoc(o.a.docId) ? `<span class="tag">الأقرب</span>` : o.tag === "عقوبة" ? `<span class="tag">عقوبة</span>` : ""}</div>
      ${(() => { const stop = new Set(["هل","يجوز","أن","ان","على","من","في","إلى","الى","عن","مع","ما","لا","هذه","هذا","التي","الذي","بعد","قبل","عند","او","أو","ولا"]); const body = qsNorm(o.a.text); const words = [...new Set(q0.split(/[\s،؟?.,!]+/).filter((w) => w.length >= 3 && !stop.has(w)))]; const hit = words.filter((w) => body.includes(qsNorm(w))).slice(0, 4); return hit.length ? `<p class="qs-why">طابقت: ${hit.map(esc).join(" · ")}</p>` : ""; })()}
      <p class="txt">${highlight(esc(ex), state.qsTerms)}</p>
      <div class="row wrap qs-act"><button type="button" data-act="copy">نسخ</button><button type="button" data-act="cite">استشهاد</button><button type="button" data-act="share" class="ic-btn" aria-label="مشاركة" title="مشاركة">${SHARE_IC}</button><button type="button" data-act="full">النص كاملاً</button><button type="button" data-act="sheet">الورقة</button>${origUrl(o.a) ? `<button type="button" data-act="orig">الأصل</button>` : ""}<button type="button" data-act="use" title="استخدمها في التكييف">للتكييف</button></div>
    </div>`;
  }).join("") : scope ? `<p class="hint">لا توجد مادة مطابقة في ${scope.size === 1 ? `«${esc(state.docs.get([...scope][0])?.title || "")}»` : `المصادر المحددة (${scope.size})`}، جرّب كلمات أخرى أو وسّع النطاق.</p>`
    : `<p class="hint">لا توجد مادة مطابقة، جرّب كلمات أخرى.</p>`);
}
$("#qs-home").addEventListener("click", (e) => {
  const b = e.target.closest(".qs-chips button"); if (!b) return;
  $("#qs-input").value = b.textContent; clearTimeout(qsTimer); runQuick(); if (qsHomeWords(b.textContent) >= QS_MIN_WORDS) addRecent(b.textContent);
  $("#qs-input").scrollIntoView({ block: "start", behavior: "smooth" });
});
$("#qs-input").addEventListener("input", () => { clearTimeout(qsTimer); qsTimer = setTimeout(runQuick, 300); });
// المساعد السريع مطويّ كخانة بحث: يفتح خياراته (النطاق، ابحث، التنبيه) عند النقر، وينطوي بنقرة خارجه إن كانت الخانة فارغة
const qsOpen = (on) => $("#qs-hero").classList.toggle("open", on);
// زر الفلتر داخل خانة البحث (المظهر الزجاجي): يفتح قائمة «البحث في» لتحديد الأنظمة والمرفقات
$("#qs-filter").addEventListener("click", () => {
  const open = $("#qs-scope-panel").hidden;
  qsOpen(true); QS.toggle(open);
});
$("#qs-input").addEventListener("focus", () => qsOpen(true));
// نقرة في أي مكان خارج المساعد تطويه لمكانه (حتى لو فيه نص) وتغلق لوحة المفاتيح؛ النتائج تبقى ظاهرة
document.addEventListener("click", (e) => {
  if (e.target.closest("#qs-hero") || !$("#qs-hero").classList.contains("open")) return;
  if (!$("#qs-scope-panel").hidden) QS.toggle(false);
  qsOpen(false); $("#qs-input").blur();
});
// تنبيه «ثلاث كلمات» بعد إغلاق لوحة المفاتيح، حتى لا يختفي خلفها
function qsShort() {
  $("#qs-input").blur();
  setTimeout(() => { toast("اكتب وصف الواقعة بثلاث كلمات على الأقل", 4500); $("#qs-results").scrollIntoView({ block: "nearest", behavior: "smooth" }); }, 350);
}
$("#qs-input").addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault(); clearTimeout(qsTimer); runQuick();
  if (qsHomeWords($("#qs-input").value) < QS_MIN_WORDS) return qsShort();
  $("#qs-input").blur(); addRecent($("#qs-input").value);
});
$("#qs-input").addEventListener("change", () => { if (state.qs?.length) addRecent($("#qs-input").value); });
$("#qs-go").addEventListener("click", () => {
  if (qsHomeWords($("#qs-input").value) < QS_MIN_WORDS) { clearTimeout(qsTimer); runQuick(); return qsShort(); }
  clearTimeout(qsTimer); if (!$("#qs-scope-panel").hidden) QS.toggle(false); runQuick(); addRecent($("#qs-input").value);
});
$("#qs-results").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-act]");
  if (!b) { const it = e.target.closest(".qs-item.more"); if (it) it.classList.toggle("open"); return; }
  const o = state.qs[+b.closest(".qs-item").dataset.i]; if (!o) return;
  const q = state.qsQuery || $("#qs-input").value.trim();
  addRecent($("#qs-input").value);
  if (b.dataset.act === "pin") { const on = togglePin(o.a, quickLabel(o)); b.classList.toggle("on", on); b.textContent = on ? "★" : "☆"; return; }
  if (b.dataset.act === "full") return openArticle(o.a, null, state.qsTerms, o.sent?.x || o.clause?.text);
  if (b.dataset.act === "orig") return openOrig(o.a, o.sent?.x || o.clause?.text);
  if (b.dataset.act === "sheet") return openSheet(o.a, state.qsTerms, o.sent?.x || o.clause?.text, q);
  if (b.dataset.act === "cite") {
    const ex = qsTidy(o.sent?.x || (o.clause ? o.clause.text : relevantExcerpt(o.a.text, q, 1)), 900);
    return copyText(citation(quickLabel(o), ex), "تم نسخ الاستشهاد، الصقه في المذكرة");
  }
  if (b.dataset.act === "share") {
    const ex = qsTidy(o.sent?.x || (o.clause ? o.clause.text : relevantExcerpt(o.a.text, q, 1)), 900);
    const d = state.docs.get(o.a.docId);
    return shareText(quickLabel(o), `${quickLabel(o)}${d ? "، " + d.title : ""}\n«${ex}»\n\n— عبر تطبيق سَنَد`);
  }
  if (b.dataset.act === "copy") {
    const ex = qsTidy(o.sent?.x || (o.clause ? o.clause.text : relevantExcerpt(o.a.text, q, 1)), 600);
    await copyText(`${quickLabel(o)}: «${ex}»`);
    return;
  }
  // نقل البحث إلى صفحة التكييف (خانة الواقعة) مع تحديد هذه المادة
  toTayyeef(o.a, q);
});

/* ---------------- نافذة المادة ---------------- */
// رابط الأصل الرسمي للمادة: ملف PDF مفتوحاً على صفحتها في المرفقات (فارغ إن لم يكن للوثيقة مصدر رسمي)
function origUrl(a) {
  const d = a && state.docs.get(a.docId), ou = safeUrl(d?.url || "");
  if (!ou) return "";
  const pg = a.pdfPage > 0 ? a.pdfPage : d.mode === "pages" ? parseInt(String(a.num ?? "").split(" ")[0], 10) : 0;
  return ou + (pg > 0 ? `#page=${pg}` : "");
}
// نسخ محفوظة من ملفات الجهات الرسمية (orig/) تُفتح في عارض داخلي على صفحة المادة، لأن عارض PDF في الجوال يتجاهل رقم الصفحة
let ORIG_MAP=null, ORIG_HASH=null, ORIG_LOAD=null;
async function origIndex() {
  if(ORIG_MAP&&ORIG_HASH)return ORIG_MAP;
  if(ORIG_LOAD)return ORIG_LOAD;
  ORIG_LOAD=(async()=>{
    const [lr,hr]=await Promise.all([fetch("orig/index.json"),fetch("orig/checksums.json")]);
    if(!lr.ok||!hr.ok)throw new Error("index");
    const [map,hash]=await Promise.all([lr.json(),hr.json()]);
    if(!validOrigIndex(map)||!hash||typeof hash!=="object"||!Object.values(map).every(f=>/^[a-f0-9]{64}$/.test(hash["orig/"+f]||"")))throw new Error("index");
    ORIG_MAP=map;ORIG_HASH=hash;return map;
  })();
  try{return await ORIG_LOAD;}finally{ORIG_LOAD=null;}
}
const origLocal=async u=>{try{const map=await origIndex();return map[u]?"orig/"+map[u]:"";}catch{return "";}};
setTimeout(()=>origLocal(""),3000);
const PV = { pdf: null, task: null, src: "", ext: "", pg: 1, zoom: 1, busy: false, want: 0, find: "" };
// مطابقة نص الشاهد بطبقة نص الملف: طبقة النص تقلب أحياناً ترتيب اللام والألف («املرفق» بدل «المرفق»)،
// فتُقارن الحروف بعد حذف اللام والألف والهمزات والتشكيل والمسافات وعلامات الترقيم
const pvSkel = (s) => String(s || "").replace(/[\u064B-\u0652\u0640]/g, "").replace(/[لاأإآءٱ]/g, "").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/[^\u0621-\u064AA-Za-z0-9]/g, "");
// مواضع الشاهد في الصفحة (بوحدات PDF)، أو null
async function pvFind(pg, want) {
  const w = pvSkel(want); if (w.length < 12) return null;
  const tc = await (await PV.pdf.getPage(pg)).getTextContent();
  let sk = ""; const own = [];
  tc.items.forEach((it, i) => { const t = pvSkel(it.str); sk += t; for (let k = 0; k < t.length; k++) own.push(i); });
  for (const n of [w.length, 60, 36, 20]) {
    const q = w.slice(0, n); if (q.length < 12) break;
    const j = sk.indexOf(q); if (j < 0) continue;
    return [...new Set(own.slice(j, j + q.length))].map((i) => tc.items[i]).filter((it) => it.width > 0)
      .map((it) => { const t = it.transform, h = Math.hypot(t[2], t[3]) || 10; return [t[4], t[5] - h * 0.3, t[4] + it.width, t[5] + h]; });
  }
  return null;
}
async function pvRender() {
  const cv = $("#pv-cv"), body = $("#pv-body");
  if (!PV.pdf) return;
  if (PV.busy) { PV.want = 1; return; }
  PV.busy = true;
  try {
    $("#pv-pg").textContent = `${PV.pg} / ${PV.pdf.numPages}`;
    const page = await PV.pdf.getPage(PV.pg), v0 = page.getViewport({ scale: 1 });
    const w = Math.max(200, body.clientWidth - 20) * PV.zoom, dpr = Math.min(window.devicePixelRatio || 1, 3);
    const vp = page.getViewport({ scale: (w / v0.width) * dpr });
    cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
    cv.style.width = Math.floor(vp.width / dpr) + "px"; cv.style.height = Math.floor(vp.height / dpr) + "px";
    await page.render({ canvasContext: cv.getContext("2d"), viewport: vp }).promise;
    $("#pv-msg").textContent = ""; $("#pv-msg").classList.remove("pv-find");
    const hl = $("#pv-hl"); hl.innerHTML = "";
    const an = PV.anchor; PV.anchor = null;
    // النقرة على الصفحة تكبّرها: نُبقي النقطة المنقورة في وسط الشاشة
    if (an) {
      const m = document.createElement("i"); m.className = "pv-mark";
      m.style.left = an.x * cv.clientWidth + "px"; m.style.top = an.y * cv.clientHeight + "px";
      cv.parentElement.appendChild(m); m.scrollIntoView({ block: "center", inline: "center" }); m.remove();
    } else body.scrollTop = 0;
    const rs = PV.find && !an ? await pvFind(PV.pg, PV.find).catch(() => null) : null;
    if (rs) {
      const [ta, tb, tc, td, te, tf] = vp.transform, pt = (x, y) => [(ta * x + tc * y + te) / dpr, (tb * x + td * y + tf) / dpr];
      hl.innerHTML = rs.map((r) => { const [x1, y1] = pt(r[0], r[1]), [x2, y2] = pt(r[2], r[3]);
        return `<i style="left:${Math.min(x1, x2) - 2}px;top:${Math.min(y1, y2)}px;width:${Math.abs(x2 - x1) + 4}px;height:${Math.abs(y2 - y1)}px"></i>`; }).join("");
      hl.firstElementChild?.scrollIntoView({ block: "center", inline: "center" });
    } else if (PV.find && PV.pg === PV.pg0) $("#pv-msg").classList.add("pv-find"), $("#pv-msg").textContent = `البند في هذه الصفحة: «${PV.find.length > 90 ? PV.find.slice(0, 90) + "…" : PV.find}»`;
  } catch { $("#pv-msg").textContent = "تعذّر عرض الصفحة. افتح ملف الجهة من الزر أعلاه."; }
  PV.busy = false;
  if (PV.want) { PV.want = 0; pvRender(); }
}
async function pvOpen(local, ext, pg, title, find) {
  const dlg = $("#pv");
  $("#pv-t").textContent = title || "الأصل";
  $("#pv-msg").textContent = "جارٍ فتح الملف…";
  const cv = $("#pv-cv"); cv.width = 0; cv.height = 0; cv.style.width = cv.style.height = "0";
  PV.local=local; PV.ext = ext; PV.zoom = 1;
  const save=$("#pv-save");save.disabled=true;save.dataset.on="0";save.textContent="جارٍ الفحص…"; PV.find = String(find || "").replace(/\s+/g, " ").trim(); $("#pv-hl").innerHTML = "";
  if (!dlg.open) dlg.showModal();
  try {
    if (PV.src !== local || PV.stale) {
      PV.stale=false;
      const lib = await import("../vendor/pdf.min.mjs");
      lib.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
      // إغلاق الملف السابق عبر مهمة التحميل (لا يوجد destroy على المستند في هذا الإصدار، فكان فتح ملف ثانٍ يفشل دائماً)
      const old = PV.task; PV.task = null; PV.pdf = null; PV.src = "";
      if (old) await old.destroy().catch(() => {});
      // نسخة محفوظة على الجهاز تُقرأ كاملة (تعمل بدون إنترنت)، وغيرها يُقرأ من الشبكة بأجزاء
      const saved = await origGet(local).catch(() => null);
      const src = saved ? { data: new Uint8Array(await saved.arrayBuffer()) } : { url: new URL(local, location.href).href, disableAutoFetch: true, disableStream: true, rangeChunkSize: 262144 };
      PV.task = lib.getDocument({ ...src, disableFontFace: true });
      PV.pdf = await PV.task.promise;
      PV.src = local;
    }
    PV.pg = Math.min(Math.max(1, pg || 1), PV.pdf.numPages);
    PV.pg0 = PV.pg;
    await pvRender();
  } catch { $("#pv-msg").textContent = !navigator.onLine ? "هذا الأصل غير محفوظ على جهازك بعد. اتصل بالإنترنت مرة ويُحفظ تلقائياً، أو احفظه من الإعدادات ← «الأصول الرسمية بدون إنترنت»." : "تعذّر فتح الملف. افتح ملف الجهة من الزر أعلاه."; }
  finally { pvSyncSave(); }
}
$("#pv-close").addEventListener("click", () => $("#pv").close());

/* ---------------- الأصول بدون إنترنت: نسخ orig/ المحفوظة في Cache Storage باسم ORIG_CACHE ---------------- */
const ORIG_CACHE = "sanad-orig";
const origKey=local=>new URL(local,location.href).href;
const origLegacy=new Map();
let origBusy=false;
async function pdfHash(response) {
  if(!response||!response.ok||response.status===206)throw new Error("pdf");
  const buf=await response.arrayBuffer(),u=new Uint8Array(buf);
  // نتحقق من التوقيع والبصمة قبل استبدال النسخة السابقة.
  if(u.length<5||String.fromCharCode(...u.subarray(0,5))!=="%PDF-")throw new Error("pdf");
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",buf)),v=>v.toString(16).padStart(2,"0")).join("");
  return {buf,hash};
}
async function origEntry(local) {
  await origIndex();const expected=ORIG_HASH[local];if(!expected)throw new Error("unknown");
  const r=await (await caches.open(ORIG_CACHE)).match(origKey(local));
  if(!r)return {state:"missing"};
  const stamped=r.headers.get("X-Sanad-SHA256");
  let got=stamped||origLegacy.get(local);
  if(!got){try{got=(await pdfHash(r.clone())).hash;}catch{got="invalid";}origLegacy.set(local,got);}
  return {state:got===expected?"saved":"stale",response:r};
}
async function origGet(local){const x=await origEntry(local);if(x.state==="saved")return x.response;
  const r=await (await caches.open("sanad-v"+APP_VERSION)).match(origKey(local));
  if(r){try{if((await pdfHash(r.clone())).hash===ORIG_HASH[local])return r;}catch{}}
  return null;}
async function origSave(local) {
  await origIndex();const expected=ORIG_HASH[local];if(!expected)throw new Error("unknown");
  const r=await fetch(local,{cache:"reload"}),{buf,hash}=await pdfHash(r);
  if(hash!==expected)throw new Error("hash mismatch");
  await (await caches.open(ORIG_CACHE)).put(origKey(local),new Response(buf,{headers:{"Content-Type":"application/pdf","X-Sanad-SHA256":hash}}));
  origLegacy.delete(local);if(PV.local===local)PV.stale=true;
}
async function origRemove(local){await (await caches.open(ORIG_CACHE)).delete(origKey(local));origLegacy.delete(local);if(PV.local===local)PV.stale=true;}
async function origAllLocals(){return [...new Set(Object.values(await origIndex()).map(f=>"orig/"+f))];}
async function origButton(b,local){
  if(!b||!local)return;
  try{
    const {state}=await origEntry(local);
    b.dataset.on=state==="saved"?"1":state==="stale"?"stale":"0";
    b.textContent=state==="saved"?"✓ محفوظ (إزالة)":state==="stale"?"تحديث النسخة القديمة":"حفظ الملف كاملاً بدون إنترنت";
    b.title=state==="stale"?"النسخة المحفوظة لا تطابق بصمة الإصدار الحالي؛ تُحفظ القديمة حتى نجاح التحديث.":"يحفظ الملف كاملاً أو يزيل نسخته المحفوظة من الجهاز.";
    b.disabled=origBusy;
  }catch{b.dataset.on="unknown";b.textContent="تعذر الفحص";b.disabled=origBusy;}
}
async function pvSyncSave(){const b=$("#pv-save"),local=PV.local||PV.src;if(b&&local)await origButton(b,local);}
function origLock(on) {
  origBusy=on;
  for(const b of document.querySelectorAll('#orig-all,#orig-clear,#pv-save,#docs [data-act=offline]'))b.disabled=on;
}
async function origRefresh(){await Promise.all([pvSyncSave(),syncOfflineBtns(),origStat()]);}
async function origAction(local,title,b) {
  if(origBusy)return;
  origLock(true);
  try {
    const x=await origEntry(local);
    if(x.state==="saved"){
      if(!(await askConfirm(`سيُحذف «${title}» من هذا الجهاز، ولن يفتح بدون إنترنت حتى تحفظه مرة أخرى.`,{title:"هل أنت متأكد من الحذف؟",ok:"نعم، احذف",danger:true})))return;
      await origRemove(local);toast("أُزيل الأصل من الجهاز");
    }else{
      b.textContent="جارٍ الحفظ…";await origSave(local);toast("حُفظ الأصل وتحققت بصمته");
    }
  }catch{toast("تعذّر إتمام العملية، لم تُستبدل النسخة القديمة؛ تحقق من الاتصال");}
  finally{origLock(false);await origRefresh();}
}
$("#pv-save").addEventListener("click",()=>{const local=PV.local||PV.src;if(local)origAction(local,$("#pv-t").textContent,$("#pv-save"));});
async function origStat(){
  const el=$("#orig-stat");if(!el)return;
  try{
    const all=await origAllLocals();let done=0,stale=0;
    // تسلسل التحقق لأول مرة لتفادي تحميل جميع ملفات PDF في الذاكرة دفعة واحدة.
    for(const local of all){const e=await origEntry(local);if(e.state==="saved")done++;else if(e.state==="stale")stale++;}
    el.textContent=`محفوظ ومطابق: ${done} من ${all.length} ملف.${stale?" نسخ تحتاج تحديثاً: "+stale+".":""}`;
  }catch{el.textContent="تعذّر تحميل فهرس الأصول؛ أعد المحاولة عند الاتصال.";}
}
$("#orig-all")?.addEventListener("click",async()=>{
  if(origBusy)return;origLock(true);
  const prog=$("#orig-prog");prog.hidden=false;
  try{
    const all=await origAllLocals();if(!all.length)throw new Error("empty");
    let done=0,failed=0;
    for(const local of all){
      prog.textContent=`جارٍ الحفظ: ${done+failed+1} من ${all.length}…`;
      try{if(!(await origGet(local)))await origSave(local);done++;}catch{failed++;}
    }
    prog.textContent=failed?`ملفات مطابقة: ${done}، تعذّر: ${failed}. بقيت النسخ القديمة دون استبدال.`:`تم حفظ ${done} ملفاً والتحقق من بصماتها.`;
  }catch{prog.textContent="تعذّر فحص فهرس الأصول. لم تُحذف الملفات المحفوظة.";}
  finally{origLock(false);await origRefresh();}
});
$("#orig-clear")?.addEventListener("click",async()=>{
  if(origBusy)return;origLock(true);
  try{
    if(!(await askConfirm("سيُحذف كل الأصول المحفوظة من هذا الجهاز ولن تفتح بدون إنترنت حتى تحفظها مرة أخرى.",{title:"هل أنت متأكد من الحذف؟",ok:"نعم، احذف الكل",danger:true})))return;
    await caches.delete(ORIG_CACHE);origLegacy.clear();PV.stale=true;toast("أُزيلت الأصول المحفوظة");
  }catch{toast("تعذّر حذف الأصول");}
  finally{origLock(false);await origRefresh();}
});
origStat();
// الحفظ التلقائي للأصول: بعد فتح التطبيق بالاتصال تُنزَّل الأصول الناقصة في الخلفية ملفاً ملفاً، مرة واحدة لكل ملف
const origAutoOn=()=>{try{return localStorage.getItem("sanad-orig-auto")!=="0";}catch{return true;}};
async function origAuto(){
  if(!origAutoOn()||origBusy||!navigator.onLine||navigator.connection?.saveData)return;
  let all;try{all=await origAllLocals();}catch{return;}
  const miss=[];for(const local of all){try{if((await origEntry(local)).state!=="saved")miss.push(local);}catch{}}
  if(!miss.length)return;
  origLock(true);const prog=$("#orig-prog");let done=0;
  try{
    for(const local of miss){
      if(!navigator.onLine||!origAutoOn())break;
      if(prog){prog.hidden=false;prog.textContent=`حفظ تلقائي للأصول: ${done+1} من ${miss.length}…`;}
      try{await origSave(local);done++;}catch{}
    }
    if(prog)prog.textContent=`حُفظ تلقائياً ${done} من ${miss.length} ملف.`;
  }finally{origLock(false);await origRefresh();}
}
{const sw=$("#orig-auto");if(sw){sw.checked=origAutoOn();sw.addEventListener("change",()=>{try{localStorage.setItem("sanad-orig-auto",sw.checked?"1":"0");}catch{}if(sw.checked)origAuto();});}}
setTimeout(origAuto,8000);
window.addEventListener("online",()=>setTimeout(origAuto,3000));
// النقر المزدوج (نقرتان متتاليتان قريبتان) يكبّر ضعفين عند موضع النقرة، ونقرتان أخريان ترجعان للحجم العادي
let pvTap = { t: 0, x: 0, y: 0 };
$("#pv-cv").addEventListener("click", (e) => {
  const now = Date.now(), near = Math.hypot(e.clientX - pvTap.x, e.clientY - pvTap.y) <= 30;
  if (now - pvTap.t > 350 || !near) { pvTap = { t: now, x: e.clientX, y: e.clientY }; return; }
  pvTap.t = 0;
  if (!PV.pdf || PV.busy) return;
  const r = e.currentTarget.getBoundingClientRect();
  PV.anchor = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  PV.zoom = PV.zoom >= 2 ? 1 : 2;
  pvRender();
});
$("#pv-bar").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-pv]"); if (!b) return;
  const k = b.dataset.pv;
  if (k === "ext") { const u = PV.ext + (PV.pg > 1 ? `#page=${PV.pg}` : ""); window.open(u, "_blank", "noopener"); return; }
  if (!PV.pdf) return;
  if (k === "next" && PV.pg < PV.pdf.numPages) PV.pg++;
  else if (k === "prev" && PV.pg > 1) PV.pg--;
  else if (k === "in" && PV.zoom < 3) PV.zoom = Math.round((PV.zoom + 0.5) * 10) / 10;
  else if (k === "out" && PV.zoom > 1) PV.zoom = Math.round((PV.zoom - 0.5) * 10) / 10;
  else return;
  pvRender();
});
const openOrig = async (a, find) => {
  const u = origUrl(a);
  if (!u) return toast("لا يتوفر ملف رسمي منشور لهذه الوثيقة");
  const [base, frag] = u.split("#");
  let pg = parseInt((frag || "").replace("page=", ""), 10) || 1;
  // المادة الطويلة تمتد على صفحات: صفحة البند المقصود من خريطة الصفحات (pgAt، tools/page_breaks.py)
  if (find && a.pgAt) {
    const sq = (x) => x.replace(/\s+/g, " "), t = sq(a.text), w = sq(String(find)).trim();
    let i = t.indexOf(w); if (i < 0) i = t.indexOf(w.slice(0, 30));
    if (i >= 0) { const raw = a.text.split(""); let n = 0, j = 0; for (; j < raw.length && n < i; j++) if (!(/\s/.test(raw[j]) && /\s/.test(raw[j + 1] || ""))) n++;
      for (const [o, p] of a.pgAt) if (o <= j) pg = p; }
  }
  const local = await origLocal(base);
  if (!local) return void window.open(u, "_blank", "noopener");
  const d = state.docs.get(a.docId);
  pvOpen(local, base, pg, d?.title ? `الأصل: ${d.title}` : "الأصل", find);
};
function openArticle(a, docLine, terms, hint, ctx, exact) {
  if (!a) return;
  stopListen();
  $("#art-title").textContent = articleLabel(a);
  const d = state.docs.get(a.docId);
  $("#art-doc").textContent = (docLine || (d ? d.title + (d.ref ? "، " + d.ref : "") : "")) + (a.pagesRef ? `، ص ${a.pagesRef}` : "") + (d && docNote(d) ? `، ⚠️ ${docNote(d)}` : "");
  // الشاهد: الفقرة الأقرب للواقعة تُعرض أعلى المادة وتُظلَّل في النص، فلا يحتاج المفتش لقراءة المادة كلها
  const want = hint || (terms || []).join(" "), flat = a.text.replace(/\s+/g, " ").trim();
  let key = want && flat.length > 260 ? qzPickClause(a.text, want).trim() : "";
  // فقرة طويلة ببنود مرقّمة (9. …): يُختار البند الأقرب منها
  if (key.length > 380) { const k2 = qzPickClause(key.replace(/^\d+\/\d+\s+/, "").replace(/(^|\s)(\d{1,2})\.\s/g, "$1$2- "), want).trim(); if (k2.length >= 25 && k2.length < key.length * 0.85) key = k2; }
  // حكم تتبعه استثناءات («إلا في الأحوال الآتية»): الشاهد هو الحكم نفسه، إلا إذا كانت الواقعة عن الاستثناء (تبليغ، موافقة، أمر قضائي)
  const exc = flat.slice(0, 400).match(/^(.*?)\s*(?:،\s*)?(?:و?لا يجوز[^.:]*?)?(إلا|الا) في (الأحوال|الاحوال|الحالات) (الآتية|الاتية|التالية)\s*:/);
  if (exc && !/بل[ّ]?غ|إبلاغ|تبليغ|وافق|موافق|قضائ|اتهام/.test(want.replace(/(دون|بدون) أن [^،.]*/g, " ").replace(/(^|\s)(دون|بدون|بلا|عدم|غير)\s+\S+/g, " "))) key = flat.slice(0, flat.indexOf(":", exc[1].length) + 1).replace(/\s*(إلا|الا) في (الأحوال|الاحوال|الحالات) (الآتية|الاتية|التالية)\s*:$/, ".");
  // عنوان قسم سابق ليس تمهيداً للبند («11- قسم التغذية: 13- قسم التعقيم: …»)
  key = key.replace(/^(?:\d{1,2}|[أ-ي])\s?-\s?[^:.]{2,40}:\s+(?=(?:\d{1,2}|[أ-ي])\s?-\s?[^:.]{2,40}:)/, "");
  // مواد العقوبات وتمهيدات القوائم وحدها لا تصلح شاهداً: تُعرض المادة كاملة
  if (/^annex/.test(a.docId || "") || /(يعاقب|يُعاقب|العقوب)/.test(key) || (/:$/.test(key) && key.length < 90) || key.length > flat.length * 0.75 || key.length < 25) key = "";
  // عبارة حرفية من نص المادة (التدريب): الشاهد هو البند الذي يحويها نفسه، ولو كانت صفحة مرفق
  const ap = exact && hint ? anchorPara(a.text, hint) : null;
  if (ap) key = ap.key;
  // المادة القصيرة تكفيها الفقرة المظللة داخل النص؛ مربع الشاهد للمادة الطويلة فقط حتى لا يتكرر النص
  const box = !!key && flat.length > (ap ? 260 : 650);
  $("#art-key").hidden = !box;
  if (key) $("#art-key-t").innerHTML = highlight(esc(key), terms || []);
  $("#art-text").innerHTML = ap ? ap.html : key ? sheetParas(a.text, "", key, want) : tablify(highlight(esc(a.text), terms || []));
  $("#art-text").classList.toggle("paras", !!key);
  // نص إنجليزي غالب: يُعرض من اليسار حتى لا تنقلب الترقيمات والنقاط («.1.2»)
  const lat = (a.text.match(/[A-Za-z]/g) || []).length, arb = (a.text.match(/[\u0600-\u06FF]/g) || []).length;
  $("#art-text").classList.toggle("ltr", lat > arb * 2);
  // صفحة بالإنجليزية: ترجمة عربية استرشادية تحتها، موسومة بأنها ليست النص الرسمي (أو إحالة إلى النص العربي الصادر في المرفق نفسه)
  if (a.tr || a.trRef) $("#art-text").insertAdjacentHTML("beforeend", `<div class="art-tr"><div class="art-tr-h">${a.tr ? (a.docId === "guide-mpox" ? "ملخص عربي استرشادي" : "ترجمة عربية استرشادية") : "النص العربي"}</div>
    ${a.tr ? `<p class="art-tr-n">${a.docId === "guide-mpox" ? "ملخص للتوضيح فقط وليس جزءاً من الدليل الرسمي. المرجع هو النص الإنجليزي أعلاه كما صدر من الجهة المصدرة." : "ترجمة غير رسمية للتوضيح فقط، وليست جزءاً من النص. المعتمد هو النص الإنجليزي أعلاه كما صدر من الجهة المصدرة."}</p><div class="art-tr-t">${highlight(esc(a.tr), terms || [])}</div>` : `<p class="art-tr-n">${esc(a.trRef)}</p>`}</div>`);
  $("#art-doc").classList.remove("open");
  $("#art-cite").onclick = () => copyText(citation(`${articleLabel(a)}${d ? " من " + d.title : ""}`, a.text.trim()), "تم نسخ الاستشهاد، الصقه في المذكرة");
  $("#art-listen").onclick = () => toggleListen(`${articleLabel(a)}. ${a.text}`);
  const ou = origUrl(a);
  const origLine = ou ? `\n\nالأصل الرسمي: ${ou}` : "";
  $("#art-copy").onclick = () => copyText(`${articleLabel(a)}، ${$("#art-doc").textContent}\n${a.text}${origLine}`);
  const pinUi = () => { const on = isPinned(a); $("#art-pin").textContent = on ? "★ مثبّتة" : "☆ تثبيت"; $("#art-pin").classList.toggle("on", on); };
  pinUi(); $("#art-pin").onclick = () => { togglePin(a); pinUi(); runQuickRefreshPins(); };
  $("#art-share").onclick = () => shareText(articleLabel(a), `${articleLabel(a)}، ${$("#art-doc").textContent}\n${a.text}${origLine}\n\n— عبر تطبيق سَنَد`);
  // الأصل: ملف PDF الرسمي الذي نُقل منه النص، مفتوحاً على الصفحة نفسها في المرفقات
  $("#art-orig").hidden = !ou;
  $("#art-orig").onclick = () => openOrig(a, ap ? hint : key);
  $("#art-sheet").hidden = !(a.docId && a.num);
  $("#art-sheet").onclick = () => openSheet(a, terms, key || hint, ctx, want, ap ? hint : "");
  $("#art-dialog").showModal();
  const mk = $("#art-text mark"); $("#art-text").scrollTop = 0;
  if (mk && !box) requestAnimationFrame(() => { $("#art-text").scrollTop = Math.max(0, mk.offsetTop - $("#art-text").offsetTop - 40); });
}
// صفحات المرفقات: الأسطر بعد «[جدول]» المفصولة بـ « | » تُعرض جدولاً بخلايا، والسطر القصير بينها (General، Specific) صفاً كاملاً
function tablify(html) {
  const L = html.split("\n"), out = []; let i = 0;
  const isRow = (l) => / \| |^\| /.test(l || "");
  while (i < L.length) {
    if (L[i].trim() !== "[جدول]") { out.push(L[i++]); continue; }
    i++; const rows = [];
    while (i < L.length && (isRow(L[i]) || (L[i].trim().length && L[i].trim().length < 25 && !/[:：]$/.test(L[i].trim()) && isRow(L[i + 1])))) rows.push(L[i++]);
    if (!rows.length) continue;
    const cells = rows.map((r) => (isRow(r) ? r.split(/ ?\| ?/).map((c) => c.trim()) : [r.trim()]));
    const n = Math.max(...cells.map((c) => c.length));
    const tr = cells.map((c, k) => {
      const head = k === 0 && /^(م|)$/.test(c[0]) && /اسم|الفحص/.test(c.join(" "));
      let w = 0; c.forEach((x, j) => { if (x.length > c[w].length) w = j; });
      if (head) w = Math.max(0, c.findIndex((x) => /اسم|الفحص/.test(x)));
      return "<tr>" + c.map((x, j) => { const sp = j === w ? n - c.length + 1 : 1, tg = head || c.length === 1 ? "th" : "td"; return `<${tg} dir="auto"${sp > 1 ? ` colspan="${sp}"` : ""}>${x}</${tg}>`; }).join("") + "</tr>";
    }).join("");
    out.push(`<div class="art-tbl"><table>${tr}</table></div>`);
  }
  return out.join("\n").replace(/<\/div>\n/g, "</div>");
}
$("#art-dialog").addEventListener("close", () => stopListen());
$("#art-key-go").addEventListener("click", () => {
  const mk = $("#art-text mark"), box = $("#art-text"); if (!mk) return;
  box.scrollTo({ top: Math.max(0, mk.offsetTop - box.offsetTop - 12), behavior: "smooth" });
  mk.classList.remove("flash"); void mk.offsetWidth; mk.classList.add("flash");
});

/* ---------------- ورقة المادة ---------------- */
// العقوبة المقررة لمخالفة المادة، كما نصت عليها مواد العقوبات نفسها. مادة اللائحة تحمل رقم مادة النظام التي تفصّلها،
// فتأخذ عقوبتها. المؤسسات الصحية: م4 ← م20، والباقي ← م21 | المهن الصحية: م28 (البند 7 والبند 1) وم29، والباقي ← م30 | الصيدليات ← م37
// وتُستبعد مواد التعريفات والإجراءات والعقوبات والأحكام الختامية (لا تقع عليها مخالفة).
// عقوبات لها بدائل أو عقوبة مصاحبة (إغلاق، سحب ترخيص، إنذار): تظهر مع الغرامة في سطر «حاورني» المختصر حتى لا تُفهم الغرامة وحدها
const PEN_ALT = new Set(["phi20", "phi21", "pharm37"]);
const DISC = "ويجوز مع ذلك مساءلة الممارس تأديبياً (م31–32): إنذار، أو غرامة حتى 10 آلاف ريال، أو إلغاء الترخيص";
function sheetPenalty(a, ctx) {
  const n = +a.num, v = (id) => VIOLATIONS.find((x) => x.id === id), law = a.docId.startsWith("law-");
  const P = (id, amt, lbl, ...notes) => ({ v: v(id), amt, lbl, notes: notes.filter(Boolean) });
  if (/^(law|reg)-phi$/.test(a.docId)) {
    if ([1, 20, 21, 22, 23, 24, 25, 29, 32, 33, 34, 35].includes(n)) return null;
    if (law && n === 4) {
      const f = FACILITIES.find((x) => x.re.test(ctx || ""));
      return P("phi20", f ? `${SAR(f.phi20[0] / 1000)} – ${SAR(f.phi20[1] / 1000)} ألف ريال` : "10 – 300 ألف ريال حسب نوع المنشأة", f ? "غرامة " + f.name : "غرامة مالية",
        "مع إغلاق المؤسسة والحرمان من الترخيص مدة لا تقل عن ستة أشهر ولا تزيد على سنتين");
    }
    return P("phi21", "10 – 100 ألف ريال", "غرامة مالية", "أو إغلاق المؤسسة حتى ستين يوماً، أو سحب الترخيص (عقوبة أو أكثر)",
      n === 19 ? "التشغيل بعد انتهاء الترخيص دون تجديد قد تكيّفه اللجنة تشغيلاً دون ترخيص فتطبّق م20، والتقدير لها" : "");
  }
  if (/^(law|reg)-hp$/.test(a.docId)) {
    if ([1, 4, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 42, 43, 44].includes(n)) return null;
    const p28 = (lbl, ...x) => P("hp28", "السجن حتى ستة أشهر، وغرامة حتى 100 ألف ريال، أو إحداهما", lbl, ...x);
    if (n === 2) return p28("مزاولة المهنة دون ترخيص (م28/1)");
    if (n === 7) return p28("الفقرة (ب)، م28/7", "وباقي فقراتها: م30 غرامة حتى 20 ألف ريال", DISC);
    if (n === 27) return p28("الفقرة (3)، م28/7", "والخطأ المهني الصحي (التعويض والحق العام) تنظره الهيئة الصحية الشرعية (م34)", DISC);
    if (n === 14) return p28("الفقرتان (أ، و)، م28/7", "والفقرات (ب، ج، د، هـ): م29 غرامة حتى 50 ألف ريال", DISC);
    if ([9, 11, 19, 20, 22, 23, 24].includes(n)) return p28("م28/7", DISC);
    if ([10, 12, 13].includes(n)) return P("hp29", "حتى 50 ألف ريال", "غرامة مالية", DISC);
    if (n === 26) return P("hp30", "حتى 20 ألف ريال", "غرامة مالية", "والخطأ المهني الصحي (التعويض والحق العام) تنظره الهيئة الصحية الشرعية (م34)", DISC);
    return P("hp30", "حتى 20 ألف ريال", "غرامة مالية", "لعدم ورود نص عقوبة خاص بها", n >= 5 && n <= 27 ? DISC : "");
  }
  if (a.docId === "law-hiv") {
    if ([4, 8, 9, 14].includes(n)) return P("hiv23", "حتى 50 ألف ريال", "غرامة مالية", "تنظرها اللجنة المكونة بقرار من الوزير (م25)");
    if ([6, 16, 17, 18, 21].includes(n)) return P("hiv24", "حتى 100 ألف ريال، أو السجن حتى خمس سنوات، أو كلتاهما", "غرامة مالية أو السجن", "تحال إلى النيابة العامة وتنظرها المحكمة المختصة (م26)");
    return null;
  }
  if (/^(law|reg)-pharm$/.test(a.docId)) {
    if ([1, 34, 35, 37, 38, 39, 40, 41].includes(n)) return null;
    return P("pharm37", "حتى 100 ألف ريال", "غرامة مالية", "أو الإنذار، أو إغلاق المنشأة حتى ستين يوماً، أو إلغاء ترخيصها (عقوبة أو أكثر)");
  }
  return null;
}
// فقرات المادة، والفقرة الأقرب لموضوع البحث تُظلَّل
// hint: الفقرة التي اختارها المساعد السريع لهذه الواقعة (إن وُجدت) تُقدَّم على المطابقة بالكلمات
// البند الذي يحوي العبارة الحرفية بعينها: يُظلَّل ويُعرض شاهداً
function anchorPara(text, phrase) {
  const c = anchorClause(text, phrase); if (!c) return null;
  const { ps, i, key } = c, sq = (x) => x.replace(/\s+/g, " ");
  const mk = (p) => { if (key !== p) { const t = sq(p), j = t.indexOf(key); if (j >= 0) return esc(t.slice(0, j)) + `<mark>${esc(key)}</mark>` + esc(t.slice(j + key.length)); } return `<mark>${esc(p)}</mark>`; };
  return { key, html: ps.map((p, k) => `<p>${k === i ? mk(p) : esc(p)}</p>`).join("") };
}
function sheetParas(text, ctx, hint, want) {
  const ps = textParas(text);
  // مطابقة بجذع الكلمة (أول 4 أحرف بعد حذف «ال» وحروف الجر والمضارعة) حتى تتطابق «تصرف/يصرف» و«وصفة/بوصفه»
  const stem = (w) => w.replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/^(وال|بال|فال|كال|لل|ال)/, "").replace(/^[وبفل](?=\S{4})/, "").replace(/^[يتن](?=\S{3})/, "").slice(0, 4);
  const STOP = new Set(["بدون", "عدم", "يوجد", "وجود", "منشا", "منشه", "مؤسس", "الذي", "التي"].map(stem));
  const words = (t) => new Set((t.match(/[\u0600-\u06FF]{3,}/g) || []).map(stem).filter((w) => w.length >= 3 && !STOP.has(w)));
  let bi = -1, bs = 1;
  const pick = (want, min) => { bs = min; if (want.size && ps.length > 1) ps.forEach((p, i) => { const s = [...words(p)].filter((w) => want.has(w)).length; if (s > bs) { bs = s; bi = i; } }); };
  // الشاهد يمتد على أكثر من فقرة: تُظلَّل من فقراته الفقرةُ الأقرب للواقعة نفسها (البند لا التمهيد)
  if (hint && want && ps.length > 1) {
    const K = words(hint), W = words(want); let best = 0;
    ps.forEach((p, i) => { const pw = [...words(p)]; if (!pw.length) return; const k = pw.filter((w) => K.has(w)).length; if (k < 2 || k < pw.length * 0.6) return;
      const sc = 10 * pw.filter((w) => W.has(w)).length + k; if (sc > best) { best = sc; bi = i; } });
  }
  if (bi < 0 && hint) pick(words(hint), 2);
  if (bi < 0) pick(words(ctx || ""), 1);
  return ps.map((p, i) => `<p>${i === bi ? `<mark>${esc(p)}</mark>` : esc(p)}</p>`).join("");
}
// المادة الطويلة: البطاقة تحمل الفقرة المقصودة وحدها (مع تمهيدها) حتى لا تخرج الصورة طويلة جداً عند المشاركة
function sheetBody(text, ctx, hint, want, exact) {
  // عبارة حرفية من الدليل أو التدريب: يُظلَّل البند الذي يحويها بعينه، وتُختصر الصفحة الطويلة عليه
  const ap = exact ? anchorPara(text, exact) : null;
  const html = ap ? ap.html : sheetParas(text, ctx, hint, want);
  if (text.length < (ap ? 450 : 900) || !html.includes("<mark>")) return html;
  const ps = html.match(/<p>[\s\S]*?<\/p>/g) || [], i = ps.findIndex((p) => p.includes("<mark>"));
  let lead = ""; for (let j = i - 1; j >= 0; j--) if (/:\s*<\/p>$/.test(ps[j])) { lead = ps[j]; break; }
  return `<p class="sh-cut">مقتطف من المادة</p>${lead}${ps[i]}<p class="sh-cut">… نص المادة كاملاً في «سَنَد»</p>`;
}
// أرقام الواجهة موحّدة بالأرقام العربية الغربية (1، 2، 3) كما في بقية التطبيق
const arNum = (n) => String(n);
function openSheet(a, terms, hint, ctx0, want, exact) {
  // ctx0 === false: الورقة من التدريب أو الدليل، فلا تؤخذ واقعة من خانة البحث أو التكييف لا علاقة لها بالمادة
  const d = state.docs.get(a.docId), ctx = ctx0 === false ? "" : ctx0 || $("#qs-input").value.trim() || $("#facts").value.trim() || (terms || []).join(" ");
  const pen = sheetPenalty(a, ctx);
  const hijri = new Date().toLocaleDateString("ar-SA-u-ca-islamic-umalqura", { year: "numeric", month: "long", day: "numeric" });
  // صفحة مرفق: الرقم في الشارة «الصفحة 19» فلا يتكرر في العنوان؛ العنوان رقم المادة الواردة في المقتطف (أو الوحيدة في الصفحة)
  const body = sheetBody(a.text, ctx, hint, want, exact);
  let h3 = articleLabel(a);
  if (a.page) { const m = body.replace(/<[^>]+>/g, " ").match(/مادة\s*\((\d+)\)/) || a.text.match(/حسب ترقيم الأصل:\s*(\d+)\]/); if (m) h3 = `المادة (${m[1]})`; }
  $("#sheet").innerHTML = `
    <div class="sh-top"><div class="sh-law">${esc(d?.title || "")}</div><div class="sh-brand">سَنَد</div>
      <div class="sh-num"><b>${arNum(a.num)}</b><small>${a.page ? "الصفحة" : a.chunk ? "المقطع" : esc(a.unit || "المادة")}</small></div></div>
    <div class="sh-title"><h3>${esc(h3)}</h3>${d?.ref ? `<span>${esc(d.ref)}</span>` : ""}</div>
    <div class="sh-body">${body}</div>
    ${pen ? `<div class="sh-sep">العقوبة، ${esc(pen.v.src.replace(/ من .*$/, ""))}</div>
      <div class="sh-pen"><div class="sh-row"><span>${esc(pen.lbl)}</span><b>${esc(pen.amt)}</b></div>${pen.notes.map((x) => `<div class="sh-sub">${esc(x)}</div>`).join("")}</div>` : ""}
    ${ctx ? `<div class="sh-case"><b>الواقعة:</b> ${esc(ctx.length > 160 ? ctx.slice(0, 160) + "…" : ctx)}</div>` : ""}
    <div class="sh-foot">صادرة من «سَنَد»، ${esc(hijri)}<br>للاسترشاد، يُرجع للنص الرسمي</div>`;
  const plain = () => `${articleLabel(a)}، ${d?.title || ""}\n${a.text.trim()}${pen ? `\n\nالعقوبة (${pen.v.src}): ${pen.lbl}: ${pen.amt}${pen.notes.length ? "\n- " + pen.notes.join("\n- ") : ""}` : ""}\n\n— عبر تطبيق سَنَد`;
  $("#sheet-copy").onclick = () => copyText(plain());
  $("#sheet-orig").hidden = !origUrl(a); $("#sheet-orig").onclick = () => openOrig(a, exact || hint);
  $("#sheet-memo").onclick = () => toTayyeef(a, ctx);
  $("#sheet-img").onclick = async () => {
    const b = $("#sheet-img"); b.disabled = true; b.textContent = "جاري التجهيز…";
    try {
      const ex = await import("../vendor/export.bundle.js"); await document.fonts?.ready;
      const blob = await ex.renderImage($("#sheet"), { scale: 2, backgroundColor: "#fffdf8" });
      const name = `Sanad-${a.docId}-${a.num}.png`, file = new File([blob], name, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: articleLabel(a) }); } catch (e) { if (e?.name !== "AbortError") throw e; } }
      else if (await download(name, blob)) toast("تم حفظ الصورة");
    } catch (e) { toast("تعذّر إنشاء الصورة: " + (e?.message || e), 4000); }
    finally { b.disabled = false; b.textContent = "مشاركة كصورة"; }
  };
  $("#sheet-dialog").showModal(); $(".sheet-scroll").scrollTop = 0;
}
// يضيف المادة إلى مواد التكييف ويحددها (من ورقة المادة والمساعد السريع)
async function toTayyeef(a, q, hint) {
  // في الخانة واقعة أخرى: يختار المفتش استبدالها (مذكرة جديدة) أو إضافة الجديدة إليها، بدل خلط مادة جديدة بواقعة سابقة دون علمه
  const cur = $("#facts").value.trim(), nq = String(q || "").trim();
  let mode = nq && !cur ? "set" : "";
  if (nq && cur && !cur.includes(nq.replace(/\.$/, ""))) {
    const r = await askConfirm(`في خانة الواقعة واقعة سابقة:\n«${shortTitle(cur.replace(/\s+/g, " "), 90)}»\n\nتستبدلها بالواقعة الجديدة في مذكرة جديدة، أو تضيف الجديدة إليها في المذكرة نفسها؟`,
      { title: "واقعة جديدة", ok: "استبدال (مذكرة جديدة)", no: "إضافة للواقعة الحالية" });
    if (r === null) return;
    mode = r ? "replace" : "add";
  }
  showAfterDialogs("tayyeef");
  // عند الإضافة تبقى المواد المحددة سابقاً محددة بعد إعادة البحث بالواقعة المجمّعة
  const keep = mode === "add" ? state.results.filter((x) => x.on) : [];
  if (mode === "set" || mode === "replace") $("#facts").value = nq;
  if (mode === "add") $("#facts").value = cur + "\n" + nq;
  if (mode === "replace") { state.results = []; $("#output-wrap").hidden = true; }
  const f = $("#facts").value.trim(); if (f) { runSearch(f); showClassification(f); }
  for (const k of keep.reverse()) { const x = state.results.find((y) => y.article.id === k.article.id); if (x) x.on = true; else state.results.unshift({ ...k, pinned: true, on: true }); }
  let r = state.results.find((x) => x.article.id === a.id);
  if (!r) { r = { article: a, score: null, terms: [], pinned: true }; state.results.unshift(r); }
  r.on = true; if (hint) r.hint = hint; renderResults();
  $("#results-wrap").hidden = false; $("#results-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
  toast("أُضيفت المادة إلى مواد التكييف");
}

/* ---------------- المحفوظات ---------------- */
async function renderHistory() {
  const all = (await db.getAll("history")).sort((a, b) => b.createdAt - a.createdAt);
  const KEEP = 30 * 864e5, now = Date.now();
  for (const h of all) if (h.deletedAt && now - h.deletedAt > KEEP) await db.del("history", h.id);
  const items = all.filter((h) => !h.deletedAt), trash = all.filter((h) => h.deletedAt && now - h.deletedAt <= KEEP).sort((a, b) => b.deletedAt - a.deletedAt);
  renderTrash(trash);
  const box = $("#history");
  if (!items.length) { box.innerHTML = `<div class="empty-st"><div class="empty-ic">🗂️</div><b>لا توجد مذكرات محفوظة بعد</b>
    <p>كيّف أول واقعة وأنشئ مذكرتها، وستُحفظ هنا تلقائياً لترجع لها في أي وقت، حتى بدون إنترنت.</p>
    <button type="button" class="primary" id="empty-go">كيّف واقعة الآن</button></div>`;
    $("#empty-go").onclick = () => document.querySelector('[data-view="tayyeef"]')?.click(); return; }
  box.innerHTML = items.map((h) => `<div class="hist" data-id="${esc(h.id)}">
    <div><div class="t">${esc((h.facts || "").slice(0, 140))}</div><div class="muted small">${h.fac ? "🏥 " + esc(h.fac) + " · " : ""}${new Date(h.createdAt).toLocaleString("ar-SA")} · ${h.mode === "ai" ? "ذكاء اصطناعي" : "قالب"} · ${nW(h.refs.length, ["مادة واحدة", "مادتان", "مواد", "مادة", "مادة"])}</div></div>
    <div class="acts row" style="margin:0"><button data-act="open">فتح</button><button data-act="dup">نسخ كمذكرة جديدة</button><button data-act="del">حذف</button></div></div>`).join("");
}
$("#history").addEventListener("click", async (e) => {
  const btn = e.target.closest("button"); const row = e.target.closest(".hist"); if (!btn || !row) return;
  if (btn.dataset.act === "del") { const h = await db.get("history", row.dataset.id); if (h) { h.deletedAt = Date.now(); await db.put("history", h); } renderHistory(); toast("نُقلت المذكرة إلى سلة المحذوفات (تبقى 30 يوماً)", 3500); return; }
  const h = await db.get("history", row.dataset.id);
  if (btn.dataset.act === "dup") {
    // نسخة جديدة من مذكرة قديمة: رقم وتاريخ جديدان، وتُفتح للتعديل مباشرة
    state.memo = { ...h, id: uid(), createdAt: Date.now(), saved: false, dupOf: h.id };
    $("#facts").value = h.facts; facSet(h.facInfo || { name: h.fac }); $("#fac-visit").value = nowLocal(); facNote();
    show("tayyeef");
    $("#results-wrap").hidden = true; $("#output-wrap").hidden = false;
    renderMemo(); showVerify(); setEditing(true);
    $("#output-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
    toast("نُسخت كمذكرة جديدة، عدّل بيانات المنشأة والواقعة ثم احفظ", 5000);
    return;
  }
  state.memo = h;
  $("#facts").value = h.facts; facSet(h.facInfo || { name: h.fac }); facNote();
  show("tayyeef");
  $("#results-wrap").hidden = true;
  $("#output-wrap").hidden = false;
  setEditing(false); renderMemo(); showVerify();
});

/* ---------------- الإعدادات والنسخ الاحتياطي ---------------- */
function loadSettingsForm() {
  $("#set-key").value = settings.key;
  $("#set-model").value = settings.model;
  $("#set-topk").value = settings.topk;
  $("#set-author").value = localStorage.getItem("author") || "";
  $("#set-org").value = localStorage.getItem("org") || "";
  $("#set-sigtitle").value = localStorage.getItem("sigTitle") || "";
}
$("#set-save2").addEventListener("click", () => {
  localStorage.setItem("author", $("#set-author").value.trim());
  localStorage.setItem("org", $("#set-org").value.trim());
  localStorage.setItem("sigTitle", $("#set-sigtitle").value.trim());
  toast("تم حفظ بيانات المفتش، تُضاف تلقائياً في كل مذكرة");
});
$("#set-save").addEventListener("click", () => {
  localStorage.setItem("apiKey", $("#set-key").value.trim());
  localStorage.setItem("model", $("#set-model").value);
  localStorage.setItem("topk", String(Math.max(1, Math.min(40, parseInt($("#set-topk").value, 10) || 4))));
  updateAiHint(); toast("تم الحفظ");
});
$("#set-clear-key").addEventListener("click", () => { localStorage.removeItem("apiKey"); $("#set-key").value = ""; updateAiHint(); toast("تم حذف المفتاح"); });

let backupBusy = false;
$("#bk-export").addEventListener("click", async () => {
  if (backupBusy) return;
  backupBusy = true;
  try {
    if (!(await askConfirm("ملف النسخة غير مشفّر وقد يتضمن بياناتك ومحفوظاتك. احفظه في مكان آمن ولا تشاركه مع غير المخوّلين.", { title:"تصدير نسخة احتياطية", ok:"تصدير" }))) return;
    const data = await db.exportAll();
    data.prefs = Object.fromEntries(BACKUP_PREFS.map(k => [k, localStorage.getItem(k)]).filter(([,v]) => v !== null));
    const ok = await download(`Sanad-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, encodeBackup), "application/json");
    if (ok !== false) { LS.set("sanad-bk-last", Date.now()); bkRemindUi(); }
  } catch(err) { $("#bk-status").textContent = "تعذّر التصدير: " + err.message; }
  finally { backupBusy = false; }
});
$("#bk-import").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f || backupBusy) return;
  backupBusy = true;
  try {
    const data = validateBackup(JSON.parse(await f.text(), decodeBackup));
    if (!(await askConfirm(`النسخة تحتوي على ${data.docs.length} وثيقة و${data.history.length} مذكرة و${data.letters.length} خطاب. تُستبدل السجلات الشخصية المطابقة وإعدادات النسخة، وتبقى المراجع المدمجة الحالية والبيانات الأخرى. يفضّل تصدير نسخة حالية أولاً.`, { title:"مراجعة قبل الاستيراد", ok:"استيراد" }))) return;
    if (data.version === 1 && data.facilities) {
      const merged = [...FACS];
      for (const fac of data.facilities) if (!merged.some(x=>facSame(x,fac))) merged.push({...fac,id:fac.id||uid()});
      data.meta = [...(data.meta||[]).filter(m=>m.key!=="facilities"), {key:"facilities",value:merged}];
    }
    const r = await db.importAll(data);
    let prefsFailed = false;
    // النسخة القديمة قد لا تحتوي علامة ترحيل الدليل؛ أعد ترحيل تفضيلاتها عند فتح التطبيق.
    if (data.prefs && ("sanad-tile-order" in data.prefs || "sanad-tile-off" in data.prefs) && !("sanad-round-tile-v1" in data.prefs)) {
      try { localStorage.removeItem("sanad-round-tile-v1"); } catch { prefsFailed = true; }
    }
    for (const [k,v] of Object.entries(data.prefs||{})) { try { localStorage.setItem(k,v); } catch { prefsFailed = true; } }
    await loadLibrary(); await facLoad();
    $("#bk-status").textContent = `استُوردت ${r.docs} وثيقة شخصية و${r.articles} مادة و${data.history.length} مذكرة و${data.letters.length} خطاب. لم تُستبدل ${r.skipped} وثيقة مدمجة. ${prefsFailed?"تعذّر حفظ بعض التفضيلات. ":""}أعد فتح التطبيق لتطبيق الإعدادات المستوردة.`;
  } catch (err) { $("#bk-status").textContent = "تعذّر إكمال الاستيراد: " + err.message; }
  finally { backupBusy = false; }
});
$("#bk-bundled").addEventListener("click", async () => {
  const n = await loadBundled(true);
  if (n === false) return toast("لا توجد مكتبة مدمجة متاحة");
  await loadLibrary(); toast(`تم تحميل ${n} نظام/لائحة`);
});

/* ---------------- خط المذكرات ---------------- */
async function applyFont(buf) {
  try {
    const face = new FontFace("Majalla", buf);
    await face.load(); document.fonts.add(face);
    // تعريف CSS للخط نفسه: تصدير PDF يصوّر نسخة من الصفحة لا تنتقل إليها الخطوط المضافة بالبرمجة،
    // أما قواعد @font-face في وسم <style> فتُنسخ معها فيظهر الخط المحمّل في الملف
    const url = "data:font/ttf;base64," + encodeBackup("",buf).__sanadBinary;
    let st = document.getElementById("user-font");
    if (!st) { st = document.createElement("style"); st.id = "user-font"; document.head.appendChild(st); }
    st.textContent = `@font-face{font-family:"Majalla";src:url(${url});font-weight:400;font-display:swap}`;
    return true;
  } catch { return false; }
}
// تصدير PDF يحتاج تعريف @font-face في وسم <style> (لا ينتقل إليه الخط المعرَّف في الملف الخارجي)
async function ensurePdfFont() {
  if (document.getElementById("user-font")) return;
  try { const r = await fetch("fonts/majalla.ttf"); if (r.ok) await applyFont(await r.arrayBuffer()); } catch {}
}
async function fontStatus() {
  const saved = await db.getMeta("fontData");
  const local = document.fonts.check('16px "Sakkal Majalla"');
  $("#font-status").textContent = saved ? "✓ خطك المختار محفوظ على هذا الجهاز ومُفعّل." : "✓ خط سكّاكل مجلّة مضمّن في التطبيق ومُفعّل على كل الأجهزة.";
}
$("#set-font").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  const buf = await f.arrayBuffer();
  if (!(await applyFont(buf.slice(0)))) return toast("ملف خط غير صالح", 3500);
  await db.setMeta("fontData", buf); toast("تم تثبيت الخط"); fontStatus();
});
$("#set-font-clear").addEventListener("click", async () => { await db.setMeta("fontData", null); toast("أُزيل الخط المحفوظ (يُطبّق بعد إعادة الفتح)"); fontStatus(); });

/* ---------------- راسلنا: بريد التطبيق للملاحظات والبلاغات ---------------- */
const CONTACT = "sanad.inspector.app@gmail.com";
function mailInfo() {
  const ua = navigator.userAgent, os = /iphone|ipad|ipod/i.test(ua) ? "iOS" : /android/i.test(ua) ? "Android" : /windows/i.test(ua) ? "Windows" : /mac/i.test(ua) ? "Mac" : "أخرى";
  const mode = matchMedia("(display-mode: standalone)").matches || navigator.standalone ? "مثبّت" : "متصفح";
  return `\n\n———\nالإصدار: ${APP_VERSION} · الجهاز: ${os} · التشغيل: ${mode}`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-mail]"); if (!b) return;
  const bug = b.dataset.mail === "bug";
  const subject = bug ? "سَنَد، بلاغ عن خطأ" : "سَنَد، ملاحظة";
  const body = (bug ? "ماذا حدث؟\n\nأين بالتحديد (أي شاشة أو أيقونة)؟\n\nما الذي كنت تتوقع حدوثه؟\n" : "ملاحظتي:\n") + mailInfo();
  location.href = `mailto:${CONTACT}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
});
$("#contact-copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(CONTACT); toast("نُسخ البريد"); }
  catch { const r = document.createRange(); r.selectNodeContents($("#contact-addr")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast("حدّد البريد وانسخه"); }
});

let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; $("#btn-install").hidden = false; });
$("#btn-install").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("#btn-install").hidden = true; });

/* ---------------- التشغيل ---------------- */
(async function init() {
  $("#version-line").textContent = `الإصدار الحالي ${APP_VERSION}`;
  loadSettingsForm();
  updateNet();
  if (!IN_CLAUDE && "serviceWorker" in navigator && location.protocol !== "file:") {
    // عند وصول إصدار جديد: يُعاد تحميل الصفحة تلقائياً مرة واحدة ليعمل التحديث فوراً
    const hadCtrl = !!navigator.serviceWorker.controller;
    let reloaded = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadCtrl || reloaded) return;
      reloaded = true; toast("تم تحديث التطبيق"); setTimeout(() => location.reload(), 600);
    });
    navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
    offlineCheck();
    window.addEventListener("online", offlineCheck);
    $("#off-refill").addEventListener("click", async () => {
      if (OFF.busy) return; OFF.busy = true; offlineCard();
      const r = await swAsk("offline-refill"); OFF.busy = false;
      if (r) { OFF.error=false; OFF.st = r; toast(r.have === r.total ? "اكتمل تحميل الملفات، التطبيق جاهز بدون إنترنت" : `تعذّر تحميل ${r.total - r.have} ملف، حاول مرة أخرى`, 4000); }
      else { OFF.error=true; toast("تعذّر الوصول لملف الخدمة، أعد فتح التطبيق وحاول مرة أخرى", 4000); }
      updateNet();
    });
  } else { const c = $("#off-card"); if (c) c.hidden = true; }
  if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
  // الخط المضمّن معرَّف في styles.css فيظهر من أول رسم؛ إعادة تعريفه هنا عند كل فتح كانت تُخفي النصوص لحظة (رمشة).
  // يُطبَّق هنا الخط الذي يختاره المستخدم فقط، ويُجهَّز تعريف الخط المضمّن لـPDF عند التصدير (ensurePdfFont)
  db.getMeta("fontData").then((b) => b && applyFont(b)).then(fontStatus).catch(() => {});
  state.loading = true;
  // أرقام الترويسة من آخر فتح تظهر فوراً حتى تُقرأ المكتبة
  try { const c = JSON.parse(localStorage.getItem("sanad-lib-counts") || "null"); if (Array.isArray(c)) ["#st-arts", "#st-annex", "#st-laws"].forEach((k, i) => { if (c[i]) $(k).textContent = c[i]; }); } catch {}
  const lb = $("#lib-loading");
  // عند تحديث الصفحة يبقى المستخدم في الصفحة التي كان فيها
  let v0 = "", y0 = 0; try { v0 = sessionStorage.getItem("view") || ""; y0 = +(sessionStorage.getItem("scrollY") || 0); } catch {}
  // إذا أغلق النظام التطبيق في الخلفية يُستعاد آخر عمل (الصفحة والواقعة والمذكرة وتعديلها) بدل الرجوع للرئيسية
  const rs = resumeLoad();
  if (rs && !v0 && $("#view-" + rs.view)) { v0 = rs.view; y0 = rs.y || 0; }
  // اختصارات أيقونة التطبيق: ?v=search | tayyeef | history
  const pv = new URLSearchParams(location.search).get("v");
  if (pv && $("#view-" + pv)) { v0 = pv; y0 = 0; try { history.replaceState(null, "", location.pathname); } catch {} }
  if (v0 && v0 !== "search" && $("#view-" + v0)) show(v0);
  addEventListener("pagehide", () => { try { sessionStorage.setItem("scrollY", String(scrollY)); } catch {} });
  watchIcons();
  window.splashDone?.(); // شاشة البداية لا تنتظر تحميل المكتبة (لها مؤشرها الخاص)
  // المكتبة المحفوظة على الجهاز تُعرض أولاً، ثم تُحدَّث النسخة المدمجة عند تغيّر الإصدار فقط
  try {
    const had = (await db.getMeta("bundledVersion", 0)) > 0;
    if (had) { await loadLibrary(); state.loading = false; } else lb.hidden = false;
    if ((await loadBundled()) !== false || !had) await loadLibrary();
  } catch {} finally { state.loading = false; lb.hidden = true; }
  tplLoad(); homeDaily();
  if (rs) { resumeInputs(rs); resumeMemo(rs); }
  if (v0 === "library" || v0 === "history") show(v0);
  if (pv === "tayyeef") $("#facts")?.focus();
  if (y0) requestAnimationFrame(() => scrollTo({ top: y0 }));
})();


/* ---------------- استعادة آخر عمل بعد إغلاق التطبيق ---------------- */
// المفتاح والمدة حرفيان داخل الدوال: init يستدعيها قبل الوصول لهذا السطر (تجنّب منطقة const الميتة)
function resumeSave() {
  try {
    const view = document.querySelector(".view.active")?.id.replace("view-", "") || "";
    const editing = !$("#output-edit").hidden, memoOn = !!state.memo && !$("#output-wrap").hidden;
    localStorage.setItem("sanad-resume", JSON.stringify({ t: Date.now(), view, y: scrollY, facts: $("#facts").value, fac: facGet(),
      memo: memoOn ? state.memo : null, editing: memoOn && editing, edit: memoOn && editing ? $("#output-edit").value : "" }));
  } catch {}
}
function resumeLoad() {
  try { const o = JSON.parse(localStorage.getItem("sanad-resume") || "null"); return o && Date.now() - o.t < 24 * 36e5 ? o : null; } catch { return null; }
}
function resumeInputs(o) {
  if (o.facts && !$("#facts").value) $("#facts").value = o.facts;
  if (o.fac && !$("#ty-fac").value) facSet(o.fac);
}
function resumeMemo(o) {
  if (!o.memo || state.memo) return;
  try {
    state.memo = o.memo;
    $("#results-wrap").hidden = true; $("#output-wrap").hidden = false;
    setEditing(false); renderMemo(); showVerify(); facNote();
    if (o.editing) { setEditing(true); $("#output-edit").value = o.edit || ""; }
  } catch { state.memo = null; $("#output-wrap").hidden = true; }
}
addEventListener("pagehide", resumeSave);
document.addEventListener("visibilitychange", () => { if (document.hidden) resumeSave(); });

/* ---------------- نموذج المذكرة: ورقة الجهة ---------------- */
// TPL = { img: صفحة A4 كاملة JPEG، top/bottom: هامشا النص بالملم، name } + head (ترويسته للمعاينة وWord، تُحسب ولا تُخزن)
let TPL = null;
const TPL_W = 1190, TPL_H = 1684;
function tplMargins(c) {
  const W = c.width, H = c.height, d = c.getContext("2d").getImageData(0, 0, W, H).data, gap = Math.round(H * 6 / 297);
  const ink = (y) => { let n = 0; for (let x = 0; x < W; x += 3) { const i = (y * W + x) * 4; if (Math.min(d[i], d[i + 1], d[i + 2]) < 225 && ++n > 6) return true; } return false; };
  // الترويسة: من أعلى الصفحة حتى أول فراغ أبيض (6 ملم) بعد أول حبر، والتذييل كذلك من الأسفل
  const edge = (from, step, lim) => { let last = -1; for (let y = from; step > 0 ? y < lim : y > lim; y += step) { if (ink(y)) last = y; else if (last >= 0 && Math.abs(y - last) > gap) return last; } return last; };
  const t = edge(0, 1, Math.round(H * 0.45)), b = edge(H - 1, -1, Math.round(H * 0.6));
  const mm = (px) => px / H * 297, clamp = (v, lo, hi) => Math.round(Math.min(hi, Math.max(lo, v)));
  return { top: clamp(t >= 0 ? mm(t) + 6 : 15, 12, 150), bottom: clamp(b >= 0 ? mm(H - b) + 6 : 15, 12, 120) };
}
async function tplHead() {
  if (!TPL) return;
  TPL.head = null;
  const px = Math.round((TPL.top - 3) / 297 * TPL_H); if (px < 40) return;
  const img = new Image(); img.src = TPL.img; await img.decode();
  const c = document.createElement("canvas"); c.width = TPL_W; c.height = px;
  c.getContext("2d").drawImage(img, 0, 0, TPL_W, TPL_H);
  TPL.head = { dataUrl: c.toDataURL("image/png"), width: c.width, height: c.height };
}
function tplUi() {
  const on = !!TPL;
  $("#tpl-box").hidden = !on; $("#tpl-clear").hidden = !on;
  $("#tpl-status").textContent = on ? `✓ النموذج المفعّل: ${TPL.name || "ورقة الجهة"}، تُطبع المذكرة عليه.` : "لا يوجد نموذج: تُستخدم الترويسة الافتراضية.";
  if (!on) return;
  $("#tpl-img").src = TPL.img; $("#tpl-top").value = TPL.top; $("#tpl-bottom").value = TPL.bottom;
  $("#tpl-l1").style.top = (TPL.top / 297 * 100) + "%"; $("#tpl-l2").style.bottom = (TPL.bottom / 297 * 100) + "%";
}
async function tplSave() {
  const { head, ...keep } = TPL || {};
  await db.setMeta("tpl", TPL ? keep : null);
}
// ورقة فرع حفر الباطن الرسمية افتراضياً، ما لم يحفظ المستخدم نموذجاً أو يزله (فتُحفظ القيمة null)
const UNSET = "__unset__"; // قيمة تدل على أن الإعداد لم يُحفظ قط (لأن getMeta تعيد الافتراضي عند undefined)
const TPL_DEFAULT = { img: "img/tpl-default.jpg", top: 56, bottom: 18, name: "ورقة فرع وزارة الصحة بحفر الباطن" };
async function tplLoad() {
  try { const v = await db.getMeta("tpl", UNSET); TPL = v === UNSET ? { ...TPL_DEFAULT } : (v || null); if (TPL) await tplHead(); } catch { TPL = null; }
  tplUi();
}
$("#set-tpl").addEventListener("change", async (e) => {
  const f = e.target.files[0]; e.target.value = ""; if (!f) return;
  $("#tpl-status").textContent = "جاري تجهيز النموذج...";
  try {
    let src;
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) { const ocr = await import("./ocr.js"); src = (await ocr.pdfPagesToCanvases(f, { maxPages: 1, scale: 2.2 })).canvases[0]; }
    else src = await createImageBitmap(f);
    if (!src) throw new Error("لم تُقرأ صفحة من الملف");
    // تُوحَّد الصفحة الأولى على مقاس A4
    const c = document.createElement("canvas"); c.width = TPL_W; c.height = TPL_H;
    const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, TPL_W, TPL_H); g.drawImage(src, 0, 0, TPL_W, TPL_H);
    TPL = { img: c.toDataURL("image/jpeg", 0.88), ...tplMargins(c), name: f.name };
    await tplHead(); await tplSave(); tplUi();
    toast("✅ فُعّل نموذج الجهة، راجع الخطين في المعاينة", 4000);
  } catch (err) { $("#tpl-status").textContent = "تعذّر قراءة النموذج: " + (err.message || err); tplUi(); }
});
for (const id of ["#tpl-top", "#tpl-bottom"]) $(id).addEventListener("change", async (e) => {
  if (!TPL) return;
  const k = id === "#tpl-top" ? "top" : "bottom", v = Math.round(+e.target.value);
  if (!(v >= 5 && v <= (k === "top" ? 150 : 120))) { e.target.value = TPL[k]; return toast("قيمة غير مناسبة"); }
  TPL[k] = v; if (k === "top") await tplHead(); await tplSave(); tplUi();
});
$("#tpl-clear").addEventListener("click", async () => {
  if (!(await askConfirm("إزالة نموذج الجهة والرجوع للترويسة الافتراضية؟", { ok: "إزالة" }))) return;
  TPL = null; await tplSave(); tplUi(); toast("أُزيل النموذج");
});

/* ---------------- المشاركة ---------------- */
async function shareText(title, text) {
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) { if (e && e.name === "AbortError") return; }
  }
  await copyText(text, "المشاركة غير مدعومة هنا، نُسخ النص لتلصقه");
}

/* ---------------- المظهر وحجم الخط ---------------- */
const AP = {
  theme: localStorage.getItem("sanad-theme") || "glass",
  fs: localStorage.getItem("sanad-fs") || "1",
  // وضع الليل: يدوياً (theme = night) أو تلقائياً بين وقتين يحددهما المستخدم
  night: (() => { try { return { auto: false, from: "19:00", to: "05:00", ...JSON.parse(localStorage.getItem("sanad-night") || "{}") }; } catch { return { auto: false, from: "19:00", to: "05:00" }; } })(),
  isNight() {
    if (this.theme === "night") return true;
    if (!this.night.auto) return false;
    const m = (s) => { const [h, mi] = String(s).split(":").map(Number); return (h || 0) * 60 + (mi || 0); };
    const d = new Date(), now = d.getHours() * 60 + d.getMinutes(), f = m(this.night.from), t = m(this.night.to);
    return f === t ? false : f < t ? now >= f && now < t : now >= f || now < t;
  },
  applyTheme() {
    const night = this.isNight(), glass = this.theme === "glass" && !night;
    // المظهر الزجاجي (تجريبي): داكن بخلفية خضراء متدرجة وبطاقات زجاجية، فوق قواعد الوضع الداكن نفسها
    const t = night || this.theme === "night" || glass ? "dark" : this.theme;
    document.documentElement.classList.toggle("night", night);
    document.documentElement.classList.toggle("glass", glass);
    for (const sh of document.styleSheets) {
      let rules; try { rules = sh.cssRules; } catch { continue; }
      for (const r of rules) {
        if (r.type !== CSSRule.MEDIA_RULE) continue;
        if (r.__orig == null) { if (!/prefers-color-scheme:\s*dark/.test(r.media.mediaText)) continue; r.__orig = r.media.mediaText; }
        const m = t === "dark" ? r.__orig.replace(/\(prefers-color-scheme:\s*dark\)/, "all") : t === "light" ? "not all" : r.__orig;
        if (r.media.mediaText !== m) r.media.mediaText = m;
      }
    }
    const dark = t === "dark" || (t === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.style.colorScheme = t === "auto" ? "" : t;
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    const mc = document.querySelector('meta[name="theme-color"]'); if (mc) mc.content = night ? "#1c1610" : glass ? "#164943" : dark ? "#0f2524" : "#00817a";
  },
  applyFs() { const n=Math.min(1.5,Math.max(.85,Number(this.fs)||1)); document.documentElement.style.setProperty("--ui-scale", n); document.documentElement.style.setProperty("--txt", 1); },
  sync() {
    for (const [selector, selected] of [["#ap-theme button",this.theme],["#ap-fs button",this.fs]]) {
      for (const b of document.querySelectorAll(selector)) {
        const on=b.dataset.v===selected; b.classList.toggle("on",on); b.setAttribute("aria-pressed",String(on));
      }
    }
    const na = document.getElementById("nt-auto"); if (na) {
      const enabled=!!this.night.auto;
      na.checked=enabled;
      const from=$("#nt-from"),to=$("#nt-to");
      from.value=this.night.from;to.value=this.night.to;
      from.disabled=to.disabled=!enabled;
      $("#nt-times").classList.toggle("off",!enabled);
      const hint=$("#nt-hint"); if(hint) hint.textContent=enabled?"حدّد وقت البداية والنهاية. إذا تساوى الوقتان فلن يعمل التفعيل التلقائي.":"اختر «ليلي» يدوياً أو فعّل الجدولة لتعديل وقت البداية والنهاية.";
    }
  },
  saveNight() { localStorage.setItem("sanad-night", JSON.stringify(this.night)); this.applyTheme(); this.sync(); },
};
// المظهر الزجاجي هو الافتراضي (1.10.17، بقرار المستخدم): يُطبَّق مرة واحدة على من لم يختر مظهراً أو اختار «تلقائي» (السكربت المضمّن في index.html)، ومن اختار غيره يبقى على اختياره
AP.applyTheme(); AP.applyFs(); AP.sync();
// قياس ارتفاع الأشرطة عند التفاف النص أو تغيير العرض بدلاً من قيمة ثابتة.
function measureBars(){
  const root=document.documentElement,top=$(".topbar"),tabs=$(".tabs");
  if(!top||!tabs)return;
  root.style.setProperty("--header-h",top.offsetHeight+"px");
  const dock=getComputedStyle(tabs).position==="fixed";
  root.style.setProperty("--nav-h",dock?tabs.offsetHeight+"px":"0px");
  root.style.setProperty("--lib-top",(top.offsetHeight+(dock?0:tabs.offsetHeight))+"px");
}
if(window.ResizeObserver){const r=new ResizeObserver(measureBars);for(const el of [$(".topbar"),$(".tabs")])if(el)r.observe(el);}
window.addEventListener("resize",measureBars);requestAnimationFrame(measureBars);

matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", () => AP.applyTheme());
// وضع الليل التلقائي: فحص كل دقيقة وعند الرجوع للتطبيق
setInterval(() => { if (AP.night.auto && AP.isNight() !== document.documentElement.classList.contains("night")) AP.applyTheme(); }, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden && AP.night.auto) AP.applyTheme(); });
document.getElementById("nt-auto")?.addEventListener("change", (e) => { AP.night.auto = e.target.checked; AP.saveNight(); toast(AP.night.auto ? `يتفعّل وضع الليل من ${AP.night.from} إلى ${AP.night.to}` : "أُوقف التفعيل التلقائي لوضع الليل"); });
for (const id of ["nt-from", "nt-to"]) document.getElementById(id)?.addEventListener("change", (e) => { if (!e.target.value) return; AP.night[id === "nt-from" ? "from" : "to"] = e.target.value; AP.saveNight(); });
document.getElementById("ap-theme")?.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  AP.theme = b.dataset.v; localStorage.setItem("sanad-theme", AP.theme); AP.applyTheme(); AP.sync();
});
document.getElementById("ap-fs")?.addEventListener("click", (e) => {
  const b = e.target.closest("button"); if (!b) return;
  AP.fs = b.dataset.v; localStorage.setItem("sanad-fs", AP.fs); AP.applyFs(); AP.sync();
});

/* ---------------- البحث: آخر عمليات البحث والمواد المثبّتة والبحث بالصوت ---------------- */
const LS = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
function addRecent(q) {
  q = (q || "").trim(); if (q.length < 3) return;
  LS.set("sanad-recent", [q, ...LS.get("sanad-recent", []).filter((x) => x !== q)].slice(0, 5));
  renderRecent();
}
function renderRecent() {
  const r = LS.get("sanad-recent", []);
  $("#qs-recent-card").hidden = !r.length;
  $("#qs-recent").innerHTML = r.map((q) => `<button type="button">${esc(q)}</button>`).join("");
}
$("#qs-recent-clear").addEventListener("click", () => { LS.set("sanad-recent", []); renderRecent(); });
// القائمتان المنسدلتان في الرئيسية: تُغلقان عند الضغط في أي مكان خارجهما
document.addEventListener("click", (e) => {
  document.querySelectorAll("details.qs-drop[open]").forEach((d) => { if (!d.contains(e.target)) d.open = false; });
});

const pinKey = (a) => a.docId + "|" + a.num;
const getPins = () => LS.get("sanad-pins", []);
function isPinned(a) { const k = pinKey(a); return getPins().some((p) => p.k === k); }
function pinArticle(p) { const a = state.byId?.get(p.id); return a && pinKey(a) === p.k ? a : state.articles.find((x) => pinKey(x) === p.k); }
function togglePin(a, label) {
  const k = pinKey(a); let p = getPins(); const on = !p.some((x) => x.k === k);
  if (on) p.unshift({ k, id: a.id, label: label || `${articleLabel(a)} من ${state.docs.get(a.docId)?.title || ""}` });
  else p = p.filter((x) => x.k !== k);
  LS.set("sanad-pins", p.slice(0, 30)); renderPins();
  toast(on ? "ثُبّتت المادة في الصفحة الرئيسية" : "أُزيل التثبيت");
  return on;
}
function renderPins() {
  const p = getPins();
  $("#qs-pins-card").hidden = !p.length;
  $("#qs-pins").innerHTML = p.map((x) => { const a = pinArticle(x);
    return `<div class="pin-it" data-k="${esc(x.k)}"><button type="button" class="pin-open"><b>${esc(x.label)}</b>${a ? `<span>${esc(qsTidy(a.text, 90))}</span>` : ""}</button><button type="button" class="pin-x" aria-label="إزالة التثبيت" title="إزالة التثبيت">×</button></div>`; }).join("");
}
function runQuickRefreshPins() { document.querySelectorAll("#qs-results .qs-item").forEach((it) => { const o = state.qs[+it.dataset.i], b = it.querySelector(".pin-star"); if (o && b) { const on = isPinned(o.a); b.classList.toggle("on", on); b.textContent = on ? "★" : "☆"; } }); }
$("#qs-pins").addEventListener("click", (e) => {
  const it = e.target.closest(".pin-it"); if (!it) return;
  const p = getPins().find((x) => x.k === it.dataset.k); if (!p) return;
  if (e.target.closest(".pin-x")) { LS.set("sanad-pins", getPins().filter((x) => x.k !== p.k)); renderPins(); toast("أُزيل التثبيت"); return; }
  const a = pinArticle(p); if (a) openArticle(a); else toast("المادة غير موجودة في المكتبة الحالية");
});

// الكتابة بالصوت: زر واحد لأي خانة. append يضيف إلى النص الموجود (خانة الواقعة)، وإلا يستبدله (خانة البحث)
function micFor(mic, inp, { append = false, onText = null, onDone = null, listening = "تكلّم الآن…" } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR || !mic || !inp) return;
  mic.hidden = false;
  const PH = inp.placeholder; let rec = null, base = "";
  mic.addEventListener("click", () => {
    if (rec) { rec.stop(); return; }
    if (!navigator.onLine) toast("الكتابة بالصوت تحتاج اتصالاً بالإنترنت في أغلب الأجهزة", 3500);
    rec = new SR(); rec.lang = "ar-SA"; rec.interimResults = true; rec.maxAlternatives = 1; rec.continuous = append;
    base = append ? inp.value.replace(/\s+$/, "") : "";
    mic.classList.add("on"); inp.placeholder = listening;
    rec.onresult = (e) => { let t = ""; for (const r of e.results) t += r[0].transcript; inp.value = (base ? base + (/[.!؟?]$/.test(base) ? " " : " ") : "") + t.trim(); inp.dispatchEvent(new Event("input", { bubbles: true })); onText?.(); };
    rec.onerror = (e) => toast(e.error === "not-allowed" || e.error === "service-not-allowed" ? "اسمح للتطبيق باستخدام المايكروفون من إعدادات الجوال" : e.error === "no-speech" ? "لم أسمع شيئاً، حاول مرة أخرى" : "تعذّر التعرّف على الصوت", 3500);
    rec.onend = () => { mic.classList.remove("on"); inp.placeholder = PH; rec = null; onDone?.(inp.value.trim()); };
    try { rec.start(); } catch { mic.classList.remove("on"); inp.placeholder = PH; rec = null; toast("تعذّر تشغيل المايكروفون"); }
  });
}
micFor($("#qs-mic"), $("#qs-input"), { listening: "تكلّم الآن… صِف المخالفة",
  onText: () => { clearTimeout(qsTimer); qsTimer = setTimeout(runQuick, 250); },
  onDone: (q) => { if (q.trim()) { clearTimeout(qsTimer); runQuick(); if (qsHomeWords(q) >= QS_MIN_WORDS) addRecent(q); } } });
micFor($("#facts-mic"), $("#facts"), { append: true, listening: "تكلّم الآن… صِف الواقعة، واضغط الزر مرة أخرى للإيقاف" });

/* ---------------- مشاركة التطبيق برمز QR ---------------- */
function appUrl() {
  const PUBLIC_URL = "https://hamed204a-cyber.github.io/Sanad/";
  const h = location.hostname;
  if (location.protocol === "https:" && !/claude|anthropic|localhost|\.test$/.test(h)) return location.origin + location.pathname.replace(/index\.html$/, "");
  return PUBLIC_URL;
}
function renderShare() {
  const url = appUrl(), box = $("#qr-img");
  if (box.dataset.url === url) return;
  // الرمز يفتح الرابط بعلامة «from=qr» فيظهر لزميلك خيار التثبيت أول ما تنفتح الصفحة
  try { const q = window.qrcode(0, "M"); q.addData(url + "?from=qr"); q.make(); box.innerHTML = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); box.dataset.url = url; }
  catch { box.textContent = ""; }
}

// صورة الرمز (PNG) مع اسم التطبيق والرابط، تُرسل بالمشاركة مع نص الرابط
async function qrPng() {
  const url = appUrl() + "?from=qr", q = window.qrcode(0, "M"); q.addData(url); q.make();
  const n = q.getModuleCount(), cell = 12, pad = 48, side = n * cell, W = side + pad * 2, H = W + 150;
  const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
  g.fillStyle = "#0f3d3a"; for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect(pad + k * cell, pad + r * cell, cell, cell);
  await document.fonts?.ready;
  g.textAlign = "center"; g.direction = "rtl"; g.fillStyle = "#00817a"; g.font = 'bold 36px "Majalla", system-ui, sans-serif';
  g.fillText("سَنَد، الكل في واحد.. استرشادي", W / 2, W + 40);
  g.fillStyle = "#555"; g.font = '30px "Majalla", system-ui, sans-serif'; g.fillText("امسح الرمز بكاميرا الجوال لفتح التطبيق", W / 2, W + 88);
  g.direction = "ltr"; g.font = "22px system-ui, sans-serif"; g.fillStyle = "#777"; g.fillText(appUrl(), W / 2, W + 128);
  return new Promise((ok) => c.toBlob(ok, "image/png"));
}
$("#qr-share").addEventListener("click", async () => {
  const url = appUrl(), text = `سَنَد، الكل في واحد.. استرشادي\nافتح الرابط وثبّته من المتصفح:\n${url}`;
  try {
    const file = new File([await qrPng()], "sanad-qr.png", { type: "image/png" });
    if (!IN_CLAUDE && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    if (!IN_CLAUDE && navigator.share) { await navigator.share({ title: "سَنَد", text, url }); return; }
    await copyText(text, "نُسخ الرابط، الصقه في واتساب أو غيره");
  } catch (e) { if (e?.name !== "AbortError") copyText(text, "نُسخ الرابط، الصقه في واتساب أو غيره"); }
});

$("#apk-share").addEventListener("click", async () => {
  const text = "سَنَد، الكل في واحد.. استرشادي\nملف تثبيت أندرويد: افتحه على الجوال واضغط «تثبيت».";
  try {
    toast("جاري تجهيز الملف...");
    const r = await fetch("sanad.apk"); if (!r.ok) throw new Error(r.status);
    const file = new File([await r.blob()], "sanad.apk", { type: "application/vnd.android.package-archive" });
    if (!IN_CLAUDE && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], text }); return; }
    if (await download("sanad.apk", file)) toast("حُفظ ملف APK، أرسله من مدير الملفات", 4500);
  } catch (e) { if (e?.name !== "AbortError") toast("تعذّر تجهيز الملف، تأكد من الاتصال بالإنترنت", 4000); }
});

/* ---------------- الجولة التعريفية (تظهر أول مرة، ومتاحة دائماً من الرئيسية والإعدادات) ---------------- */
const tabIcon = (v) => document.querySelector(`.tabs button[data-view="${v}"] svg`)?.outerHTML || "";
const emo = (e) => `<span class="tour-emo">${e}</span>`;
const TOUR = [
  { ic: `<img src="icons/icon-192.png" alt="">`, t: "أهلاً بك في سَنَد", p: "سند للمفتش الصحي في الميدان: اكتب الواقعة لتظهر لك موادها وعقوبتها، ومعك نصوص الأنظمة ودليل الجولة أينما كنت. يعمل بدون إنترنت، ومجاني بالكامل." },
  { ic: tabIcon("search"), t: "ابحث عن المادة", p: "اكتب المخالفة بكلماتك أو قلها بالصوت 🎤، ويظهر لك نص المادة المنطبقة. ثبّت ☆ المواد التي تستخدمها كثيراً، وستجدها مع «آخر ما فتحت» في الصفحة الرئيسية." },
  { ic: emo("📖"), t: "أدوات المادة", p: "عند فتح المادة تُظلَّل كلمات بحثك، وتكبّر النص بزر أ+. ويمكنك الاستماع 🔊 لنصها، أو نسخها كاستشهاد جاهز «استناداً إلى…» للصقه في مذكرتك مباشرة." },
  { ic: tabIcon("tayyeef"), t: "كيّف الواقعة", p: "اكتب الواقعة أو أملِها بزر «اكتب بالصوت»، أو صوّر الشكوى، وحدّد المواد المناسبة، ويظهر لك التكييف النظامي." },
  { ic: emo("🧮"), t: "احسب الغرامة", p: "من أيقونة «حاسبة الغرامات» في الرئيسية اختر المخالفات، ويُحسب لك مقدار الغرامة وفق الجداول المعتمدة." },
  { ic: tabIcon("history"), t: "صدّر واحفظ", p: "أنشئ المذكرة وصدّرها PDF أو Word، واحفظها في «المحفوظات». ويمكنك نسخ مذكرة قديمة كقالب، وما تحذفه يبقى في سلة المحذوفات 30 يوماً." },
  { ic: emo("🧰"), t: "حقيبة المفتش", p: "المواقف الأكثر تكراراً في الجولة جاهزة بموادها، مع صلاحياتك بصفتك مفتشاً والإغلاق التحفظي والتظلم، وجدول العقوبات. واضغط «كيّف هذه الحالة» لتُكتب الواقعة تلقائياً.", go: ["افتح الحقيبة", () => kitOpen()] },
  { ic: emo("📋"), t: "دليل الجولة", p: "بنود الفحص جاهزة لكل أقسام المنشأة (الطوارئ، التعقيم، المختبر، الأشعة، ثلاجة الموتى…)، وأمام كل بند مادته. وفيه بحث يشمل كل الأقسام، وتبويب لأسئلة الجولة وإجاباتها وأسانيدها للتعلّم والاسترشاد.", go: ["افتح الدليل", () => chkOpen()] },
  { ic: emo("🧠"), t: "نشّط معلوماتك", p: "تدريب للمفتش على وقائع من تفتيش المنشآت الصحية الخاصة والصيدليات. اختر المستوى (مبتدئ أو متقدم) وعدد الأسئلة، وتابع نتائجك وراجع أخطاءك.", go: ["جرّب الآن", () => quizStart()] },
  { ic: emo("🔒"), t: "خصوصيتك", p: "فعّل قفل التطبيق برمز سري من «الإعدادات»، فيُقفل تلقائياً إذا غبت عنه 3 دقائق. وكل بياناتك محفوظة على جهازك فقط." },
  { ic: tabIcon("settings"), t: "خصّص وشارك", p: "من «الإعدادات»: بيانات المفتش للمذكرة، والوضع الداكن وحجم الخط، وتذكير النسخ الاحتياطي، ورمز QR لمشاركة التطبيق مع زملائك. وعلى أندرويد اضغط مطولاً على أيقونة التطبيق لاختصارات البحث والتكييف." },
];
let tourI = 0;
function drawTour() {
  const s = TOUR[tourI], last = tourI === TOUR.length - 1;
  $("#tour-body").innerHTML = `<div class="tour-ic">${s.ic}</div><h3>${s.t}</h3><p>${s.p}</p>${s.go ? `<button type="button" class="tour-go">${s.go[0]}</button>` : ""}`;
  const g = $("#tour-body .tour-go"); if (g) g.onclick = () => { $("#tour").close(); s.go[1](); };
  $("#tour-dots").innerHTML = TOUR.map((_, i) => `<i class="${i === tourI ? "on" : ""}"></i>`).join("");
  $("#tour-next").textContent = last ? "ابدأ" : "التالي";
  $("#tour-prev").hidden = tourI === 0; $("#tour-skip").hidden = last;
}
function openTour() { dlgClearInner($("#tour")); tourI = 0; drawTour(); if (!$("#tour").open) $("#tour").showModal(); $("#tour-next").focus(); }
function stepTour(d) {
  const n=tourI+d, dlg=$("#tour");
  if(n>=TOUR.length)return dlg.close();
  if(n<0)return;
  if(d<0)return dlgInnerBack(dlg);
  const old=tourI;dlgInner(dlg,()=>{tourI=old;drawTour();},"tour-slide");tourI=n;drawTour();
}
$("#tour-next").addEventListener("click", () => stepTour(1));
$("#tour-prev").addEventListener("click", () => stepTour(-1));
$("#tour-skip").addEventListener("click", () => $("#tour").close());
$("#tour").addEventListener("close", () => LS.set("sanad-tour", 1));
(() => { let x0 = null; const t = $("#tour");
  t.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; if(x0<24||x0>innerWidth-24)x0=null; }, { passive: true });
  t.addEventListener("touchend", (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 45) stepTour(dx > 0 ? 1 : -1); });
})();
document.addEventListener("click", (e) => { if (e.target.closest(".tour-open")) openTour(); });
/* ---------------- خيار التثبيت لمن فتح التطبيق من رمز QR ---------------- */
const INST = { os: /iphone|ipad|ipod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? "ios" : /android/i.test(navigator.userAgent) ? "android" : "" };
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const FROM_QR = new URLSearchParams(location.search).get("from") === "qr";
if (FROM_QR) try { history.replaceState(history.state, "", location.pathname + location.hash); } catch {}
function instSteps(os) {
  document.querySelectorAll("#inst [data-os]").forEach((b) => b.classList.toggle("on", b.dataset.os === os));
  const box = $("#inst-steps");
  if (os === "android") {
    box.innerHTML = (installEvt ? `<button type="button" id="inst-now" class="primary">تثبيت الآن</button><p class="hint small">أو يدوياً:</p>` : "") +
      `<ol><li>افتح الرابط في متصفح <b>Chrome</b>.</li><li>اضغط القائمة <b>⋮</b> أعلى الشاشة.</li><li>اختر <b>«تثبيت التطبيق»</b> أو <b>«إضافة إلى الشاشة الرئيسية»</b>، ثم <b>«تثبيت»</b>.</li></ol>
      <p class="hint small">في متصفح سامسونج: القائمة ☰ ← «إضافة صفحة إلى» ← «الشاشة الرئيسية».</p>`;
    const n = $("#inst-now"); if (n) n.onclick = async () => { const e = installEvt; if (!e) return; e.prompt(); const r = await e.userChoice.catch(() => null); installEvt = null; $("#btn-install").hidden = true; if (r?.outcome === "accepted") $("#inst").close(); else instSteps("android"); };
  } else if (os === "ios") {
    // آبل لا تسمح لأي موقع بتثبيت نفسه، فنعرض خطوات المتصفح المفتوح فعلاً
    const ua = navigator.userAgent, add = `<li>اختر <b>«إضافة إلى الشاشة الرئيسية»</b>، ثم <b>«إضافة»</b>.</li>`;
    const note = `<p class="hint small">لا تسمح آبل بالتثبيت التلقائي في الآيفون، لكنه خطوتان فقط:</p>`;
    if (/CriOS/.test(ua)) box.innerHTML = note + `<ol><li>اضغط زر المشاركة <b class="inst-share">⬆︎</b> في شريط العنوان <b>أعلى الشاشة</b>.</li>${add}</ol>`;
    else if (/FxiOS|EdgiOS/.test(ua)) box.innerHTML = note + `<ol><li>افتح قائمة المتصفح واختر <b>«مشاركة»</b>.</li>${add}</ol><p class="hint small">لم تجدها؟ افتح الرابط في Safari.</p>`;
    else if (/FBAN|FBAV|Instagram|Line\/|Snapchat|WhatsApp|GSA\//.test(ua) || !/Safari\//.test(ua)) box.innerHTML = note + `<ol><li>افتح الرابط في <b>Safari</b> (من زر ⋯ أو 🧭 اختر «فتح في Safari»).</li><li>اضغط زر المشاركة <b class="inst-share">⬆︎</b>.</li>${add}</ol>`;
    else box.innerHTML = note + `<ol><li>اضغط زر المشاركة <b class="inst-share">⬆︎</b> أسفل الشاشة (إن لم يظهر، اضغط <b>⋯</b> ثم «مشاركة»).</li>${add}</ol>`;
  } else box.innerHTML = "";
}
function openInst() { instSteps(INST.os); if (!$("#inst").open) $("#inst").showModal(); ($("#inst .inst-pick .on") || $("#inst-later")).focus(); }
// في أندرويد: إذا سمح المتصفح بالتثبيت المباشر، الضغط على «أندرويد» يفتح نافذة التثبيت فوراً
document.querySelectorAll("#inst [data-os]").forEach((b) => b.addEventListener("click", () => { instSteps(b.dataset.os); if (b.dataset.os === "android" && installEvt) $("#inst-now")?.click(); }));
$("#inst-later").addEventListener("click", () => $("#inst").close());
$("#inst").addEventListener("close", () => { if (!LS.get("sanad-tour", 0)) setTimeout(openTour, 300); });
window.addEventListener("beforeinstallprompt", () => { if ($("#inst").open && $("#inst [data-os='android']").classList.contains("on")) setTimeout(() => instSteps("android"), 0); });
if (FROM_QR && !isStandalone()) setTimeout(openInst, 900);
else if (!LS.get("sanad-tour", 0) && LS.get("sanad-disc-seen", 0)) setTimeout(openTour, 900);

/* ---------------- الاستشهاد والنسخ ---------------- */
function citation(label, text) { return `استناداً إلى ${label}، والتي تنص على: «${text.replace(/\s+/g, " ").trim()}».`; }
// النسخ: واجهة الحافظة، ثم الطريقة القديمة (بعض جوالات شاومي والإطارات المضمّنة ترفض الأولى)،
// وإن تعذّر الاثنان يُعرض النص محدداً في نافذة لينسخه المستخدم بنفسه، لا يضيع الزر أبداً
async function clip(t) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(t); return true; } } catch {}
  try {
    const ta = document.createElement("textarea"); ta.value = t; ta.setAttribute("readonly", ""); ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0";
    (document.querySelector("dialog[open]") || document.body).appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  } catch { return false; }
}
function copyManual(t) {
  const d = document.createElement("dialog"); d.className = "confirm-dialog copy-dialog";
  d.innerHTML = `<p>تعذّر النسخ التلقائي على هذا الجهاز، النص محدد، اضغط عليه مطوّلاً واختر «نسخ»:</p><textarea readonly rows="7"></textarea><div class="row"><button class="primary" data-v="1">تم</button></div>`;
  const ta = d.querySelector("textarea"); ta.value = t;
  d.addEventListener("click", (e) => { if (e.target.closest("button")) d.close(); });
  d.addEventListener("close", () => d.remove());
  document.body.appendChild(d); d.showModal(); ta.focus(); ta.select(); ta.setSelectionRange(0, t.length);
}
async function copyText(t, ok = "تم النسخ") { if (await clip(t)) toast(ok, 3000); else copyManual(t); }

/* ---------------- قراءة المادة بالصوت ---------------- */
const TTS = window.speechSynthesis;
let ttsOn = false;
function arVoice() { return (TTS?.getVoices() || []).find((v) => /^ar/i.test(v.lang)); }
function stopListen() { if (TTS && (ttsOn || TTS.speaking)) TTS.cancel(); ttsOn = false; const b = $("#art-listen"); if (b) { b.textContent = "🔊 استماع"; b.classList.remove("on"); } }
function toggleListen(text) {
  if (!TTS) return;
  if (ttsOn) return stopListen();
  if (!arVoice()) toast("قد لا يتوفر صوت عربي على هذا الجهاز، فعّله من إعدادات «تحويل النص إلى كلام»", 4000);
  // المقاطع القصيرة أثبت على الجوالات
  const parts = text.replace(/\s+/g, " ").match(/[^.!؟?:\n]{1,220}[.!؟?:]?/g) || [text];
  ttsOn = true; const b = $("#art-listen"); b.textContent = "⏹ إيقاف"; b.classList.add("on");
  parts.forEach((p, i) => { const u = new SpeechSynthesisUtterance(p); u.lang = "ar-SA"; const v = arVoice(); if (v) u.voice = v; u.rate = 0.95;
    if (i === parts.length - 1) u.onend = () => stopListen(); TTS.speak(u); });
}
if (TTS) { $("#art-listen").hidden = false; TTS.getVoices(); TTS.addEventListener?.("voiceschanged", () => {}); }

/* ---------------- سلة المحذوفات ---------------- */
function renderTrash(trash) {
  const w = $("#trash-wrap");
  if (!trash.length) { w.innerHTML = ""; return; }
  const left = (h) => Math.max(1, Math.ceil((h.deletedAt + 30 * 864e5 - Date.now()) / 864e5));
  w.innerHTML = `<details class="trash"><summary>🗑 سلة المحذوفات (${trash.length})</summary>
    <p class="hint">تُحذف نهائياً بعد 30 يوماً من حذفها.</p>
    ${trash.map((h) => `<div class="tr-row" data-id="${esc(h.id)}"><div class="tr-t"><b>${esc((h.facts || "").slice(0, 90))}</b><span class="muted small">تُحذف نهائياً بعد ${left(h)} يوم</span></div>
      <div class="tr-acts"><button type="button" data-tr="restore">استرجاع</button><button type="button" data-tr="kill" class="tr-kill">حذف نهائي</button></div></div>`).join("")}
    <button type="button" data-tr="empty" class="bk-t tr-empty">إفراغ السلة</button></details>`;
}
$("#trash-wrap").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-tr]"); if (!b) return;
  const act = b.dataset.tr, id = b.closest(".tr-row")?.dataset.id;
  if (act === "restore") { const h = await db.get("history", id); if (h) { delete h.deletedAt; await db.put("history", h); } toast("استُرجعت المذكرة"); }
  else if (act === "kill") { if (!(await askConfirm("حذف هذه المذكرة نهائياً؟ لا يمكن استرجاعها بعد ذلك."))) return; await db.del("history", id); }
  else if (act === "empty") { if (!(await askConfirm("إفراغ سلة المحذوفات نهائياً؟"))) return; for (const h of await db.getAll("history")) if (h.deletedAt) await db.del("history", h.id); }
  const open = $("#trash-wrap details")?.open; await renderHistory(); const d = $("#trash-wrap details"); if (d && open) d.open = true;
});

/* ---------------- قفل التطبيق برمز ---------------- */
const LOCK = { mode: "", buf: "", first: "", away: 0 };
async function pinHash(pin) {
  const msg = "sanad-pin:" + pin;
  if (crypto?.subtle) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg)); return "s" + [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join(""); }
  let h = 2166136261; for (const c of msg) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return "f" + (h >>> 0).toString(16);
}
function lockUi() {
  const on = !!localStorage.getItem("sanad-pin");
  $("#lock-status").innerHTML = on ? "🔒 القفل <b>مفعّل</b> على هذا الجهاز" : "🔓 القفل غير مفعّل";
  $("#lock-status").classList.toggle("on", on);
  $("#lock-on").hidden = on; $("#lock-change").hidden = !on; $("#lock-off").hidden = !on; $("#lock-rec").hidden = !on;
  const r = recHas(); $("#lock-rec-status").hidden = !on;
  $("#lock-rec-status").innerHTML = r.code && r.q ? "✓ رمز الاسترجاع وسؤال الأمان مضبوطان، يمكنك استرجاع الرمز إن نسيته." : r.code || r.q ? "⚠ طريقة استرجاع واحدة فقط مضبوطة، يُفضّل ضبط الاثنتين." : "⚠ لم تضبط طريقة لاسترجاع الرمز، إن نسيته فستُحذف مذكراتك.";
  $("#lock-rec-status").classList.toggle("warn", !(r.code && r.q));
}
function lockOpen(mode) {
  LOCK.mode = mode; LOCK.buf = ""; LOCK.first = "";
  const t = { unlock: ["أدخل رمز الدخول", ""], set: ["اختر رمزاً من 4 أرقام", "سيُطلب عند فتح التطبيق"], off: ["أدخل الرمز الحالي", "لإيقاف القفل"], change: ["أدخل الرمز الحالي", "لتغيير الرمز"] }[mode];
  $("#lock-title").textContent = t[0]; $("#lock-sub").textContent = t[1];
  $("#lock-cancel").style.visibility = mode === "unlock" ? "hidden" : "visible";
  $("#lock-forgot").hidden = mode !== "unlock";
  $("#lk-pane").hidden = false; $("#lk-form").hidden = true;
  lockDots(); $("#lock").hidden = false; document.documentElement.classList.add("locked");
}
function lockClose() { $("#lk-form").hidden = true; $("#lk-pane").hidden = false; $("#lock").hidden = true; document.documentElement.classList.remove("locked"); LOCK.mode = ""; if (discWait) discMaybe(); }
function lockDots(err) {
  $("#lock-dots").querySelectorAll("i").forEach((d, i) => d.classList.toggle("on", i < LOCK.buf.length));
  if (err) { const el = $("#lock-dots"); el.classList.remove("shake"); void el.offsetWidth; el.classList.add("shake"); navigator.vibrate?.(120); }
}
// بعد كل 5 محاولات خاطئة: انتظار 30 ثانية ثم يتضاعف (حتى 10 دقائق)
function pinWait() { const t = LS.get("sanad-pin-try", { n: 0, until: 0, lv: 0 }); return t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 1000) : 0; }
function pinFail() { const t = LS.get("sanad-pin-try", { n: 0, until: 0, lv: 0 }); t.n++; if (t.n >= 5) { t.n = 0; t.lv = (t.lv || 0) + 1; t.until = Date.now() + Math.min(600, 30 * 2 ** (t.lv - 1)) * 1000; } LS.set("sanad-pin-try", t); }
async function lockDigit(k) {
  if (k === "b") { LOCK.buf = LOCK.buf.slice(0, -1); return lockDots(); }
  if (k === "x") return lockClose();
  if (LOCK.buf.length >= 4) return;
  LOCK.buf += k; lockDots();
  if (LOCK.buf.length < 4) return;
  const pin = LOCK.buf; await new Promise((r) => setTimeout(r, 120));
  const ok = async () => (await pinHash(pin)) === localStorage.getItem("sanad-pin");
  if (LOCK.mode === "unlock") {
    const w = pinWait(); if (w) { LOCK.buf = ""; lockDots(true); $("#lock-sub").textContent = `محاولات كثيرة، انتظر ${nW(w, ["ثانية واحدة", "ثانيتين", "ثوانٍ", "ثانية", "ثانية"])}`; return; }
    if (await ok()) { localStorage.removeItem("sanad-pin-try"); lockClose(); } else { pinFail(); LOCK.buf = ""; lockDots(true); $("#lock-sub").textContent = pinWait() ? `محاولات كثيرة، انتظر ${nW(pinWait(), ["ثانية واحدة", "ثانيتين", "ثوانٍ", "ثانية", "ثانية"])}` : "الرمز غير صحيح"; }
    return;
  }
  if (LOCK.mode === "recverify") { if (await ok()) recSetup(true); else { LOCK.buf = ""; lockDots(true); $("#lock-sub").textContent = "الرمز غير صحيح"; } return; }
  if (LOCK.mode === "off") { if (await ok()) { localStorage.removeItem("sanad-pin"); recClear(); lockClose(); lockUi(); toast("أُوقف القفل"); } else { LOCK.buf = ""; lockDots(true); $("#lock-sub").textContent = "الرمز غير صحيح"; } return; }
  if (LOCK.mode === "change") { if (await ok()) { LOCK.mode = "set"; LOCK.buf = ""; $("#lock-title").textContent = "اختر الرمز الجديد"; $("#lock-sub").textContent = ""; lockDots(); } else { LOCK.buf = ""; lockDots(true); $("#lock-sub").textContent = "الرمز غير صحيح"; } return; }
  if (LOCK.mode === "set") {
    if (!LOCK.first) { LOCK.first = pin; LOCK.buf = ""; $("#lock-title").textContent = "أعد إدخال الرمز للتأكيد"; $("#lock-sub").textContent = ""; return lockDots(); }
    if (pin !== LOCK.first) { LOCK.first = ""; LOCK.buf = ""; lockDots(true); $("#lock-title").textContent = "اختر رمزاً من 4 أرقام"; $("#lock-sub").textContent = "الرمزان غير متطابقين، حاول مرة أخرى"; return; }
    localStorage.setItem("sanad-pin", await pinHash(pin)); lockUi();
    if (LOCK.reset) { LOCK.reset = false; lockClose(); toast("تم تعيين الرمز الجديد ✓", 3000); return; }
    const r = recHas(); if (!r.code || !r.q) return recSetup(false);
    lockClose(); toast("تم حفظ الرمز ✓", 3000);
  }
}
$("#lock").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) lockDigit(b.dataset.k); });
document.addEventListener("keydown", (e) => { if ($("#lock").hidden) return; if (/^\d$/.test(e.key)) lockDigit(e.key); else if (e.key === "Backspace") lockDigit("b"); });
$("#lock-on").addEventListener("click", () => lockOpen("set"));
$("#lock-change").addEventListener("click", () => lockOpen("change"));
$("#lock-off").addEventListener("click", () => lockOpen("off"));
$("#lock-forgot").addEventListener("click", () => recForgot());
$("#lock-rec").addEventListener("click", () => { lockOpen("recverify"); $("#lock-title").textContent = "أدخل الرمز الحالي"; $("#lock-sub").textContent = "لضبط طريقة الاسترجاع"; });

/* ---- استرجاع الرمز: رمز استرجاع + سؤال أمان (يُحفظ منهما بصمة فقط، لا النص نفسه) ---- */
const REC_QS = ["ما اسم أول مدرسة درست فيها؟", "ما اسم المدينة التي وُلدت فيها؟", "ما اسم صديق طفولتك المقرّب؟", "ما اسم أول مستشفى أو منشأة عملت فيها؟", "ما لقب كان يناديك به أهلك؟", "ما اسم أول معلّم/معلّمة أثّر فيك؟"];
const recHas = () => ({ code: !!localStorage.getItem("sanad-rec"), q: !!(localStorage.getItem("sanad-sq") && localStorage.getItem("sanad-sa")) });
const recClear = () => ["sanad-rec", "sanad-sq", "sanad-sa", "sanad-rec-try"].forEach((k) => localStorage.removeItem(k));
const recNormCode = (x) => String(x || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const recNormAns = (x) => qsNorm(String(x || "").toLowerCase()).replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\s+/g, " ").trim();
async function recHash(kind, v) { return pinHash(kind + ":" + v); }
function recNewCode() { const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789", b = crypto.getRandomValues(new Uint8Array(8)); const c = [...b].map((x) => A[x % A.length]).join(""); return c.slice(0, 4) + "-" + c.slice(4); }
function recShow(html) { $("#lk-pane").hidden = true; const f = $("#lk-form"); f.hidden = false; f.innerHTML = html; f.scrollTop = 0; }
function recSetup(fromSettings) {
  const code = recNewCode(), oldQ = localStorage.getItem("sanad-sq") || "";
  const isPreset = !oldQ || REC_QS.includes(oldQ);
  recShow(`<div class="lk-ic">🛟</div><h2>طريقة استرجاع الرمز</h2><p class="lock-sub">إن نسيت الرمز، يمكنك استرجاعه بإحدى الطريقتين دون أن تفقد مذكراتك.</p>
    <div class="lk-card"><b>1. رمز الاسترجاع</b><small>اكتبه في ورقة أو صوّره واحفظه في مكان آمن، لن يُعرض مرة أخرى.</small>
      <div class="lk-code" dir="ltr">${code}</div><button type="button" class="lk-mini" id="rec-copy">نسخ الرمز</button></div>
    <div class="lk-card"><b>2. سؤال الأمان</b>
      <select id="rec-q">${REC_QS.map((q) => `<option ${q === oldQ ? "selected" : ""}>${esc(q)}</option>`).join("")}<option value="__own" ${!isPreset ? "selected" : ""}>سؤال من اختياري…</option></select>
      <input id="rec-own" type="text" placeholder="اكتب سؤالك" value="${!isPreset ? esc(oldQ) : ""}" ${isPreset ? "hidden" : ""}>
      <input id="rec-a" type="text" autocomplete="off" placeholder="الجواب">
      <small>الجواب لا يفرّق بين الهمزات والتاء المربوطة والمسافات.</small></div>
    <label class="lk-chk"><input type="checkbox" id="rec-ok"> حفظت رمز الاسترجاع</label>
    <p class="lk-err" id="rec-err"></p>
    <button type="button" class="lk-btn" id="rec-save">حفظ</button>
    <button type="button" class="link-btn" id="rec-later">${fromSettings ? "إلغاء" : "لاحقاً"}</button>`);
  $("#rec-q").onchange = () => { $("#rec-own").hidden = $("#rec-q").value !== "__own"; };
  $("#rec-copy").onclick = () => copyText(code, "نُسخ رمز الاسترجاع");
  $("#rec-later").onclick = () => { lockClose(); lockUi(); if (!fromSettings) toast("يمكنك ضبط الاسترجاع لاحقاً من الإعدادات ← قفل التطبيق", 4500); };
  $("#rec-save").onclick = async () => {
    const q = $("#rec-q").value === "__own" ? $("#rec-own").value.trim() : $("#rec-q").value, a = recNormAns($("#rec-a").value);
    const err = (m) => { $("#rec-err").textContent = m; };
    if (!q) return err("اكتب سؤال الأمان");
    if (a.length < 2) return err("اكتب جواب سؤال الأمان");
    if (!$("#rec-ok").checked) return err("تأكد أنك حفظت رمز الاسترجاع ثم علّم المربع");
    localStorage.setItem("sanad-rec", await recHash("rec", recNormCode(code)));
    localStorage.setItem("sanad-sq", q); localStorage.setItem("sanad-sa", await recHash("ans", a));
    lockClose(); lockUi(); toast("تم ضبط طريقة الاسترجاع ✓", 3500);
  };
}
function recWait() { const t = LS.get("sanad-rec-try", { n: 0, until: 0 }); return t.until > Date.now() ? Math.ceil((t.until - Date.now()) / 1000) : 0; }
function recFail() { const t = LS.get("sanad-rec-try", { n: 0, until: 0 }); t.n++; if (t.n >= 5) { t.n = 0; t.until = Date.now() + 60e3; } LS.set("sanad-rec-try", t); }
function recForgot(tab) {
  const r = recHas(); tab = tab || (r.code ? "code" : r.q ? "q" : "wipe");
  const seg = r.code || r.q ? `<div class="lk-seg">${r.code ? `<button type="button" data-rt="code" class="${tab === "code" ? "on" : ""}">رمز الاسترجاع</button>` : ""}${r.q ? `<button type="button" data-rt="q" class="${tab === "q" ? "on" : ""}">سؤال الأمان</button>` : ""}</div>` : "";
  const body = tab === "code" ? `<input id="rec-in" type="text" dir="ltr" class="lk-codein" autocomplete="off" placeholder="XXXX-XXXX" maxlength="12">`
    : tab === "q" ? `<p class="lk-q">${esc(localStorage.getItem("sanad-sq") || "")}</p><input id="rec-in" type="text" autocomplete="off" placeholder="الجواب">`
    : `<p class="lock-sub">لم تُضبط طريقة استرجاع على هذا الجهاز.</p>`;
  recShow(`<div class="lk-ic">🔑</div><h2>استرجاع الرمز</h2>${seg}${body}<p class="lk-err" id="rec-err"></p>
    ${tab !== "wipe" ? `<button type="button" class="lk-btn" id="rec-go">تحقّق</button>` : ""}
    <details class="lk-wipe" ${tab === "wipe" ? "open" : ""}><summary>لا أستطيع استرجاع الرمز</summary>
      <p>الحل الأخير: إزالة الرمز مع حذف المذكرات المحفوظة والمحذوفات وصور المخالفة من هذا الجهاز. وتبقى المكتبة والإعدادات، ويمكنك استيراد نسختك الاحتياطية بعد ذلك.</p>
      <button type="button" class="lk-danger" id="rec-wipe">حذف المذكرات وإزالة الرمز</button></details>
    <button type="button" class="link-btn" id="rec-back">رجوع</button>`);
  $("#lk-form").querySelectorAll("[data-rt]").forEach((b) => (b.onclick = () => recForgot(b.dataset.rt)));
  $("#rec-back").onclick = () => lockOpen("unlock");
  const inp = $("#rec-in"); inp?.focus();
  inp?.addEventListener("keydown", (e) => { if (e.key === "Enter") $("#rec-go").click(); });
  if ($("#rec-go")) $("#rec-go").onclick = async () => {
    const w = recWait(); if (w) return ($("#rec-err").textContent = `محاولات كثيرة، انتظر ${nW(w, ["ثانية واحدة", "ثانيتين", "ثوانٍ", "ثانية", "ثانية"])}`);
    const good = tab === "code" ? (await recHash("rec", recNormCode(inp.value))) === localStorage.getItem("sanad-rec")
      : (await recHash("ans", recNormAns(inp.value))) === localStorage.getItem("sanad-sa");
    if (!good) { recFail(); $("#rec-err").textContent = tab === "code" ? "رمز الاسترجاع غير صحيح" : "الجواب غير صحيح"; return; }
    localStorage.removeItem("sanad-rec-try");
    lockOpen("set"); LOCK.reset = true; $("#lock-title").textContent = "اختر الرمز الجديد"; $("#lock-sub").textContent = "تم التحقق ✓"; $("#lock-cancel").style.visibility = "hidden";
  };
  let armed = false;
  $("#rec-wipe").onclick = async () => {
    if (!armed) { armed = true; $("#rec-wipe").textContent = "هل أنت متأكد؟ اضغط مرة أخرى للحذف"; return; }
    for (const h of await db.getAll("history")) await db.del("history", h.id);
    FACS = []; await db.setMeta("facilities", []).catch(() => {}); facLoad();
    state.evidence = []; await db.setMeta("pendingEvidence", []).catch(() => {}); renderPending?.();
    localStorage.removeItem("sanad-pin"); recClear(); lockClose(); lockUi(); toast("أُزيل الرمز وحُذفت المذكرات المحفوظة", 4000);
  };
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) LOCK.away = Date.now();
  else if (localStorage.getItem("sanad-pin") && !LOCK.mode && LOCK.away && Date.now() - LOCK.away > 3 * 60e3) lockOpen("unlock");
});
lockUi();
if (localStorage.getItem("sanad-pin")) lockOpen("unlock");

/* ---------------- نشّط معلوماتك (تدريب) ---------------- */
const QUIZ = [
  // الممارس الصحي
  { q: "ممارس صحي يعمل في مجمع طبي خاص دون أن يحصل على ترخيص مهني من الوزارة.", k: "law-hp|2" },
  { q: "صيدلي صرف دواءً وصفياً يتطلب وصفة لمراجع دون وصفة طبية.", k: "law-hp|23" },
  { q: "ممرضة أفشت بيانات تقرير مريض وتشخيصه في مجموعة محادثة دون انطباق أي استثناء نظامي للسرية.", k: "law-hp|21" },
  { q: "طبيب صرخ على مريض وأهانه بألفاظ جارحة أمام المراجعين.", k: "law-hp|5" },
  { q: "طبيب أجرى عملية غير طارئة لمريض دون رضاه أو موافقة من يمثله، ولا ينطبق استثناء المادة.", k: "law-hp|19" },
  { q: "طبيب عام أجرى إجراءً جراحياً خارج تخصصه في غير حالة الضرورة.", k: "law-hp|9" },
  { q: "طبيب يصرف مضاداً حيوياً لكل مريض مصاب بالزكام دون داعٍ طبي.", k: "law-hp|9" },
  { q: "صيدلي يعمل مديراً مسؤولاً في صيدليتين في الوقت نفسه.", k: "law-hp|23" },
  // المنشأة الصحية الخاصة: الترخيص والتشغيل
  { q: "أثناء الجولة تبيّن أن مجمعاً طبياً افتُتح وبدأ يستقبل المرضى قبل صدور ترخيصه.", k: "law-phi|4" },
  { q: "عيادة أسنان استمرت في التشغيل واستقبال المرضى بعد إلغاء ترخيصها بقرار من الوزارة.", k: "law-phi|4" },
  { q: "مستوصف يشغّل طبيب أسنان لم يحصل على ترخيص مزاولة المهنة.", k: "law-phi|8" },
  { q: "مجمع طبي متعاقد مع ممرضة ما زال ترخيصها المهني قيد الإصدار، وتعمل في العيادات.", k: "law-phi|8" },
  { q: "منشأة صحية تركت ممارساً يعمل بعد انتهاء ترخيصه دون إيقافه حتى التجديد.", k: "reg-phi|8", lv: 2 },
  { q: "مختبر طبي خاص يجري التحاليل فيه شخص غير متخصص وغير مرخص له.", k: "law-phi|15" },
  { q: "مجمع طبي انتقل إلى مبنى جديد وبدأ العمل فيه دون موافقة الوزارة.", k: "law-phi|18" },
  { q: "عيادة أُضيف لها نشاط علاجي جديد غير المرخص لها دون موافقة الوزارة.", k: "law-phi|18" },
  { q: "مجمع طبي لا يوجد فيه مشرف متفرغ تفرغاً كاملاً للإشراف عليه.", k: "law-phi|2" },
  { q: "عيادة يملكها طبيب سعودي لكنه غير متفرغ لها ويعمل بدوام كامل في جهة أخرى.", k: "law-phi|2", lv: 2 },
  // المبنى والتجهيزات والكوادر
  { q: "مجمع طبي لا يوجد لديه نظام للتخلص من النفايات الطبية ولا نظام لمكافحة العدوى.", k: "law-phi|3" },
  { q: "مبنى منشأة صحية خاصة غير مطابق للشروط الصحية والمواصفات الهندسية.", k: "law-phi|3" },
  { q: "مستشفى خاص لا توجد فيه غرف عزل ولا أسرة عناية مركزة.", k: "law-phi|11" },
  { q: "مستشفى خاص لا توجد فيه صيدلية داخلية.", k: "law-phi|11" },
  { q: "مستشفى خاص مرخّص مستشفىً عاماً يعمل بعشرين سريراً فقط.", k: "law-phi|9", lv: 2 },
  { q: "مجمع طبي لا تتوفر فيه الأدوية والوسائل الإسعافية المحددة في اللائحة.", k: "law-phi|13" },
  { q: "مجمع طبي عام لا يوجد فيه استشاري في أحد التخصصات الرئيسة المرخص بها.", k: "law-phi|14", lv: 2 },
  { q: "عيادات مجمع طبي تعمل دون تخصيص ممرض أو ممرضة لكل عيادة.", k: "law-phi|14" },
  // حقوق المراجعين والأسعار والدعاية
  { q: "أسعار الخدمات غير معلنة في مكان بارز داخل المجمع الطبي.", k: "law-phi|7" },
  { q: "مستوصف يتقاضى أسعاراً أعلى من الأسعار المعتمدة من الوزارة.", k: "law-phi|7" },
  { q: "المنشأة رفضت تسليم المراجع بياناً تفصيلياً بالخدمات المقدمة وتكلفتها.", k: "law-phi|7" },
  { q: "مجمع تجميل ينشر إعلانات في وسائل التواصل بوعود مبالغ فيها لا تتفق مع أخلاق المهنة.", k: "law-phi|31" },
  { q: "مستشفى خاص رفض استقبال حالة إسعافية خطرة حتى يدفع المرافق مبلغاً مقدماً.", k: "law-phi|16" },
  { q: "ممارس صحي شاهد مصاباً في حالة خطرة في الطريق ولم يقدم له أي مساعدة.", k: "law-hp|8" },
  // التبليغ
  { q: "مجمع طبي شخّص حالة مرض معدٍ ولم يبلغ الجهة الصحية المختصة.", k: "law-phi|12" },
  { q: "توفي مريض داخل منشأة صحية خاصة ولم تبلغ المنشأة الجهات الأمنية ومديرية الشؤون الصحية.", k: "law-phi|30" },
  { q: "منشأة استقبلت مصاباً في حادث جنائي ولم تبلغ أقرب سلطة أمنية.", k: "law-phi|30" },
  { q: "طبيب عاين مريضاً مصاباً بمرض معدٍ يجب التبليغ عنه ولم يبلغ الجهات المختصة.", k: "law-hp|11" },
  // العقوبات
  { q: "ثبت فتح مجمع طبي دون ترخيص. ما المادة التي تحدد العقوبة (الإغلاق والغرامة)؟", k: "law-phi|20", lv: 2 },
  { q: "مستوصف مرخص خالف حكماً من أحكام نظام المؤسسات الصحية الخاصة (غير الفتح دون ترخيص). ما المادة التي تحدد العقوبة؟", k: "law-phi|21", lv: 2 },
  // إضافات: الممارس الصحي
  { q: "طبيب يكتب على لوحة عيادته ووصفاته لقب «استشاري» وهو مصنّف أخصائياً.", k: "law-hp|10" },
  { q: "طبيب ينشر إعلانات دعائية لشخصه في مواقع التواصل خارج الحالات التي تسمح بها اللائحة.", k: "law-hp|10", lv: 2 },
  { q: "طبيب يتقاضى عمولة من مختبر خاص مقابل تحويل مرضاه إليه.", k: "law-hp|12" },
  { q: "طبيب يوجّه مرضاه لصيدلية معيّنة مقابل نسبة من مبيعاتها.", k: "law-hp|12" },
  { q: "ممارس صحي يكشف على المراجعين ويعالجهم داخل صيدلية في غير حالة طارئة.", k: "law-hp|13" },
  { q: "طبيب يستعين في عيادته بشخص غير مرخص له ليقوم بأعمال التمريض.", k: "law-hp|14", lv: 2 },
  { q: "طبيب رفض تسليم المريض تقريراً عن حالته ونتائج فحوصاته رغم طلبه ذلك.", k: "law-hp|15" },
  { q: "مريض طلب من طبيبه الاستعانة برأي طبيب آخر في حالته فرفض الطبيب.", k: "law-hp|17" },
  { q: "طبيب أصدر تقرير وفاة رغم اشتباهه بأن الوفاة ناتجة عن حادث جنائي، ولم يبلغ السلطات.", k: "law-hp|20" },
  { q: "طبيب أجرى إجهاضاً لامرأة حامل دون ضرورة لإنقاذ حياتها ودون قرار من لجنة طبية.", k: "law-hp|22" },
  { q: "صيدلي صرف دواءً مختلفاً في تركيبه عن الدواء الموصوف دون موافقة الطبيب.", k: "law-hp|23" },
  { q: "طبيب في مجمع طبي يحاول اجتذاب مرضى زميله ويقلّل من كفاءته أمامهم.", k: "law-hp|24" },
  { q: "ممارس صحي يعالج المراجعين بطريقة علاجية غير معترف بها علمياً.", k: "law-hp|7" },
  { q: "طبيب يعمل في مجمع طبي خاص دون اشتراك في التأمين التعاوني ضد الأخطاء المهنية.", k: "law-hp|41", lv: 2 },
  // إضافات: المنشأة الصحية الخاصة
  { q: "مستشفى خاص امتنع عن تسليم مولود لذويه حتى يسددوا المستحقات المالية.", k: "reg-phi|30" },
  { q: "مستوصف احتفظ بأصل هوية المراجع ضماناً لسداد المستحقات.", k: "reg-phi|30" },
  { q: "مجمع طبي واصل تشغيل منشأته بعد انتهاء ترخيصه دون أن يبدأ إجراءات التجديد.", k: "reg-phi|19", lv: 2 },
  { q: "مجمع طبي يشغّل ممارساً مرخصاً على منشأة أخرى دون ندب أو إعارة أو أي آلية نظامية.", k: "reg-phi|8", lv: 2 },
  { q: "مجمع قدّم خدمة علاجية غير طارئة دون أخذ موافقة المريض الخطية أو إصدار فاتورة قبل الخدمة.", k: "reg-phi|7", lv: 2 },
  { q: "وقع خطأ جراحي جسيم داخل مستشفى خاص ولم تبلغ عنه المنشأة عبر آلية التبليغ المعتمدة.", k: "reg-phi|12", lv: 2 },
  { q: "مستشفى خاص بدأ علاج مريض دون أن يقدم له تقريراً تقريبياً بتكلفة العلاج.", k: "law-phi|7" },
  { q: "مستشفى خاص لا يوفّر العدد اللازم من الأطباء المقيمين والممرضين بحسب سعته وتصنيفه.", k: "law-phi|10", lv: 2 },
  { q: "مجمع طبي تعاقد مع ممارس دون أن يوضّح له نظام العمل والوصف الوظيفي قبل التعاقد.", k: "law-phi|26", lv: 2 },
  { q: "مستشفى خاص يمنع ممارسيه من حضور برامج التعليم الطبي المستمر.", k: "law-phi|27" },
  { q: "مستشفى خاص لا توجد فيه مكتبة طبية ولا يشترك في الدوريات العلمية.", k: "law-phi|28", lv: 2 },
  { q: "مستشفى خاص لا يحتفظ بسجل كامل للحوادث المرورية والإصابات.", k: "law-phi|30", lv: 2 },
  // إضافات: المنشآت الصيدلية
  { q: "صيدلية افتُتحت وبدأت البيع قبل الحصول على الترخيص.", k: "law-pharm|2" },
  { q: "صيدلية تشغّل فني صيدلة غير مرخص له.", k: "law-pharm|10" },
  { q: "صيدلية توجد فيها أدوية دون فواتير أو مستندات تثبت مصدر شرائها.", k: "law-pharm|18" },
  { q: "صيدلية تبيع مستحضراً صيدلانياً غير مسجّل.", k: "law-pharm|19" },
  { q: "صيدلية تبيع مستحضراً قبل تسعيره من الجهة المختصة.", k: "law-pharm|14", lv: 2 },
  // إضافات: العقوبات
  { q: "ثبت أن شخصاً زاول مهنة صحية دون ترخيص. ما المادة التي تحدد عقوبته (السجن والغرامة)؟", k: "law-hp|28", lv: 2 },
  { q: "ثبت أن طبيباً تقاضى عمولة لتوجيه المرضى إلى مختبر محدد. ما المادة التي تحدد العقوبة؟", k: "law-hp|29", lv: 2 },
  { q: "مخالفة لنظام مزاولة المهن الصحية لم يرد لها نص عقوبة خاص. ما المادة التي تحدد العقوبة؟", k: "law-hp|30", lv: 2 },
  { q: "صيدلية خالفت أحكام نظام المنشآت والمستحضرات الصيدلانية. ما المادة التي تحدد العقوبة؟", k: "law-pharm|37", lv: 2 },
];
const QZ_GROUP = { "law-hp|2": "lic", "law-phi|4": "lic", "law-phi|8": "lic", "reg-phi|8": "lic", "law-phi|15": "lic", "law-phi|18": "lic", "law-phi|2": "lic",
  "law-phi|16": "emerg", "law-hp|8": "emerg", "law-hp|23": "pharm", "law-hp|21": "secret", "law-hp|5": "dignity", "law-hp|19": "consent",
  "law-hp|9": "care", "law-hp|26": "care", "law-hp|11": "report", "law-phi|12": "report", "law-phi|30": "report",
  "law-phi|3": "build", "law-phi|11": "build", "law-phi|9": "build", "law-phi|13": "build", "law-phi|14": "build",
  "law-phi|7": "price", "law-phi|31": "ads", "law-phi|20": "penalty", "law-phi|21": "penalty",
  "law-hp|10": "ads", "law-hp|12": "kick", "law-hp|13": "place", "law-hp|14": "lic", "law-hp|15": "records", "law-hp|17": "consult", "law-hp|20": "report",
  "law-hp|22": "abort", "law-hp|24": "colleague", "law-hp|7": ["hr", "care"], "law-hp|41": "insur", "reg-phi|30": "detain", "reg-phi|19": "lic", "reg-phi|7": ["price", "consent"], "reg-phi|3": "build",
  "reg-phi|12": "report", "law-phi|10": "build", "law-phi|26": "hr", "law-phi|27": "hr", "law-phi|28": "build",
  "law-pharm|2": "lic", "law-pharm|10": "lic", "law-pharm|18": "stock", "law-pharm|19": "stock", "law-pharm|14": "stock",
  "law-hp|28": "penalty", "law-hp|29": "penalty", "law-hp|30": "penalty", "law-pharm|37": "penalty" };
const QZ = { list: [], i: 0, score: 0 };
const qzArt = (k) => artBy(...String(k).split("|"));
const qzLabel = (a) => `${articleLabel(a)}، ${state.docs.get(a.docId)?.title || ""}`;
// اسم مختصر للمادة ونظامها (بلا تكرار العنوان الطويل)
const qzShort = (a) => `${articleLabel(a)} · ${KIT_DOC[a.docId] || shortTitle(state.docs.get(a.docId)?.title || "", 30)}`;
// الإجابة الصحيحة مباشرة: المادة والفقرة المنطبقة ثم نصها فقط. إن كان للواقعة عبارة شاهد (h) فهي التي تحدد الفقرة لا تشابه الكلمات
function qzAnswer(c, k, q, hint) {
  const cl = qzPickClause(c.text, hint || q, qzGroups(k).includes("penalty")), m = cl.match(/^(\d+\/\d+)\s/);
  return `<div class="tr-v ok"><span>✓</span><div><button type="button" class="link-btn ans-link" data-k="${esc(k)}">${esc(qzShort(c))}${m ? `، الفقرة ${m[1]}` : ""}</button>
    <p class="ex-cl">«${esc(qsTidy(qzFit(m ? cl.slice(m[0].length) : cl, hint || q, 240), 260))}»</p></div></div>`;
}
function shuffle(x) { x = x.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; }
// الإعدادات والسجل: المستوى، وعدد الأسئلة، ونتائج الجولات، والأسئلة التي أخطأت فيها
const qzStore = () => Object.assign({ lv: "all", n: 10, rounds: [], miss: {} }, LS.get("sanad-qz", {}));
const qzSave = (o) => LS.set("sanad-qz", o);
function qzPool(lv, st = qzStore()) {
  const ok = QUIZ.filter((x) => qzArt(x.k));
  return lv === "1" ? ok.filter((x) => (x.lv || 1) === 1) : lv === "2" ? ok.filter((x) => x.lv === 2) : lv === "miss" ? ok.filter((x) => st.miss[x.q]) : ok;
}
function quizStart() {
  dlgClearInner($("#quiz"));
  if (qzPool("all").length < 4) return toast("المكتبة لم تُحمَّل بعد");
  const st = qzStore(), nMiss = qzPool("miss", st).length;
  if (st.lv === "miss" && !nMiss) st.lv = "all";
  const lvs = [["all", "الكل"], ["1", "مبتدئ"], ["2", "متقدم"], ...(nMiss ? [["miss", `أخطائي (${nMiss})`]] : [])];
  const ns = [10, 20, 30, 0];
  const R = st.rounds, last = R[R.length - 1];
  const best = R.length ? Math.max(...R.map((r) => Math.round((r.s / r.n) * 100))) : 0;
  const avg = R.length ? Math.round(R.reduce((t, r) => t + r.s / r.n, 0) / R.length * 100) : 0;
  // أكثر المواد التي تخطئ فيها
  const byK = {}; for (const x of QUIZ) if (st.miss[x.q]) byK[x.k] = (byK[x.k] || 0) + st.miss[x.q];
  const weak = Object.entries(byK).sort((a, b) => b[1] - a[1]).slice(0, 3).filter(([k]) => qzArt(k));
  $("#qz-prog").textContent = "";
  $("#qz-body").innerHTML = `<div class="qz-setup">
    <p class="qz-lead">وقائع من جولات التفتيش على المنشآت الصحية الخاصة والصيدليات، اختر لكل واقعة المادة المنطبقة.</p>
    <div class="qz-opt"><b>المستوى</b><div class="seg" data-g="lv">${lvs.map(([v, t]) => `<button type="button" data-v="${v}" class="${st.lv === v ? "on" : ""}">${t}</button>`).join("")}</div></div>
    <div class="qz-opt"><b>عدد الأسئلة</b><div class="seg" data-g="n">${ns.map((v) => `<button type="button" data-v="${v}" class="${+st.n === v ? "on" : ""}">${v || "الكل"}</button>`).join("")}</div></div>
    <p class="hint small" id="qz-avail"></p>
    <button type="button" id="qz-go" class="primary qz-go">ابدأ التدريب</button>
    ${R.length ? `<div class="qz-stats"><h4>سجلك</h4><div class="qz-st"><div><b>${R.length}</b><small>جولة</small></div><div><b>${last.s}/${last.n}</b><small>آخر نتيجة</small></div><div><b>${best}%</b><small>أفضل نتيجة</small></div><div><b>${avg}%</b><small>المتوسط</small></div></div>
      ${weak.length ? `<p class="qz-weak-h">أكثر ما تخطئ فيه:</p><ul class="qz-weak">${weak.map(([k, c]) => `<li>${esc(qzShort(qzArt(k)))} <span class="muted small">(${c})</span></li>`).join("")}</ul>` : ""}
      <button type="button" id="qz-reset" class="link-btn">مسح السجل</button></div>` : ""}
  </div>`;
  qzAvail();
  if (!$("#quiz").open) $("#quiz").showModal();
}
function qzAvail() {
  const st = qzStore(), n = qzPool(st.lv, st).length, want = +st.n || n;
  $("#qz-avail").textContent = `المتاح في هذا المستوى: ${nW(n, ["سؤال واحد", "سؤالان", "أسئلة", "سؤالاً", "سؤال"])}` + (want > n ? `، ستكون الجولة ${nW(n, ["سؤالاً واحداً", "سؤالين", "أسئلة", "سؤالاً", "سؤال"])}` : "");
}
function quizBegin() {
  const st = qzStore(), pool = qzPool(st.lv, st);
  if (!pool.length) return toast("لا توجد أسئلة في هذا المستوى");
  if (!dlgSteps($("#quiz")).length) dlgInner($("#quiz"), quizStart, "quiz-setup");
  QZ.list = shuffle(pool).slice(0, +st.n || pool.length); QZ.i = 0; QZ.score = 0; QZ.lv = st.lv; quizDraw();
}
// الفقرة أو البند الأقرب إلى السؤال داخل المادة (مثل 2/12، أو البند 2 من «أ- يحظر على الصيدلي:») بدل أول المادة دائماً.
// سؤال العقوبة: يُعرض نص «يعاقب…» نفسه
function qzPickClause(text, question, penalty = false) {
  // مقارنة بأول أربعة أحرف بعد حذف التشكيل و«ال» وأخواتها، مع صيغة ثانية بلا حرف الجر أو حرف المضارعة (بوصفه/وصفة، يصرف/صرف)
  const nrm = (w) => w.replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
  const STOP = new Set(["دون", "علي", "الي", "غير", "بعد", "قبل", "التي", "الذي", "عند", "حتي", "ذلك", "هذا", "هذه", "لها", "منه", "فيه", "بها", "كان", "سواء"]);
  const keys = (w) => { const b = nrm(w).replace(/^(وال|بال|فال|كال|ولل|لل|ال)/, ""), k = new Set([b.slice(0, 4)]); if (/^[وبفليتن]/.test(b) && b.length > 3) k.add(b.slice(1, 5)); return k; };
  const toks = (t) => t.split(/[\s،؟?.,!()«»":؛\-]+/).filter((w) => nrm(w).length >= 3 && !STOP.has(nrm(w))).map(keys);
  const qws = toks(question);
  // عدد كلمات السؤال الواردة في الفقرة، مع ترجيح يسير لصيغة الحكم (لا يجوز، يجب، يحظر…) عند التقارب
  const score = (p) => { const pk = new Set(); for (const k of toks(p)) for (const x of k) pk.add(x);
    return qws.filter((ks) => [...ks].some((x) => pk.has(x))).length + (/(^|\s)(لا يجوز|يجب|يحظر|يلتزم|تلتزم|لا يحق|يشترط)/.test(p) ? 0.5 : 0); };
  const best = (parts) => { let bi = 0, bs = -1; parts.forEach((p, i) => { const v = score(p); if (v > bs) { bs = v; bi = i; } }); return [bi, bs]; };
  const flat = String(text).replace(/\s+/g, " ").trim();
  const head = (parts) => (penalty ? parts.find((p) => /يعاقب|يُعاقب|العقوبات/.test(p)) : null);
  // مادة مقسّمة إلى فقرات مرقّمة (1/8، 2/8): تُعرض الفقرة الأقرب كاملة
  if (/(^|\s)\d+\/\d+\s/.test(flat)) { const parts = flat.split(/\s(?=\d+\/\d+\s)/); return head(parts) || parts[best(parts)[0]]; }
  // وإلا فالبنود (أ- ب- / 1- 2-): يُعرض البند الأقرب مسبوقاً بآخر جملة من تمهيده («يحظر على الصيدلي:»)
  let parts = flat.split(/\s(?=(?:[أ-ي]|\d{1,2})\s?-\s?\S)/);
  // ترقيم بالنقطة في السياسات (211.1، 1.40) بعد نهاية جملة: كل بند فقرة مستقلة
  let dotted = false;
  if (parts.length === 1) { const dp = flat.split(/(?<=[.:؛])\s(?=\d+\.\d+(?:\.\d+)?\s)/); if (dp.length > 2) { parts = dp; dotted = true; } }
  const h = head(parts); if (h) return h;
  const [bi, bs] = best(parts);
  // حكم تتبعه قائمة استثناءات («إلا في الأحوال الآتية») وصلة السؤال بالبنود ضعيفة: يُعرض الحكم وحده لا الاستثناء
  if (bs < 2 && /(إلا|الا) في (الأحوال|الاحوال|الحالات)/.test(parts[0])) return parts[0].replace(/\s*(إلا|الا) في (الأحوال|الاحوال|الحالات) (الآتية|الاتية|التالية)\s*:?$/, ".");
  let lead = "";
  // عنوان الإجراء في السياسات ليس تمهيداً للبند فلا يُسبق به
  if (bi > 0 && !dotted) for (let j = bi - 1; j >= 0; j--) if (/:$/.test(parts[j])) { lead = parts[j].split(/(?<=[.،])\s/).pop(); break; }
  return (lead ? lead + " " : "") + parts[bi];
}
// فقرة أطول من مساحة العرض: تُعرض الجملة الأقرب للسؤال (مقطع بين فواصل) مع ما حولها، لا مطلع الفقرة
function qzFit(cl, question, max) {
  const t = String(cl).replace(/\s+/g, " ").trim(); if (t.length <= max) return t;
  const fr = t.split(/(?<=[،؛.])\s/); if (fr.length < 2) return t;
  const nrm = (w) => w.replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/^(وال|بال|فال|كال|ولل|لل|ال)/, "").slice(0, 4);
  const ws = (x) => x.split(/[\s،؟?.,!()«»":؛\-]+/).filter((w) => w.length >= 3).map(nrm);
  const q = new Set(ws(question)), sc = fr.map((f) => ws(f).filter((w) => q.has(w)).length);
  let bi = sc.indexOf(Math.max(...sc)); if (sc[bi] === 0) return t;
  let a = bi, b = bi, len = fr[bi].length;
  while (b + 1 < fr.length && len + fr[b + 1].length + 1 <= max) len += fr[++b].length + 1;
  while (a > 0 && len + fr[a - 1].length + 1 <= max) len += fr[--a].length + 1;
  return (a > 0 ? "… " : "") + fr.slice(a, b + 1).join(" ") + (b < fr.length - 1 ? " …" : "");
}
// موضوعات المادة في الاختبار (قد تكون أكثر من موضوع)، ومادتان تشتركان في موضوع لا تكون إحداهما بديلاً خاطئاً للأخرى
const qzGroups = (k) => [].concat(QZ_GROUP[k] || []);
const qzSameTopic = (a, b) => qzGroups(a).some((g) => qzGroups(b).includes(g));
function quizDraw() {
  const it = QZ.list[QZ.i]; if (!it) return quizEnd();
  const isPen = qzGroups(it.k).includes("penalty");
  // البدائل من موضوعات أخرى فقط، حتى لا يكون بين الخيارات مادة صحيحة أيضاً.
  // سؤال العقوبة: بدائله مواد عقوبة أخرى. وسؤال المخالفة: لا تُعرض فيه مادة عقوبة، لأنها تنطبق على المخالفة أيضاً
  const all = [...new Set(QUIZ.map((x) => x.k))].filter((k) => k !== it.k && qzArt(k) && (isPen || (!qzSameTopic(k, it.k) && !qzGroups(k).includes("penalty"))));
  let picks;
  if (isPen) {
    picks = shuffle(all.filter((k) => qzGroups(k).includes("penalty"))).slice(0, 3);
    for (const k of shuffle(all)) { if (picks.length >= 3) break; if (!picks.includes(k)) picks.push(k); }
  } else {
    // البدائل المقنعة: مواد من النظام نفسه وأرقامها قريبة من المادة الصحيحة، فتحتاج تمييزاً حقيقياً
    const [docId, num] = [it.k.split("|")[0], +it.k.split("|")[1]];
    const near = all.filter((k) => k.split("|")[0] === docId).sort((a, b) => Math.abs(+a.split("|")[1] - num) - Math.abs(+b.split("|")[1] - num)).slice(0, 6);
    const far = shuffle(all.filter((k) => !near.includes(k)));
    picks = [...shuffle(near).slice(0, 3)];
    for (const k of far) { if (picks.length >= 3) break; picks.push(k); }
  }
  const opts = shuffle([it.k, ...picks]);
  $("#qz-prog").textContent = `سؤال ${QZ.i + 1} من ${QZ.list.length}`;
  $("#qz-body").innerHTML = `<div class="qz-case"><small>الواقعة</small><p>${esc(it.q)}</p></div>
    <p class="qz-ask">${isPen ? "اختر مادة العقوبة:" : "ما المادة المنطبقة؟"}</p>
    <div class="qz-opts">${opts.map((k) => `<button type="button" data-k="${esc(k)}">${esc(qzShort(qzArt(k)))}</button>`).join("")}</div>
    <div id="qz-fb"></div>`;
}
function quizEnd() {
  const n = QZ.list.length, s = QZ.score;
  const st = qzStore(); st.rounds = [...st.rounds, { d: Date.now(), s, n, lv: QZ.lv }].slice(-50); qzSave(st);
  const msg = s === n ? "ممتاز! إجابات كاملة 🎉" : s >= n * 0.75 ? "أحسنت! مستوى ممتاز" : s >= n / 2 ? "جيد، راجع المواد التي أخطأت فيها" : "يحتاج مراجعة، جرّب مرة أخرى";
  $("#qz-prog").textContent = "النتيجة";
  $("#qz-body").innerHTML = `<div class="qz-end"><div class="qz-score">${s}<small>/${n}</small></div><p>${msg}</p>
    <div class="bk-btns"><button type="button" class="bk-p" id="qz-again">جولة جديدة</button><button type="button" class="bk-s" id="qz-redo">نفس الإعدادات</button><button type="button" class="bk-t" id="qz-done">إغلاق</button></div></div>`;
}
$("#quiz-open").addEventListener("click", quizStart);
$("#qz-close").addEventListener("click", () => $("#quiz").close());
$("#qz-body").addEventListener("click", (e) => {
  if (e.target.id === "qz-again") return quizStart();
  if (e.target.id === "qz-redo" || e.target.id === "qz-go") return quizBegin();
  if (e.target.id === "qz-reset") { askConfirm("مسح سجل التدريب ونتائجك؟").then((y) => { if (y) { qzSave({ ...qzStore(), rounds: [], miss: {} }); quizStart(); } }); return; }
  const sg = e.target.closest(".seg button");
  if (sg) { const g = sg.parentElement.dataset.g, st = qzStore(); st[g] = g === "n" ? +sg.dataset.v : sg.dataset.v; qzSave(st);
    sg.parentElement.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === sg)); qzAvail(); return; }
  if (e.target.id === "qz-done") return $("#quiz").close();
  if (e.target.id === "qz-next") { QZ.i++; return quizDraw(); }
  const b = e.target.closest(".qz-opts button"); if (!b || b.closest(".qz-opts").classList.contains("done")) return;
  const it = QZ.list[QZ.i], right = b.dataset.k === it.k, a = qzArt(it.k);
  if (right) QZ.score++;
  { const st = qzStore(); if (right) { if (st.miss[it.q] > 1) st.miss[it.q]--; else delete st.miss[it.q]; } else st.miss[it.q] = (st.miss[it.q] || 0) + 1; qzSave(st); }
  b.closest(".qz-opts").classList.add("done");
  b.closest(".qz-opts").querySelectorAll("button").forEach((x) => { if (x.dataset.k === it.k) x.classList.add("ok"); else if (x === b) x.classList.add("bad"); });
  $("#qz-fb").innerHTML = `<div class="qz-fb ${right ? "ok" : "bad"}"><b>${right ? "✓ إجابة صحيحة" : "✗ الإجابة الصحيحة: " + esc(qzShort(a))}</b>
    <p>«${esc(qsTidy(qzFit(qzPickClause(a.text, it.q, qzGroups(it.k).includes("penalty")), it.q, 260), 280))}»</p></div>
    <button type="button" id="qz-next" class="primary qz-next">${QZ.i + 1 < QZ.list.length ? "السؤال التالي" : "عرض النتيجة"}</button>`;
  $("#qz-next").scrollIntoView({ block: "nearest", behavior: "smooth" });
});

/* ---------------- قائمة الزيارة: بنود الفحص حسب أقسام المنشأة، وأمام كل بند مادته ---------------- */
// البيانات في chkdata.js: [نص البند، "المرجع|الرقم"، عبارة حرفية من نص المادة]
const CK = { sec: null, q: "" };
try { const o = JSON.parse(sessionStorage.getItem("sanad-chk") || "null"); if (o) { CK.sec = CHK_SEC.some((s) => s.id === o.sec) ? o.sec : null; CK.q = o.q || ""; } } catch {}
const ckSave = () => { try { sessionStorage.setItem("sanad-chk", JSON.stringify({ sec: CK.sec, q: CK.q })); } catch {} };
const ckWs = (s) => String(s).replace(/[​-‏ـ]/g, "").replace(/\s+/g, " ");
// المادة المقصودة: الرقم وحده قد يتكرر في المرفقات (الصفحة)، فالعبارة الحرفية تحدد الموضع
function chkArt(k, f) {
  if (!f) return qzArt(k);
  const [d, n] = String(k).split("|"), w = ckWs(f);
  return state.articles.find((a) => a.docId === d && String(a.num) === n && ckWs(a.text).includes(w)) || qzArt(k);
}
const ckNorm = (s) => String(s).replace(/[ًٌٍَُِّْـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").toLowerCase();
// اسم مختصر للمرجع يتسع في زر المادة أمام البند
const artNo = (a) => a.page ? `ص ${a.num}` : a.unit ? `${a.unit} ${a.num}` : `م ${a.num}`;
const CK_DOC = { "reg-bms": "لائحة بدائل الحليب", "guide-mpox": "دليل جدري القردة", "guide-deaths": "دليل الوفيات 2017",  "law-hiv": "نظام الإيدز", "law-phi": "نظام المؤسسات", "reg-phi": "لائحة المؤسسات", "law-hp": "نظام المهن الصحية", "reg-hp": "لائحة المهن الصحية", "law-pharm": "نظام الصيدلة", "reg-pharm": "لائحة الصيدلة", "pharm-a6": "مرفق 6 للائحة الصيدلة", "pharm-a10": "مدونة التوزيع والتخزين", "law-bms": "نظام بدائل حليب الأم", "guide-sec": "دليل الأمن والسلامة", "sfda-mds12": "اشتراطات الغذاء والدواء", "moh-cssd": "معايير التعقيم المركزي" };
const ckDoc = (a) => CK_DOC[a.docId] || (/^annex-(\d+)$/.test(a.docId) ? `المرفق ${a.docId.slice(6)}` : shortTitle(state.docs.get(a.docId)?.title || "", 20));
// البنود التي فُتحت مادتها في هذه الجلسة تبقى مميزة عند الرجوع، وتُنسى عند تحديث الصفحة
const CK_SEEN = new Set();
function chkItem(it, si, i, tag) {
  const [r, k, f] = it, cb = String(k).startsWith("cbahi|"), a = cb ? null : chkArt(k, f);
  const lbl = a ? (/^\d+$/.test(String(a.num)) ? artNo(a) : articleLabel(a)) : "";
  const full = a ? `${articleLabel(a)}، ${state.docs.get(a.docId)?.title || ""}` : "";
  return `<div class="chk-it${CK_SEEN.has(si + "|" + i) ? " seen" : ""}">${tag ? `<span class="chk-sec">${tag}</span>` : ""}<span class="chk-t">${esc(r)}</span>${cb ? `<span class="chk-ref">${esc(k.slice(6))}</span>` : ""}${a ? `<button type="button" class="chk-art" data-s="${si}" data-i="${i}" title="${esc(full)}" aria-label="نص ${esc(full)}"><b>${esc(lbl)}</b><small>${esc(ckDoc(a))}</small></button>` : ""}</div>`;
}
const ROUND = { tab: null, drawn: { requirements: false, questions: false }, scroll: { requirements: 0, questions: 0 } };
function roundMeasure() {
  const dlg = $("#chk"), top = $("#chk .qz-top");
  if (!dlg.open || !top.offsetHeight) return;
  dlg.style.setProperty("--chk-top", top.offsetHeight + "px");
  dlg.style.setProperty("--qzh", top.offsetHeight + "px");
}
function chkHeader() {
  const S = CHK_SEC.find((x) => x.id === CK.sec);
  const total = CHK_SEC.reduce((n, s) => n + s.items.length, 0);
  $("#chk-prog").hidden = false;
  $("#chk-up").hidden = !S; $("#chk-ttl").hidden = !!S; $("#chk .qz-top").classList.toggle("in-sec", !!S);
  if (S) $("#chk-prog").innerHTML = `<span class="chk-sec-ic">${ico(S.ic, "chk-sv")}</span><span class="chk-sec-t">${esc(S.t)}</span>`;
  else $("#chk-prog").textContent = nW(total, ["بند واحد", "بندان", "بنود", "بنداً", "بند"]);
  requestAnimationFrame(roundMeasure);
}
function roundSelect(tab, record = true) {
  if (!["requirements", "questions"].includes(tab)) return;
  const dlg = $("#chk");
  if (ROUND.tab === tab && ROUND.drawn[tab]) return;
  if (record && dlg.open && ROUND.tab) { const previous=ROUND.tab; dlgInner(dlg,()=>roundSelect(previous,false),"round-tab"); }
  if (ROUND.tab) ROUND.scroll[ROUND.tab] = dlg.scrollTop;
  ROUND.tab = tab;
  const req = tab === "requirements";
  $("#chk-body").hidden = !req; $("#ask-body").hidden = req;
  $("#round-requirements").setAttribute("aria-pressed", String(req));
  $("#round-questions").setAttribute("aria-pressed", String(!req));
  const first = !ROUND.drawn[tab];
  if (req) {
    if (first) {
      if (!CK.sec && !CK.q && FAC_CHK[$("#fac-type").value]) { CK.sec = FAC_CHK[$("#fac-type").value]; ckSave(); }
      chkDraw();
    } else chkHeader();
  } else {
    $("#chk-up").hidden = true; $("#chk-prog").hidden = true; $("#chk-ttl").hidden = false;
    $("#chk .qz-top").classList.remove("in-sec");
    if (first) { AK.cur = 0; askDraw(); }
  }
  ROUND.drawn[tab] = true;
  dlg.classList.remove("hdr-hide");
  roundMeasure();
  if (!req && first && dlg.open) askTop();
  dlg.scrollTop = ROUND.scroll[tab];
  requestAnimationFrame(roundMeasure);
}
function roundOpen(tab) {
  const dlg = $("#chk");
  if (!dlg.open) {
    ROUND.tab = null; ROUND.drawn = { requirements: false, questions: false };
    ROUND.scroll = { requirements: 0, questions: 0 };
    // جهّز التبويب قبل الفتح حتى يتوجه التركيز إلى العناصر الظاهرة فقط.
    roundSelect(tab); dlg.showModal(); if(tab==="requirements"&&CK.sec)dlgInner(dlg,chkUp,"round-sec"); if (tab === "questions") askTop(); dlg.scrollTop = 0;
  } else roundSelect(tab);
  requestAnimationFrame(roundMeasure);
}
function chkOpen() { roundOpen("requirements"); }
$("#round-requirements").addEventListener("click", chkOpen);
$("#round-questions").addEventListener("click", () => roundOpen("questions"));
if (typeof ResizeObserver !== "undefined") new ResizeObserver(roundMeasure).observe($("#chk .qz-top"));
function chkDraw() {
  const S = CHK_SEC.find((x) => x.id === CK.sec);
  chkHeader();
  if (!S) {
    $("#chk-body").innerHTML = `<input type="search" id="chk-q" class="chk-q" placeholder="ابحث في كل الأقسام… (مثلاً: عزل، ثلاجة، طفاية)" value="${esc(CK.q)}" autocomplete="off">
      <div id="chk-res"></div>`;
    chkRes();
    return;
  }
  const si = CHK_SEC.indexOf(S);
  $("#chk-body").innerHTML = `<div class="chk-sqw"><input type="search" id="chk-sq" class="chk-q" placeholder="ابحث في ${esc(S.t)}…" autocomplete="off"></div>
    <p class="hint small chk-hint" id="chk-sn">${nW(S.items.length, ["بند واحد", "بندان", "بنود", "بنداً", "بند"])}، اضغط على المادة أمام البند لعرض نصها.</p>
    ${S.note ? `<p class="hint small chk-hint">${esc(S.note)}</p>` : ""}
    <div class="chk-list">${S.items.map((it, i) => chkItem(it, si, i)).join("")}</div>`;
  $("#chk-body").scrollTop = 0;
  // البحث يثبت تحت الشريط العلوي أثناء التمرير
  const top = $("#chk .qz-top"); if (top && getComputedStyle(top).position === "sticky") $("#chk").style.setProperty("--chk-top", top.offsetHeight + "px");
}
// بحث سريع داخل القسم المفتوح: يخفي البنود التي لا تحتوي الكلمات (نص البند أو مادته)
function chkSecFilter(q) {
  const S = CHK_SEC.find((x) => x.id === CK.sec); if (!S) return;
  const ws = ckNorm(q).split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/^(و?ال)(?=.{3})/, "").replace(/(?<=.{3})ه$/, ""));
  let n = 0;
  $("#chk-body").querySelectorAll(".chk-list .chk-it").forEach((el) => { const ok = !ws.length || ws.every((w) => ckNorm(el.textContent).includes(w)); el.hidden = !ok; if (ok) n++; });
  $("#chk-sn").textContent = ws.length ? (n ? nW(n, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"]) : "لم أجد بنداً بهذه الكلمات في هذا القسم.")
    : `${nW(S.items.length, ["بند واحد", "بندان", "بنود", "بنداً", "بند"])}، اضغط على المادة أمام البند لعرض نصها.`;
}
// شبكة الأقسام، أو نتائج البحث في كل البنود إذا كُتب شيء
function chkRes() {
  const box = $("#chk-res"); if (!box) return;
  // «الثلاجه» تطابق «ثلاجة»، و«طفايه» تطابق «طفايات»
  const ws = ckNorm(CK.q).split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/^(و?ال)(?=.{3})/, "").replace(/(?<=.{3})ه$/, ""));
  if (!ws.length) {
    box.innerHTML = `<p class="qz-lead">اختر القسم وتجيك بنود الفحص جاهزة، وأمام كل بند مادته.</p>
      <div class="chk-types">${CHK_SEC.map((x) => `<button type="button" data-sec="${x.id}"><span class="chk-ic">${ico(x.ic)}</span><b>${esc(x.t)}</b><small>${nW(x.items.length, ["بند واحد", "بندان", "بنود", "بنداً", "بند"])}</small></button>`).join("")}</div>`;
    return;
  }
  const hits = [];
  CHK_SEC.forEach((s, si) => { const st = ckNorm(s.t); s.items.forEach((it, i) => { const t = ckNorm(it[0]) + " " + st; if (ws.every((w) => t.includes(w))) hits.push(chkItem(it, si, i, `${ico(s.ic, "chk-sv")} ${esc(s.t)}`)); }); });
  box.innerHTML = hits.length ? `<p class="hint small chk-hint">${nW(hits.length, ["نتيجة واحدة", "نتيجتان", "نتائج", "نتيجة", "نتيجة"])}</p><div class="chk-list">${hits.join("")}</div>`
    : `<p class="hint">لم أجد بنداً بهذه الكلمات. جرّب كلمة أخرى أو اسم القسم.</p>`;
}
$("#chk-open").addEventListener("click", chkOpen);
let DEVICES;
$("#devices-close").addEventListener("click",()=>$("#devices").close());
$("#devices-open").addEventListener("click",async()=>{
  const dlg=$("#devices"),root=$("#devices-root");
  if(!dlg.open)dlg.showModal();
  const h=dlg.querySelector(".qz-top"),measure=()=>dlg.style.setProperty("--qzh",h.offsetHeight+"px");
  measure();
  if(!dlg.__devicesResize&&typeof ResizeObserver!=="undefined"){dlg.__devicesResize=new ResizeObserver(measure);dlg.__devicesResize.observe(h);}
  if(!DEVICES){
    root.textContent="جارٍ تحميل الموسوعة…";
    try{
      const {mountDevices}=await import("./devices.js");
      DEVICES=mountDevices({root,dialog:dlg,openReference:(local,url,page,title)=>pvOpen(local,url,page,title),
        addStep:fn=>dlgInner(dlg,fn,"devices-page"),back:()=>dlgInnerBack(dlg)});
    }catch(e){root.textContent="تعذّر فتح الموسوعة، أعد المحاولة.";console.error(e);}
  }else DEVICES.reset();
});

// خطاباتي: الوحدة تُحمّل عند أول فتح. «إدراج مادة نظامية» يبحث في المكتبة (برقم المادة أو بموضوعها)
// تدقيق الخطابات: قاموسه كلمات المكتبة بصيغها المكتوبة (الهمزات والتاء المربوطة)، ومعه المصحح الإملائي للبحث
let SPELL = null;
const AR_W = /[\u0621-\u064A\u064B-\u0652\u0640]+/g, AR_MARKS = /[\u064B-\u0652\u0640]/g;
const SPELL_FIX = { "الى": "إلى", "هاذا": "هذا", "هاذه": "هذه", "ذالك": "ذلك", "لاكن": "لكن", "هاكذا": "هكذا", "اللذي": "الذي", "اللتي": "التي", "انشاالله": "إن شاء الله", "انشاءالله": "إن شاء الله" };
function spellForms() {
  if (SPELL) return SPELL;
  const m = new Map();
  for (const a of state.articles) for (const w of (a.text || "").replace(AR_MARKS, "").match(AR_W) || []) {
    if (w.length < 3) continue; const k = tnorm(w); let f = m.get(k); if (!f) m.set(k, (f = new Map())); f.set(w, (f.get(w) || 0) + 1);
  }
  SPELL = new Map();
  for (const [k, f] of m) { let best = null, tot = 0; for (const [w, c] of f) { tot += c; if (!best || c > best[1]) best = [w, c]; } SPELL.set(k, { w: best[0], c: best[1], t: tot, f }); }
  return SPELL;
}
function letterSpell(words) {
  const F = spellForms(), out = new Map();
  for (const w of new Set(words)) {
    const bare = w.replace(AR_MARKS, ""); if (bare.length < 3) continue;
    if (SPELL_FIX[bare]) { out.set(w, SPELL_FIX[bare]); continue; }
    const k = tnorm(bare), f = F.get(k);
    if (f) { if (!f.f.get(bare) && f.c >= 5 && f.c / f.t >= 0.9) out.set(w, f.w); continue; } // همزة أو تاء مربوطة على غير ما في المكتبة
    if (bare.length < 4) continue;
    const fix = state.index.correct(bare); if (!fix || tnorm(fix) === k) continue;
    const g = F.get(tnorm(fix)); if (g && g.t >= 3) out.set(w, g.w);
  }
  return out;
}
function letterArts(q) {
  const ref = (a) => a.page ? `الصفحة (${a.num})` : a.unit ? `${a.unit} (${a.num})` : `المادة (${a.num})`;
  const out = (arr) => arr.filter((a) => a && !state.docs.get(a.docId)?.locked).slice(0, 12).map((a) => ({ id: a.id, ref: ref(a), doc: state.docs.get(a.docId)?.title || "", text: String(a.text || ""), page: !!a.page }));
  const n = toWesternDigits(q).match(/^(?:م|ماده|مادة|المادة|المادّة)?\s*\(?(\d{1,3})\)?\s*(.*)$/);
  if (n && n[2].trim().length > 1) {
    const ds = new Set(state.index.search(n[2], { limit: 30 }).map((r) => r.article.docId));
    const hit = state.articles.filter((a) => !a.page && String(a.num) === n[1] && (ds.has(a.docId) || tnorm(state.docs.get(a.docId)?.title || "").includes(tnorm(n[2]))));
    if (hit.length) return out(hit);
  }
  return out(state.index.search(state.index.correct(q), { limit: 14 }).map((r) => r.article));
}
$("#ml-open").addEventListener("click", async () => {
  try { const m = await import("./letters.js"); await m.openLetters({ toast, ico, download, askConfirm, IN_CLAUDE, onBackup: () => $("#bk-export").click(), findArts: letterArts, spell: letterSpell }); }
  catch (e) { toast("تعذّر فتح خطاباتي: " + e.message, 4000); }
});
$("#chk-close").addEventListener("click", () => $("#chk").close());
// الرجوع لكل الأقسام: زر ثابت في الشريط العلوي، وزر الرجوع في الجوال (أو Esc) داخل القسم يعود للأقسام بدل إغلاق الدليل
function chkUp() { const sec = CK.sec; CK.sec = null; ckSave(); chkDraw();
  const b = sec && $(`#chk-body [data-sec="${sec}"]`); if (b) b.scrollIntoView({ block: "center" }); }
$("#chk-up").addEventListener("click", () => { const dlg=$("#chk"); if(dlgSteps(dlg).at(-1)?.tag==="round-sec") dlgInnerBack(dlg); else chkUp(); });
$("#chk").addEventListener("cancel", (e) => { if (ROUND.tab === "requirements" && CK.sec) { e.preventDefault(); chkUp(); } });
$("#chk-body").addEventListener("input", (e) => { if (e.target.id === "chk-q") { CK.q = e.target.value; ckSave(); chkRes(); } else if (e.target.id === "chk-sq") chkSecFilter(e.target.value); });
$("#chk-body").addEventListener("click", (e) => {
  const sc = e.target.closest("[data-sec]"); if (sc) { dlgInner($("#chk"), chkUp, "round-sec"); CK.sec = sc.dataset.sec; ckSave(); return chkDraw(); }
  if (e.target.closest("#chk-back")) { $("#chk-up").click(); return; }
  const ar = e.target.closest(".chk-art"); if (ar) { CK_SEEN.add(ar.dataset.s + "|" + ar.dataset.i); ar.closest(".chk-it").classList.add("seen"); const [, k, f] = CHK_SEC[+ar.dataset.s].items[+ar.dataset.i]; openArticle(chkArt(k, f), null, [], f || "", f || "", !!f); return chkMark(f); }
});
// إن لم يُظلَّل شاهد (المرفقات تُعرض صفحتها كاملة) تُظلَّل عبارة البند الحرفية ويُمرَّر إليها
function chkMark(f) {
  const box = $("#art-text"); if (!f || !box) return;
  const w = ckWs(f).trim(), head = w.slice(0, 30);
  if ([...box.querySelectorAll("mark")].some((m) => ckWs(m.textContent).includes(head))) return;
  // الشاهد المختار تلقائياً ليس عبارة البند: يُستبدل بها
  box.querySelectorAll("mark").forEach((m) => m.replaceWith(...m.childNodes));
  $("#art-key").hidden = true;
  const enc = (x) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const re = new RegExp(w.split(" ").map((x) => [...x].map((c) => enc(c).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\u0640*")).join("[\\s\\u200b-\\u200f\\u0640]+"));
  const h = box.innerHTML, m = h.match(re); if (!m) return;
  box.innerHTML = h.slice(0, m.index) + "<mark>" + m[0] + "</mark>" + h.slice(m.index + m[0].length);
  const mk = box.querySelector("mark"); requestAnimationFrame(() => { box.scrollTop = Math.max(0, mk.offsetTop - box.offsetTop - 40); });
}
// يحدّد في نتائج التكييف هذه المواد وحدها ويقدّمها أول القائمة (من الحقيبة)
// hints: عبارة ربط كل مادة بالحالة (من نصها حرفياً) ليُقتبس بندها بعينه في المذكرة
function selectOnly(keys, hints) {
  const arts = keys.map((k) => [k, qzArt(k)]).filter(([, a]) => a);
  for (const r of state.results) r.on = false;
  for (const [k, a] of arts.reverse()) {
    const j = state.results.findIndex((r) => r.article.id === a.id);
    const r = j >= 0 ? state.results.splice(j, 1)[0] : { article: a, terms: [], score: 0 };
    r.on = true; r.pinned = true; r.hint = hints?.[k] || ""; state.results.unshift(r);
  }
  renderResults();
}

/* ---------------- صور المخالفة (الأدلة) ---------------- */
function renderEvidence() {
  if (!$("#ev-thumbs")) return;
  const ev = state.memo?.evidence || [];
  $("#ev-thumbs").innerHTML = ev.map((a, i) => `<div class="ev-th"><img src="${esc(safeImg(a.dataUrl))}" alt="${esc(a.name)}"><button type="button" data-ev="${i}" aria-label="إزالة الصورة">×</button></div>`).join("");
}
async function imgToJpeg(file, maxW = 1280, q = 0.78) {
  const bmp = await createImageBitmap(file).catch(() => null);
  let src = bmp;
  if (!src) { src = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = URL.createObjectURL(file); }); }
  const w = src.width, h = src.height, sc = Math.min(1, maxW / Math.max(w, h));
  const c = document.createElement("canvas"); c.width = Math.round(w * sc); c.height = Math.round(h * sc);
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(src, 0, 0, c.width, c.height);
  return { name: file.name, dataUrl: c.toDataURL("image/jpeg", q), width: c.width, height: c.height };
}
$("#ev-input")?.addEventListener("change", async (e) => {
  const files = [...e.target.files]; e.target.value = "";
  if (!state.memo || !files.length) return;
  state.memo.evidence = state.memo.evidence || [];
  for (const f of files.slice(0, 8)) { try { state.memo.evidence.push(await imgToJpeg(f)); } catch { toast("تعذّرت قراءة صورة"); } }
  renderEvidence();
  if (state.memo.saved) await db.put("history", { ...state.memo });
  toast(state.memo.saved ? "أُضيفت الصورة وحُفظت" : "أُضيفت الصورة، اضغط «حفظ» لحفظها مع المذكرة", 3500);
});
$("#ev-thumbs")?.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-ev]"); if (!b || !state.memo) return;
  state.memo.evidence.splice(+b.dataset.ev, 1); renderEvidence();
  if (state.memo.saved) await db.put("history", { ...state.memo });
});

/* ---------------- سجل تكرار المنشأة ---------------- */
const facNorm = (x) => qsNorm(String(x || "")).replace(/[«»"'()\-_.،,]/g, " ").replace(/\s+/g, " ").trim();
let facT = 0;
async function facNote() {
  const box = $("#ty-fac-note"), f = facGet(), q = facNorm(f.name);
  if (q.length < 3 && !f.lic) { box.innerHTML = ""; return; }
  const cur = state.memo?.id;
  const all = (await db.getAll("history")).filter((h) => !h.deletedAt && (h.fac || h.facInfo) && h.id !== cur && h.saved !== false);
  const hits = all.filter((h) => {
    const hi = h.facInfo || {};
    if (f.lic && hi.lic) return hi.lic === f.lic;
    const n = facNorm(hi.name || h.fac);
    return q.length >= 3 && !!n && (n === q || (q.length >= 4 && (n.includes(q) || q.includes(n))));
  }).sort((a, b) => b.createdAt - a.createdAt);
  if (!hits.length) { box.innerHTML = ""; return; }
  box.innerHTML = `<div class="fac-hit"><b>⚠ لهذه المنشأة ${hits.length === 1 ? "مذكرة سابقة" : hits.length + " مذكرات سابقة"} في سجلك</b>
    <span>راعِ أحكام تكرار المخالفة عند تقدير العقوبة.</span>
    <ul>${hits.slice(0, 3).map((h) => `<li><button type="button" class="link-btn" data-hist="${esc(h.id)}">${new Date(h.createdAt).toLocaleDateString("ar-SA")}، ${esc(shortTitle(h.category || h.facts.replace(/\s+/g, " "), 60))}</button></li>`).join("")}</ul></div>`;
}
$("#ty-fac-note").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-hist]"); if (!b) return;
  const h = await db.get("history", b.dataset.hist); if (!h) return;
  state.memo = h; $("#facts").value = h.facts; facSet(h.facInfo || { name: h.fac });
  $("#results-wrap").hidden = true; $("#output-wrap").hidden = false;
  setEditing(false); renderMemo(); showVerify(); facNote();
  $("#output-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
});

/* ---------------- بيانات المنشأة والمنشآت المحفوظة ---------------- */
const FAC_F = { name: "#ty-fac", type: "#fac-type", lic: "#fac-lic", exp: "#fac-exp", city: "#fac-city", sup: "#fac-sup", visit: "#fac-visit" };
const FAC_IC = { "مستشفى": "🏨", "مختبر": "🔬", "مركز أشعة": "🩻", "صيدلية": "💊", "مركز مساند": "🩺" };
const FAC_CHK = { "مختبر": "lab", "مركز أشعة": "xray", "صيدلية": "pharm" };
let FACS = [];
const nowLocal = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
const facLabel = (f) => f.name || (f.lic ? "ترخيص " + f.lic : "");
const facLine = (f) => [f.type, f.lic && "ترخيص " + f.lic, f.city].filter(Boolean).join(" · ");
const facSame = (a, b) => (a.lic && b.lic) ? a.lic === b.lic : !!a.name && facNorm(a.name) === facNorm(b.name);
const fmtGreg = (d) => new Date(d).toLocaleDateString("ar-SA-u-ca-gregory-nu-latn", { year: "numeric", month: "long", day: "numeric" });
function facGet() { const o = {}; for (const [k, sel] of Object.entries(FAC_F)) o[k] = $(sel).value.trim(); return o; }
function facSet(info) { info = info || {}; for (const [k, sel] of Object.entries(FAC_F)) $(sel).value = info[k] || ""; $("#fac-sugg").hidden = true; facUi(); }
function facMemo() {
  const f = facGet();
  if ((f.name || f.lic) && !f.visit) { f.visit = nowLocal(); $("#fac-visit").value = f.visit; }
  return { fac: facLabel(f), facInfo: f.name || f.lic ? f : null };
}
function facMeta(m) {
  const f = m.facInfo;
  if (!f) return [["المنشأة", m.fac || ""]];
  const v = f.visit ? new Date(f.visit) : null;
  return [["المنشأة", [f.name, f.type && `(${f.type})`].filter(Boolean).join(" ")],
    ["رقم الترخيص", f.lic ? f.lic + (f.exp ? `، ينتهي في ${fmtGreg(f.exp)}` : "") : ""],
    ["الموقع", f.city], ["المشرف الفني / المدير المسؤول", f.sup],
    ["تاريخ الزيارة", v && !isNaN(v) ? `${dateLine(v.getTime())}، الساعة ${v.toLocaleTimeString("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit" })}` : ""]
  ].filter(([k, x]) => x || k === "المنشأة");
}
function facUi() {
  const f = facGet(), card = $("#fac-card");
  $("#fac-ic").textContent = FAC_IC[f.type] || "🏥";
  const ref = (f.visit || nowLocal()).slice(0, 10), expired = !!f.exp && f.exp < ref;
  const soon = !expired && f.exp && (new Date(f.exp) - new Date(ref)) / 864e5 <= 30;
  if (f.name || f.lic) {
    $("#fac-sum").textContent = f.name || "منشأة بدون اسم";
    $("#fac-sub").textContent = expired ? "⚠ الترخيص منتهٍ وقت الزيارة" : (facLine(f) || "اضغط لإكمال البيانات");
  } else { $("#fac-sum").textContent = "بيانات المنشأة"; $("#fac-sub").textContent = "اختياري، تظهر في المذكرة وتُحفظ لزياراتك القادمة"; }
  card.classList.toggle("filled", !!(f.name || f.lic)); card.classList.toggle("warn", expired);
  const w = $("#fac-warn");
  if (expired) {
    const k = f.type === "صيدلية" ? "law-pharm|2" : "law-phi|4", a = qzArt(k);
    w.innerHTML = `<div class="fac-exp"><b>⚠ الترخيص منتهٍ منذ ${fmtGreg(f.exp)}</b><span>انتهى قبل تاريخ الزيارة، وتشغيل المنشأة دون ترخيص سارٍ مخالفة مستقلة.</span>${a ? `<button type="button" class="link-btn" data-fart="${k}">افتح المادة: ${artNo(a)} · ${esc(kitDocName(a.docId))}</button>` : ""}</div>`;
  } else w.innerHTML = soon ? `<div class="fac-soon">⏳ الترخيص ينتهي خلال ${Math.max(0, Math.ceil((new Date(f.exp) - new Date(ref)) / 864e5))} يوماً</div>` : "";
}
async function facLoad() { FACS = (await db.getMeta("facilities").catch(() => null)) || []; $("#fac-n").textContent = FACS.length ? `(${FACS.length})` : ""; if (!$("#fac-list").hidden) facListDraw(); }
async function facStore(f, quiet) {
  if (!f.name && !f.lic) { if (!quiet) toast("اكتب اسم المنشأة أو رقم ترخيصها أولاً"); return; }
  const { visit, ...rest } = f;
  const i = FACS.findIndex((x) => facSame(x, f));
  const rec = { ...(i >= 0 ? FACS[i] : { id: uid() }), ...rest, lastVisit: visit || (i >= 0 ? FACS[i].lastVisit : ""), updatedAt: Date.now() };
  if (i >= 0) FACS.splice(i, 1);
  FACS.unshift(rec);
  await db.setMeta("facilities", FACS); await facLoad();
  if (!quiet) toast(i >= 0 ? "حُدّثت بيانات المنشأة المحفوظة" : "حُفظت المنشأة، ستظهر لك بمجرد كتابة اسمها مرة أخرى", 4000);
}
function facPick(id) {
  const r = FACS.find((x) => x.id === id); if (!r) return;
  facSet({ ...r, visit: $("#fac-visit").value || nowLocal() });
  $("#fac-list").hidden = true; facNote(); toast("عُبّئت بيانات المنشأة");
}
function facSugg(val) {
  const box = $("#fac-sugg"), q = facNorm(val), raw = String(val || "").trim();
  if ((q.length < 2 && raw.length < 3) || !FACS.length) { box.hidden = true; return; }
  const cur = facGet();
  const hits = FACS.filter((f) => (q.length >= 2 && facNorm(f.name).includes(q)) || (raw.length >= 3 && f.lic && f.lic.includes(raw))).filter((f) => !(facSame(f, cur) && f.type === cur.type && f.city === cur.city)).slice(0, 4);
  box.hidden = !hits.length;
  box.innerHTML = `<small>من منشآتك المحفوظة:</small>` + hits.map((f) => `<button type="button" data-fid="${esc(f.id)}"><span class="fs-ic">${FAC_IC[f.type] || "🏥"}</span><span><b>${esc(f.name || "—")}</b><small>${esc(facLine(f))}</small></span></button>`).join("");
}
function facListDraw() {
  const box = $("#fac-list");
  if (!FACS.length) { box.innerHTML = `<p class="hint">لا توجد منشآت محفوظة بعد. تُحفظ تلقائياً عند حفظ مذكرة تتضمن بيانات منشأة، أو بزر «حفظ المنشأة».</p>`; return; }
  const q = facNorm($("#fac-q")?.value || "");
  const rows = FACS.filter((f) => !q || facNorm(f.name + " " + f.lic + " " + f.city).includes(q));
  const keep = $("#fac-q")?.value || "";
  box.innerHTML = (FACS.length > 4 ? `<input type="search" id="fac-q" placeholder="ابحث في منشآتك" value="${esc(keep)}">` : "") +
    (rows.length ? rows.map((f) => `<div class="fac-row"><button type="button" class="fac-pick" data-fid="${esc(f.id)}"><span class="fs-ic">${FAC_IC[f.type] || "🏥"}</span><span><b>${esc(f.name || "—")}</b><small>${esc(facLine(f))}${f.lastVisit ? " · آخر زيارة " + new Date(f.lastVisit).toLocaleDateString("ar-SA") : ""}</small></span></button><button type="button" class="fac-del" data-fdel="${esc(f.id)}" aria-label="حذف">🗑</button></div>`).join("") : `<p class="hint">لا نتائج.</p>`);
  if (keep) { const i = $("#fac-q"); i.focus(); i.setSelectionRange(keep.length, keep.length); }
}
$("#fac-head").addEventListener("click", () => {
  const open = $("#fac-body").hidden;
  $("#fac-body").hidden = !open; $("#fac-head").setAttribute("aria-expanded", String(open)); $("#fac-card").classList.toggle("open", open);
  if (open && !$("#fac-visit").value) $("#fac-visit").value = nowLocal();
  if (open) facUi();
});
for (const sel of Object.values(FAC_F)) $(sel).addEventListener("input", () => { facUi(); clearTimeout(facT); facT = setTimeout(facNote, 250); });
$("#ty-fac").addEventListener("input", (e) => facSugg(e.target.value));
$("#fac-lic").addEventListener("input", (e) => facSugg(e.target.value));
$("#fac-sugg").addEventListener("click", (e) => { const b = e.target.closest("[data-fid]"); if (b) facPick(b.dataset.fid); });
$("#fac-warn").addEventListener("click", (e) => { const b = e.target.closest("[data-fart]"); if (b) openArticle(qzArt(b.dataset.fart)); });
$("#fac-save").addEventListener("click", () => facStore(facGet()));
$("#fac-clear").addEventListener("click", () => { facSet({}); $("#fac-visit").value = nowLocal(); facNote(); });
$("#fac-mine").addEventListener("click", () => { const l = $("#fac-list"); l.hidden = !l.hidden; if (!l.hidden) facListDraw(); });
$("#fac-list").addEventListener("input", (e) => { if (e.target.id === "fac-q") facListDraw(); });
$("#fac-list").addEventListener("click", async (e) => {
  const d = e.target.closest("[data-fdel]");
  if (d) { if (!(await askConfirm("حذف هذه المنشأة من محفوظاتك؟ ولن تتأثر المذكرات السابقة."))) return; FACS = FACS.filter((x) => x.id !== d.dataset.fdel); await db.setMeta("facilities", FACS); return facLoad(); }
  const p = e.target.closest("[data-fid]"); if (p) facPick(p.dataset.fid);
});
facLoad();

/* ---------------- تكبير نص المادة ---------------- */
const artFs = () => Math.min(1.8, Math.max(0.8, +LS.get("sanad-artfs", 1) || 1));
function applyArtFs() { $("#art-text").style.fontSize = `calc(1.12rem * var(--txt, 1) * ${artFs()})`; $("#art-zm").disabled = artFs() <= 0.8; $("#art-zp").disabled = artFs() >= 1.8; }
$("#art-zp").addEventListener("click", () => { LS.set("sanad-artfs", Math.round((artFs() + 0.15) * 100) / 100); applyArtFs(); });
$("#art-zm").addEventListener("click", () => { LS.set("sanad-artfs", Math.round((artFs() - 0.15) * 100) / 100); applyArtFs(); });
applyArtFs();

/* ---------------- تذكير النسخ الاحتياطي (اختياري) ---------------- */
function bkRemindUi() {
  const every = +LS.get("sanad-bk-every", 0), last = +LS.get("sanad-bk-last", 0);
  $("#bk-every").value = String(every);
  $("#bk-last").textContent = last ? `آخر نسخة احتياطية: ${new Date(last).toLocaleDateString("ar-SA")}` : every ? "لم تُصدِّر نسخة احتياطية بعد." : "";
  const snooze = +LS.get("sanad-bk-snooze", 0);
  const due = every && Date.now() - (last || +LS.get("sanad-bk-since", Date.now())) >= every * 864e5 && Date.now() > snooze;
  $("#bk-remind").hidden = !due;
  if (due) $("#bk-remind-sub").textContent = last ? `آخر نسخة قبل ${nW(Math.floor((Date.now() - last) / 864e5), ["يوم واحد", "يومين", "أيام", "يوماً", "يوم"])}، صدّر نسخة جديدة` : "لم تُصدِّر نسخة بعد، احفظ نسخة من محفوظاتك";
}
$("#bk-every").addEventListener("change", (e) => {
  LS.set("sanad-bk-every", +e.target.value); LS.set("sanad-bk-since", Date.now()); bkRemindUi();
  toast(+e.target.value ? `سيذكّرك التطبيق ${+e.target.value === 7 ? "كل أسبوع" : "كل شهر"} بتصدير نسخة احتياطية` : "أُلغي التذكير");
});
$("#bk-remind-go").addEventListener("click", () => $("#bk-export").click());
$("#bk-remind-later").addEventListener("click", () => { LS.set("sanad-bk-snooze", Date.now() + 2 * 864e5); bkRemindUi(); });
bkRemindUi();

/* ---------------- ما الجديد في هذا الإصدار ---------------- */
const WHATS_NEW = {
  "1.10.50": [
    ["✓", "تحسينات عامة", "تحسينات في سرعة فتح المكتبة والعمل بدون إنترنت، وتحديث موسوعة الأجهزة."],
  ],
  "1.10.49": [
    ["✓", "موسوعة الأجهزة الصحية", "98 بطاقة مصورة، مع إضافة تسع بطاقات للسمع والتوازن والعلاج الطبيعي وبيان الاختيارية وتوسعة الأسانيد السابقة."],
    ["✓", "إضاءة النيون الزجاجية", "تهدئة توهج الإطارات وإعادة لون الخط اللامع إلى الفيروزي، دون تغيير ترتيب الأيقونات أو تصميم الرئيسية."],
  ],
  "1.10.48": [
    ["✓", "تنسيق الإعدادات", "بطاقات الإعدادات أقصر ومتقاربة، وخيارات المظهر وحجم الخط في صف واحد لكل مجموعة، وخانات التوقيت أصغر. فتح قسم جديد يطوي القسم السابق تلقائياً."],
  ],
  "1.10.47": [
    ["✓", "إطار الأيقونات الزجاجية", "إطار نيون بالألوان المرجعية فقط، دون تغيير ترتيب الأيقونات أو تصميم البطاقات."],
  ],
  "1.10.46": [
    ["✓", "الرجوع خطوة بخطوة", "إصلاح سجل التنقل بين الصفحات والنوافذ والتدريب والاختبار والموسوعة."],
    ["✓", "ترتيب الرئيسية والموسوعة", "تبادل مكان حاسبة الغرامات وموسوعة الأجهزة، وإصلاح شريط تبويبات الموسوعة وألوانه."],
  ],
  "1.10.45": [
    ["✓", "توسعة موسوعة الأجهزة الصحية", "إضافة 18 بطاقة موثقة و89 بطاقة إجمالاً، وتوسعة الأسانيد في 13 بطاقة سابقة، وتمييز الاختيارية والنطاق بمراجع أصلية."],
  ],
  "1.10.44": [
    ["✓", "موسوعة الأجهزة الصحية", "دمج 71 بطاقة تعليمية مصوّرة ومصادرها، مع توضيح نطاق كل سند والمعلّقات."],
    ["✓", "الرجوع داخل دليل الجولة", "الرجوع خطوة إلى القسم أو التبويب السابق بدل الخروج للرئيسية."],
    ["✓", "بحث الآيفون", "منع تكبير الصفحة التلقائي عند التركيز على حقل البحث مع إبقاء التكبير اليدوي."],
  ],
  "1.10.43": [
    ["✓", "دليل الجولة", "أيقونة عريضة أعلى الرئيسية تضم الاشتراطات وأسئلة الجولة بتبويبين للتعلّم والاسترشاد، مع إبقاء المحتوى والأسانيد دون تغيير."],
    ["✓", "واقعة اليوم", "تنويع الموضوعات التعليمية بعيداً عن وقائع التراخيص، من البنك الموجود بأسانيده."],
    ["✓", "بحث الرئيسية", "ثلاث كلمات على الأقل، مع توضيح أهمية التفاصيل ذات الصلة لدقة الإجابة."],
  ],
  "1.10.42": [
    ["✓", "أسئلة الجولة", "عرض اسم القسم المختار بلون واضح أعلى الصفحة، وإبقاء الأسئلة والإجابات والأسانيد للتعلّم دون تقييم أو نتائج للمنشأة."],
    ["✓", "دليل الجولة", "إزالة الأوصاف المكررة من عناوين البنود مع إبقاء الأسانيد وتوضيح المصدر."],
  ],
  "1.10.41": [
    ["✓", "دليل الجولة", "إزالة الأوصاف المكررة من عناوين البنود، مع إبقاء الأسانيد الأصلية وتوضيح المصدر أعلى القسم."],
  ],
  "1.10.40": [
    ["✓", "دليل الجولة", "إضافة جدري القردة واستكمال بدائل حليب الأم والعوز المناعي والوفيات بأسانيدها، مع تمييز الإرشادات عن الأحكام النظامية."],
  ],
  "1.10.39": [
    ["✓", "إعدادات المظهر", "ترتيب أوضح لخيارات المظاهر وحجم الخط، وتوقيت الليل التلقائي بتسميات مستقلة."],
  ],
  "1.10.38": [
    ["✓", "دقة المحتوى والنتائج", "توضيح نطاق الأسانيد والاستثناءات، وتمييز الإجابات الجزئية وغير المنطبقة، وتعليق الحسابات التي تحتاج تحققاً."],
    ["📴", "تحسين العمل بدون إنترنت", "اكتمال صور التدريب، والتحقق من ملفات الأصول وتحديث حالة حفظها."],
    ["🔒", "تحسين الواجهة والنسخ الاحتياطي", "نصوص أوضح في المظاهر المختلفة، ومعاينة التعارضات قبل الاستيراد."],
  ],
  "1.10.37": [
    ["📴", "الحفظ يشمل الملف كاملاً", "صار اسم الزر «حفظ الملف كاملاً للعمل بدون إنترنت»، فيُحفظ الملف كله وليس صفحة واحدة."],
  ],
  "1.10.36": [
    ["📴", "حفظ الأصل من المكتبة", "زر «حفظ الملف كاملاً للعمل بدون إنترنت» في بطاقة الوثيقة بجانب «المواد» و«حذف»، يظهر للوثائق التي لها ملف أصل."],
  ],
  "1.10.35": [
    ["⚠️", "تأكيد قبل الحذف", "حذف أصل محفوظ أو مسح كل الأصول يعرض تنويهاً ثم يطلب التأكيد."],
  ],
  "1.10.34": [
    ["📴", "الأصول الرسمية بدون إنترنت", "زر «حفظ الملف كاملاً للعمل بدون إنترنت» داخل العارض يحفظ ملف الجهة على الجهاز، وفي الإعدادات زر «حفظ كل الأصول» و«مسح المحفوظ»."],
  ],
  "1.10.33": [
    ["📤", "مشاركة صورة الخطاب بعد التصوير", "في نافذة تحديد المنطقة زر «مشاركة المحدد» يرسل الصورة مباشرة عبر قائمة مشاركة الجهاز، دون انتظار التفريغ."],
  ],
  "1.10.32": [
    ["🛡️", "معايير سباهي في دليل الجولة", "قسم جديد فيه 30 بنداً من معايير إدارة المرافق والسلامة (سباهي)، بمرجع «سباهي FMS» ودون ربطها بمواد المكتبة. الإصدار الظاهر في الملف المرسل: الثالث 1436هـ/2016، ولم يُتحقق من إصدار أحدث."],
    ["🧪", "تحضير الأدوية: مشهدان جديدان", "صورة بلا أكل ولا شرب، ومشهد بثلاجة أدوية بابها مفتوح (مخالفة بسند المرفق 6)، وبابها مغلق (سليم)."],
    ["⬅️", "زر السابق في التدريب", "صار أعلى البطاقة بمثلث، بعيداً عن زر النقطة التالية."],
  ],
  "1.10.31": [
    ["🛠️", "إصلاح أزرار التدريب", "كانت أزرار «سليم» و«مخالفة» لا تستجيب في بعض العلامات (الكوب والشطيرة، وطعام الكاونتر، والمفارش، والمراييل على الأرض)، وصارت تعمل."],
    ["⬅️", "زر «السابق» في التدريب", "صار في كل مشاهد التدريب والمحاكاة زر «السابق» للرجوع إلى العلامة التي قبل الحالية."],
  ],
  "1.10.30": [
    ["🗂️", "واقعة اليوم منسدلة", "صارت البطاقة كلها منسدلة: مفتوحة قبل الإجابة، ومطوية بعد كشفها حتى الغد."],
    ["✨", "خط ذهبي أخف", "الخط الذهبي على البلاطات صار أخف، وحُذفت فقرة «سَنَد هو اجتهاد…» من أسفل الرئيسية لأنها في «عن سند»."],
  ],
  "1.10.29": [
    ["✨", "خط ذهبي لامع على البلاطات", "بدل الموجة، صار خط ذهبي لامع على الحافة العلوية لبلاطات الرئيسية وبلاطات التدريب والمحاكاة."],
  ],
  "1.10.28": [
    ["🔔", "واقعة اليوم بعد الإجابة", "بعد كشف الإجابة تبقى الواقعة منسدلة مطوية، وتتجدد مع اليوم التالي."],
    ["✨", "لمسة ذهبية على البلاطات", "بلاطات الرئيسية وبلاطات التدريب والمحاكاة صارت بموجة ذهبية خفيفة أعلاها، وأزرار التكييف بإطار ذهبي."],
    ["🪟", "نافذة «واقعة جديدة»", "أزرارها تلتف داخل النافذة ولا تخرج عن حدها."],
  ],
  "1.10.27": [
    ["🖼️", "إطارات ذهبية", "بطاقة «عن سند» والتنويه، وبطاقات المواد في البحث، ونافذة التنويه عند الدخول صارت بإطار ذهبي، والتنبيه عن سريان المواد في صندوق ذهبي خفيف."],
  ],
  "1.10.26": [
    ["🔗", "رابط «عن سَنَد» في الرئيسية", "في أسفل الرئيسية رابط «عن سَنَد | إخلاء المسؤولية»، والتنويه عند الدخول يظهر مرة واحدة فقط."],
    ["🎯", "«التدريب والمحاكاة»", "صار اسم وضع التدريب «التدريب والمحاكاة»."],
    ["⚖", "حاسبة الغرامات في التكييف", "وصف البطاقة يلتف داخل إطارها ولا يخرج عنه."],
  ],
  "1.10.25": [
    ["ℹ️", "«عن سند» والتنويه عند الدخول", "في الإعدادات بطاقة «عن سند» فيها التنويه وإخلاء المسؤولية كاملاً. وعند كل دخول تظهر نافذة تنويه قصيرة، وتختفي نهائياً بعد تأشير «فهمت طبيعة التطبيق واستخدامه الاسترشادي»."],
  ],
  "1.10.24": [
    ["🧩", "نشّط معلوماتك في أي مكان", "إذا نقلتها من أول الرئيسية تصير بحجم البلاطات الأخرى ورمزها بحجمها، وتمتد البلاطة التي تحل أولاً مكانها."],
  ],
  "1.10.23": [
    ["🔍", "تكبير الأصل بالنقر المزدوج", "في العارض الداخلي للأصل: نقرتان متتاليتان تكبّران الصفحة ضعفين عند موضع النقرة، ونقرتان أخريان ترجعانها."],
    ["🔢", "أرقام المكتبة في الترويسة", "عدد المواد والمرفقات والأنظمة صار سطراً صغيراً تحت «الكل في واحد.. استرشادي»، ولم يعد فوق البلاطات."],
    ["🧩", "البلاطة الأولى عريضة", "البلاطة الأولى في الرئيسية تمتد على كامل العرض، فإن نقلت أي بلاطة إلى أولها امتدت، وبقية البلاطات تُرتب في صفين."],
  ],
  "1.10.22": [
    ["🔎", "البحث في وضع التدريب", "خانة بحث أعلى أماكن التدريب: اكتب اسم المكان أو المخالفة (مثل: أوتوكلاف، مؤشر بيولوجي، نفايات) فتظهر الأماكن التي في مشاهدها ما تبحث عنه."],
    ["📂", "«كيف تجمع النقاط؟» منسدلة", "صندوق شرح النقاط في وضع التدريب صار مطوياً، ويُفتح بالضغط عليه."],
    ["🧩", "الرئيسية أرتب", "«آخر عمليات البحث» و«جرّب البحث عن» و«كيف تستخدم سَنَد؟» صارت متجاورة في صف واحد، وكل واحدة تُفتح منسدلة تحتها بالضغط عليها، وتُغلق بالضغط خارجها. وزر «الجولة التعريفية» داخل «كيف تستخدم سَنَد؟»."],
    ["📊", "أرقام المكتبة تحت خانة البحث", "عدد الأنظمة واللوائح والمرفقات والمواد صار سطراً صغيراً تحت خانة البحث بدل البطاقات الكبيرة في آخر الصفحة."],
  ],
  "1.10.21": [
    ["🔄", "ترتيب الأيقونات أسهل", "في وضع الترتيب صار التمرير للأعلى والأسفل يعمل دون أن تتحرك الأيقونات، والأيقونة لا تتحرك إلا بعد الضغط عليها لحظة ثم سحبها. وللخروج: اسحب للرجوع في الجوال، أو اضغط في أي مكان خارج الأيقونات، ويُحفظ الترتيب."],
  ],
  "1.10.20": [
    ["🎯", "ثلاثة مشاهد تدريب جديدة للتعقيم", "منطقة التعبئة وجهاز التعقيم، ومخزن المعقمات، ومنطقة إزالة التلوث: سجل التحميل، وملصقات العبوات، وشريط المؤشر على الحاويات الصلبة، والتجفيف، ومسافات الأرفف، وقوارير المؤشر البيولوجي، وغيرها، وكلها بمراجع من معايير وزارة الصحة للتعقيم المركزي 2025."],
  ],
  "1.10.19": [
    ["🧪", "معايير التعقيم المركزي 2025", "أُضيفت للمكتبة معايير وزارة الصحة لمكافحة العدوى في مراكز التعقيم المركزي، ومنها في دليل الجولة بنود تشغيل جهاز التعقيم: سجل التحميل، واختبار تسريب الهواء اليومي، والمؤشرات البيولوجية والكيميائية، والمراقبة البيئية، والصيانة، واشتراطات جهاز التعقيم في العيادات وغرفة الضماد والأسنان والغسيل الكلوي والإسعاف والعمليات والإخصاب."],
    ["📄", "الأصل يفتح صفحة البند نفسه", "في المواد الطويلة التي تمتد على أكثر من صفحة صار «الأصل» يفتح الصفحة التي فيها البند المقصود لا أول صفحة المادة، ويظلل سطره في ملف الجهة وينتقل إليه."],
    ["🗂", "الورقة تظلل البند", "ورقة المادة من دليل الجولة والتدريب تعرض البند المقصود مظللاً بدل أول الصفحة."],
    ["🔄", "ترتيب الأيقونات بالسحب", "اضغط مطولاً على أي أيقونة في الرئيسية فتهتز الأيقونات، ثم اسحبها إلى مكانها الجديد كما في الجوال."],
    ["✅", "تصحيح مراجع المغاسل في التدريب", "صارت مراجع حوض الغسيل في الكشف والأسنان والتجميل من المرفق (2) البند الخاص بالعيادة، ومراجع الصابون والتجفيف من المرفق (62)، ومراجع المختبر وغسيل الكلى صارت من مرافقها الصحيحة. ونُزعت العلامات التي لا سند لها."],
  ],
  "1.10.18": [
    ["🔎", "شريط البحث في المكتبة بالمظهر الزجاجي", "صار الشريط يندمج مع البطاقة، ويأخذ لون الشريط العلوي حين يلتصق بالأعلى أثناء التمرير."],
    ["📄", "عنوان معاينة الأصل كاملاً", "صار اسم الوثيقة يظهر كاملاً على سطرين، وتنزل الأزرار لسطر ثانٍ في الشاشات الضيقة."],
  ],
  "1.10.17": [
    ["🏥", "صور أوضح لأربعة مشاهد تدريب", "حُدّثت صور غرفتي الكشف والصيدلية وغرفة التعقيم بدقة أعلى، وضُبطت مواضع العلامات عليها."],
    ["🔍", "تكبير مشهد التدريب داخل إطاره", "صار التكبير قبل الإجابة داخل إطار الصورة، فلا يغطي نص السؤال."],
    ["📄", "معاينة الأصل في الشاشات الضيقة", "صار العنوان يُختصر وشريط الأزرار يتمرر أفقياً، فلا تتجاوز المعاينة حدود الشاشة."],
    ["🎨", "المظهر الزجاجي هو الافتراضي", "صار المظهر الزجاجي هو المظهر الافتراضي، ويمكن تغييره من الإعدادات ← المظهر."],
    ["✍️", "صياغة رسمية للنصوص", "استُبدلت الكلمات العامية في نصوص الواجهة بصياغة رسمية."],
  ],
  "1.10.16": [
    ["🔎", "إصلاح خانة البحث في المكتبة", "صار شريط البحث الملتصق بالأعلى معتماً في المظهر الزجاجي، فلا تظهر البطاقات من تحته عند التمرير."],
    ["🏥", "صياغة توضيحات مشاهد التدريب", "حُذفت عبارة «هذا هو الصحيح» من التوضيحات، وصيغت النصوص بلغة رسمية."],
  ],
  "1.10.15": [
    ["🏥", "مشاهد تدريب جديدة: تحضير الأدوية والاستقبال", "أُضيف مشهدان جديدان بصور توضيحية، وكل بند فيهما مربوط بنص نظامي أو دليل، ومعهما مشهد ثالث للأشعة والتنويم."],
  ],
  "1.10.14": [
    ["🎨", "تناسق ألوان المظهر الزجاجي", "صارت النوافذ والترويسات بلون الزجاج الداكن، واختفى البني الذهبي من البطاقات والشارات، وصار التنويه بسريان المواد من تاريخها الفعلي."],
  ],
  "1.10.13": [
    ["🎨", "تحسينات المظهر الزجاجي", "صارت قائمة «البحث في» بلون الزجاج بدل البني الذهبي، وتظهر خلفية خانة البحث فوراً عند العودة إلى الصفحة الرئيسية."],
  ],
  "1.10.12": [
    ["📐", "المظهر الزجاجي بلمسة نيون", "عاد المظهر الأصلي افتراضياً، وصار المظهر الزجاجي خياراً في الإعدادات ← المظهر وحجم الخط ← «زجاجي». وفيه: بطاقات الصفحة الرئيسية أصغر، والأيقونة في بداية البطاقة بإطار متوهج بلونها والعنوان والوصف بجانبها، وخانة البحث بعدسة في بدايتها وزر فلتر بجانبها يفتح قائمة «البحث في» لتحديد الأنظمة أو المرفقات التي يُبحث فيها (تظهر عليه نقطة ذهبية ما دام التحديد مفعّلاً)، والمايكروفون أيقونة متوهجة في نهايتها بفاصل، وتوهج خفيف لشارة الاتصال والزر النشط في الشريط السفلي."]
  ],
  "1.10.11": [
    ["🎨", "مظهر زجاجي تجريبي", "مظهر أخضر داكن بخط IBM Plex العربي، وأيقونات الرئيسية في بطاقات زجاجية ملونة مع بقاء أيقوناتها كما هي. يُفعَّل مرة واحدة تلقائياً للتجربة، وللرجوع إلى المظهر السابق: الإعدادات ← المظهر وحجم الخط."]
  ],
  "1.10.10": [
    ["🎯", "دقة مراجع وضع التدريب", "روجعت علامات المشاهد الأربعين ومراجعها واحدة واحدة: النفايات المعدية (الشاش والقفازات) تُسند إلى بند الأكياس الصفراء لا بند الأدوات الحادة، والإبر المتروكة إلى بند التخلص منها فور الاستخدام، والجوال على صينية الأدوات إلى بند المقتنيات الشخصية، والميزان إلى بند وزن النفايات على الملصق. وحُذفت علامتان لم يُعثر لهما على نص صريح: عربة الأدوية المبعثرة في غرفة الكشف، ومنشفة الدم على المريضة في عيادة التجميل."],
    ["📄", "ورقة المادة من التدريب", "الورقة المفتوحة من مشهد تدريب تعرض ما شاهدته في المشهد واقعةً لها، بدل واقعة سابقة من خانة التكييف لا علاقة لها، وعنوانها رقم المادة بدل تكرار رقم الصفحة."],
  ],
  "1.10.9": [
    ["📅", "دقة الأيام الصحية العالمية", "صُحّحت تواريخ خمسة أيام وفق الجهة المنظِّمة لكل يوم: الأسبوع العالمي للتحصينات (24–30 أبريل)، واليوم العالمي للربو (أول ثلاثاء من مايو)، والأسبوع العالمي للملح، وأسبوع التوعية بقِصَر النظر، والأسبوع العالمي للتوتر؛ وتُحسب تواريخ الربو والملح والتوتر تلقائياً كل سنة."],
    ["📄", "هوامش الخطاب الافتراضية", "صارت هوامش الخطاب الجديد 3 سم من الجهتين، وبدايته منزلة 1٫5 سم، ويبقى تغييرها متاحاً من «هوامش الصفحة»."],
    ["🎯", "مشاهد تدريب مختلطة", "خمسة عشر مشهداً جديداً في وضع التدريب تجمع السليم والمخالف في الصورة نفسها: غرفة الكشف، وعيادة الأسنان، وغرفة التعقيم، والصيدلية، والمستودع، والمختبر، والطوارئ، وغرفة النفايات، وعيادة التجميل والليزر، وثلاثة أماكن جديدة: الإجراءات الصغرى، والغسيل الكلوي، والسلامة من الحريق؛ بـ108 علامات كلها مستندة إلى نص المادة."],
    ["✉️", "واجهة «خطاباتي»", "مربعات الإنشاء كلها ظاهرة دائماً (خطاب جديد، من نموذج، نموذج الجهة، تصوير خطاب، رفع ملفات)، والخطابات مخفية حتى يُختار مجلد من القائمة أو «كل الخطابات»، أو يُبحث بكلمة."],
    ["👁️", "إصلاح المعاينة", "كان العنوان الطويل يوسّع نافذة المعاينة أكبر من الشاشة فتظهر الصفحة والأزرار ناقصة؛ صار يُختصر في سطر واحد."],
  ],
  "1.10.8": [
    ["📷", "تحديد منطقة التفريغ", "عند تصوير خطاب أو تفريغ صورة في «خطاباتي» تحدّد بمربع الجزء المطلوب، فيُفرَّغ نصه فقط، أو تختار «الصورة كاملة»."],
  ],
  "1.10.7": [
    ["🗣️", "أسئلة مساعدة", "حُذفت خانة الملاحظة على الإجابة، وصار زرّا «الإجابة مستوفاة» و«غير مستوفاة» أصغر."],
  ],
  "1.10.6": [
    ["✨", "الجملة التعريفية", "«الكل في واحد.. استرشادي» في الشريط العلوي والتذييل ورسائل المشاركة."],
    ["ℹ️", "تنويه", "(سَنَد) اجتهاد شخصي لا يمثل أي جهة حكومية، وبعض المواد المعروضة قد لا تكون سارية بعد، ويبدأ سريان كل نص من تاريخه الفعلي المعتمد."],
  ],
  "1.10.5": [
    ["📌", "الأشرطة الثابتة في النوافذ", "عند التمرير في «الأيام الصحية» و«حقيبة المفتش» و«أسئلة مساعدة» تبقى التبويبات ملاصقة لأعلى النافذة وتصعد مع العنوان دون فراغ."],
    ["🔒", "سياسة الالتزام والضبط والإنفاذ", "لا يتضمن التطبيق شيئاً من نصها. لتفعيلها أضف نسختك منها إلى المكتبة، ويستند إليها التطبيق تلقائياً في مسار الإجراء بالتدريب وإجراءات تحصيل الغرامة."],
  ],
  "1.10.4": [
    ["⚖️", "نظام حماية المستهلك للاستئناس", "لا يظهر وسم «الأقرب» على نتائجه حتى نفاذه، ويبقى التنبيه «لم يُعمل به بعد»."],
  ],
  "1.10.3": [
    ["🗂️", "اللائحة التنفيذية للغش في المكتبة", "أُعيدت اللائحة التنفيذية لنظام مكافحة الغش التجاري إلى المكتبة، وهي سارية حتى نفاذ نظام حماية المستهلك."],
    ["🎯", "التدريب: تكبير المشهد", "عند اختيار علامة قبل الإجابة تُكبَّر الصورة حول موضعها، وتعود طبيعية بعد الإجابة."],
  ],
  "1.10.2": [
    ["⚖️", "نظام حماية المستهلك للاستئناس", "أُضيف إلى فئة الغش في التكييف، وهو لم يُعمل به بعد؛ يظهر تنبيه بذلك، ويزول تلقائياً عند نفاذه."],
    ["🔎", "الغش التجاري يستند إلى النظام", "فئة الغش في التكييف تستند إلى نظام مكافحة الغش التجاري، والنظام متاح بمواده الثلاثين في المكتبة."],
  ],
  "1.10.1": [
    ["📅", "الأيام الصحية كل سنة", "التواريخ تنتقل للسنة التالية تلقائياً، والأيام المتغيرة (مثل اليوم العالمي للكلى: ثاني خميس من مارس) تُحسب بقاعدتها، مع ذكر السنة في التاريخ."],
  ],
  "1.10.0": [
    ["✨", "أيقونات الرئيسية", "ارتفاع موحّد للأيقونات في كل الصفوف دون فراغات، والأيقونة الجديدة تظهر في آخر القائمة لمن رتّب أيقوناته."],
    ["📅", "الأيام الصحية", "مظهر أوضح: تبويبات بأيقونات، وبطاقات للمواد والأفكار والضوابط بأيقونة لكل منها، وخط موحّد بأحجام متناسقة."],
  ],
  "1.9.99": [
    ["📅", "الأيام الصحية", "أيقونة جديدة: التقويم الصحي لوزارة الصحة (القادم منه وكل الأشهر)، والسند النظامي الذي يحث على التوعية ويضبطها، وأفكار لتفعيل كل يوم في منشآت القطاع الصحي الخاص."],
  ],
  "1.9.98": [
    ["🔎", "دقة البحث", "وقائع عدم توفر غرف العزل (ومنها سالبة الضغط) تُظهر أولاً المادة الملزمة: المادة الحادية عشرة من اللائحة التنفيذية والنظام، أو مرفق الغسيل الكلوي إن ذُكر."],
  ],
  "1.9.97": [
    ["✨", "شريط أدوات الخطاب", "أُخفي زر «خانة» مؤقتاً."],
  ],
  "1.9.96": [
    ["✨", "موضع بداية الخطاب", "من «هوامش الصفحة» في شريط أدوات الخطاب: زرّا «رفع» و«تنزيل» يحرّكان النص من سطر المرسل إليه بخطوة نصف سنتيمتر."],
    ["✨", "مفاتيح الإعدادات", "المفتاح المفعّل يظهر بخلفية خضراء واضحة."],
  ],
  "1.9.95": [
    ["✨", "المرسل إليه", "اللقب يظهر في سطر الجهة نفسه (سعادة / مدير…)، و«المحترم» تُضاف افتراضياً وتبقى قابلة للتغيير."],
    ["✨", "تباعد الأسطر", "التباعد الافتراضي في الخطاب 1.5 كما في Word، مع خيارات 1.0 و1.15 و2.0 وغيرها."],
    ["✨", "عناوين الإعدادات", "عناوين بطاقات الإعدادات بخط أصغر وأمام كل منها أيقونة صغيرة، وخيار «خانة عنوان الخطاب» بمفتاح تشغيل وإيقاف."],
    ["✨", "الحفظ في «خطاباتي»", "الحفظ التلقائي للخطاب اختياري من الإعدادات، وإذا كان متوقفاً يُسأل عند الخروج: هل تود حفظ مسودة الخطاب؟"],
    ["✨", "قوائم منسدلة", "مجلدات «خطاباتي» قائمة منسدلة، وأزرار نموذج الجهة والتصوير ورفع الملفات مطوية تحت «المزيد»، وإصلاح ما كان يخرج عن الإطار في الشاشات الصغيرة."],
    ["🔑", "نسيان الرمز", "في بطاقة «قفل التطبيق برمز» شرح طريقة استرجاع الرمز إذا نسيته."],
    ["✨", "الطباعة المباشرة", "زر «طباعة» يفتح نافذة الطباعة في الجهاز بالخطاب كما في المعاينة، ومنها تُختار الطابعة المتصلة بالواي فاي أو المعرّفة في الجوال."],
  ],
  "1.9.94": [
    ["✨", "المجلد وعنوان الخطاب", "المجلد يُختار من قائمة المجلدات أو يُنشأ مجلد جديد باسمه. وخانة عنوان الخطاب مخفية افتراضياً، وتظهر بخيار من الإعدادات."],
    ["✨", "بطاقات الإعدادات", "بطاقات الإعدادات تظهر مطوية، وتُفتح بالضغط على عنوانها، وترجع مطوية عند الخروج من الإعدادات."],
    ["✨", "ورقة الجهة الرسمية", "ورقة فرع وزارة الصحة بحفر الباطن صارت النموذج الافتراضي لمذكرة التكييف وخلفية «خطاباتي»، وتقدر تغيّرها أو تزيلها من الإعدادات."],
  ],
  "1.9.93": [
    ["✨", "نموذج الجهة", "في «خطاباتي» بلاطة «نموذج الجهة»: ارفع ورقة الجهة وتكون خلفية كل خطاباتك وتتكرر على كل صفحة. إذا كانت بمقاس A4 توضع كاملة خلف الصفحة، ولا تتداخل الصفحة الثانية مع الأولى."],
    ["✨", "معاينة مطابقة", "معاينة الخطاب صارت كما سيُطبع ويُرسل تماماً، صفحةً صفحة."],
  ],
  "1.9.92": [
    ["✨", "التذييل", "حقوق التطبيق وإخلاء المسؤولية تظهر في الصفحة الرئيسية والإعدادات فقط، لتتسع بقية الصفحات للمحتوى."],
  ],
  "1.9.91": [
    ["✨", "كيف تستخدم سَنَد؟", "بطاقة «كيف تستخدم سَنَد؟» في الصفحة الرئيسية أصبحت مطوية، وتظهر خطواتها عند الضغط على عنوانها."],
  ],
  "1.9.90": [
    ["✨", "خانة البحث", "خانة البحث في الصفحة الرئيسية أصبحت بلا خلفية، وأقل ارتفاعاً، وأعرض لتستفيد من عرض الشاشة."],
    ["✨", "ترتيب الأيقونات", "زر «ترتيب الأيقونات» أصبح أصغر وأهدأ."],
  ],
  "1.9.89": [
    ["✨", "قوائم الخيارات", "قوائم الخيارات في «خطاباتي» صارت بخط النص العادي وحجم أصغر، ومقسّمة بعناوين صغيرة (الصيغة، الموضع، المحاذاة). وزرّا PDF وWord بالكتابة."],
  ],  "1.9.88": [
    ["📣", "التعميم الجماعي", "زر «تعميم جماعي» في الخطاب: تختار مجموعة جهات (تنشئها وتعدّلها)، فتُكتب أسماؤها في أعلى الخطاب سطراً سطراً بالترتيب. وأزرار الخطاب صارت رموزاً صغيرة رسمية، والمعاينة فيها كلمة صغيرة، وقائمة الجهات السابقة تختفي عند التمرير."],
  ],  "1.9.87": [
    ["↔️", "محاذاة التحية", "من قائمة ▾ التحية تقدر تخلي «السلام عليكم» في وسط السطر (الأصل)، أو في بداية السطر، أو تبعدها عن البداية بعدد من السنتيمترات."],
  ],  "1.9.86": [
    ["🗂️", "رأس الصفحة والتذييل", "زر «رأس الصفحة والتذييل» في الخطاب: ترفع صورة ورقة الجهة، فتتكرر خلف كل صفحة في الخطاب وملف PDF والطباعة. تكبّرها أو تصغّرها، وتسحبها لتضعها في مكانها، وتحدد ارتفاع الرأس والتذييل. وتنحفظ مع النموذج."],
    ["✍️", "نقل التحية والختام", "صار بإمكانك نقل التحية إلى أعلى الخطاب أو بعد المتن، ونقل الختام بعد التوقيع، من قائمة التحية والختام."],
  ],
  "1.9.85": [
    ["📐", "هوامش الصفحة في «خطاباتي»", "زر «هوامش الصفحة» في شريط أدوات الخطاب: خانة للهامش الأيمن وخانة للأيسر بالسنتيمتر، وخيار «متساويان من الجهتين». وتظهر الهوامش في الورقة والمعاينة وملف PDF والطباعة وWord."],
    ["✉️", "خانة المرسل إليه", "صار اسم الجهة يأخذ السطر كاملاً، واللقب وما بعد الاسم تحته، فلا يلتف الاسم الطويل."],
  ],
  "1.9.84": [
    ["📎", "المرفقات المدمجة", "يُدمج المرفق كما هو دون اسمه أو أي عنوان فوقه، وصار موضعه «قبل خطابي» أو «بعد خطابي»."],
    ["✉️", "رأس محرر الخطاب", "«عنوان الخطاب» و«المجلد» كلٌّ منهما في سطر واحد بخانة أصغر. وعند الضغط على خانة المرسل إليه تظهر الجهات السابقة تحتها، وتُصفّى بما يُكتب."],
    ["🛡️", "حماية التطبيق", "أُضيفت سياسة أمان تمنع تشغيل أي شيفرة من خارج التطبيق."],
  ],
  "1.9.83": [
    ["📄", "فتح الأصل", "معالجة خلل كان يمنع فتح أصل وثيقة بعد فتح أصل وثيقة أخرى في الجلسة نفسها، وظهرت معه رسالة «تعذّر فتح الملف». وقد فُحصت ملفات الأصل لجميع الأنظمة واللوائح والمرفقات فتبيّن أنها تُفتح كلها على الصفحة الصحيحة."],
    ["🏠", "مسمى «الأيقونات»", "صار اسم أزرار الصفحة الرئيسية «الأيقونات» بدل «البلاطات»، في الصفحة الرئيسية والإعدادات."],
  ],
  "1.9.82": [
    ["📎", "المرفقات المدمجة", "في محرر الخطاب قسم «المرفقات المدمجة»: أرفق خطاباً آخر من «خطاباتي» أو ملف PDF أو صورة، واختر موضعه قبل الخطاب أو بعده، فيُحفظ الخطاب ومرفقاته في ملف PDF واحد عند الحفظ أو الإرسال أو الطباعة، وتظهر المرفقات في المعاينة."],
  ],
  "1.9.81": [
    ["📄", "حدود صفحة A4", "يظهر في ورقة الخطاب وفي المعاينة خط أحمر واضح عند نهاية كل صفحة وبداية التي تليها، في الموضع نفسه الذي تنقسم عنده صفحات ملف PDF."],
    ["🔤", "التدقيق الإملائي", "زر «تدقيق» في أدوات التنسيق يضع خطاً متموجاً تحت الكلمات المشكوك فيها، وبالضغط على الكلمة تُستبدل بالصواب في موضعها أو في الخطاب كاملاً. وقاموسه كلمات المكتبة النظامية."],
    ["📊", "تعديل الجدول", "بالضغط على زر الجدول داخل جدول: إضافة صف أو عمود وحذفهما، وعرض العمود وارتفاع الصف وعرض الجدول، وتظليل صف الترويسة. وعند الإدراج يُختار عدد الأعمدة والصفوف."],
    ["↔️", "المحاذاة والتباعد", "قائمة المحاذاة فيها الضبط والضبط مع توزيع السطر الأخير، وقائمتان لتباعد الأسطر والتباعد بين الفقرات."],
    ["✉️", "خانات المخاطَب", "خيار «أخرى…» لكتابة لقب أو عبارة خاصة في خانتي «سعادة» و«المحترم»، وأُضيفت «سلمه الله». ووُضّح أن عنوان الخطاب ومجلده للحفظ ولا يظهران في الخطاب، وصار زر «نسخة» باسم «مسودة من الخطاب»."],
  ],
  "1.9.80": [
    ["✉️", "خانات الخطاب المستقلة", "خانة للمرسل إليه (اللقب والجهة و«المحترم»)، وتحتها التحية «السلام عليكم ورحمة الله وبركاته» جاهزة، وفي آخر الخطاب الختام «وتقبلوا أطيب تحياتي»، ويمكن تغيير أي منها أو حذفه من زر القائمة بجانبه. المرسل إليه والتحية والختام والصفة والاسم بخط عريض مقاس 18، والمتن مقاس 16، والخط الثابت Sakkal Majalla."],
    ["📑", "النماذج والخانات", "«من نموذج»: نماذج جاهزة ونماذج خاصة تحفظها من أي خطاب، وخانات مثل {اسم المنشأة} و{رقم الترخيص} تُعبّأ عند إنشاء الخطاب، والتاريخ يُعبّأ تلقائياً، وبيانات المنشأة من المنشآت المحفوظة."],
    ["⚖️", "إدراج مادة نظامية", "زر «مادة نظامية» في أدوات التنسيق: ابحث بالموضوع أو برقم المادة واسم النظام، وتُدرج المادة بنصها مع اسم النظام ورقمها."],
    ["🗂️", "رفع عدة ملفات ومراجعتها", "عند رفع أكثر من ملف تظهر شاشة مراجعة لكل خطاب (العنوان والمجلد والمرسل إليه) قبل الحفظ، مع قراءة أدق لملفات PDF والصور."],
    ["🏠", "الأيقونات والشريط العلوي", "ترتيب جديد للأيقونات، وخيار في الإعدادات لإظهار أي أيقونة أو إخفائها، وأزرار أوضح لحفظ الترتيب أو إعادته. ويختفي الشريط العلوي عند سحب الصفحة إلى الأسفل في أي قسم، ويعود عند السحب إلى الأعلى."],
    ["🗑️", "خيارات الخطاب", "زر الخيارات ⋮ بجانب كل خطاب وفي أعلى المحرر: الحذف، وإنشاء نسخة، والحفظ نموذجاً، والنقل إلى مجلد. وأدوات التنسيق B وI وU، وأسماء الخطوط بأسمائها المعروفة."],
  ],
  "1.9.79": [
    ["✉️", "خطاباتي", "مساحة خاصة للخطابات: تصوير خطاب وتفريغه نصاً في القالب (أو حفظه صورة)، أو رفع ملف PDF أو Word، أو كتابة خطاب جديد، مع أدوات تنسيق وخطوط متعددة، ومربع الصفة والاسم أسفل الخطاب."],
    ["📁", "مجلدات حسب الجهة", "يُحفظ كل خطاب تلقائياً في مجلد الجهة المرسل إليها، والتعاميم في مجلد مستقل، مع البحث بالعنوان أو بأي كلمة، وقائمة بالجهات التي أُرسل إليها سابقاً."],
    ["📤", "المعاينة والإرسال", "معاينة الخطاب كما سيُطبع، ومنها الإرسال والطباعة والتصدير بصيغتي PDF وWord."],
    ["🔄", "ترتيب الأيقونات", "زر «ترتيب الأيقونات» أسفل الأيقونات: اضغط أيقونة ثم أخرى لتبديل موضعيهما."],
  ],
  "1.9.78": [
    ["📄", "الأصل على صفحة القسم", "أصبح زر «الأصل» في متطلبات النقل والتخزين للأجهزة والمستلزمات الطبية يفتح ملف الهيئة على صفحة القسم نفسه بدلاً من الصفحة الأولى."],
    ["📋", "تمييز البنود المفتوحة في دليل الجولة", "يتميّز البند الذي فُتحت مادته بإطار ولون عند العودة إلى القائمة، ويزول التمييز عند تحديث الصفحة."],
  ],
  "1.9.77": [
    ["📋", "دليل الجولة أوضح", "زر الرجوع إلى الأقسام صار زراً بارزاً بلون التطبيق وسهم في دائرة، واسم القسم أكبر مع أيقونته في أعلى الصفحة."],
  ],
  "1.9.76": [
    ["📄", "الأصل على صفحة المادة في كل مكان", "إصلاح فتح «الأصل» على الصفحة الأولى لمواد لائحة المؤسسات الصحية الخاصة وغيرها (بيانات المكتبة في الجهاز لم تكن تتحدث)، وصار يفتح على صفحة المادة أيضاً في نظام المنشآت الصيدلانية ولائحته ومرفقيها (6) و(10)، ونظام تداول بدائل حليب الأم، وإصلاح تعذّر فتح أصل جدول الجزاءات البلدية."],
    ["🧰", "مراجعة شاملة للحقيبة", "أزرار المواد لا ينكسر فيها رقم المادة، وأسماء الوثائق أقصر وأوضح، ومواد المرفقات تظهر باسم المرفق، والتصنيف المختار يظهر في الشريط عند إعادة فتح الحقيبة."],
  ],
  "1.9.75": [
    ["🧰", "أعداد التصنيفات", "عدد المواقف في كل تصنيف بالحقيبة يظهر داخل دائرة صغيرة واضحة، و«الكل» يعرض العدد الإجمالي."],
  ],
  "1.9.74": [
    ["🧰", "حقيبة المفتش أرتب", "فتح أي موقف يطوي الموقف المفتوح قبله، وزرّا «كيّف هذه الحالة» و«نسخ الواقعة» أصغر."],
  ],
  "1.9.73": [
    ["📄", "وضوح نص الأصل", "إصلاح ظهور الحروف العربية متقطعة أو مبعثرة في بعض ملفات الجهة داخل العارض (مثل نظام الإيدز)، فصارت الصفحة تظهر كما في الملف الرسمي."],
  ],
  "1.9.72": [
    ["📄", "الأصل على صفحة المادة", "زر «الأصل» يفتح ملف الجهة الرسمية داخل التطبيق على صفحة المادة نفسها مباشرة، مع التنقل بين الصفحات والتكبير، وزر «ملف الجهة» لفتح الملف من موقعها."],
    ["📋", "دليل الجولة: الإيدز", "قسم جديد «الوقاية من الإيدز وحقوق المصابين» في دليل الجولة: العلاج دون امتناع، والسرية، وفحص الحوامل، والإبلاغ، وعدم التمييز."],
    ["🧰", "حقيبة المفتش: الإيدز", "مواقف جديدة: رفض علاج مصاب، وإفشاء بياناته، وفرض الاختبار دون مسوغ، وعدم فحص الحامل، وعدم الإبلاغ؛ مع عقوبات النظام في قسم العقوبات."],
  ],
  "1.9.71": [
    ["💬", "أزرار حاورني", "أزرار بطاقة المادة في حاورني (النص، الورقة، الأصل، للتكييف) صارت بخط صغير في سطر واحد بدل الأزرار الكبيرة المكسورة."],
    ["📄", "الأصل على صفحة المادة", "زر «الأصل» في نظام المؤسسات الصحية الخاصة ولائحته يفتح ملف الوزارة على صفحة المادة مباشرة بدل بداية الملف."],
    ["🧰", "حقيبة المفتش", "خط زرّي «كيّف هذه الحالة» و«نسخ الواقعة» أصغر حتى يظهر الكلام كاملاً داخل الزر."],
  ],
  "1.9.70": [
    ["📄", "مراجعة دليل المستثمر", "روجع دليل المستثمر لتراخيص المنشآت الصحية صفحة صفحة على الملف الرسمي: رجع صف «مواد ولوائح المؤسسة الصحية» بمادته ومرفقه في كل منشأة، وانفصلت «الشروط العامة» و«رسوم الترخيص» في أسطرها، وصُححت صفحات المجمع الطبي العام والأشعة وجراحة اليوم الواحد والنقل الإسعافي وخلية الختان في جدول الأنشطة الإضافية."],
    ["🧾", "جدول الجزاءات البلدية", "حُذف بند «البنود العامة» من جدول الجزاءات البلدية (9) لأنه غير موجود في الملف المعدّل المنشور."],
  ],
  "1.9.69": [
    ["✨", "أيقونات موحّدة رسمية", "كل الرموز في الواجهة، داخل النصوص أيضاً لا في الأزرار وحدها، صارت أيقونات خطية من النوع نفسه بحجم السطر، وحُذفت الرموز الزخرفية."],
    ["📄", "الأصل والورقة في كل بطاقة", "زر «الأصل» صار في بطاقات «حاورني» وفي ورقة المادة، وزر «الورقة» صار في بطاقات البحث السريع ونتائج التكييف."],
    ["🔍", "بحث أدق عن الإيدز", "أسئلة الامتناع عن علاج المصاب، وإفشاء إصابته، وفصله، وفرض التحليل، تظهر فيها مواد نظام الوقاية من الإيدز أولاً، وصار البحث يفهم «فصلوا» و«طردوه» بدل تصحيحها خطأً."],
  ],
  "1.9.68": [
    ["🎗️", "نظام الوقاية من الإيدز ولائحته", "أُضيف نظام الوقاية من متلازمة العوز المناعي المكتسب (الإيدز) وحقوق المصابين وواجباتهم (م/41 لعام 1438هـ) بمواده الـ29 وبنود لائحته التنفيذية تحت كل مادة، من ملف وزارة الصحة، وزر «الأصل» يفتح صفحة المادة."],
    ["⚖️", "التكييف وحاسبة الغرامات", "فئة جديدة في التكييف لحقوق المصابين بالإيدز: الامتناع عن علاجهم، وإفشاء سرية إصابتهم، وفصلهم أو منعهم من التعليم، وفرض الاختبار في غير حالاته، والتمييز ضدهم؛ مع عقوبتي المادتين (23) و(24) في حاسبة الغرامات والجهة المختصة بكل منهما."],
  ],
  "1.9.67": [
    ["🛒", "نظام حماية المستهلك", "أُضيف نظام حماية المستهلك الجديد (م/143 لعام 1448هـ) بمواده الـ76 من جريدة أم القرى، ومنها صلاحيات المفتشين ومحضر التفتيش والجزاءات الفورية. يُعمل به نحو 26 مايو 2027م."],
  ],
  "1.9.66": [
    ["⚠️", "تنبيه على لائحة الغش التجاري", "نظام حماية المستهلك الجديد (م/143 لعام 1448هـ) يلغي نظام مكافحة الغش التجاري بعد 180 يوماً من نشره، فصار على لائحته في سند تنبيه بذلك."],
  ],
  "1.9.65": [
    ["🏗️", "دليل المستثمر لتراخيص المنشآت الصحية", "أُضيف دليل الوزارة (النسخة الثانية 2023) بصفحاته الـ69: رحلة المستثمر، واشتراطات المالك والكوادر، ورسوم الترخيص لكل منشأة، والأنشطة الإضافية، مع زر «الأصل» على كل صفحة. وهو دليل إرشادي لا يغني عن الأنظمة."],
  ],
  "1.9.64": [
    ["🏛️", "أصل الجزاءات البلدية", "جدول (9) مخالفات المنشآت الصحية صار له زر «الأصل» من موقع وزارة البلديات والإسكان (الجدول المعدّل 4)، ومطابق له في المخالفات والغرامات."],
  ],
  "1.9.63": [
    ["⚖️", "الأصل على صفحة المادة", "زر «الأصل» في نظام مزاولة المهن الصحية ولائحته يفتح على صفحة المادة نفسها، ودليل إجراءات الهيئات الصحية الشرعية صار له أصل رسمي، مع حذف أرقام صفحات علقت داخل نص اللائحة."],
  ],
  "1.9.62": [
    ["🛡️", "أصل دليل الأمن والسلامة", "الدليل التنظيمي لأمن وسلامة المنشآت الصحية صار له زر «الأصل»، يفتح ملف الوزارة على صفحة البند نفسه."],
  ],
  "1.9.61": [
    ["🔗", "أزرار البطاقة في سطر", "نسخ واستشهاد والمشاركة والنص كاملاً والأصل وللتكييف صارت بخط صغير جنب بعض في سطر واحد."],
  ],
  "1.9.60": [
    ["📑", "زر الأصل في كل بطاقة", "زر «الأصل» صار في بطاقات البحث السريع ونتائج التكييف، يفتح الملف الرسمي مباشرة، وفي المرفقات على صفحة المادة نفسها."],
  ],
  "1.9.59": [
    ["📄", "المرفقات بنص الأصل", "نص المرفقات 11 و12 و20 و45 كاملاً من الملفات الرسمية بدل القراءة التالفة، وجداول بخلايا في المرفقات 12 و17 و35 و45، وتصحيحات في المرفقات 2 و16 و62."],
  ],
  "1.9.58": [
    ["📄", "الأصل الرسمي", "زر «الأصل» متوفر حيثما تُفتح المادة، ونسخ المادة ومشاركتها مع رابط الملف الرسمي، وتصحيحات في نص نظام المؤسسات الصحية الخاصة ولائحته وفق الإصدار الرابع."],
  ],
  "1.9.57": [
    ["📚", "المكتبة", "الجداول تظهر بخلايا، وزر «الأصل» يفتح الملف الرسمي، وروابط المصدر لمزيد من الأنظمة."],
  ],
  "1.9.56": [
    ["🎨", "تحسينات في المظهر"],
  ],
  "1.9.55": [
    ["🤖", "حاورني", "خيار جديد يكمل المحادثة مع تطبيقات الذكاء الاصطناعي."],
  ],
  "1.9.54": [
    ["🎨", "تحسينات في المظهر"],
  ],
  "1.9.53": [
    ["🔍", "تحسينات في البحث"],
    ["⚖️", "تحسينات في التكييف"],
  ],
  "1.9.52": [
    ["🔍", "تحسينات في البحث"],
    ["⚖️", "تحسينات في العقوبات والتكييف"],
    ["🎨", "تحسينات في المظهر والأيقونات"],
  ],
  "1.9.51": [
    ["🎨", "تحسينات في المظهر والأيقونات"],
    ["📚", "تحسينات في المكتبة"],
  ],
  "1.9.50": [
    ["✨", "تحسينات في المحادثة"],
    ["⚖️", "تحسينات في العقوبات"],
  ],
  "1.9.49": [
    ["✨", "تحسينات في المحادثة"],
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.48": [
    ["✨", "تحسينات في المحادثة"],
    ["📚", "تحسينات في نصوص المكتبة"],
    ["🎨", "تحسينات في الواجهة"],
  ],
  "1.9.47": [
    ["✨", "تحسينات في المحادثة"],
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.46": [
    ["✨", "تحسينات في البحث والواجهة"],
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.45": [
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.44": [
    ["✨", "واجهة أوضح وأخف"],
    ["⚖️", "تحسينات في التكييف"],
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.43": [
    ["✨", "واجهة أبسط وأخف"],
    ["📚", "تحسينات في نصوص المكتبة"],
  ],
  "1.9.42": [
    ["✨", "واجهة أوضح وأسهل", ""],
    ["📚", "تحسينات في نصوص المكتبة", ""],
  ],
  "1.9.41": [
    ["📚", "تحسينات في نصوص المكتبة", ""],
  ],
  "1.9.40": [
    ["🧰", "تحسينات في حقيبة المفتش ودليل الجولة", ""],
    ["📚", "تحسينات في نصوص المكتبة", ""],
    ["🎯", "تحسينات في وضع التدريب والمذكرة", ""],
  ],
  "1.9.39": [
    ["📄", "نموذج جهتك", "من الإعدادات ارفع ورقة جهتك (PDF أو صورة) فتُطبع المذكرة عليها تلقائياً بترويستها وتذييلها، مع زر «مشاركة» للمذكرة."],
    ["📲", "شارك التطبيق", "مشاركة رمز QR صورةً عبر واتساب وغيره، ونسخة أندرويد APK جاهزة للتحميل والمشاركة من الإعدادات."],
    ["⚖️", "نصوص مطابقة للمصدر", "مطابقة نظام المؤسسات الصحية الخاصة ولائحته ومزاولة المهن الصحية وجدول الجزاءات البلدية مع المصادر الرسمية، وإصلاح لائحة الغش التجاري، وتنبيه على نظام الصيدلة القديم بنص الاستثناء الخاص بالصيدليات."],
    ["🧾", "مذكرة أدق", "ملحق المذكرة يقتبس بند العقوبة المحيل للمخالفة نفسها، ومسافة توقيع أصغر، وصفحات المرفقات تُعرض «الصفحة (60، الجزء 1)»."],
  ],
  "1.9.38": [
    ["✨", "فتح أنعم", "شاشة بداية بالشعار المنحني مع حركة خفيفة، وزالت رمشة النصوص عند فتح التطبيق أو تحديث الصفحة."],
    ["↩️", "يكمل من حيث توقفت", "إذا أُغلق التطبيق في الخلفية يرجع لآخر صفحة كنت فيها، مع الواقعة والمذكرة وتعديلها."],
    ["💬", "حاورني", "زر «رجوع إلى» القسم نفسه بعد عرض المادة، وعند إرسال واقعة جديدة للتكييف يسألك: تستبدل الواقعة السابقة أو تضيف إليها."],
    ["🏷️", "التصنيف أدق", "وقائع صرف الأقرب انتهاءً (FEFO) تُصنَّف مخالفات صيدليات، وإن لم يتضح التصنيف تختاره بنفسك."],
    ["📄", "المعاينة على الجوال", "نص المذكرة في المعاينة محاذى لليمين بدل التوسيع بين الكلمات."],
  ],
  "1.9.37": [
    ["📚", "مرفقان جديدان للائحة الصيدلة", "أُضيف المرفق (6) «المواصفات الفنية للصيدليات ومنشآت بيع المستحضرات العشبية» والمرفق (10) «مدونة أسس ممارسة التوزيع والتخزين الجيدة»، منقولين من ملفات الوزارة."],
    ["📦", "تخزين الأدوية", "نقاط التدريب في المستودع والصيدلية مربوطة الآن بالبنود الصحيحة من المرفقين، وصلاحية الأدوية في الصيدلية بالمادة 18/3 من اللائحة."],
    ["🎯", "التدريب يفتح البند نفسه", "عند فتح المادة من التدريب يظهر البند المقصود ومكانه في النص، وصياغة الحكم أوضح."],
    ["📝", "المذكرة أدق", "تقتبس المذكرة نص البند المنطبق بالضبط، ولا تُعامل أقسام الأدلة على أنها مواد عقوبات، ويُصاغ الإسناد «حسب القسم أو المرفق»."],
    ["💬", "حاورني", "خيارات الأسئلة مصاغة بصيغة المخالفة."],
    ["🖨️", "ملف PDF", "إصلاح خط العناوين في ملف المذكرة."],
    ["🔢", "القائمة والحقيبة", "تظهر أقسام الأدلة «القسم N» بدلاً من «م N»."],
  ],
  "1.9.36": [
    ["📝", "لغة عربية فصحى", "أصبحت نصوص الواجهة والحوار والتدريب بالعربية الفصحى، مع بقاء «حاورني» يفهم ما تكتبه باللهجة."],
    ["🔒", "السياسة المحمية", "تظهر «سياسة الالتزام والضبط والإنفاذ» مقفلة بعلامة «محمي» مع التنويه، حتى على الأجهزة التي حُفظت فيها نسخة سابقة من المكتبة."],
    ["🎓", "شاشة الاختبار", "مربع السؤال والخيارات أصغر، وزرّا «التالي» و«السابق» ثابتان أسفل الشاشة فلا يختفيان في الشاشات الصغيرة."],
  ],
  "1.9.35": [
    ["🔎", "بحث في المكتبة", "خانة بحث ثابتة أعلى المكتبة تصل بها للنظام أو اللائحة أو المرفق بالاسم أو الرقم (مثلاً: المخدرات، مرفق 45، م/40)."],
    ["📚", "بطاقات أوضح", "كل نظام ولائحة ومرفق في بطاقة مستقلة بحافة ملوّنة حسب نوعه، وأزرار «المواد» و«حذف» بجانبها، وعدد صفحات المرفقات بدل المقاطع."],
    ["✨", "تحسينات", "خانات الكتابة واضحة الإطار في الوضع الفاتح، وأصبحت شاشة المحفوظات الفارغة ترشدك إلى تكييف أول واقعة."],
  ],
  "1.9.34": [
    ["🍼", "نظام تداول بدائل حليب الأم", "أُضيف النظام كاملاً (28 مادة) مع قسم في دليل الجولة وبنود في الحقيبة وربطه بالتكييف."],
    ["🔎", "بحث سريع داخل أقسام دليل الجولة", "خانة بحث ثابتة أعلى كل قسم تصفّي بنوده فوراً."],
    ["🔒", "حماية سياسة الالتزام", "أصبحت محمية لا تُعرض داخل التطبيق، ويمكن الحصول عليها من الموقع الرسمي لوزارة الصحة."],
    ["📚", "مكتبة أوضح", "اسم النظام ثم تفاصيله وعدد مواده، وسؤال تأكيد قبل الحذف، وتصحيح بيانات اللائحة التنفيذية للمؤسسات الصحية الخاصة."],
    ["✨", "تحسينات", "تثبيت الآيفون حسب المتصفح، وأزرار إغلاق موحّدة، وشاشة الاختبار أصغر، وتنبيهات أوضح، وأزرار الحقيبة متساوية."],
  ],
  "1.9.33": [
    ["📋", "رجوع أسرع في دليل الجولة", "زر «→ الأقسام» ثابت في الأعلى، وزر الرجوع في الجوال يعيدك للأقسام، وكل بنود الترخيص العام والصيدلية الأهلية تفتح على الفقرة مظللة."],
    ["🧮", "حاسبة الغرامات في الرئيسية", "أصبحت أيقونة في الرئيسية بدل الشريط السفلي."],
    ["📲", "تثبيت أسهل من الباركود", "من يفتح سند من الباركود يختار أندرويد أو آيفون ويثبّته مباشرة."],
    ["✉️", "راسلنا", "في آخر الإعدادات: أرسل ملاحظة أو بلّغ عن خطأ على بريد التطبيق."],
  ],
  "1.9.32": [
    ["📋", "دليل الجولة", "1000 بند فحص في 40 قسماً (الطوارئ، التعقيم، المختبر، الأشعة، الغسيل الكلوي، المخدرات، النفايات، ثلاجة الموتى…)، وأمام كل بند مادته، وتفتح المادة على العبارة نفسها مظللة."],
    ["🔎", "بحث في كل الأقسام", "اكتب كلمة مثل «ثلاجة» أو «عزل» لتظهر لك البنود من كل الأقسام."],
    ["💬", "حاورني يفهم لهجتك", "يفهم كلام المفتش المعتاد ويوجّه الواقعة لحالتها المدققة، والاقتراحات الجاهزة توصلك إلى المادة مباشرة."],
    ["📱", "نوافذ بملء الشاشة", "النوافذ الرئيسية بملء الشاشة، وزر الرجوع في الجوال يغلق النافذة المفتوحة."],
    ["✨", "تحسينات", "لا ومضة بالمظهر عند التحديث، والخط يتحمّل مسبقاً، وأيقونة المشاركة المعتادة، ونسخ يعمل على كل الأجهزة، والأعداد بالعربية الصحيحة."],
  ],
  "1.9.31": [
    ["💬", "حاورني بالخيارات", "يرحّب بك ويعرض خدماته، وتختار خطوة بخطوة (المكان ثم الملاحظة، أو نوع المخالفة ثم الحالة) حتى تصل للمادة ونصها وعقوبتها، مع رجوع وبداية في كل خطوة."],
    ["👁️", "النظرة الأولى أنظف", "لا يظهر زر إخفاء العلامات إلا بعد حكمك الأول."],
  ],
  "1.9.30": [
    ["🧮", "حاسبة الغرامات أرتب", "أصبحت أزرار التصفية تحت البحث شبكة منتظمة: «الكل» سطر كامل، والباقي عمودان متساويان."],
  ],
  "1.9.29": [
    ["🏠", "الرئيسية", "أصبح التبويب الأول «الرئيسية» بدل «بحث»."],
    ["🎯", "مراجعة التدريب كاملة", "راجعنا كل نقاط التدريب: الوصف يطابق الصورة، والحكم واضح، وكل معلومة في حدود نصها، ومراجع أقوى لبعض النقاط."],
    ["📚", "مرفقان جديدان", "المرفق (5) السجلات الطبية، والمرفق (59) نشاط الختان."],
    ["🗣️", "الأسئلة المساعدة", "مربع الملاحظة أوضح، وأصبح زر التخطي «لا ينطبق على المنشأة»."],
    ["🎨", "ألوان موحدة", "لون الهوية في كل الصفحات، وزر أساسي واحد بتصميم موحد."],
  ],
  "1.9.28": [
    ["🎯", "أماكن تدريب جديدة", "الطوارئ، والمختبر، والأشعة، ومستودع الأدوية، والتنويم، وعيادة التجميل، وصيدلية أخرى، بنسخ مخالفة ونموذجية، مع علامات أصغر وزر لإخفائها."],
    ["📋", "دليل المفتش", "لكل مكان في التدريب قائمة بما يُفحص فيه، وكل بند مربوط بمادته ونصه."],
    ["⚖️", "مسار الإجراء والإثبات", "تحت كل مخالفة في التدريب: الإنذار والمهلة أو الإجراء الاحترازي أو الإحالة، والعقوبة، والإثبات المطلوب، من سياسة الالتزام ولوائح التفتيش."],
    ["📚", "وثائق جديدة في المكتبة", "الدليل التنظيمي لأمن وسلامة المنشآت الصحية، ومتطلبات نقل وتخزين الأجهزة والمستلزمات الطبية (الغذاء والدواء)."],
    ["📶", "العمل بدون إنترنت", "مؤشر «جاهز ✓» عند حفظ التطبيق كاملاً على الجهاز، وقسم في الإعدادات لإعادة تحميل الملفات ومعرفة المساحة المستخدمة."],
    ["✨", "تحسينات", "تظليل الفقرة المقصودة في سياسة الالتزام، ومراجعة الحقيبة والأسئلة المساعدة، وحاورني أدق."],
  ],
  "1.9.27": [
    ["♨️", "التعقيم والأوتوكلاف", "حالات جديدة في حقيبة المفتش: جهاز التعقيم، أدوات الأسنان، الرزم المعقمة وتخزينها، أدوات الاستعمال الواحد، فصل المتسخ عن النظيف، ونظافة اليدين."],
    ["🌡️", "ثلاجة الأدوية", "حالة وسؤال عن مراقبة حرارة ثلاجة الصيدلية."],
    ["🗣️", "أسئلة مساعدة جديدة", "أسئلة عن التعقيم ونظافة اليدين للعيادات والأسنان والمختبرات والمستشفيات."],
    ["✨", "تحسينات", "شريط علوي أوضح، والشاهد يظهر للمواد الطويلة فقط، وزر «كيّف هذه الحالة» أنظف، والبحث يثبت تحت العنوان."],
  ],
  "1.9.26": [
    ["🗣️", "أسئلة مساعدة", "أسئلة رسمية توجّهها لمسؤول المنشأة حسب نوعها، مع الإجابة المطلوبة وموادها، وتقييم الإجابة، ثم تحويل النواقص إلى مخالفات في التكييف."],
    ["🎓", "اختبار الكفاءة المهنية", "اختبار بوقت محدد من 10 إلى 50 سؤالاً، ونتيجتك في كل نظام، ومراجعة أخطائك مع نص المادة."],
    ["📌", "الشاهد للحالة", "نافذة المادة تعرض الفقرة التي تخص الحالة أعلى النص وتظللها، بدل قراءة المادة الطويلة كاملة."],
    ["🗂", "ورقة المادة", "صورة المشاركة أوضح: الرقم لا يغطي العنوان، والمادة الطويلة تُختصر للفقرة المقصودة."],
    ["🧰", "حقيبة المفتش", "موقف جديد «عدم تعاون المنشأة الصحية»، ومراجعة ربط المواد بالمواقف."],
    ["🔍", "البحث", "مواد الصيدليات تظهر أدق: الترخيص، وتشغيل غير المرخصين، والمستحضر غير المسجل أو غير المسعّر، ومنافع شركات الأدوية، ونشر مقاطع العمليات، وانتحال الألقاب."],
  ],
  "1.9.25": [
    ["🧰", "حقيبة المفتش", "صفحة كاملة بتصنيفات وبحث، وكل موقف يُفتح بضغطة بمواده وزر التكييف ونسخ الواقعة، مع 16 موقفاً ميدانياً جديداً."],
    ["💬", "حاورني", "يفهم الأسئلة الحوارية أدق: الخطأ الطبي والوفاة، ورفض العلاج والإسعاف، والعمولة، والموافقة، والمناوبة، والتزوير."],
    ["🎯", "وضع التدريب", "صفحة كاملة، ونقاط أصغر، ونتيجة واضحة لكل إجابة: صحيحة أو خاطئة مع الإجابة الصحيحة."],
    ["📷", "الكاميرا الذكية", "أصبحت في الإعدادات ← أدوات إضافية، تُظهرها في الرئيسية أو تُخفيها."],
    ["🎨", "المظهر", "أزرار نافذة المادة أصغر، وأصبح الخيار المحدد واضحاً في الوضع الفاتح."],
  ],
  "1.9.24": [
    ["💬", "حاورني", "اسأل عن أي مخالفة، بدون إنترنت: يجيبك بالمادة وعقوبتها، ويفهم «ما العقوبة؟» و«هل توجد مادة أخرى؟»."],
    ["🎯", "وضع التدريب", "جولات بصور لغرف النفايات والتعقيم والكشف وعيادة الأسنان والصيدلية: مخالف ونموذجي، مع المعلومة والمادة."],
    ["📄", "ورقة المادة", "المادة وعقوبتها في بطاقة واحدة تشاركها كصورة."],
    ["📷", "الكاميرا الذكية", "صوّر الترخيص ويقرأ رقمه وتاريخ انتهائه ويقترح المواد."],
    ["🌙", "الوضع الليلي", "يتفعّل تلقائياً في الوقت الذي تحدده، أو يدوياً، وأصبح النهاري بمظهر زجاجي."],
    ["🔎", "البحث", "يفهم اللهجة أكثر، ونتائجه أدق، ولا تظهر مرفقات المنشآت الأخرى إلا إذا ذُكر نشاطها."],
  ],
  "1.9.23": [
    ["🧰", "قائمة الزيارة", "أصبح التصنيف يعتمد على البنود المحددة، فلا تظهر فئة «المبنى» بسبب كلمة «عيادة» في عنوان الزيارة."],
    ["⚖️", "التكييف", "البنود المتعلقة بالكادر، مثل غياب المشرف المتفرغ، تُصنَّف ضمن نقص الكوادر."],
  ],
  "1.9.22": [
    ["🔎", "المساعد السريع", "اكتب سؤالك كجملة كاملة، وتحت كل نتيجة تظهر كلمات سؤالك التي طابقتها."],
    ["🧰", "الصفحة الرئيسية", "البطاقات الثلاث فوق خانة البحث، وتبقى ظاهرة بعد البحث."],
    ["✨", "تحسينات", "أصبح التوضيح في الشريط العلوي «المرجع النظامي للمفتش الصحي»."],
  ],
  "1.9.21": [
    ["🧰", "حقيبة المفتش", "تصحيح مراجع بعض البنود لتطابق نصوص المواد، وتوضيح صلاحية اللجنة في الإغلاق."],
    ["✨", "تحسينات", "أُخفيت الصياغة التلقائية مؤقتاً، ويبقى القالب متاحاً بدون إنترنت."],
  ],
  "1.9.20": [
    ["🧰", "حقيبة المفتش أوسع", "أكثر من 70 موقفاً في الصيدليات والممارسين والمنشآت، وقسم مكافحة العدوى مفصّل، وكل موقف مرتبط بمادته."],
    ["🧠", "أسئلة أدق", "بدائل الاختبار من نفس النظام وقريبة من الواقعة، والتوضيح يعرض نص المادة."],
    ["✨", "تحسينات", "تصحيح بعض أسئلة الاختبار، وعبارة الإغلاق في الحقيبة دقيقة، وملاحظة الاجتهاد الشخصي في أسفل الصفحة."],
  ],
  "1.9.19": [
    ["🏥", "بيانات المنشأة", "الاسم والنوع والترخيص وتاريخ انتهائه والموقع والمشرف الفني ووقت الزيارة، وتظهر في المذكرة النهائية."],
    ["📋", "منشآتي المحفوظة", "المنشآت تُحفظ لزياراتك القادمة، واكتب أول حروف الاسم لتُعبَّأ بياناتها."],
    ["⚠️", "تنبيه الترخيص المنتهي", "إذا انتهى الترخيص قبل الزيارة ينبّهك التطبيق ويفتح لك المادة."],
    ["🧰", "حقيبة المفتش", "مواقف الجولة الشائعة وصلاحياتك والعقوبات، وتكيّف الحالة بضغطة."],
    ["🧠", "نشّط معلوماتك", "الاسم الجديد لاختبار المعلومات."],
    ["🔑", "استرجاع الرمز السري", "برمز استرجاع أو سؤال أمان إذا نسيت الرمز."],
    ["✨", "تحسينات", "زر إغلاق أعلى نافذة المادة، وقائمة «البحث في» أصغر وأوضح."],
  ],
  "1.9.18": [
    ["📋", "قائمة الزيارة", "بنود الفحص حسب نوع المنشأة، والبند المخالف يُكيَّف مباشرة بمادته."],
    ["📷", "صور المخالفة", "أرفق صور الأدلة بالمذكرة، وتظهر في آخر المذكرة النهائية."],
    ["🏥", "سجل تكرار المنشأة", "اكتب اسم المنشأة أو رقم ترخيصها، وينبّهك التطبيق إذا كانت لها مذكرات سابقة."],
    ["🎓", "اختبر نفسك", "أسئلة أكثر، ومستويات (مبتدئ ومتقدم)، وتختار عدد الأسئلة، مع سجل لنتائجك ومراجعة أخطائك."],
    ["🔍", "تكبير نص المادة", "زرا أ+ وأ− في نافذة المادة."],
    ["💾", "تذكير النسخ الاحتياطي", "اختياري من الإعدادات: كل أسبوع أو كل شهر."],
  ],
};
function whatsNew(force) {
  const seen = LS.get("sanad-seen-ver", "");
  LS.set("sanad-seen-ver", APP_VERSION);
  const list = WHATS_NEW[APP_VERSION];
  if (!list || (!force && (!seen || seen === APP_VERSION))) return;
  $("#wn-body").innerHTML = `<div class="tour-ic"><span class="tour-emo">✨</span></div><h3>الجديد في الإصدار ${APP_VERSION}</h3>
    <ul class="wn-list">${list.map(([i, t, p]) => `<li><span>${i}</span><div><b>${esc(t)}</b>${p ? `<small>${esc(p)}</small>` : ""}</div></li>`).join("")}</ul>`;
  setTimeout(() => { if (!$("#tour").open && !$("#disc").open && !document.documentElement.classList.contains("locked")) $("#whatsnew").showModal(); }, 700);
}
$("#wn-ok").addEventListener("click", () => $("#whatsnew").close());
// المستخدم الجديد يرى الجولة التعريفية بدل «ما الجديد»
if (!LS.get("sanad-tour", 0)) LS.set("sanad-seen-ver", APP_VERSION); else whatsNew();
/* ---------------- تنويه وإخلاء مسؤولية: يظهر عند كل دخول حتى يُؤشَّر على «فهمت طبيعة التطبيق» ---------------- */
let discWait = false, discNav = false;
// التنويه يظهر مرة واحدة فقط: يُحفظ عند إغلاقه بأي طريقة
function discMaybe() {
  if (LS.get("sanad-disc-seen", 0) || $("#disc").open) return;
  if (document.documentElement.classList.contains("locked")) { discWait = true; return; }
  discWait = false; $("#disc").showModal(); $("#disc-go").focus();
}
function openAbout() { show("settings"); const c = $("#about"); setSettingsOpen(c); setTimeout(() => c.querySelector(":scope > .st-h")?.scrollIntoView({ block: "start", behavior: "smooth" }), 80); }
$("#disc-go").addEventListener("click", () => $("#disc").close());
$("#disc-about").addEventListener("click", () => { discNav = true; $("#disc").close(); openAbout(); });
$("#home-about").addEventListener("click", openAbout);
$("#disc").addEventListener("close", () => { LS.set("sanad-disc-seen", 1); if (!discNav && !LS.get("sanad-tour", 0)) setTimeout(openTour, 300); discNav = false; });
setTimeout(discMaybe, 500);
$("#quiz-tile-sub").textContent = `${QUIZ.length} واقعة من جولات التفتيش · مستويات`;

/* ---------------- تصوير المخالفة في أي وقت: الصور تُحفظ على الجهاز وتُرفق بالمذكرة التالية ---------------- */
state.evidence = [];
const evPendingSave = () => { db.setMeta("pendingEvidence", state.evidence).catch(() => {}); renderPending(); };
function renderPending() {
  if (!$("#ev-pending")) return;
  const ev = state.evidence || [];
  $("#ev-pending").innerHTML = ev.length ? ev.map((a, i) => `<div class="ev-th"><img src="${esc(safeImg(a.dataUrl))}" alt="${esc(a.name)}"><button type="button" data-evp="${i}" aria-label="إزالة الصورة">×</button></div>`).join("")
    + `<p class="hint small ev-pend-note">${ev.length === 1 ? "صورة واحدة جاهزة" : ev.length + " صور جاهزة"}، تُرفق بالمذكرة عند إنشائها.</p>` : "";
  document.querySelectorAll("[data-ev-count]").forEach((n) => { n.hidden = !ev.length; n.textContent = ev.length; });
}
document.addEventListener("change", async (e) => {
  const inp = e.target.closest("[data-ev-cam]"); if (!inp) return;
  const files = [...inp.files]; inp.value = ""; if (!files.length) return;
  let n = 0;
  for (const f of files.slice(0, 10)) { try { const im = await imgToJpeg(f); im.at = Date.now(); state.evidence.push(im); if (state.memo && !state.memo.saved && !$("#output-wrap").hidden) (state.memo.evidence = state.memo.evidence || []).push(im); n++; } catch { toast("تعذّرت قراءة صورة"); } }
  evPendingSave(); renderEvidence();
  if (n) toast(inp.closest(".ev-cam-home") ? "حُفظت الصورة، تُرفق بالمذكرة القادمة من صفحة «تكييف»" : "حُفظت الصورة، تُرفق بالمذكرة عند إنشائها", 3500);
});
$("#ev-pending")?.addEventListener("click", (e) => {
  const b = e.target.closest("[data-evp]"); if (!b) return;
  const [rm] = state.evidence.splice(+b.dataset.evp, 1);
  if (rm && state.memo?.evidence && !state.memo.saved) state.memo.evidence = state.memo.evidence.filter((x) => x.dataUrl !== rm.dataUrl);
  evPendingSave(); renderEvidence();
});
db.getMeta("pendingEvidence", []).then((v) => { state.evidence = Array.isArray(v) ? v : []; renderPending(); }).catch(() => {});

/* ---------------- حقيبة المفتش: مواقف الجولة الشائعة وصلاحياته والعقوبات، بموادها جاهزة ---------------- */
const KIT = [
  { h: "مواقف شائعة في الجولة", ic: "⭐", s: "الأكثر تكراراً", items: [
    { ic: "🚫", t: "منشأة تعمل دون ترخيص", d: "تحقق من الترخيص وتاريخ انتهائه، وأن النشاط والموقع مطابقان له.", ks: ["law-phi|4", "reg-phi|19", "law-phi|20"], f: "أثناء الجولة التفتيشية تبيّن أن المنشأة تعمل وتستقبل المرضى دون ترخيص ساري المفعول." },
    { ic: "🪪", t: "ممارس صحي دون ترخيص مهني", h: { "reg-phi|8": "تمنح الوزارة الترخيص بمزاولة المهنة إيقافه عن العمل", "law-hp|2": "يحظر ممارسة أي مهنة صحية إلا بعد الحصول على ترخيص" }, d: "اطلب ترخيص مزاولة المهنة لكل العاملين، وتأكد من سريانه.", ks: ["law-phi|8", "reg-phi|8", "law-hp|2", "law-hp|28"], f: "أثناء الجولة التفتيشية تبيّن أن المنشأة تشغّل ممارساً صحياً دون ترخيص مزاولة مهنة ساري المفعول." },
    { ic: "🚑", t: "رفض حالة إسعافية أو طلب دفع مسبق", d: "العلاج الإسعافي للحالات الطارئة الخطرة دون مطالبة مالية مسبقة.", ks: ["law-phi|16", "reg-phi|16"], f: "رفضت المنشأة تقديم العلاج الإسعافي لحالة طارئة خطرة وطالبت بدفع مبلغ مالي قبل تقديم العلاج." },
    { ic: "💊", t: "صرف دواء دون وصفة طبية", h: {"law-hp|23": "أن يصرف أي دواء إلا بوصفة طبية صادرة من طبيب مرخص له"}, d: "الأدوية الوصفية لا تُصرف إلا بوصفة من طبيب مرخص.", ks: ["law-hp|23"], f: "تبيّن أن الصيدلية تصرف أدوية وصفية للمراجعين دون وصفة طبية." },
    { ic: "📢", t: "إعلان مخالف في وسائل التواصل", d: "الدعاية في حدود أخلاق المهنة وضوابط المحتوى الإعلاني.", ks: ["law-phi|31", "reg-phi|31", "law-hp|10"], f: "تنشر المنشأة إعلانات في وسائل التواصل الاجتماعي بوعود مبالغ فيها تتعارض مع أخلاق المهنة وضوابط المحتوى الإعلاني." },
    { ic: "🧾", t: "أسعار غير معلنة أو أعلى من المعتمد", d: "الأسعار المعتمدة معلنة في مكان بارز، وبيان تفصيلي للمراجع.", ks: ["law-phi|7", "reg-phi|7"], f: "تبيّن أن أسعار الخدمات غير معلنة في مكان بارز، وأن المنشأة تتقاضى أسعاراً أعلى من الأسعار المعتمدة." },
    { ic: "🔒", t: "احتجاز مريض أو مولود أو هوية", d: "لا يجوز الاحتجاز أو الاحتفاظ بالأوراق الثبوتية مقابل المستحقات.", ks: ["reg-phi|30"], f: "احتجزت المنشأة الأوراق الثبوتية للمريض ورفضت خروجه حتى يسدد المستحقات المالية." },
    { ic: "🦠", t: "مرض معدٍ لم يُبلَّغ عنه", d: "التبليغ عن الأمراض المعدية فور تشخيصها.", ks: ["law-phi|12", "reg-phi|12", "law-hp|11"], f: "شخّصت المنشأة حالة مرض معدٍ ولم تبلغ الجهة الصحية المختصة." },
    { ic: "🚨", t: "وفاة أو حادث جنائي لم يُبلَّغ عنه", d: "التبليغ الفوري للسلطة الأمنية ومديرية الشؤون الصحية.", ks: ["law-phi|30", "law-hp|11"], f: "حدثت وفاة لمريض داخل المنشأة ولم تبلغ المنشأة السلطة الأمنية المختصة ومديرية الشؤون الصحية." },
    { ic: "⌛", t: "ترخيص المنشأة منتهٍ ولم يُجدَّد", d: "لا يستمر التشغيل بعد انتهاء الترخيص دون البدء في إجراءات التجديد.", ks: ["reg-phi|19", "law-phi|4", "law-phi|20"], f: "تبيّن أن ترخيص المنشأة منتهٍ، وأنها مستمرة في التشغيل واستقبال المرضى دون البدء في إجراءات التجديد." },
    { ic: "📛", t: "ترخيص ممارس منتهٍ", d: "على المنشأة إيقاف الممارس عن العمل حتى يجدد ترخيصه.", ks: ["reg-phi|8", "law-hp|2", "law-hp|28"], f: "تبيّن أن أحد الممارسين الصحيين يعمل في المنشأة وترخيص مزاولة المهنة الخاص به منتهٍ، ولم توقفه المنشأة عن العمل." },
    { ic: "🖼️", t: "الترخيص غير معلّق أو اللوحة غير مطابقة", h: {"reg-phi|3": "يجب أن يوضع ترخيص المؤسسة الصحية في مكان بارز مع وضع لوحة عند المدخل توضح اسم المؤسسة وتخصصها"}, d: "يوضع ترخيص المنشأة في مكان بارز، ولوحة عند المدخل باسمها وتخصصها كما في الترخيص.", ks: ["reg-phi|3"], f: "تبيّن أن ترخيص المنشأة غير معلّق في مكان بارز، وأن اللوحة عند المدخل لا تطابق اسم المنشأة وتخصصها الوارد في الترخيص." },
    { ic: "📆", t: "أدوية أو مستلزمات منتهية الصلاحية في العيادة", h: {"reg-phi|3": "عدم الاحتفاظ بالأدوية أو المستلزمات الطبية المنتهية الصلاحية في العيادات أو الأقسام الطبية"}, d: "لا يُحتفظ بالأدوية أو المستلزمات المنتهية الصلاحية في العيادات أو الأقسام.", ks: ["reg-phi|3"], f: "وُجدت أدوية ومستلزمات طبية منتهية الصلاحية محفوظة في إحدى العيادات بالمنشأة." },
    { ic: "🧯", t: "أدوات السلامة ومكافحة الحريق", d: "طفايات صالحة ومخارج طوارئ وخطة إخلاء حسب اشتراطات الدفاع المدني.", ks: ["annex-1|6", "annex-1|10"], f: "تبيّن عدم توفر أدوات السلامة ومكافحة الحريق، وأن طفايات الحريق منتهية الصلاحية." },
    { ic: "🌙", t: "لا يوجد طبيب مناوب أو تُركت المناوبة", h: { "reg-phi|11": "قسم الطوارئ يجب توفير طبيب نائب على مدار الساعة" }, d: "المناوب يستمر في تقديم الرعاية حتى تسليم المناوبة، والطوارئ مغطاة على مدار الساعة.", ks: ["reg-hp|8", "reg-phi|11"], f: "تبيّن عدم وجود طبيب مناوب في المنشأة أثناء ساعات المناوبة، وغادر الطبيب المناوب قبل تسليم المناوبة." },
    { ic: "🚪", t: "عدم تعاون المنشأة الصحية", h: { "reg-phi|17": "على المؤسسات الصحية التعاون مع المفتشين وتسهيل مهامهم" }, d: "على المنشأة التعاون مع المفتشين وتسهيل مهامهم: تمكينهم من الدخول والاطلاع على السجلات والتراخيص وسماع أقوال المسؤول.", ks: ["reg-phi|17", "law-phi|17", "law-phi|21", "law-pharm|35"], f: "امتنع مسؤول المنشأة عن التعاون مع فريق التفتيش، ورفض تمكينه من الاطلاع على السجلات والتراخيص، وأعاق أداء مهامه." },
    { ic: "♻️", t: "النفايات الطبية ومكافحة العدوى", h: { "reg-phi|3": "نظام التخلص الآمن من النفايات الطبية" }, d: "نظام للتخلص من النفايات الطبية ونظام لمكافحة العدوى.", ks: ["law-phi|3", "reg-phi|3"], f: "تبيّن أن المنشأة لا تطبق نظاماً للتخلص الآمن من النفايات الطبية ولا نظاماً لمكافحة العدوى." },
  ] },
  { h: "الممارسون الصحيون", ic: "🩺", s: "الممارسون", items: [
    { ic: "💸", t: "عمولة مقابل توجيه المرضى", h: {"law-hp|12": "يحظر عليه طلب عمولة أو مكافأة أو قبولها أو أخذها"}, d: "يحظر على الممارس طلب عمولة أو قبولها، أو توجيه المرضى إلى صيدلية أو مستشفى أو مختبر محدد.", ks: ["law-hp|12"], f: "طلب ممارس صحي عمولة من صيدلية مقابل توجيه المرضى إليها." },
    { ic: "🏪", t: "فحص أو علاج داخل الصيدليات", d: "لا يجوز للممارس الصحي إجراء الفحوص أو العلاج في الصيدليات أو الأماكن غير المخصصة، إلا في الحالات الطارئة.", ks: ["law-hp|13"], f: "أجرى ممارس صحي فحوصاً أو علاجاً داخل صيدلية في غير حالة طارئة." },
    { ic: "👥", t: "الاستعانة بغير المرخص لهم", h: {"law-hp|14": "استخدام غير المرخص لهم من ذوي المهن الصحية"}, d: "يحظر على الممارس الصحي استخدام غير المرخص لهم من ذوي المهن الصحية، أو مساعدة من يمارس المهنة بصورة غير مشروعة.", ks: ["law-hp|14"], f: "تبيّن أن ممارساً صحياً يستعين بشخص غير مرخص له بمزاولة مهنة صحية." },
    { ic: "📄", t: "عدم تسليم المريض تقريره", d: "على الممارس الصحي أن يقدم للمريض ما يطلبه من تقارير عن حالته الصحية ونتائج الفحوصات.", ks: ["law-hp|15"], f: "امتنع الممارس عن تسليم المريض تقريراً عن حالته ونتائج فحوصاته بعد طلبه." },
    { ic: "🩹", t: "الاعتذار عن علاج حالة عاجلة", d: "يجوز الاعتذار عن العلاج لأسباب مهنية أو شخصية مقبولة، في غير الحالات الخطرة أو العاجلة.", ks: ["law-hp|16"], f: "اعتذر الممارس عن علاج حالة عاجلة أو خطرة دون سبب مهني أو شخصي مقبول." },
    { ic: "🤝", t: "رفض طلب استشارة ممارس آخر", d: "إذا طلب المريض أو ذووه الاستعانة بممارس صحي آخر، وجب على المعالج الموافقة على ذلك.", ks: ["law-hp|17"], f: "رفض الممارس المعالج طلب المريض أو ذويه الاستعانة بممارس صحي آخر." },
    { ic: "⚠️", t: "عمل طبي دون رضا المريض", d: "لا يجرى أي عمل طبي لمريض إلا برضاه، أو بموافقة من يمثله، إلا في الحوادث والطوارئ والحالات الحرجة.", ks: ["law-hp|19"], f: "أجرى الممارس عملاً طبياً لمريض دون رضاه أو موافقة من يمثله، والحالة ليست من حالات الطوارئ." },
    { ic: "📑", t: "تقرير وفاة مع الاشتباه بحادث جنائي", d: "لا يعطي الطبيب تقرير وفاة إذا اشتبه في أن الوفاة ناجمة عن حادث جنائي، ويبلغ السلطات المختصة فوراً.", ks: ["law-hp|20"], f: "أعطى الطبيب تقرير وفاة رغم اشتباهه في أن الوفاة ناجمة عن حادث جنائي، ولم يبلغ السلطات المختصة." },
    { ic: "🗣️", t: "الكيد للزميل أو ترديد الإشاعات", d: "يحظر على الممارس الصحي الكيد لزميله، أو الانتقاص من مكانته العلمية أو الأدبية، أو ترديد الإشاعات التي تسيء إليه.", ks: ["law-hp|24"], f: "نشر ممارس صحي إشاعات تسيء إلى زميل له وانتقص من مكانته العلمية." },
    { ic: "🩺", t: "عمل يتجاوز الاختصاص", h: {"law-hp|9": "لا يجوز للممارس الصحي في غير حالة الضرورة أن يقوم بعمل يجاوز اختصاصه أو إمكاناته"}, d: "لا يجوز للممارس الصحي، في غير حالة الضرورة، أن يقوم بعمل يجاوز اختصاصه أو إمكاناته.", ks: ["law-hp|9"], f: "قام ممارس صحي بعمل يتجاوز اختصاصه أو إمكاناته دون حالة ضرورة." },
    { ic: "💼", t: "خطأ مهني صحي أضر بالمريض", d: "كل خطأ مهني صحي ترتب عليه ضرر للمريض يلزم مرتكبه بالتعويض، ومنه الخطأ في العلاج ونقص المتابعة.", ks: ["law-hp|27"], f: "أدى خطأ في العلاج ونقص في متابعة المريض إلى ضرر به." },
    { ic: "🔐", t: "إفشاء سر المريض", h: { "law-hp|21": "يحافظ على الأسرار التي علم بها عن طريق مهنته" }, d: "سرية المريض ملزمة، ويُستثنى منها الإبلاغ عن مرض سار أو معدٍ، وبموافقة كتابية من المريض أو لمصلحة علاجه.", ks: ["law-hp|21"], f: "ممرضة نشرت صورة تقرير مريض وتشخيصه في مجموعة خاصة دون موافقته ودون أن يكون ذلك لإبلاغ عن مرض معدٍ." },
    { ic: "⚰️", t: "خطأ طبي نتجت عنه وفاة", d: "الخطأ المهني الذي ينتج عنه وفاة أو تلف عضو تنظره الهيئة الصحية الشرعية.", ks: ["law-hp|27", "law-hp|34", "law-hp|26"], f: "أجرى الطبيب عملية جراحية للمريض وتوفي بعدها، مع وجود شبهة خطأ مهني في العلاج أو نقص في المتابعة." },
    { ic: "📸", t: "تصوير المرضى أو نشر العمليات", h: {"reg-hp|5": "يحظر على الممارس الصحي تصوير أو نشر العمليات الجراحية أو الإجراءات العلاجية ما لم تتوافر الضوابط"}, d: "لا تصوير ولا نشر إلا بموافقة خطية من المريض وموافقة المؤسسة ودون مخالفة الآداب.", ks: ["reg-hp|5"], f: "نشر الممارس الصحي في وسائل التواصل الاجتماعي مقطعاً لعملية أجراها لمريض دون موافقة خطية منه أو من المؤسسة." },
    { ic: "🧾", t: "تقرير أو إجازة مرضية غير صحيحة", h: {"law-hp|14": "تسهيل حصول المريض على أي ميزة أو فائدة مادية أو معنوية غير مستحقة", "reg-hp|14": "يحظر على الممارس الصحي إصدار تقارير غير صحيحة أو مبالغ فيها بغرض حصول المريض على إجازة مرضية"}, d: "يحظر إصدار تقارير غير صحيحة أو مبالغ فيها لحصول المريض على إجازة أو ميزة غير مستحقة.", ks: ["law-hp|14", "reg-hp|14", "law-hp|29"], f: "أصدر الطبيب إجازة مرضية لمراجع دون كشف أو مبرر طبي." },
    { ic: "👩‍⚕️", t: "فحص مريضة دون مرافقة", d: "مراعاة العادات والتقاليد واحترام كرامة المريض وحقوقه.", ks: ["law-hp|5", "reg-hp|5"], f: "كشف الطبيب على مريضة في غرفة الكشف دون وجود ممرضة أو مرافق." },
    { ic: "💉", t: "حقن تجميلية من غير طبيب أو في صالون", d: "الفيلر والبوتكس عمل طبي لا يمارسه إلا ممارس مرخص في منشأة مرخصة.", ks: ["law-hp|2", "law-hp|28", "law-phi|4"], f: "تبيّن أن عاملة غير مرخصة تجري حقن فيلر وبوتكس للمراجعات داخل صالون تجميل غير مرخص كمنشأة صحية." },
    { ic: "🧑‍⚕️", t: "مزاولة أكثر من مهنة صحية", h: {"law-hp|12": "لا يجوز للممارس الصحي مزاولة أكثر من مهنة صحية واحدة"}, d: "لا يجوز للممارس الصحي مزاولة أكثر من مهنة صحية واحدة، أو مهنة تتعارض مع المهن الصحية.", ks: ["law-hp|12"], f: "يزاول الممارس الصحي أكثر من مهنة صحية واحدة في الوقت نفسه." },
  ] },
  { h: "الصيدليات والأدوية", ic: "💊", s: "الصيدليات", items: [
    { ic: "🏪", t: "صيدلي مدير مسؤول في أكثر من منشأة", h: {"law-hp|23": "يحظر على الصيدلي أن يكون مديراً مسئولاً في أكثر من منشأة صيدلية"}, d: "يحظر على الصيدلي أن يكون مديراً مسؤولاً في أكثر من منشأة صيدلية.", ks: ["law-hp|23"], f: "يعمل الصيدلي مديراً مسؤولاً في منشأتين صيدليتين في الوقت نفسه." },
    { ic: "🧾", t: "بيع مستحضر غير مسعّر أو بسعر مخالف", d: "لا يُباع المستحضر قبل تسعيره، ولا يُعرض بسعر يختلف عن المسجل لدى الهيئة العامة للغذاء والدواء.", ks: ["law-pharm|14", "reg-pharm|13"], f: "تبيّن أن الصيدلية تبيع مستحضرات غير مسعّرة، وتعرض أحدها بسعر يختلف عن السعر المسجل لدى الهيئة." },
    { ic: "🎁", t: "منفعة من شركات الأدوية مقابل الترويج", d: "يحظر على المنشأة الصيدلية الحصول على منفعة مادية أو عينية من الشركات أو الوكلاء أو الموزعين بقصد الترويج لدواء أو منتج أو خدمة.", ks: ["reg-pharm|13"], f: "حصلت الصيدلية من شركة أدوية على منفعة مادية أو عينية مقابل ترويج دواء معين للمرضى." },
    { ic: "🧪", t: "بيع مستحضرات بالتجزئة خارج الصيدليات", d: "لا تُباع المستحضرات الصيدلانية بالتجزئة إلا في الصيدليات، إلا ما تستثنيه قائمة يصدرها الوزير.", ks: ["law-pharm|16"], f: "يبيع محل غير صيدلية مستحضرات صيدلانية بالتجزئة لا تشملها القائمة المستثناة." },
    { ic: "👨‍⚕️", t: "تشغيل صيادلة أو فنيي صيدلة دون ترخيص", d: "لا تشغّل المنشأة الصيدلية الصيادلة أو فنيي الصيدلة إلا بعد حصولهم على ترخيص مزاولة المهنة من الوزارة.", ks: ["law-pharm|10", "reg-pharm|10"], f: "تشغّل الصيدلية صيادلة وفنيي صيدلة دون ترخيص مزاولة مهنة من الوزارة." },
    { ic: "📅", t: "تأخر تجديد ترخيص الصيدلية", h: {"reg-pharm|7": "التقدم بطلب تجديد الترخيص قبل انتهاء مدته بثلاثة أشهر على الأقل"}, d: "يتقدم مالك الصيدلية بطلب التجديد قبل انتهاء الترخيص بثلاثة أشهر على الأقل.", ks: ["reg-pharm|7"], f: "لم يتقدم مالك الصيدلية بطلب تجديد الترخيص قبل انتهائه بثلاثة أشهر على الأقل." },
    { ic: "🏠", t: "فتح صيدلية دون ترخيص", d: "لا تُفتح الصيدلية إلا بعد الحصول على ترخيص من الوزارة باسم مالكها.", ks: ["law-pharm|2", "reg-pharm|2"], f: "تعمل صيدلية دون ترخيص من الوزارة باسم مالكها." },
    { ic: "📢", t: "إعلان عن مستحضرات صيدلانية دون ضوابط", d: "يخضع الإعلان عن المستحضرات الصيدلانية في أجهزة الإعلام للضوابط التي تحددها اللائحة.", ks: ["law-pharm|36"], f: "تنشر الصيدلية إعلاناً عن مستحضرات صيدلانية دون التقيد بضوابط الإعلان." },
    { ic: "📝", t: "صرف وصفة بعد تغيير محتواها دون موافقة الطبيب", h: {"law-hp|23": "مخالفة محتوى الوصفة الطبية دون موافقة الطبيب الذي اعتمدها"}, d: "لا يجوز مخالفة محتوى الوصفة دون موافقة الطبيب الذي اعتمدها، ويستوضح الصيدلي من الطبيب عند الشك في خطئها.", ks: ["law-hp|23"], f: "صرف الصيدلي دواءً بعد تغيير محتوى الوصفة دون موافقة الطبيب، رغم شكه في خطئها." },
    { ic: "📦", t: "مستحضرات بلا فواتير شراء", d: "يحظر حيازة أي كمية دون مستندات تثبت مصدر شرائها ومقاديرها ورقم التشغيلة.", ks: ["law-pharm|18", "reg-pharm|18"], f: "وُجدت في الصيدلية كميات من المستحضرات الصيدلانية دون فواتير أو مستندات تثبت مصدر شرائها." },
    { ic: "🚫", t: "مستحضر غير مسجل أو مهرّب", d: "يحظر تداول أو حيازة أي مستحضر أو مكمل أو جهاز للإتجار قبل تسجيله.", ks: ["law-pharm|19", "reg-pharm|19"], f: "تبيّن أن الصيدلية تعرض وتبيع مستحضرات ومكملات غذائية غير مسجلة لدى الجهة المختصة." },
    { ic: "🎁", t: "بيع العينات المجانية", d: "لا يجوز الإتجار في العينات، ويُطبع عليها «عينة مجانية».", ks: ["law-pharm|15", "reg-pharm|15"], f: "تبيّن أن الصيدلية تبيع عينات مجانية من المستحضرات المعدة للتعريف بالمنتج." },
    { ic: "🕰️", t: "مخالفة جدول مناوبة الصيدليات", h: {"reg-pharm|3": "يجب على الصيدليات التقيد بجدول المناوبات ليلاً ووضع ملصق على باب الصيدلية يبين أوقات المناوبة"}, d: "التقيد بجدول المناوبات ليلاً وفي العطل، مع ملصق على الباب بأوقات المناوبة.", ks: ["reg-pharm|3"], f: "لم تلتزم الصيدلية بجدول المناوبة المعتمد، ولا يوجد ملصق على بابها يبين أوقات المناوبة." },
    { ic: "🧊", t: "المواصفات الفنية للصيدلية", h: {"reg-pharm|3": "يشترط في الصيدليات توفر جميع المواصفات الفنية حسب المرفق"}, d: "ثلاجة وتكييف ورفوف ومساحة حسب المواصفات الفنية في المرفق.", ks: ["reg-pharm|3"], f: "تبيّن أن الصيدلية لا تستوفي المواصفات الفنية؛ فثلاجة حفظ الأدوية لا تعمل ولا يوجد سجل لدرجات الحرارة." },
    { ic: "🌡️", t: "ثلاجة الأدوية دون مراقبة حرارة", h: { "reg-pharm|3": "يشترط في الصيدليات توفر جميع المواصفات الفنية حسب المرفق", "pharm-a6|2": "غرفة تبريد (ثلاجة) لتخزين المواد التي تحتاج الى تبريد" }, d: "تُراقب حرارة الثلاجات المستخدمة لتخزين الأدوية باستمرار مع إنذار للارتفاع أو الانخفاض، ولا تُخزن الأدوية في باب الثلاجة.", ks: ["reg-pharm|3", "pharm-a6|2", "annex-3|368", "annex-3|160"], f: "تبيّن أن ثلاجة الأدوية في الصيدلية لا يوجد فيها مقياس حرارة ولا سجل يومي لدرجات الحرارة، وتُحفظ فيها أدوية مع مأكولات." },
    { ic: "🧴", t: "فني صيدلة يصرف وصفة دون إشراف صيدلي", h: {"law-hp|23": "لا يجوز لفني الصيدلة صرف الوصفة الطبية إلا تحت إشراف صيدلي مرخص له"}, d: "لا يجوز لفني الصيدلة صرف الوصفة الطبية إلا تحت إشراف صيدلي مرخص له.", ks: ["law-hp|23"], f: "صرف فني الصيدلة وصفة طبية دون إشراف صيدلي مرخص له." },
    { ic: "🧪", t: "إتلاف مستحضر صيدلاني بطريقة غير آمنة", h: {"reg-pharm|27": "يتم إتلاف أي مستحضر صيدلاني يتم إيقاف تداوله عن طريق شركة متخصصة في التخلص من النفايات الطبية"}, d: "يتم إتلاف أي مستحضر صيدلاني أو عشبي يتم إيقاف تداوله أو رفض تشغيله عن طريق شركة متخصصة في التخلص من النفايات الطبية.", ks: ["reg-pharm|27"], f: "أوقفت المنشأة الصيدلية تداول مستحضر، ولم تُتلفه عن طريق شركة متخصصة في التخلص من النفايات الطبية." },
  ] },
  { h: "العدوى والنفايات والتبليغ", ic: "🦠", s: "العدوى والنفايات", items: [
    { ic: "🧫", t: "عدم تطبيق برنامج مكافحة العدوى", d: "تحقق من وجود برنامج لمكافحة العدوى، والتزامه بالدليل الوطني وقرارات الوزارة.", ks: ["reg-phi|3", "law-phi|3"], f: "تبيّن أن المنشأة لا تطبق برنامجاً لمكافحة العدوى ولا تلتزم بالدليل الوطني لمكافحة العدوى." },
    { ic: "🗑️", t: "نفايات طبية بطريقة غير آمنة", h: { "reg-phi|3": "نظام التخلص الآمن من النفايات الطبية" }, d: "التخلص الآمن من النفايات الطبية عبر شركة مرخصة، حسب اللائحة الموحدة لإدارة نفايات الرعاية الصحية.", ks: ["reg-phi|3", "law-phi|3"], f: "تبيّن أن النفايات الطبية تُجمع مع النفايات العامة ولا يوجد تعاقد مع شركة مرخصة للتخلص منها." },
    { ic: "🛏️", t: "حالة حجر صحي لمرض معدٍ", d: "حالات الحجر الصحي للأمراض المعدية تُحال مباشرة إلى مستشفيات الوزارة، مع إبلاغ الجهة الصحية فوراً.", ks: ["law-phi|12", "reg-phi|12"], f: "استقبلت المنشأة حالة حجر صحي لمرض معدٍ ولم تُحلها مباشرة إلى مستشفيات الوزارة ولم تُبلغ الجهة الصحية فوراً." },
    { ic: "🧼", t: "غياب قسم التعقيم في المستشفى", d: "يجب أن يتوفر في المستشفى قسم خاص مزود بالأجهزة التي تؤمن التعقيم بطريقة آمنة (البند 13 من المادة 11)، ويجوز التعاقد مع شركة متخصصة.", ks: ["reg-phi|11"], f: "المستشفى لا يوفر قسماً خاصاً للتعقيم بأجهزة تؤمّن التعقيم بطريقة آمنة، ولم يتعاقد مع شركة متخصصة لذلك." },
    { ic: "♨️", t: "جهاز التعقيم (الأوتوكلاف) غير متوفر أو معطّل", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "جهاز التعقيم (أوتوكلاف) من التجهيزات الأساسية للعيادة، والأدوات الجراحية وأدوات الأسنان تُعقَّم بعد كل مريض.", ks: ["reg-phi|3", "annex-2|1", "annex-3|448"], f: "تبيّن أن العيادة لا يتوفر فيها جهاز تعقيم (أوتوكلاف) صالح للعمل، وأن الأدوات الجراحية تُعاد للاستخدام بعد تطهيرها بمحلول فقط دون تعقيم." },
    { ic: "🦷", t: "أدوات الأسنان لا تُعقَّم بين المرضى", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "أدوات الأسنان الجراحية «خطرة» وتتطلب تعقيماً بعد كل مريض، وتُغطى المقابض وملحقات الوحدة بحواجز تُغيَّر بعد كل استعمال.", ks: ["reg-phi|3", "annex-3|448", "annex-3|414", "annex-3|418"], f: "تبيّن أن أدوات الأسنان الجراحية تُنقع في محلول مطهر وتُستخدم لمريض آخر دون تعقيمها بالأوتوكلاف، وأن مقابض الوحدة غير مغطاة بحواجز واقية." },
    { ic: "📦", t: "رزم معقمة بلا تاريخ تعقيم أو تالفة", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "كل رزمة معقمة عليها تاريخ تعقيم، ولا تُعد معقمة إذا كان فيها تمزق أو رطوبة أو ثقب أو اتساخ، أو فُتحت وأُعيد إغلاقها.", ks: ["reg-phi|3", "annex-3|451", "annex-3|452"], f: "وُجدت رزم أدوات معقمة لا يظهر عليها تاريخ التعقيم، وبعضها ممزق أو رطب، وأخرى فُتحت ثم أُعيد إغلاقها وما زالت معدّة للاستخدام." },
    { ic: "🗄️", t: "تخزين المواد المعقمة بطريقة غير سليمة", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "مكان نظيف وجاف، والرفوف بعيدة عن الأرض (8–10 بوصات) والسقف (18 بوصة) والجدار، ولا تخزين تحت الأحواض، والأقدم تاريخاً في المقدمة.", ks: ["reg-phi|3", "annex-3|450", "annex-3|451"], f: "تُحفظ الأدوات المعقمة على الأرض وتحت حوض الغسيل في غرفة رطبة، ولا تُرتب حسب تاريخ التعقيم، ولا تُفحص سلامة رزمها دورياً." },
    { ic: "🔁", t: "إعادة استخدام أدوات الاستعمال الواحد", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "أدوات الاستعمال الواحد لا يُعاد تعقيمها ولا استخدامها، والإبر وحيدة الاستعمال معقمة ومسجلة ويُتخلص منها بعد الاستخدام.", ks: ["reg-phi|3", "annex-3|449", "annex-13|9"], f: "تبيّن أن العيادة تعيد تعقيم واستخدام أدوات مخصصة للاستعمال مرة واحدة (إبر وأطراف شفط وأدوات بلاستيكية) على أكثر من مريض." },
    { ic: "🧽", t: "عدم الفصل بين الأدوات المتسخة والنظيفة", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "تُرش الأدوات المستعملة بعد الاستخدام وتُحفظ في مكان الأدوات المتسخة المغطى، وتُنقل للتعقيم في صندوق مغطى ومؤمّن.", ks: ["reg-phi|3", "annex-3|450", "annex-3|7"], f: "تبيّن أن الأدوات المستعملة تُغسل وتُجفف في نفس مكان حفظ الأدوات المعقمة دون فصل بين المتسخ والنظيف، وتُنقل مكشوفة." },
    { ic: "🧴", t: "نقص مستلزمات نظافة اليدين", h: { "reg-phi|3": "نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى" }, d: "نظافة اليدين قبل ملامسة المريض وقبل مهام التعقيم وبعد التعرض لسوائل الجسم وبعد ملامسة المريض أو بيئته.", ks: ["reg-phi|3", "annex-3|20"], f: "لا يتوفر في غرف الكشف معقم كحولي لليدين ولا صابون ومناديل عند المغاسل، ولا يلتزم الممارسون بنظافة اليدين بين المرضى." },
    { ic: "🩺", t: "طبيب لم يبلّغ عن مرض معدٍ", h: { "reg-hp|11": "الالتزام بمعايير مكافحة العدوى وتنظم التبليغ عن الأمراض المعدية للجهات المختصة مباشرة", "law-hp|21": "الإبلاغ عن مرض سار أو معد" }, d: "على الممارس الصحي فور معاينة المريض المشتبه بإصابته بمرض معدٍ أن يبلغ الجهات الصحية المختصة مباشرة أو عبر منشأته.", ks: ["law-hp|11", "reg-hp|11", "law-hp|21"], f: "طبيب عاين مريضاً مشتبهاً بإصابته بمرض معدٍ ولم يبلغ الجهات الصحية المختصة ولا المنشأة التي يعمل بها." },
    { ic: "📣", t: "الإبلاغ عن المرض المعدي من المنشأة", d: "كل مؤسسة صحية تبلغ الوزارة بالأمراض المعدية وتلتزم بالتعليمات الوقائية المعتمدة.", ks: ["reg-phi|12", "law-phi|12", "law-phi|21"], f: "تبيّن أن المنشأة لم تُبلغ الوزارة بحالات مرضية معدية ولم تلتزم بالإجراءات الوقائية المعتمدة." },
    { ic: "🧫", t: "غياب لجنة مراقبة العدوى", d: "تلتزم المؤسسة بتطبيق نظام مكافحة العدوى والدليل الوطني لمكافحة العدوى (المادة 3 فقرة 2/3 بند 1). والدليل يُسند الوقاية ومراقبة العدوى إلى لجنة مختصة في المنشأة.", ks: ["reg-phi|3", "annex-3|1"], f: "المنشأة لا توجد فيها لجنة لمراقبة العدوى، ولا تطبق الدليل الوطني لمكافحة العدوى." },
    { ic: "🔍", t: "حوادث عدوى دون تحقيق وبائي", d: "يجب إجراء تحقيقات وبائية تتعلق بالوقاية من العدوى ومراقبة حوادثها.", ks: ["annex-3|3"], f: "وقعت حالات عدوى داخل المنشأة ولم تُجرَ عليها أي تحقيقات وبائية." },
    { ic: "📋", t: "اجتماعات مكافحة العدوى دون توثيق", d: "تُوثَّق مناقشات لجنة مراقبة العدوى وخلاصاتها وتوصياتها وقراراتها في محاضر اجتماعات.", ks: ["annex-3|5"], f: "تجتمع لجنة مكافحة العدوى بالمنشأة دون توثيق مناقشاتها وتوصياتها في محاضر." },
    { ic: "📜", t: "عدم اعتماد سياسات الوقاية من العدوى", d: "يجب إنشاء ومراجعة واعتماد كافة السياسات والإجراءات المتعلقة بالإشراف على العدوى والوقاية منها.", ks: ["annex-3|3"], f: "المنشأة لا تملك سياسات وإجراءات معتمدة للوقاية من العدوى ومكافحتها." },
    { ic: "🔗", t: "غياب التنسيق بين الأطباء والممرضين في مكافحة العدوى", d: "يوجد آلية تنسيق محددة لجميع نشاطات ضبط العدوى تشمل الأطباء والممرضين وغيرهم بحسب حجم المنشأة وتعقيدها.", ks: ["annex-3|7"], f: "لا توجد في المنشأة آلية تنسيق محددة لنشاطات ضبط العدوى تشمل الأطباء والممرضين." },
    { ic: "🌬️", t: "عدم توفير غرفة عزل سالبة الضغط", d: "يجب توفير غرفة عزل سالبة الضغط للأمراض المنقولة بالهواء، بمعدل غرفة لكل 25 سرير تنويم وبحد أدنى غرفة واحدة.", ks: ["reg-phi|11"], f: "المستشفى لا توفر غرفة عزل سالبة الضغط للأمراض المنقولة بالهواء في قسم التنويم." },
    { ic: "🚨", t: "غرفة عزل غير مكتملة في الطوارئ", h: { "reg-phi|11": "قسم الطوارئ غرفة عزل مكتملة التجهيزات" }, d: "يجب أن يتوفر في قسم الطوارئ غرفة عزل مكتملة التجهيزات.", ks: ["reg-phi|11"], f: "قسم الطوارئ في المستشفى لا يوفر غرفة عزل مكتملة التجهيزات." },
    { ic: "📝", t: "عدم إعداد تقرير الإصابة المشتبه بها بيولوجياً", d: "على الممارس فور معاينة مريض مشتبه في إصابته جنائياً أو بحادثة كيميائية أو بيولوجية أن يعد تقريراً مفصلاً يوقعه طبيبان ويعتمده المنشأة.", ks: ["reg-hp|11"], f: "عاين الطبيب مريضاً مشتبهاً بإصابته بحادثة بيولوجية ولم يعد تقريراً مفصلاً موقعاً من طبيبين." },
    { ic: "📣", t: "ممارس لا يعرف الأمراض الواجب التبليغ عنها", h: {"reg-hp|11": "على الجهة المختصة في الوزارة تحديد الأمراض المعدية التي يجب التبليغ عنها وتحديث ذلك بشكل دوري"}, d: "تحدد الجهة المختصة في الوزارة الأمراض المعدية الواجب التبليغ عنها وجهة التبليغ، ويُحدَّث ذلك دورياً ويتاح لجميع الممارسين.", ks: ["reg-hp|11", "law-hp|11"], f: "ممارس في المنشأة لا يعرف الأمراض المعدية الواجب التبليغ عنها ولا الجهة المرسل إليها التبليغ، والقائمة المعتمدة غير متاحة له." },
    { ic: "🚫", t: "رفض علاج مريض مصاب بالإيدز", h: {"law-hiv|4": "لا يجوز لأي جهة صحية الامتناع عن تقديم الرعاية الطبية اللازمة لأي مصاب بسبب إصابته"}, d: "لا يجوز رفض أي تدخل لازم للمصاب (جراحة، تخدير، تنظير، أسنان) مع اتخاذ الاحتياطات الوقائية المعتمدة.", ks: ["law-hiv|4", "law-hiv|23", "law-hiv|25"], f: "امتنعت المنشأة عن تقديم الرعاية الطبية اللازمة لمريض بسبب إصابته بفيروس نقص المناعة المكتسب (الإيدز)." },
    { ic: "🔐", t: "إفشاء بيانات مصاب بالإيدز", h: {"law-hiv|16": "على جميع العاملين في الجهات الصحية وغيرها المحافظة على سرية المعلومات الخاصة بالمصاب"}, d: "أسماء المصابين تُتداول برقم كودي، ولا تُنشر معلوماتهم أو صورهم. المخالفة تُحال للنيابة العامة.", ks: ["law-hiv|16", "law-hiv|24", "law-hiv|26"], f: "تبيّن أن المنشأة أفشت اسم مريض مصاب بالإيدز وبياناته الخاصة لغير المختصين." },
    { ic: "🧪", t: "فرض اختبار الإيدز في غير الحالات المحددة", h: {"law-hiv|9": "لا يجوز فرض اختبار الإيدز إلا في الحالات الآتية"}, d: "الاختبار الإلزامي محصور في حالات محددة (المتقدمون للكليات الصحية والكادر الصحي والعسكري، وما قبل الزواج، والحوامل).", ks: ["law-hiv|9", "law-hiv|23", "law-hiv|25"], f: "اشترطت المنشأة إجراء اختبار الإيدز على مراجع في غير الحالات المحددة نظاماً." },
    { ic: "🤱", t: "عدم فحص الحامل للإيدز", h: {"law-hiv|6": "إدراج فحص النساء الحوامل للفيروس خلال أول زيارة أثناء الحمل"}, d: "فحص الحامل في أول زيارة، وعند الولادة إن لم تُفحص، مع العلاج الوقائي لها ولوليدها.", ks: ["law-hiv|6", "law-hiv|24", "law-hiv|26"], f: "تبيّن أن المنشأة لا تُدرج فحص فيروس نقص المناعة المكتسب ضمن فحوصات الحوامل في أول زيارة أثناء الحمل." },
    { ic: "📣", t: "حالة إيدز لم تُبلَّغ أو عينة لم تُرسل للمختبر المرجعي", h: {"law-hiv|5": "على الجهات الصحية إرسال العينات المشتبه في إيجابيتها إلى المختبرات المرجعية"}, d: "العينات المشتبه بإيجابيتها تُرسل للمختبر المرجعي، والحالات المصابة تُبلَّغ للوزارة بسرية.", ks: ["law-hiv|5", "law-hiv|15"], f: "لم ترسل المنشأة عينة مشتبهاً في إيجابيتها للإيدز إلى المختبر المرجعي، ولم تبلغ الجهة المعنية في الوزارة." },
  ] },
  { h: "المنشآت والكوادر", ic: "🏥", s: "المنشآت والكوادر", items: [
    { ic: "🩺", t: "مالك العيادة غير متفرغ أو غير سعودي متخصص", h: {"law-phi|2": "يشترط في مالك العيادة أن يكون طبيباً سعودياً متخصصاً ومشرفاً عليها ومتفرغاً"}, d: "يشترط في مالك العيادة أن يكون طبيباً سعودياً متخصصاً، مشرفاً عليها ومتفرغاً لها.", ks: ["law-phi|2"], f: "مالك العيادة ليس طبيباً سعودياً متخصصاً، ولا يشرف على العيادة ولا يتفرغ لها." },
    { ic: "👔", t: "غياب المشرف المتفرغ", h: {"law-phi|2": "يجب أن يكون في كل مجمع طبي أو مختبر طبي أو مركز أشعة مشرف متفرغ تفرغاً كاملاً"}, d: "يجب أن يكون في كل مجمع طبي أو مختبر أو مركز أشعة أو مركز جراحة اليوم الواحد مشرف متفرغ تفرغاً كاملاً.", ks: ["law-phi|2"], f: "لا يوجد في المجمع الطبي أو المختبر أو مركز الأشعة أو مركز جراحة اليوم الواحد مشرف متفرغ تفرغاً كاملاً." },
    { ic: "🧑‍💼", t: "مدير طبي غير مؤهل في المستشفى", h: {"law-phi|2": "يشترط أن يكون المدير الطبي في المستشفيات طبيباً سعودياً مؤهلاً"}, d: "يشترط أن يكون المدير الطبي في المستشفيات طبيباً سعودياً مؤهلاً.", ks: ["law-phi|2"], f: "يدير المستشفى مدير طبي غير سعودي أو غير مؤهل." },
    { ic: "🛏️", t: "عدد أسرة أقل من الحد الأدنى", d: "لا يقل عدد الأسرة في المستشفى العام عن ثلاثين سريراً، وفي المستشفى ذي التخصصين عن عشرين.", ks: ["law-phi|9"], f: "عدد أسرة المستشفى العام أقل من ثلاثين سريراً." },
    { ic: "🧑‍⚕️", t: "نقص الكوادر بحسب السعة والتصنيف", d: "يلتزم المستشفى بتوفير العدد اللازم من الأطباء والصيادلة والفنيين والممرضين بحسب سعته ودرجة تصنيفه.", ks: ["law-phi|10"], f: "المستشفى لا يوفر العدد اللازم من الأطباء والصيادلة والفنيين والممرضين بحسب سعته وتصنيفه." },
    { ic: "🔬", t: "نقص التجهيزات والعزل والعناية المركزة", d: "يجب أن يجهز المستشفى بالأجهزة والمعدات اللازمة، وغرف للعزل، وسرر للعناية المركزة، وصيدلية داخلية.", ks: ["law-phi|11"], f: "المستشفى لا يوفر غرف عزل أو سرراً للعناية المركزة أو صيدلية داخلية مستوفية للشروط." },
    { ic: "💉", t: "نقص الأدوية الإسعافية في العيادة", d: "يجب أن تتوافر في العيادات والمجمعات الطبية كمية كافية من الأدوية والوسائل الإسعافية التي تحددها اللائحة.", ks: ["law-phi|13"], f: "العيادة لا تتوفر فيها الكمية الكافية من الأدوية والوسائل الإسعافية المحددة." },
    { ic: "👩‍⚕️", t: "عدم وجود استشاري لكل تخصص أو ممرض لكل عيادة", d: "يشترط للترخيص للمجمع الطبي أن يتوافر فيه استشاري في كل تخصص رئيس، وأن يخصص ممرض لكل عيادة.", ks: ["law-phi|14"], f: "المجمع الطبي لا يتوفر فيه استشاري في كل تخصص رئيس، ولا يخصص ممرض لكل عيادة." },
    { ic: "🔄", t: "تغيير النشاط أو المكان أو الملكية دون موافقة", d: "انتقال ملكية المؤسسة، أو تغيير نشاطها أو مكان ممارسته دون موافقة الوزارة يلغي الترخيص.", ks: ["law-phi|18"], f: "انتقلت ملكية المؤسسة أو تغيّر نشاطها أو مكانها دون موافقة الوزارة." },
    { ic: "📑", t: "التعاقد دون توضيح نظام العمل", d: "يجب على المؤسسة أن توضح أحكام نظام العمل ودليل الإجراءات والوصف الوظيفي لمن تريد التعاقد معه.", ks: ["law-phi|26"], f: "تعاقدت المؤسسة مع موظف دون أن توضح له أحكام نظام العمل ودليل الإجراءات والوصف الوظيفي." },
    { ic: "🎓", t: "منع الممارسين من التعليم الطبي المستمر", d: "تلتزم المؤسسة الصحية الخاصة بتمكين الممارسين الصحيين من حضور برامج التعليم الطبي المستمر في تخصصهم.", ks: ["law-phi|27"], f: "تمنع المؤسسة الصحية الخاصة ممارسيها من حضور برامج التعليم الطبي المستمر في تخصصهم." },
    { ic: "📚", t: "غياب المكتبة الطبية والدوريات", d: "تلتزم جميع المستشفيات بإيجاد مكتبة طبية داخلها، والاشتراك في الدوريات العلمية المناسبة لتخصصها.", ks: ["law-phi|28"], f: "المستشفى لا يوجد فيها مكتبة طبية، ولا يشترك في الدوريات العلمية المناسبة لتخصصه." },
    { ic: "🚑", t: "عدم الاحتفاظ بسجل الحوادث والإصابات", h: {"law-phi|30": "تحتفظ بسجل كامل عن الحوادث المرورية والإصابات"}, d: "على المؤسسة الاحتفاظ بسجل كامل عن الحوادث المرورية والإصابات، والتبليغ الفوري عن الحوادث الجنائية والوفيات.", ks: ["law-phi|30"], f: "لا تحتفظ المؤسسة بسجل كامل للحوادث المرورية والإصابات." },
    { ic: "🔁", t: "تشغيل ممارس لدى مؤسسة أخرى دون ندب", h: {"reg-phi|8": "لا يجوز للمؤسسة الصحية تشغيل الممارس الصحي الذي لديه ترخيص مزاولة مهنة على مؤسسة صحية أخرى إلا من خلال الندب"}, d: "لا يجوز تشغيل الممارس الذي لديه ترخيص على مؤسسة أخرى إلا بالندب بين المؤسسات وفق الشروط.", ks: ["reg-phi|8"], f: "تشغّل المؤسسة ممارساً لديه ترخيص على مؤسسة أخرى دون ندب نظامي." },
    { ic: "🍼", t: "عينات أو ترويج لبدائل حليب الأم في المنشأة", h: {"law-bms|13": "عدم قبول أي عينة مجانية، أو مخفضة الأسعار من حليب الأطفال الرضع وأغذيتهم", "law-bms|5": "استخدام مؤسسات الرعاية الصحية للترويج لهذه المنتجات، أو الإعلان عنها، أو عرضها، أو توزيعها", "law-bms|21": "يعاقب كل من تثبت مخالفته لأي حكم من أحكام هذا النظام من مؤسسات الرعاية الصحية الخاصة"}, d: "يحظر على المنشأة قبول عينات مجانية أو مخفضة من حليب الرضع، أو الإعلان عن بدائل حليب الأم أو عرضها أو توزيعها.", ks: ["law-bms|13", "law-bms|5", "law-bms|21"], f: "تبيّن وجود عينات مجانية من حليب الأطفال الرضع مقدمة من إحدى الشركات داخل قسم الولادة، مع ملصقات ترويجية لبدائل حليب الأم، وتوزيع العينات على الأمهات." },
    { ic: "🎁", t: "هدايا أو رعاية من شركات الحليب للعاملين", h: {"law-bms|16": "يحظر على العاملين الصحيين، وأعضاء أسرهم قبول أي مكافأة مالية أو عينية", "law-bms|17": "إلا بعد موافقة خطية من الوزارة، أو الجهة التي ينتمي إليها", "law-bms|21": "يعاقب كل من تثبت مخالفته لأي حكم من أحكام هذا النظام من مؤسسات الرعاية الصحية الخاصة أو أحد منسوبيها"}, d: "يحظر على العاملين الصحيين قبول أي مكافأة مالية أو عينية من شركات بدائل حليب الأم، ولا يستفيدون من دوراتها أو ندواتها إلا بموافقة خطية.", ks: ["law-bms|16", "law-bms|17", "law-bms|21"], f: "تبيّن قبول عدد من العاملين في قسم الأطفال هدايا من إحدى شركات حليب الرضع، وحضورهم ندوة برعايتها دون موافقة خطية." },
    { ic: "🤱", t: "عدم تشجيع الرضاعة الطبيعية أو غياب عيادة دعمها", h: {"law-bms|12": "اتخاذ التدابير الملائمة لتشجيع الرضاعة الطبيعية وحمايتها", "reg-phi|11": "توفير عيادة لدعم الرضاعة الطبيعية"}, d: "على المنشأة تشجيع الرضاعة الطبيعية وحمايتها بالمشورة والمعلومات وتدريب العاملين، ويلزم المستشفى عيادة لدعم الرضاعة الطبيعية.", ks: ["law-bms|12", "reg-phi|11", "law-bms|21"], f: "تبيّن عدم توفر عيادة لدعم الرضاعة الطبيعية في المستشفى، وعدم وجود برنامج لتقديم المشورة للأمهات وتدريب العاملين في هذا الخصوص." },
  ] },
  { h: "صلاحياتي والإجراءات", ic: "🛡️", s: "صلاحياتي", items: [
    { ic: "🛡️", t: "صلاحيات المفتش", d: "زيارة المنشأة ومرافقها ومراقبة العدوى، والاطلاع على السجلات، وسماع أقوال المسؤول، وضبط المخالفات وإعداد المحضر. لا يملك إصدار قرار الإغلاق.", ks: ["reg-phi|17", "law-phi|17", "law-pharm|35"] },
    { ic: "⛔", t: "الإغلاق أو الإيقاف التحفظي", d: "المفتش لا يقرر الإغلاق. يرفع المحضر والأدلة للجنة المختصة، واللجنة تقرر الإيقاف التحفظي أو الإغلاق فوراً.", ks: ["law-phi|23", "reg-phi|23", "reg-phi|24", "law-hp|39"] },
    { ic: "⚖️", t: "لجان المخالفات والتظلم", d: "النظر في المخالفات وتوقيع العقوبة، والتظلم خلال ستين يوماً.", ks: ["law-phi|25", "reg-phi|25", "law-hp|38"] },
  ] },
  { h: "العقوبات", ic: "⚖️", s: "العقوبات", items: [
    { ic: "🏥", t: "فتح منشأة صحية دون ترخيص", ks: ["law-phi|20"] },
    { ic: "📋", t: "مخالفة أحكام نظام المؤسسات الصحية الخاصة", ks: ["law-phi|21"] },
    { ic: "🪪", t: "مزاولة مهنة صحية دون ترخيص", ks: ["law-hp|28"] },
    { ic: "💰", t: "الدعاية والعمولات والفحص في غير الأماكن المخصصة", ks: ["law-hp|29"] },
    { ic: "📄", t: "مخالفة نظام المهن الصحية بلا نص عقوبة خاص", ks: ["law-hp|30"] },
    { ic: "🧫", t: "مخالفة أحكام مكافحة العدوى أو التبليغ", ks: ["law-phi|21", "law-hp|30"] },
    { ic: "👨‍⚕️", t: "العقوبات التأديبية للممارس الصحي", ks: ["law-hp|32"] },
    { ic: "💊", t: "مخالفات المنشآت الصيدلية", ks: ["law-pharm|37"] },
    { ic: "⚖️", t: "مخالفات نظام الوقاية من الإيدز", ks: ["law-hiv|23", "law-hiv|25", "law-hiv|24", "law-hiv|26"] },
  ] },
];
const KIT_DOC = { "law-hiv": "نظام الإيدز", "law-phi": "نظام المؤسسات", "reg-phi": "لائحة المؤسسات", "law-hp": "نظام المهن الصحية", "reg-hp": "لائحة المهن", "law-pharm": "نظام الصيدلة", "reg-pharm": "لائحة الصيدلة", "pharm-a6": "مرفق 6 للائحة الصيدلة", "pharm-a10": "مدونة التوزيع والتخزين", "law-bms": "نظام بدائل حليب الأم", "annex-3": "دليل مكافحة العدوى" };
// اسم مختصر للوثيقة في أزرار المواد؛ المرفقات تُسمّى برقمها حتى لا يظهر رقم الصفحة وحده
const kitDocName = (id) => KIT_DOC[id] || (/^annex-(\d+)$/.test(id) ? `المرفق (${+id.slice(6)})` : shortTitle(state.docs.get(id)?.title || "", 30));
let kitSec = -1;
function kitDraw() {
  const q = $("#kit-q")?.value || "", nq = qsNorm(q.trim());
  const match = (it) => !nq || qsNorm(it.t + " " + (it.d || "") + " " + (it.f || "")).includes(nq);
  $("#kit-chips").innerHTML = [`<button type="button" class="kit-chip${kitSec < 0 ? " on" : ""}" data-sec="-1">الكل <small>${KIT.reduce((n, x) => n + x.items.length, 0)}</small></button>`,
    ...KIT.map((sec, si) => `<button type="button" class="kit-chip${kitSec === si ? " on" : ""}" data-sec="${si}">${icoOf(sec.ic)} ${esc(sec.s)} <small>${sec.items.length}</small></button>`)].join("");
  let total = 0;
  const html = KIT.map((sec, si) => {
    if (kitSec >= 0 && kitSec !== si && !nq) return "";
    const its = sec.items.map((it, ii) => [it, ii]).filter(([it]) => match(it));
    if (!its.length) return ""; total += its.length;
    return `<h4 class="kit-h">${icoOf(sec.ic)} ${esc(sec.h)}</h4><div class="kit-list">${its.map(([it, ii]) => {
      const arts = it.ks.map((k) => [k, qzArt(k)]).filter(([, a]) => a);
      return `<details class="kit-it"${nq && its.length <= 3 ? " open" : ""}><summary><span class="kit-ic">${icoOf(it.ic)}</span><b>${esc(it.t)}</b><span class="kit-n">${arts.length} ${arts.length === 1 ? "مادة" : "مواد"}</span></summary>
        <div class="kit-body">${it.d ? `<p class="kit-d">${esc(it.d)}</p>` : ""}
        <div class="kit-arts">${arts.map(([k, a]) => `<button type="button" class="kit-art" data-k="${esc(k)}" data-h="${esc((it.h && it.h[k]) || it.d || it.f || it.t)}" data-c="${esc(it.f || "")}"><b>${esc(artNo(a))}</b> ${esc(kitDocName(a.docId))}</button>`).join("")}</div>
        ${it.f ? `<div class="kit-acts"><button type="button" class="kit-go primary" data-s="${si}" data-i="${ii}">✍️ كيّف هذه الحالة</button><button type="button" class="kit-cp" data-s="${si}" data-i="${ii}">📋 نسخ الواقعة</button></div>` : ""}</div></details>`; }).join("")}</div>`;
  }).join("");
  $("#kit-list-wrap").innerHTML = html || `<p class="hint kit-empty">لا توجد نتائج، جرّب كلمة أخرى، أو اسأل «حاورني».</p>`;
  $("#kit-list-wrap").querySelectorAll("details.kit-it[open]").forEach((d, i) => { if (i) d.open = false; });
  $("#kit-count").textContent = nq ? `${arNum(total)} نتيجة` : "";
}
function kitOpen() {
  $("#kit-body").innerHTML = `<div class="kit-head"><input id="kit-q" type="search" autocomplete="off" placeholder="ابحث… مثل: إسعاف، ترخيص منتهي، عينات"><span id="kit-count" class="kit-count"></span><div id="kit-chips" class="kit-chips" role="tablist"></div></div><div id="kit-list-wrap"></div>`;
  kitDraw(); $("#kit-q").addEventListener("input", kitDraw);
  if (!$("#kit").open) $("#kit").showModal();
  // شريط البحث والتصنيفات يثبت تحت شريط العنوان، لا خلفه
  const top = $("#kit .qz-top"); if (top) $("#kit").style.setProperty("--qzh", top.offsetHeight + "px");
  // التصنيف المختار سابقاً يظهر في الشريط حتى لا يُظن أن المعروض «الكل»
  const on = $("#kit-chips .kit-chip.on"); if (on && kitSec >= 0) on.scrollIntoView({ inline: "center", block: "nearest" });
}
$("#kit-open").addEventListener("click", kitOpen);

/* ---------------- الأيام الصحية: التقويم الصحي للوزارة، وسنده النظامي، وأفكار تفعيله في القطاع الصحي الخاص ---------------- */
const HD = { m: null, tab: "days", mon: 0 };
const HD_MON = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"];
// موعد اليوم في سنة معينة: بتاريخ التقويم في سنته، وبعدها بقاعدته إن كان متغيراً (ثاني خميس من مارس…)، ومدته كما هي
function hdOcc(d, y) {
  const s0 = new Date(HD.m.HD_YEAR, d[1] - 1, d[2]), e0 = new Date(HD.m.HD_YEAR + (d[3] < d[1] ? 1 : 0), d[3] - 1, d[4]), len = Math.round((e0 - s0) / 864e5);
  let s = new Date(y, d[1] - 1, d[2]); const r = d[6];
  if (r && y > HD.m.HD_YEAR) {
    if (r === "eq") { s = new Date(y, 2, 19); while (s.getDay() !== 5) s.setDate(s.getDate() - 1); }
    else if (r[2] > 0) { s = new Date(y, r[0] - 1, 1); while (s.getDay() !== r[1]) s.setDate(s.getDate() + 1); s.setDate(s.getDate() + 7 * (r[2] - 1)); }
    else { s = new Date(y, r[0], 0); while (s.getDay() !== r[1]) s.setDate(s.getDate() - 1); }
  }
  const e = new Date(s); e.setDate(e.getDate() + len); return { s, e };
}
// موعد اليوم القادم (أو الجاري): هذه السنة إن لم ينته، وإلا السنة القادمة
function hdNext(d, now = new Date()) {
  const t0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let o = hdOcc(d, t0.getFullYear() - (d[3] < d[1] ? 1 : 0));
  if (o.e < t0) o = hdOcc(d, o.s.getFullYear() + 1);
  if (o.e < t0) o = hdOcc(d, o.s.getFullYear() + 1);
  return { ...o, now: o.s <= t0 && t0 <= o.e, left: Math.round((o.s - t0) / 864e5) };
}
const hdKind = (n) => (/^الشهر|^شهر/.test(n) ? "شهر" : /^الأسبوع/.test(n) ? "أسبوع" : "يوم");
const hdDate = (x) => { const a = x.s, b = x.e, m1 = HD_MON[a.getMonth()], m2 = HD_MON[b.getMonth()]; return +a === +b ? `${a.getDate()} ${m1} ${a.getFullYear()}` : a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${m1} ${a.getFullYear()}` : `${a.getDate()} ${m1} – ${b.getDate()} ${m2} ${b.getFullYear()}`; };
const hdVar = (d) => (d[6] ? " · يُحسب تاريخه كل سنة" : d[5] ? " · تقريبي: يتأكد منه من وزارة الصحة" : "");
const hdLeft = (x) => (x.now ? "جارٍ الآن" : x.left === 1 ? "غداً" : x.left === 2 ? "بعد يومين" : x.left <= 10 ? `بعد ${x.left} أيام` : `بعد ${x.left} يوماً`);
const hdArts = (ks, h) => ks.map((k) => [k, qzArt(k)]).filter(([, a]) => a).map(([k, a]) => `<button type="button" class="kit-art" data-k="${esc(k)}" data-h="${esc(h || "")}"><b>${esc(artNo(a))}</b> ${esc(kitDocName(a.docId))}</button>`).join("");
function hdItem(d, open = false) {
  const x = hdNext(d), sp = HD.m.SPECIAL.find(([re]) => re.test(d[0]));
  return `<details class="hd-it${x.now ? " now" : ""}"${open ? " open" : ""}><summary><span class="hd-date"><b>${x.s.getDate()}</b><small>${HD_MON[x.s.getMonth()]}</small></span><span class="hd-t"><b>${esc(d[0])}</b><small>${hdKind(d[0])} · ${esc(hdDate(x))}${hdVar(d)}</small></span><span class="hd-left">${hdLeft(x)}</span></summary>
    <div class="hd-body">${sp ? `<p class="hd-sp"><b>فكرة خاصة بهذا اليوم:</b> ${esc(sp[1])}</p>${sp[2].length ? `<div class="kit-arts">${hdArts(sp[2], sp[1])}</div>` : ""}` : ""}
    <p class="hint small">${sp ? "ومعها " : ""}الأفكار العامة: ركن توعوي بمحتوى الوزارة، ورسائل الشاشات والمواعيد، ومحاضرة قصيرة، وتدريب العاملين (في تبويب «أفكار التفعيل»).</p></div></details>`;
}
function hdDraw() {
  const M = HD.m, b = $("#hd-list");
  document.querySelectorAll("#hd-tabs button").forEach((t) => t.classList.toggle("on", t.dataset.t === HD.tab));
  if (HD.tab === "basis") {
    b.innerHTML = `<p class="hd-note">${ico("info")} لا توجد مادة تُلزم منشآت القطاع الصحي الخاص بتفعيل الأيام الصحية بنصها، لكن هذه المواد تحث على التوعية والوقاية، وتضبط طريقتها:</p>
      <div class="hd-basis">${M.BASIS.map(([k, t, d, h]) => { const a = qzArt(k); return a ? `<button type="button" class="kit-art hd-b" data-k="${esc(k)}" data-h="${esc(h)}"><span class="hd-ic">${ico(/^annex/.test(k) ? "doc" : "book")}</span><span class="hd-bt"><b>${esc(t)}</b><span>${esc(d)}</span></span><span class="hd-go">${ico("back")}</span></button>` : ""; }).join("")}</div>`;
    return;
  }
  if (HD.tab === "ideas") {
    b.innerHTML = `<h4 class="kit-h hd-h">${ico("bulb")} أفكار لتفعيل الأيام الصحية في منشآت القطاع الصحي الخاص</h4>
      <div class="hd-ideas">${M.IDEAS.map(([t, d], i) => `<div class="hd-idea"><span class="hd-ic">${ico(["flag", "bell", "thermo", "users", "cap", "pill", "stetho", "archive"][i] || "check")}</span><span class="hd-bt"><b>${esc(t)}</b><span>${esc(d)}</span></span></div>`).join("")}</div>
      <h4 class="kit-h hd-h">${ico("shield")} ضوابط عند التفعيل</h4><ul class="hd-rules">${M.RULES.map((r) => `<li>${ico("check")}<span>${esc(r)}</span></li>`).join("")}</ul>
      <p class="hint small">الأفكار مقترحات للتوعية، وليست اشتراطات ترخيص؛ والملزم ما ورد في المواد (تبويب «السند النظامي»).</p>`;
    return;
  }
  const list = M.DAYS.map((d) => [d, hdNext(d)]), up = [...list].sort((p, q) => p[1].left - q[1].left).slice(0, 3);
  const mons = HD.mon ? [HD.mon] : [...new Set(M.DAYS.map((d) => d[1]))];
  b.innerHTML = `<h4 class="kit-h hd-h">${ico("clock")} القادم</h4><div class="hd-up">${up.map(([d]) => hdItem(d)).join("")}</div>
    <div class="hd-mons">${[0, ...new Set(M.DAYS.map((d) => d[1]))].map((m) => `<button type="button" class="${HD.mon === m ? "on" : ""}" data-mon="${m}">${m ? HD_MON[m - 1] : "كل الأشهر"}</button>`).join("")}</div>
    ${mons.map((m) => `<h4 class="kit-h hd-h hd-mh">${HD_MON[m - 1]}</h4><div class="kit-list">${M.DAYS.filter((d) => d[1] === m).sort((p, q) => hdNext(p).s - hdNext(q).s).map((d) => hdItem(d)).join("")}</div>`).join("")}
    <p class="hint small hd-src">المصدر: التقويم الصحي لوزارة الصحة لعام ${M.HD_YEAR}. التواريخ الثابتة تتكرر كل سنة، والمتغيرة المعروفة قاعدتها (مثل ثاني خميس من مارس) تُحسب تلقائياً، والمعلّمة «تقريبي» يتأكد منها من <a href="${M.HD_SRC}" target="_blank" rel="noopener">صفحة الأيام الصحية في موقع الوزارة</a>.</p>`;
}
async function hdOpen() {
  try { HD.m = HD.m || (await import("./healthdays.js")); } catch { return toast("تعذّر فتح الأيام الصحية."); }
  $("#hd-body").innerHTML = `<div class="kit-head"><div id="hd-tabs" class="hd-tabs" role="tablist"><button type="button" data-t="days">${ico("calendar")}<span>التقويم</span></button><button type="button" data-t="basis">${ico("scale")}<span>السند النظامي</span></button><button type="button" data-t="ideas">${ico("bulb")}<span>أفكار التفعيل</span></button></div></div><div id="hd-list"></div>`;
  hdDraw(); if (!$("#hd").open) $("#hd").showModal();
  const top = $("#hd .qz-top"); if (top) $("#hd").style.setProperty("--qzh", top.offsetHeight + "px");
}
$("#hd-open").addEventListener("click", hdOpen);
$("#hd-close").addEventListener("click", () => $("#hd").close());
$("#hd-body").addEventListener("click", (e) => {
  const t = e.target.closest("#hd-tabs button"); if (t) { HD.tab = t.dataset.t; hdDraw(); $("#hd").scrollTop = 0; return; }
  const m = e.target.closest("[data-mon]"); if (m) { HD.mon = +m.dataset.mon; hdDraw(); return; }
  const a = e.target.closest(".kit-art"); if (a) return openArticle(qzArt(a.dataset.k), null, [], a.dataset.h, a.dataset.h);
});

/* ---------------- وضع التدريب: جولة افتراضية ---------------- */
const TR = { sc: null, st: {}, cur: null, score: 0, t0: 0 };
const trShuffle = (a) => a.map((x) => [Math.random(), x]).sort((p, q) => p[0] - q[0]).map((x) => x[1]);
// المرجع: مفتاح «النظام|الرقم» (ولصفحات المرفقات عبارة تحدد الجزء الصحيح من الصفحة) وتسمية اختيارية
const trRef = (o) => (typeof o === "string" ? { k: o } : o);
const trArt = (o) => { o = trRef(o); if (!o?.k) return null; if (!o.f) return qzArt(o.k); const [d, n] = o.k.split("|"); return state.articles.find((a) => a.docId === d && String(a.num) === n && a.text.includes(o.f)) || qzArt(o.k); };
const trArtName = (o) => { o = trRef(o); if (o.lbl) return o.lbl; const a = trArt(o); return a ? `${articleLabel(a)}، ${shortTitle(state.docs.get(a.docId)?.title || "", 34)}` : o.k; };
const trId = (o) => { o = trRef(o); return o.k + (o.f ? "#" + o.f : ""); };
// المشاهد مجمّعة بالمكان: المتدرب يختار المكان، والتطبيق يختار النسخة عشوائياً (ممتثلة أو فيها مخالفات) والعنوان محايد
const TR_PLACES = [["waste", "☣️", "غرفة النفايات"], ["ster", "🧼", "غرفة التعقيم"], ["exam", "🩺", "غرفة الكشف"], ["dent", "🦷", "عيادة الأسنان"], ["pharm", "💊", "الصيدلية"], ["lab", "🧪", "المختبر"], ["er", "🚑", "الطوارئ"], ["store", "📦", "مستودع الأدوية"], ["cos", "💉", "عيادة التجميل"], ["xray", "☢️", "غرفة الأشعة"], ["ward", "🛏️", "غرفة التنويم"], ["prep", "💉", "تحضير الأدوية"], ["recep", "🧾", "الاستقبال"], ["proc", "🩹", "الإجراءات الصغرى"], ["dial", "🩸", "الغسيل الكلوي"], ["fire", "🧯", "السلامة من الحريق"], ["obs", "🤱", "جناح الولادة"], ["records", "🗂️", "السجلات الطبية"], ["env", "🌿", "صحة البيئة"]];
const trGroup = (id) => id.split("-")[0];
const trPlace = (id) => TR_PLACES.find((g) => g[0] === trGroup(id));
// أيقونات أماكن التدريب: الخطية الموحّدة نفسها في دليل الجولة
const TR_IC = { waste: "md-biohazard", ster: "md-package-check", exam: "md-stethoscope", dent: "md-tooth", pharm: "md-pill-bottle", lab: "md-microscope", er: "md-siren", store: "md-package", cos: "md-syringe", xray: "md-radiation", ward: "md-bed", prep: "md-syringe", recep: "md-folder-open", proc: "md-scalpel", dial: "md-kidney", fire: "md-fire-extinguisher", obs: "md-baby", records: "md-folder-open", env: "md-leaf" };
// البحث في أماكن التدريب: باسم المكان أو بما في مشاهده من علامات (كل كلمات البحث يجب أن تظهر)
const trKey = (x) => qsNorm(String(x).toLowerCase()).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ");
function trFilter() {
  const q = trKey($("#tr-q")?.value || "").trim(), ws = q ? q.split(" ").map((w) => w.length > 3 ? w.replace(/^ال/, "") : w) : [];
  let n = 0;
  document.querySelectorAll("#tr-body .tr-pick").forEach((b) => { const ok = ws.every((w) => b.dataset.k.includes(w)); b.hidden = !ok; if (ok) n++; });
  document.querySelectorAll("#tr-body > .hint:not(#tr-qn), #tr-body > .tr-pts").forEach((x) => { x.hidden = !!ws.length; });
  const m = $("#tr-qn"); m.hidden = !ws.length; m.textContent = !ws.length ? "" : n ? (n === 1 ? "مكان واحد يطابق البحث" : n === 2 ? "مكانان يطابقان البحث" : `${nW(n, ["", "", "أماكن", "مكاناً", "مكان"])} تطابق البحث`) : "لا يوجد مكان أو مشهد بهذه الكلمة.";
}
$("#tr-body").addEventListener("input", (e) => { if (e.target.id === "tr-q") trFilter(); });
function trHome() {
  dlgClearInner($("#train"));
  TR.sc = null; $("#tr-title").textContent = "🎯 التدريب والمحاكاة"; $("#tr-score").textContent = "";
  const best = LS.get("sanad-train-best", {});
  $("#tr-body").innerHTML = `<div class="tr-sq"><input type="search" id="tr-q" class="lib-q" placeholder="ابحث عن مكان أو مخالفة…" autocomplete="off" aria-label="البحث في أماكن التدريب"></div><p class="hint small" id="tr-qn" hidden></p>
    <p class="hint">اختر المكان، وتدخل جولة تفتيش على نسخة عشوائية منه: قد تكون ممتثلة، وقد تكون فيها مخالفات.</p>
    <details class="tr-pts"><summary><b>${icoOf("🏅")} كيف تجمع النقاط؟</b></summary><ul><li><span>نظرة أولى: هل المكان ممتثل أم توجد فيه مخالفات؟</span><em>10 نقاط</em></li><li><span>كل علامة <b>؟</b>: احكم هل هي مخالفة أو سليمة</span><em>5 نقاط</em></li><li><span>كل مخالفة: اختر المادة المنطبقة عليها</span><em>10 نقاط</em></li></ul></details>
    <div class="tr-scenes">${TR_PLACES.map(([g, ic, name]) => { const sc = SCENES.filter((s) => trGroup(s.id) === g); if (!sc.length) return "";
      const b = sc.map((s) => best[s.id]).filter((v) => v != null); const k = trKey(name + " " + sc.map((s) => s.spots.map((p) => `${p.t} ${p.see || ""}`).join(" ")).join(" "));
      return `<button type="button" class="tr-pick" data-g="${g}" data-k="${esc(k)}"><span class="chk-ic">${ico(TR_IC[g]) || ic}</span><b>${esc(name)}</b><small class="tr-sub">جولة تفتيش عشوائية</small>${b.length ? `<em class="tr-best">🏆 أفضل نتيجة ${arNum(Math.max(...b))}</em>` : ""}</button>`; }).join("")}</div>`;
}
// اختيار نسخة: ما لُعب بعد أولاً، وإلا عشوائي مع تجنّب تكرار آخر نسخة
function trPickScene(g) {
  const sc = SCENES.filter((s) => trGroup(s.id) === g), seen = LS.get("sanad-train-seen", {});
  let pool = sc.filter((s) => !seen[s.id]);
  if (!pool.length) { pool = sc.filter((s) => s.id !== LS.get("sanad-train-last", {})[g]); if (!pool.length) pool = sc; }
  return pool[Math.floor(Math.random() * pool.length)].id;
}
function trStart(id) {
  dlgClearInner($("#train")); dlgInner($("#train"), trHome, "train-list");
  TR.sc = SCENES.find((s) => s.id === id); TR.st = {}; TR.cur = null; TR.score = 0; TR.t0 = Date.now(); TR.verdict = undefined; TR.vDone = false;
  TR.sc.spots.forEach((p, i) => { if (p.bad && !trArt(p)) TR.st[i] = "skip"; });
  const seen = LS.get("sanad-train-seen", {}); seen[id] = 1; LS.set("sanad-train-seen", seen);
  const last = LS.get("sanad-train-last", {}); last[trGroup(id)] = id; LS.set("sanad-train-last", last);
  const pl = trPlace(id); $("#tr-title").textContent = pl ? `${pl[1]} ${pl[2]}: جولة تفتيش` : `${TR.sc.icon} جولة تفتيش`;
  $("#tr-body").innerHTML = ""; trDraw();
}
const trHasBad = (sc) => sc.spots.some((p) => p.bad);
// دليل المفتش للمكان: يظهر مفتوحاً في نهاية الجولة
function trGuide(g, open) {
  const G = TR_GUIDE[g], pl = TR_PLACES.find((x) => x[0] === g); if (!G) return "";
  return `<details class="tr-guide"${open ? " open" : ""}><summary>📋 دليل المفتش: ${esc(pl ? pl[2] : "")}</summary><p class="hint">${esc(G.focus)}</p><ol>${G.items.map(([t, r], j) => `<li><span>${esc(t)}</span><button type="button" class="tr-gref" data-g="${g}" data-j="${j}">📄 ${esc(trArtName(r))}</button></li>`).join("")}</ol></details>`;
}
function trDraw() {
  const sc = TR.sc, spots = sc.spots, done = spots.filter((_, i) => TR.st[i]).length;
  $("#tr-score").textContent = `⭐ ${TR.score}`;
  const body = $("#tr-body");
  if (!body.querySelector(".tr-scene")) body.innerHTML = `<div class="tr-prog"><span id="tr-n"></span><i><b id="tr-bar"></b></i></div><div class="tr-scene">${sc.svg}<div id="tr-spots"></div>${sc.note ? `<span class="tr-note">${esc(sc.note)}</span>` : ""}<button type="button" class="tr-eye" aria-pressed="false">إخفاء العلامات</button></div><div id="tr-card" class="tr-card"></div>`;
  // زر إخفاء العلامات لا معنى له في النظرة الأولى (لا علامات بعد)
  const eye = body.querySelector(".tr-eye"); if (eye) eye.hidden = TR.verdict === undefined;
  if (TR.verdict === undefined) {
    $("#tr-n").textContent = "نظرة أولى"; $("#tr-bar").style.width = "0%"; $("#tr-spots").innerHTML = "";
    $("#tr-card").innerHTML = `<div class="tr-h">النظرة الأولى</div><p>تأمّل الصورة قبل الفحص: هل المكان بوجه عام <b>ممتثل</b> أم <b>توجد فيه مخالفات</b>؟</p><p class="hint">الحكم الصحيح يعطيك <b>10 نقاط</b> تُضاف لمجموعك في النهاية.</p>
      <div class="tr-jd"><button type="button" class="tr-bad" data-tv="1">❌ توجد مخالفات</button><button type="button" class="tr-ok" data-tv="0">✓ ممتثل</button></div>`;
    return;
  }
  $("#tr-n").textContent = `فحصت ${done} من ${spots.length}`; $("#tr-bar").style.width = (done / spots.length * 100) + "%";
  $("#tr-spots").innerHTML = spots.map((p, i) => { const s = TR.st[i]; if (s === "skip") return "";
    return `<button type="button" class="tr-hs ${s ? (s.ok ? "ok" : "no") + (s.bad ? " bad" : " fine") : "q"}${TR.cur === i && !s ? " cur" : ""}" data-i="${i}" style="left:${(p.x / (sc.w || 366) * 100).toFixed(2)}%;top:${(p.y / (sc.h || 300) * 100).toFixed(2)}%" aria-label="${esc(p.t)}">${s ? (s.bad ? "!" : "✓") : "?"}</button>`; }).join("");
  // العلامة المختارة قبل الإجابة: تُكبَّر الصورة حول موضعها، وتعود طبيعية بعد الإجابة
  const scn = body.querySelector(".tr-scene"), zp = TR.cur != null && !TR.st[TR.cur] ? spots[TR.cur] : null;
  if (scn) {
    scn.classList.toggle("tr-zoom", !!zp);
    if (zp) { scn.style.setProperty("--zx", (zp.x / (sc.w || 366) * 100).toFixed(1) + "%"); scn.style.setProperty("--zy", (zp.y / (sc.h || 300) * 100).toFixed(1) + "%"); }
  }
  if (TR.cur == null) $("#tr-card").innerHTML = done === spots.length ? trSummary() : `<p class="hint tr-tip">اضغط على أي علامة <b>؟</b> في المشهد لتفحصها.</p>`;
}
// السابق: آخر علامة قبل الحالية لم تُستبعد (في كل المشاهد)، أو -1 إن لم توجد
function trPrevSpot() {
  for (let k = (TR.cur ?? 0) - 1; k >= 0; k--) if (TR.st[k] !== "skip") return k;
  return -1;
}
const trPrevBtn = () => trPrevSpot() >= 0 ? `<div class="tr-prevrow"><button type="button" class="tr-prev" id="tr-prev">▶ السابق</button></div>` : "";
function trOpenSpot(i) {
  if (dlgSteps($("#train")).at(-1)?.tag !== "train-spot") dlgInner($("#train"),()=>{TR.cur=null;trDraw();},"train-spot");
  const p = TR.sc.spots[i]; TR.cur = i; trDraw();
  const s = TR.st[i];
  if (s) return trResult(i);
  $("#tr-card").innerHTML = `${trPrevBtn()}<span class="tr-here">● النقطة المضيئة في الصورة</span><div class="tr-h">${esc(p.t)}</div><p>${esc(p.see)}</p><div class="tr-q">ما حكمك؟</div>
    <div class="tr-jd"><button type="button" class="tr-bad" data-j="1">❌ مخالفة</button><button type="button" class="tr-ok" data-j="0">✓ سليم</button></div>`;
}
function trJudge(bad) {
  const i = TR.cur, p = TR.sc.spots[i], right = bad === p.bad;
  if (right) TR.score += 5;
  if (p.bad) {
    const opts = trShuffle([p, ...(p.d || []).filter((k) => trArt(k))]); TR.opts = opts;
    $("#tr-card").innerHTML = `<div class="tr-h ${right ? "good" : "oops"}">${right ? "إجابة صحيحة، هذه مخالفة! حصلت على 5 نقاط" : "انتبه: هذه مخالفة"}</div><p>${esc(p.see)}</p><div class="tr-q">ما المادة المنطبقة؟</div>
      <div class="tr-opts">${opts.map((o, j) => `<button type="button" data-o="${j}">${esc(trArtName(o))}</button>`).join("")}</div>`;
    TR.pend = { right };
  } else { TR.st[i] = { ok: right, bad: false }; trResult(i); }
  $("#tr-score").textContent = `⭐ ${TR.score}`;
}
function trPickArt(j) {
  const i = TR.cur, p = TR.sc.spots[i], hit = trId(TR.opts[j]) === trId(p);
  if (hit) TR.score += 10;
  TR.st[i] = { ok: TR.pend.right && hit, bad: true, judged: TR.pend.right, art: hit, pick: trArtName(TR.opts[j]) };
  trResult(i);
}
function trResult(i) {
  const p = TR.sc.spots[i], s = TR.st[i]; trDraw(); TR.cur = i;
  // النتيجة صريحة: حكمك صح أو خطأ، ومادتك صح أو خطأ (ومع الخطأ تظهر الصحيحة)
  const ln = (ok, txt) => `<div class="tr-v ${ok ? "ok" : "no"}"><span>${ok ? "✓" : "✗"}</span><div>${txt}</div></div>`;
  const head = s.ok ? (p.bad ? "إجابة صحيحة بالكامل 🎉 15 نقطة" : "إجابة صحيحة 🎉 5 نقاط") : (p.bad && (s.judged || s.art)) ? "إجابة صحيحة جزئياً" : "إجابة خاطئة";
  const verdict = !p.bad
    ? ln(s.ok, s.ok ? "حكمك: <b>سليم</b>، صحيح" : "خطأ، والصحيح أنها <b>سليمة</b>")
    : ln(s.judged, s.judged ? "حكمك: <b>مخالفة</b>، صحيح (5 نقاط)" : "خطأ، والصحيح أنها <b>مخالفة</b>")
      + ln(s.art, s.art ? `المادة: <b>${esc(s.pick || trArtName(p))}</b>، صحيحة (10 نقاط)` : `اخترت: <b>${esc(s.pick || "")}</b>، خطأ<br>والصحيحة: <b>${esc(trArtName(p))}</b>`);
  $("#tr-card").innerHTML = `${trPrevBtn()}<div class="tr-h ${s.ok ? "good" : "oops"}">${head}</div>${verdict}<p>${esc(p.see)}</p>
    ${p.info ? `<div class="tr-info"><b>💡 المعلومة</b>${esc(p.info)}</div>` : ""}
    ${p.k && trArt(p) ? `<button type="button" class="tr-art" data-i="${i}">📄 ${p.bad ? "" : "المرجع: "}${esc(trArtName(p))}</button>` : ""}
    ${p.bad ? trPath(p) : ""}
    <div class="tr-nav"><button type="button" class="primary" id="tr-next">${TR.sc.spots.every((_, j) => TR.st[j]) ? "النتيجة" : "النقطة التالية"}</button></div>`;
}
// مسار الإجراء والإثبات للمخالفة: من لوائح التفتيش نصاً، ومن سياسة الالتزام إن أضافها المستخدم للمكتبة (pol: أرقام الإجراءات فقط)
const TR_SRC = {
  note: { pol: ["211.1", "211.7"], t: "الملاحظة والإنذار والتعهد بالتصحيح", n: "سياسة الالتزام 211.1 و211.7" },
  risk: { pol: ["211.4", "211.5"], t: "إذا كانت المخالفة تمثل خطراً على سلامة المرضى", n: "سياسة الالتزام 211.4 و211.5" },
  r24: { pol: ["1.25"], t: "محضر التفتيش الذي يتطلب إجراءً تحفظياً", n: "سياسة الالتزام 1.25" },
  grave: { pol: ["211.6"], t: "المخالفات الجنائية أو الجسيمة", n: "سياسة الالتزام 211.6" },
  hp28: { pol: ["2.1"], t: "محضر ضبط مخالفات المادة الثامنة والعشرين", n: "سياسة الالتزام 2.1" },
  tasn: { pol: ["1.40"], t: "تسنيد الملاحظات", n: "سياسة الالتزام 1.40" },
  rec: { k: "reg-phi|17", f: "الاطلاع على السجلات", n: "لائحة المؤسسات م3/17" },
  recPh: { k: "reg-pharm|35", f: "الاطلاع على السجلات", n: "لائحة المنشآت الصيدلانية م3/35" },
  say: { pol: ["1.41"], t: "محضر الإفادة", n: "سياسة الالتزام 1.41" },
  tahr: { pol: ["1.44"], t: "التحريز", n: "سياسة الالتزام 1.44" },
  ph35: { k: "reg-pharm|35", f: "يعد عضو التفتيش محضر", n: "لائحة المنشآت الصيدلانية م3/35 (د)" },
};
const trSrcArt = (r) => (r.pol ? polArt(r.pol) : trArt(r));
// إجراءات تحصيل الغرامة في الحاسبة: من سياسة الالتزام إن أضافها المستخدم، وإلا التنويه
const FN_POL = [["تحصيل الغرامة والإنذار النهائي وإيقاف الخدمات", ["4.2", "4.4", "4.5"], "4/2، 4/4، 4/5، 4/6"], ["التقسيط", ["204"], "الإجراء 204"], ["الإعفاء", ["205"], "الإجراء 205"]];
function fnPolDraw() {
  const box = $("#fn-pol"); if (!box) return;
  box.innerHTML = polDoc() ? FN_POL.map(([t, s, n], i) => `<b>${t}</b> <button type="button" class="link-btn" data-fnpol="${i}">📄 سياسة الالتزام ${n}</button>`).join("<br>") : `<span class="hint">${POL_NOTE.replace("خطوات الإجراء والإثبات", "إجراءات تحصيل الغرامة وتقسيطها والإعفاء منها")}</span>`;
}
document.querySelector(".fn-proc")?.addEventListener("toggle", (e) => { if (e.target.open) fnPolDraw(); });
$("#fn-pol")?.addEventListener("click", (e) => { const b = e.target.closest("[data-fnpol]"); if (!b) return; const r = FN_POL[+b.dataset.fnpol], a = polArt(r[1]); if (a) openArticle(a, null, [], r[1][0]); });
function trPath(p) {
  const a = trArt(p); if (!a) return "";
  // مرفقات اللائحة التنفيذية لنظام المؤسسات الصحية الخاصة جزء منها، فتأخذ عقوبة م21
  const annex = /^annex-/.test(a.docId) && /المؤسسات الصحية الخاصة/.test(state.docs.get(a.docId)?.ref || "");
  const pen = sheetPenalty(annex ? { ...a, docId: "reg-phi", num: 3 } : a, "");
  // الصيدليات تخضع لنظام المنشآت الصيدلانية، فإجراء الإنذار (211) الخاص بالمؤسسات الصحية الخاصة لا يُعرض لها
  const pharm = pen?.v.id === "pharm37" || /^pharm/.test(TR.sc?.id || ""), h28 = pen?.v.id === "hp28";
  const src = (key) => { const r = key && TR_SRC[key]; return r && trSrcArt(r) ? ` <button type="button" class="tr-src" data-s="${key}">📄 ${esc(r.n)}</button>` : ""; };
  const li = (txt, key, on) => `<li${on ? ' class="on"' : ""}>${txt}${src(key)}</li>`;
  const pol = !!polDoc(), pli = (key, on) => (pol ? li(`<b>${esc(TR_SRC[key].t)}</b>`, key, on) : "");
  const facts = p.see + " " + (p.info || "");
  const steps = (h28 ? li("<b>مخالفة جزائية (م28 من نظام مزاولة المهن):</b> يُضبط مرتكبها ويُحال إلى النيابة العامة.", null, true) + pli("hp28") : "")
    + (pharm ? li("يعد عضو التفتيش محضراً يثبت فيه الملاحظات والمخالفات، ويرفق به الوثائق التي يحصل عليها، ويثبت الزيارة في سجل الصيدلية قبل إحالتها إلى لجنة المخالفات.", "ph35", !h28)
      : pli("note", !h28) + pli("risk") + pli("r24") + pli("grave", h28));
  const proof = pli("tasn")
    + (/سجل/.test(facts) ? li("الاطلاع على السجلات.", pharm ? "recPh" : "rec") : "")
    + (!pharm ? pli("say") : "")
    + (/دوا|أدوي|ادوي|مستلزم|أدوات|ادوات|منته|مستحضر|رزم|إبر|ابر/.test(facts) ? pli("tahr") : "");
  const penTxt = pen ? `${esc(pen.v.src)}: ${esc(pen.lbl)} ${esc(pen.amt)}${pen.notes.length ? "، " + pen.notes.map(esc).join("، ") : ""}${annex ? " (المرفق جزء من اللائحة التنفيذية للنظام)" : ""}` : "المرجع لا يتضمن نص عقوبة، فتُسنَد الملاحظة على المادة النظامية المرتبطة بالمعيار.";
  return `<details class="tr-path"><summary>⚖️ مسار الإجراء والإثبات</summary>
    <div class="tr-q">المسار</div>${steps ? `<ul>${steps}</ul>` : ""}${pol ? "" : `<p class="hint">${POL_NOTE}</p>`}
    <div class="tr-q">العقوبة</div><p>${penTxt}</p>
    ${proof ? `<div class="tr-q">الإثبات</div><ul>${proof}</ul>` : ""}
    <p class="hint">تقدير الخطر والجسامة للمفتش ولجنة المخالفات. التطبيق لا يصنّف المخالفة من عنده.</p></details>`;
}
function trSummary() {
  const spots = TR.sc.spots, n = spots.filter((_, i) => TR.st[i] !== "skip"), ok = n.filter((p) => TR.st[spots.indexOf(p)].ok).length;
  const max = n.reduce((a, p) => a + (p.bad ? 15 : 5), 0) + 10, sec = Math.round((Date.now() - TR.t0) / 1000);
  const truth = trHasBad(TR.sc), vOk = TR.verdict === truth;
  // نقاط النظرة الأولى تُضاف في النهاية فقط، حتى لا يكشف العدّاد الحكم الصحيح مبكراً
  if (vOk && !TR.vDone) { TR.score += 10; $("#tr-score").textContent = `⭐ ${TR.score}`; } TR.vDone = true;
  const best = LS.get("sanad-train-best", {}); const nb = best[TR.sc.id] == null || TR.score > best[TR.sc.id];
  if (nb) { best[TR.sc.id] = TR.score; LS.set("sanad-train-best", best); }
  const miss = n.filter((p) => !TR.st[spots.indexOf(p)].ok && trArt(p));
  const wrongOk = n.filter((p) => !p.bad && !TR.st[spots.indexOf(p)].ok).length;
  const vLine = `<div class="tr-v ${vOk ? "ok" : "no"}"><span>${vOk ? "✓" : "✗"}</span><div>نظرتك الأولى: <b>${TR.verdict ? "توجد مخالفات" : "ممتثل"}</b>، ${vOk ? "صحيح، وحصلت على 10 نقاط" : `خطأ، والمكان ${truth ? "<b>توجد فيه مخالفات</b>" : "<b>ممتثل</b>"}`}</div></div>`;
  return `<div class="tr-sum"><div class="tr-big">⭐ ${TR.score} <small>من ${max}</small></div>${vLine}${!truth ? `<p class="hint">هذه نسخة ممتثلة للاشتراطات، استخدمها مرجعاً لشكل المكان الصحيح.</p>` : ""}<p>${ok} من ${n.length} صحيحة بالكامل، في ${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")} دقيقة${nb ? " · 🏆 أفضل نتيجة لك" : ""}</p>
    ${miss.length ? `<div class="tr-q">راجع هذه المواد:</div>${miss.map((p) => `<button type="button" class="tr-art" data-i="${spots.indexOf(p)}">📄 ${esc(p.t)}: ${esc(trArtName(p))}</button>`).join("")}` : ok === n.length ? "<p>لم يفتك شيء، عمل مفتش محترف 👏</p>" : ""}${wrongOk ? `<p class="hint">حكمت على ${wrongOk} ${wrongOk === 1 ? "نقطة سليمة" : "نقاط سليمة"} بأنها مخالفة. المفتش الدقيق يعرف السليم كما يعرف المخالف.</p>` : ""}
    ${trGuide(trGroup(TR.sc.id), true)}
    <div class="tr-nav"><button type="button" id="tr-again">أعد الجولة</button><button type="button" id="tr-other">نسخة أخرى</button><button type="button" class="primary" id="tr-home">مكان آخر</button></div></div>`;
}
$("#tr-open").addEventListener("click", () => { trHome(); $("#train").showModal(); });
$("#tr-close").addEventListener("click", () => $("#train").close());
$("#tr-body").addEventListener("click", (e) => {
  const t = e.target;
  const pk = t.closest(".tr-pick"); if (pk) return trStart(pk.dataset.s || trPickScene(pk.dataset.g));
  const vd = t.closest("[data-tv]"); if (vd && TR.verdict === undefined) { TR.verdict = vd.dataset.tv === "1"; return trDraw(); }
  const gr = t.closest(".tr-gref"); if (gr) { const r = TR_GUIDE[gr.dataset.g].items[+gr.dataset.j][1], a = trArt(r); return a && openArticle(a, null, [], r.f, false, true); }
  const eye = t.closest(".tr-eye"); if (eye) { const on = eye.closest(".tr-scene").classList.toggle("tr-hide"); eye.setAttribute("aria-pressed", on); eye.textContent = on ? "إظهار العلامات" : "إخفاء العلامات"; return; }
  const hs = t.closest(".tr-hs"); if (hs) return trOpenSpot(+hs.dataset.i);
  const jd = t.closest("[data-j]"); if (jd) return trJudge(jd.dataset.j === "1");
  const op = t.closest(".tr-opts [data-o]"); if (op) return trPickArt(+op.dataset.o);
  const sr = t.closest(".tr-src"); if (sr) { const r = TR_SRC[sr.dataset.s], a = trSrcArt(r); return a && openArticle(a, null, [], r.f || r.pol?.[0], false, !!r.f); }
  const ar = t.closest(".tr-art"); if (ar) { const p = TR.sc.spots[+ar.dataset.i], a = trArt(p); return a && openArticle(a, null, [], p.f, p.see || false, true); }
  if (t.closest("#tr-next")) { const spots = TR.sc.spots, nx = spots.findIndex((_, j) => !TR.st[j]), last=TR.cur; if(nx<0&&last!=null)dlgInner($("#train"),()=>trOpenSpot(last),"train-summary"); TR.cur = null; if (nx >= 0) { trOpenSpot(nx); return document.querySelector(".tr-scene")?.scrollIntoView({ behavior: "smooth", block: "start" }); } return trDraw(); }
  if (t.closest("#tr-prev")) { const pv = trPrevSpot(); if (pv >= 0) { TR.cur = null; trOpenSpot(pv); return document.querySelector(".tr-scene")?.scrollIntoView({ behavior: "smooth", block: "start" }); } return; }
  if (t.closest("#tr-again")) return trStart(TR.sc.id);
  if (t.closest("#tr-other")) return trStart(trPickScene(trGroup(TR.sc.id)));
  if (t.closest("#tr-home")) return trHome();
});

/* ---------------- الكاميرا الذكية: قراءة الترخيص ---------------- */
// المواد بحسب نوع الترخيص: المنشأة (تجديد الترخيص وشرطه)، الصيدلية (الترخيص ومدته)، الممارس (الترخيص ومدته)
const CAM_ARTS = { fac: ["reg-phi|19", "law-phi|4"], pharm: ["law-pharm|2", "law-pharm|7"], hp: ["law-hp|2", "law-hp|3"] };
const CAM_FACT = { fac: "منشأة صحية تعمل بعد انتهاء ترخيصها", pharm: "صيدلية تعمل بعد انتهاء ترخيصها", hp: "ممارس صحي يزاول المهنة بعد انتهاء ترخيصه" };
const CAM = { kind: "fac", cal: "h" };
const toLatin = (s) => String(s).replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));
// اليوم بالتقويمين كأرقام [سنة، شهر، يوم] للمقارنة المباشرة بتاريخ الترخيص
function todayParts(cal) {
  const f = new Intl.DateTimeFormat(cal === "h" ? "en-u-ca-islamic-umalqura-nu-latn" : "en-u-ca-gregory-nu-latn", { year: "numeric", month: "numeric", day: "numeric" });
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return [parseInt(p.year), +p.month, +p.day];
}
// التاريخ بأي ترتيب (يوم/شهر/سنة أو سنة/شهر/يوم) → [سنة، شهر، يوم] وتقويمه حسب السنة
function parseDate(s) {
  const m = toLatin(s).match(/(\d{1,4})\s*[\/\-.]\s*(\d{1,2})\s*[\/\-.]\s*(\d{1,4})/); if (!m) return null;
  let [y, mo, d] = m[1].length === 4 ? [+m[1], +m[2], +m[3]] : [+m[3], +m[2], +m[1]];
  if (mo > 12 || d > 31 || mo < 1 || d < 1) return null;
  const cal = y >= 1300 && y < 1600 ? "h" : y >= 1900 && y < 2200 ? "g" : null;
  return cal ? { y, mo, d, cal, raw: m[0] } : null;
}
// يقرأ من نص الترخيص: الرقم، وتاريخ الانتهاء (بجوار كلمة الانتهاء أو أحدث تاريخ)، والنوع
function camParse(text) {
  const t = toLatin(text).replace(/\s+/g, " ");
  const kind = /ممارس|مهني|تصنيف|الهيئة السعودية للتخصصات|المسمى المهني/.test(t) ? "hp" : /صيدل/.test(t) ? "pharm" : /مؤسس|منشأ|منشا|عياد|مجمع|مستشف|مستوصف|مختبر|مركز/.test(t) ? "fac" : null;
  const no = (t.match(/(?:رقم\s*(?:الترخيص|الرخصة|الرخصه|الترخيص المهني|التسجيل))\s*[:：]?\s*([0-9][0-9\-\/]{3,})/) || [])[1] || "";
  const dates = [...t.matchAll(/\d{1,4}\s*[\/\-.]\s*\d{1,2}\s*[\/\-.]\s*\d{1,4}/g)].map((m) => ({ ...parseDate(m[0]), at: m.index })).filter((x) => x.y);
  const kw = [...t.matchAll(/انتهاء|ينتهي|تنتهي|الانتهاء|صالح(?:ة)? (?:حتى|لغاية)|صلاحية|نهاية/g)].map((m) => m.index);
  let exp = null;
  if (kw.length && dates.length) exp = dates.map((d) => ({ d, dist: Math.min(...kw.map((k) => (d.at > k ? d.at - k : (k - d.at) * 3))) })).sort((a, b) => a.dist - b.dist)[0].d;
  if (!exp && dates.length) exp = dates.slice().sort((a, b) => (a.cal === b.cal ? b.y - a.y || b.mo - a.mo || b.d - a.d : a.cal === "h" ? -1 : 1))[0];
  return { kind, no, exp, n: dates.length };
}
// الفرق بالأيام بين تاريخ الانتهاء واليوم بالتقويم نفسه (تقريبي للهجري: شهر = 29.5 يوم)
function daysLeft(e) {
  const [y, m, d] = todayParts(e.cal);
  if (e.cal === "g") return Math.round((Date.UTC(e.y, e.mo - 1, e.d) - Date.UTC(y, m - 1, d)) / 864e5);
  return Math.round(((e.y - y) * 12 + (e.mo - m)) * 29.53 + (e.d - d));
}
function camRender() {
  for (const b of document.querySelectorAll("#cam-kind button")) b.classList.toggle("on", b.dataset.v === CAM.kind);
  for (const b of document.querySelectorAll("#cam-cal button")) b.classList.toggle("on", b.dataset.v === CAM.cal);
  const v = $("#cam-date").value.trim(), box = $("#cam-res");
  if (!v) { box.innerHTML = ""; return; }
  const p = parseDate(v);
  if (!p) { box.innerHTML = `<div class="cam-st warn">لم أفهم التاريخ، اكتبه بالشكل 1447/05/20</div>`; return; }
  if (p.cal !== CAM.cal) { CAM.cal = p.cal; for (const b of document.querySelectorAll("#cam-cal button")) b.classList.toggle("on", b.dataset.v === CAM.cal); }
  const left = daysLeft(p), sfx = p.cal === "h" ? "هـ" : "م", date = `${p.y}/${String(p.mo).padStart(2, "0")}/${String(p.d).padStart(2, "0")}${sfx}`;
  const st = left < 0 ? { c: "bad", t: "منتهٍ", s: `انتهى في ${date}، منذ ${nW(-left, ["يوم واحد", "يومين", "أيام", "يوماً", "يوم"])} تقريباً` }
    : left <= 90 ? { c: "warn", t: "سارٍ، قارب الانتهاء", s: `ينتهي في ${date}، المتبقي ${nW(left, ["يوم واحد", "يومان", "أيام", "يوماً", "يوم"])}${CAM.kind === "fac" ? "، ويجب التقدم بطلب التجديد قبل الانتهاء بثلاثة أشهر على الأقل (اللائحة م19)" : ""}` }
    : { c: "ok", t: "سارٍ", s: `ينتهي في ${date}، المتبقي ${nW(left, ["يوم واحد", "يومان", "أيام", "يوماً", "يوم"])}` };
  const arts = CAM_ARTS[CAM.kind].map((k) => qzArt(k)).filter(Boolean);
  box.innerHTML = `<div class="cam-st ${st.c}"><b>${st.t}</b><span>${esc(st.s)}</span>${$("#cam-no").value.trim() ? `<small>رقم الترخيص: ${esc($("#cam-no").value.trim())}</small>` : ""}</div>
    ${left < 0 || left <= 90 ? `<div class="cam-arts">${arts.map((a) => `<button type="button" class="cam-art" data-k="${a.docId}|${a.num}">${esc(articleLabel(a))}، ${esc(shortTitle(state.docs.get(a.docId)?.title || ""))}</button>`).join("")}</div>` : ""}
    ${left < 0 ? `<button type="button" id="cam-go" class="primary cam-go">أضف للتكييف كمخالفة</button>` : ""}
    <p class="hint">التحقق النهائي من سريان الترخيص يكون من الأنظمة الرسمية للوزارة، هذه قراءة مساعدة من الصورة.</p>`;
}
async function camRead(file) {
  if (!file) return;
  $("#cam-prev").hidden = false; $("#cam-prev").innerHTML = `<img alt="صورة الترخيص" src="${URL.createObjectURL(file)}">`;
  const pg = $("#cam-prog"); pg.hidden = false; pg.textContent = "جاري قراءة الصورة… (تستغرق المرة الأولى وقتاً أطول)";
  try {
    const ocr = await import("./ocr.js");
    const text = await ocr.ocrImageFile(file, (m) => { if (m?.progress != null && m.status) pg.textContent = `جاري القراءة… ${Math.round(m.progress * 100)}%`; });
    const r = camParse(text);
    if (r.kind) CAM.kind = r.kind;
    if (r.no) $("#cam-no").value = r.no;
    if (r.exp) { $("#cam-date").value = `${r.exp.y}/${String(r.exp.mo).padStart(2, "0")}/${String(r.exp.d).padStart(2, "0")}`; CAM.cal = r.exp.cal; }
    pg.textContent = r.exp ? "تمت القراءة، راجع البيانات في الأسفل وصحّحها إن لزم" : "تعذّرت قراءة تاريخ الانتهاء، اكتبه يدوياً في الأسفل";
  } catch (e) { pg.textContent = "تعذّرت قراءة الصورة: " + (e?.message || e) + "، اكتب التاريخ يدوياً"; }
  camRender();
}
$("#cam-open").addEventListener("click", () => { $("#cam").showModal(); camRender(); });
// الكاميرا الذكية مخفية افتراضياً، وتظهر في الرئيسية من الإعدادات ← أدوات إضافية
const camShow = (on) => { $("#cam-open").hidden = !on; $("#tool-cam").checked = on; };
camShow(LS.get("sanad-tool-cam", false) === true);
$("#tool-cam").addEventListener("change", (e) => { LS.set("sanad-tool-cam", e.target.checked); camShow(e.target.checked); toast(e.target.checked ? "ظهرت الكاميرا الذكية في الرئيسية" : "أُخفيت الكاميرا الذكية من الرئيسية"); });
$("#cam-close").addEventListener("click", () => $("#cam").close());
for (const id of ["#cam-file", "#cam-pick"]) $(id).addEventListener("change", (e) => { camRead(e.target.files[0]); e.target.value = ""; });
$("#cam-kind").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { CAM.kind = b.dataset.v; camRender(); } });
$("#cam-cal").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; CAM.cal = b.dataset.v; const p = parseDate($("#cam-date").value); if (p && p.cal !== CAM.cal) toast(CAM.cal === "h" ? "اكتب التاريخ الهجري (مثل 1447/05/20)" : "اكتب التاريخ الميلادي (مثل 2026/05/20)"); camRender(); });
$("#cam-date").addEventListener("input", camRender);
$("#cam-no").addEventListener("input", camRender);
$("#cam-res").addEventListener("click", (e) => {
  const a = e.target.closest(".cam-art"); if (a) return openArticle(qzArt(a.dataset.k));
  if (e.target.closest("#cam-go")) {
    const no = $("#cam-no").value.trim(), fact = CAM_FACT[CAM.kind] + ` (تاريخ الانتهاء ${$("#cam-date").value.trim()}${no ? "، رقم الترخيص " + no : ""})`;
    showAfterDialogs("tayyeef"); $("#facts").value = fact; runSearch(fact); showClassification(fact);
    $("#results-wrap").hidden = false; selectOnly(CAM_ARTS[CAM.kind]); $("#results-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
    toast("أُضيفت الواقعة ومواد الترخيص إلى التكييف");
  }
});
$("#kit-close").addEventListener("click", () => $("#kit").close());
$("#kit-body").addEventListener("toggle", (e) => {
  const d = e.target; if (!d.matches || !d.matches("details.kit-it") || !d.open) return;
  $("#kit-body").querySelectorAll("details.kit-it[open]").forEach((o) => { if (o !== d) o.open = false; });
}, true);
$("#kit-body").addEventListener("click", (e) => {
  const a = e.target.closest(".kit-art"); if (a) return openArticle(qzArt(a.dataset.k), null, [], a.dataset.h, a.dataset.c || a.dataset.h);
  const c = e.target.closest(".kit-chip");
  if (c) { kitSec = +c.dataset.sec; if ($("#kit-q").value) $("#kit-q").value = ""; kitDraw(); $("#kit-body").closest("dialog").scrollTop = 0; return c.scrollIntoView({ inline: "center", block: "nearest" }); }
  const cp = e.target.closest(".kit-cp"); if (cp) return copyText(KIT[+cp.dataset.s].items[+cp.dataset.i].f, "تم نسخ الواقعة");
  const g = e.target.closest(".kit-go"); if (!g) return;
  const it = KIT[+g.dataset.s].items[+g.dataset.i];
  const fac = $("#ty-fac").value.trim();
  $("#facts").value = (fac ? `المنشأة: «${fac}». ` : "") + it.f;
  showAfterDialogs("tayyeef"); $("#btn-search").click();
  selectOnly(it.ks, it.h); toast("✅ حدّدت لك مواد الحالة، راجعها، وعدّل الواقعة إن احتجت، ثم أنشئ المذكرة", 4500);
});

/* ---------------- «حاورني»: محادثة بدون إنترنت ---------------- */
const CH = { log: [], last: null, list: [], idx: 0, q: "" };
const chFacts = () => (CH.qf && CH.qf.q === CH.q ? CH.qf.f : CH.q);
const chBox = () => $("#ch-log");
function chAdd(who, html, chips) {
  const el = document.createElement("div"); el.className = "ch-msg " + who;
  const chip = (c) => typeof c === "string" ? `<button type="button" data-q="${esc(c)}">${esc(c)}</button>` : `<button type="button" class="${c.nav ? "ch-nav" : "ch-opt"}" data-m="${esc(c.m)}">${esc(c.t)}</button>`;
  const main = (chips || []).filter((c) => !c?.nav), nav = (chips || []).filter((c) => c?.nav);
  el.innerHTML = `<div class="ch-b">${html}</div>` + (main.length ? `<div class="ch-chips${main.some((c) => typeof c !== "string") ? " ch-menu" : ""}">${main.map(chip).join("")}</div>` : "")
    + (nav.length ? `<div class="ch-chips ch-navrow">${nav.map(chip).join("")}</div>` : "");
  chBox().appendChild(el);
  // رسالة أطول من الشاشة (مثل قائمة الخيارات): يظهر أولها لا آخرها
  requestAnimationFrame(() => { const b = chBox(), top = el.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 8; b.scrollTop = el.offsetHeight > b.clientHeight - 16 ? top : b.scrollHeight; });
  return el;
}
const chText = (t) => esc(t).replace(/\n/g, "<br>");
// جواب المادة: عنوانها، والفقرة المنطبقة فقط، وسطر العقوبة، وأزرار المتابعة
function chBody(o) {
  const a = o.a, pen = sheetPenalty(a, `${CH.ctx || ""} ${CH.q}`);
  // مقتطف مُتحقَّق (من القائمة الموجّهة) يُعرض كما هو مع الكلمات الإنجليزية لأسماء الأجهزة
  let ex = o.sent?.v ? o.sent.x : qsTidy(o.sent?.x || (o.clause ? o.clause.text : relevantExcerpt(a.text, CH.q, 1)), o.sent ? 340 : 260);
  // جملة قصيرة مبتورة («يلتزم من ارتكبه بالتعويض») لا تكفي وحدها: يُعرض مطلع المادة الذي يحمل الحكم
  if (!o.sent && ex.length < 70 && a.text.length > ex.length) ex = qsTidy(a.text, 260);
  const annex = /^annex/.test(a.docId), base = a.docId === "annex-3" || a.docId === "annex-4" ? "المادة 3 من لائحة المؤسسات" : null;
  return { pen, annex, base, html: `<p class="ch-ex">${highlight(esc(ex), tokenize(CH.q).filter((w) => w.length >= 3))}</p>
    ${pen ? `<div class="ch-pen">⚖️ ${esc(pen.lbl)}: <b>${esc(pen.amt)}</b>${PEN_ALT.has(pen.v?.id) && pen.notes[0] ? "، " + esc(pen.notes[0]) : ""}</div>` : annex ? `<p class="ch-note">📎 مرفق فني: يُستشهد به مع مادة النظام أو اللائحة${base ? " (لائحة المؤسسات م3)" : ""}.</p>` : ""}
    <div class="ch-acts"><button type="button" data-a="full">النص</button><button type="button" data-a="sheet">الورقة</button>${origUrl(a) ? `<button type="button" data-a="orig">الأصل</button>` : ""}<button type="button" data-a="tay">للتكييف</button></div>` };
}
// مواد أخرى تُفتح داخل المربع نفسه: فتح واحدة يطوي المفتوحة قبلها
function chRelList(items, label) {
  const short = (a) => state.docs.get(a.docId)?.title.replace(/^المرفق \((\d+)\):.*/, "المرفق $1").replace(/^اللائحة التنفيذية لنظام/, "لائحة").slice(0, 34) || "";
  return items.length ? `<div class="ch-rel"><small>${label}</small>${items.map(({ x, i }) => `<div class="ch-ri"><button type="button" class="ch-rh" data-i="${i}" aria-expanded="false">${esc(articleLabel(x.a))} <span>${esc(short(x.a))}</span></button><div class="ch-rb" hidden></div></div>`).join("")}</div>` : "";
}
function chWire(el, o0) {
  el.addEventListener("click", (e) => {
    const act = e.target.closest(".ch-acts button");
    if (act) { const ri = act.closest(".ch-ri"); return chDo(act.dataset.a, ri ? CH.list[+ri.querySelector(".ch-rh").dataset.i] : o0); }
    const h = e.target.closest(".ch-rh"); if (!h) return;
    const ri = h.closest(".ch-ri"), body = ri.querySelector(".ch-rb"), open = h.getAttribute("aria-expanded") === "true";
    el.querySelectorAll(".ch-rh[aria-expanded=true]").forEach((x) => { x.setAttribute("aria-expanded", "false"); x.closest(".ch-ri").querySelector(".ch-rb").hidden = true; });
    if (open) { CH.last = o0; return; }
    const o = CH.list[+h.dataset.i]; if (!o) return;
    CH.idx = +h.dataset.i; CH.last = o;
    body.innerHTML = chBody(o).html; body.hidden = false; h.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => ri.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  });
}
function chArticle(o, intro, nav) {
  const a = o.a, d = state.docs.get(a.docId), t = d?.title || "";
  const { pen, annex, base, html } = chBody(o);
  CH.last = o;
  // العنوان: رقم المادة/البند بخط واضح، واسم النظام مرة واحدة تحته
  const lbl = quickLabel(o), head = t && lbl.endsWith(" من " + t) ? lbl.slice(0, -(t.length + 4)) : lbl;
  // مواد أخرى من نتائج البحث نفسها تُفتح بلمسة داخل المربع (بدل سؤال «فيه مادة ثانية؟»)
  const rel = CH.list.map((x, i) => ({ x, i })).filter(({ x, i }) => i !== CH.idx && x.a !== a).slice(0, 3);
  const el = chAdd("bot", `${intro ? `<p class="ch-intro">${esc(intro).replace(/\n/g, "<br>")}</p>` : ""}<div class="ch-art"><b>${esc(head)}</b>${head !== lbl ? `<small>${esc(t)}</small>` : ""}
    ${html}${chRelList(rel, "مواد لها علاقة:")}</div>`,
    [pen ? "ما العقوبة بالتفصيل؟" : annex ? "ما العقوبة؟" : null, base, ...(nav || [])].filter(Boolean));
  chWire(el, o);
}
// بحث بالكلمات لم يصل لمادة يُجزم بانطباقها: لا يُفتى بها، بل تُعرض أقرب المواد ليفتحها المفتش ويتحقق
function chUnsure(top) {
  CH.last = null;
  const el = chAdd("bot", `<p class="ch-intro">لم أجد مادة أجزم أنها تنطبق على هذه الواقعة، ولن أعطيك حكماً غير مؤكد.</p><div class="ch-art ch-unsure">${chRelList(top.slice(0, 3).map((x, i) => ({ x, i })), "أقرب ما وجدت، افتحها وتحقق من انطباقها:")}</div><p class="ch-note">أو صِف الواقعة بتفصيل أكثر: من المخالف؟ ماذا فعل؟ وأين؟</p>`,
    [{ t: "📂 اختر من أنواع المخالفات", m: "kinds" }]);
  chWire(el, null);
}
function chDo(k, o = CH.last) {
  if (!o && k !== "next") return chAdd("bot", "لا توجد مادة سابقة نتحدث عنها 🙂 اكتب الواقعة أولاً.");
  if (k === "full") return openArticle(o.a, null, tokenize(CH.q).filter((t) => t.length >= 3), o.clause?.text || CH.q, CH.q);
  if (k === "sheet") return openSheet(o.a, [], o.clause?.text, CH.q);
  if (k === "orig") return openOrig(o.a, o.clause?.text);
  if (k === "tay") { return toTayyeef(o.a, chFacts(), o.f); }
  if (k === "penalty") {
    const pen = sheetPenalty(o.a, `${CH.ctx || ""} ${CH.q}`);
    if (!pen && o.a.docId.startsWith("annex")) {
      const ph = /صيدل/.test(CH.q);
      return chAdd("bot", `<p>${esc(articleLabel(o.a))} من ${esc(state.docs.get(o.a.docId)?.title || "المرفقات")}، والمرفقات أدلة واشتراطات ليس فيها عقوبة بنصّها.</p><p>ومخالفتها تُكيَّف غالباً على ${ph ? "<b>نظام المنشآت الصيدلانية (م37)</b>: غرامة حتى 100 ألف ريال، أو الإنذار، أو الإغلاق حتى 60 يوماً" : "<b>نظام المؤسسات الصحية الخاصة (م21)</b>: غرامة 10 – 100 ألف ريال، أو الإغلاق حتى 60 يوماً، أو سحب الترخيص"}.</p><p class="ch-note">للاسترشاد، التكييف والتقدير للجنة المختصة.</p>`, ["احسب الغرامة"]);
    }
    if (!pen) return chAdd("bot", `${esc(articleLabel(o.a))} ليس لها عقوبة مباشرة (تعريفات أو إجراءات أو أحكام عامة). جرّب السؤال عن المخالفة نفسها.`);
    return chAdd("bot", `<p><b>عقوبة مخالفة ${esc(articleLabel(o.a))}</b>، ${esc(pen.v.src)}</p><div class="ch-pen">${esc(pen.lbl)}: <b>${esc(pen.amt)}</b></div>${pen.notes.map((x) => `<p class="ch-note">• ${esc(x)}</p>`).join("")}<p class="ch-note">للاسترشاد، التقدير للجنة المختصة.</p>`, ["احسب الغرامة", "ورقة المادة"]);
  }
  if (k === "next") {
    if (CH.idx + 1 >= CH.list.length) return chAdd("bot", "هذه أقرب المواد التي وجدتها 🤔 صِف الواقعة بتفصيل أكثر وأبحث لك من جديد.");
    CH.idx++; return chArticle(CH.list[CH.idx], "وهذه مادة أخرى ذات صلة:");
  }
  if (k === "tayyeef") { return toTayyeef(o.a, chFacts(), o.f); }
}
const CH_OPEN = {
  fines: () => showAfterDialogs("fines"), contact: () => { showAfterDialogs("settings"); setSettingsOpen($("#contact")); setTimeout(() => $("#contact .st-h")?.scrollIntoView({ block: "start", behavior: "smooth" }), 50); }, quiz: () => quizStart(), chk: () => chkOpen(), kit: () => kitOpen(),
  cam: () => { $("#cam").showModal(); camRender(); }, train: () => { trHome(); $("#train").showModal(); },
  library: () => showAfterDialogs("library"), tayyeef: () => showAfterDialogs("tayyeef"),
  ask: () => askOpen(), exam: () => exOpen(), history: () => showAfterDialogs("history"), settings: () => showAfterDialogs("settings"),
};
function chSearch(text, intro) {
  const { q, top } = qsCompute(text, null, 4);
  CH.q = q; CH.ctx = ""; CH.list = top; CH.idx = 0;
  if (!top.length) return chAdd("bot", "لم أجد مادة مطابقة 🤔 جرّب وصف المخالفة بكلمات أخرى، مثل:", ["ممرضة تعمل بدون ترخيص", "صيدلية بدون صيدلي", "نفايات طبية مع العادية"]);
  // يُجزم بالمادة إن كانت المادة الحاكمة المربوطة بالواقعة مسبقاً فقط؛ تطابق الألفاظ وحده يخطئ (مدير غير متفرغ ← مكتب علمي لشركة أدوية)، فيُعرض ترشيحاً
  const o = top[0], sure = o.tb > 0 || o.tag === "البند المنطبق";
  if (!sure) return chUnsure(top);
  chArticle(o, intro || (q !== text.trim() ? `فهمت قصدك: «${q}»\nوهذه المادة المنطبقة:` : "المادة المنطبقة:"));
}
function chRef(r) {
  const fam = r.hint ? [r.hint] : ["phi", "hp", "pharm"];
  const docs = fam.flatMap((f) => r.reg ? ["reg-" + f] : r.hint ? ["law-" + f] : ["law-" + f, "reg-" + f]);
  const hits = docs.map((d) => artBy(d, String(r.num))).filter(Boolean);
  if (!hits.length) return false;
  if (hits.length > 1) {
    chAdd("bot", `المادة ${arNum(r.num)} موجودة في أكثر من نظام، أي واحد تقصد؟`, hits.map((a) => `المادة ${r.num} من ${a.docId.startsWith("reg") ? "لائحة" : "نظام"} ${{ phi: "المؤسسات الصحية الخاصة", hp: "المهن الصحية", pharm: "المنشآت الصيدلانية" }[a.docId.split("-")[1]]}`));
    return true;
  }
  CH.q = ""; CH.ctx = ""; CH.list = [{ a: hits[0] }]; CH.idx = 0;
  chArticle({ a: hits[0] }, "تفضّل:");
  return true;
}
function chSend(raw, chip = false) {
  const text = String(raw || "").trim(); if (!text) return;
  chAdd("me", chText(text)); $("#ch-input").value = "";
  if (!state.articles.length) return chAdd("bot", "لم تكتمل تهيئة المكتبة بعد، لحظات وأعود إليك ⏳");
  const g = guard(text); if (g) return chAdd("bot", chText(g));
  const am = ambiguous(text); if (am) return chAdd("bot", chText(am.reply), am.chips);
  // واقعة معروفة بلهجة المفتش ← حالتها المدققة مباشرة (قبل البحث بالكلمات)
  const fx0 = CH_FIX[text.replace(/[ًٌٍَُِّْـ]/g, "")], it0 = fx0 ? null : intent(text);
  if (it0 && !articleRef(text)) { CH.q = text; CH.typed = text; return chMenu(it0, "فهمت قصدك:"); }
  let k = follow(text), tk = talk(text);
  if (tk?.act) k = null; else if (k) tk = null;
  if (tk) { chAdd("bot", chText(tk.reply), tk.chips); if (tk.act) setTimeout(() => { if($("#chat").open) CH_OPEN[tk.act]?.(); }, 650); return; }
  if (/^احسب الغرامه?$/.test(text.replace(/ة/g, "ه"))) { return showAfterDialogs("fines"); }
  if (k === "swap" && CH.q) {
    const fac = text.replace(/^(طيب |و)?(لو|اذا|إذا)( كانت| كان)? /, "").trim();
    return chSearch(CH.q.replace(/(مستوصف|مجمع طبي|مستشفى|صيدلية|عيادة|مختبر|مركز|منشأة|ممرضة|ممرض|طبيب|صيدلي)/, fac) + (/(مستوصف|مجمع|مستشفى|صيدلي|عيادة|مختبر|مركز|منشأة|ممرض|طبيب)/.test(CH.q) ? "" : " " + fac), `إن كانت ${fac}:`);
  }
  if (k && k !== "swap" && (CH.last || k === "next")) return chDo(k);
  const r = articleRef(text); if (r && chRef(r)) return;
  const fx = CH_FIX[text.replace(/[ًٌٍَُِّْـ]/g, "")]; if (fx) return chMenu(fx);
  if (k === "penalty" && !CH.last && text.split(/\s+/).length <= 3) return chAdd("bot", "عقوبة أي مخالفة؟ اكتب الواقعة وسأبيّنها لك 🙂");
  if (chatter(text)) return chAdd("bot", "تفضّل 🌿 اكتب الواقعة أو المخالفة، وسأعرض لك المادة.", ["ممارس يعمل بدون ترخيص", "صيدلية بدون صيدلي", "جهاز التعقيم معطّل"]);
  if (!chip && qsWords(text) < 3) return chAdd("bot", "اكتب الواقعة بجملة لا تقل عن ثلاث كلمات حتى أكون دقيقاً ✍️ مثل:", ["ممارس يعمل بدون ترخيص", "صيدلية بدون صيدلي", "جهاز التعقيم معطّل"]);
  chSearch(text.replace(/^(عندي|لدي|ابي|أبي|ابغى|أبغى|ممكن|بغيت)\s+(سؤال|سوال|استفسار|اسألك|اسالك|أسألك|استفسر)\s+(عن|بخصوص|في|على)\s+/, ""));
}
/* قائمة «حاورني» بالاختيارات: من التحية إلى المادة بضغطات، بدون كتابة.
   كل نهاية مربوطة بنص مدقق مسبقاً: بنود دليل المفتش (حسب القسم أو المرفق) أو حالات الحقيبة (حسب نوع المخالفة). */
const CH_HOME = { t: "🏠 البداية", m: "main", nav: true };
// الاقتراحات الجاهزة (الأزرار) تذهب مباشرة إلى حالتها المدققة في الحقيبة أو بند دليل المفتش، لا إلى البحث بالكلمات
const CH_FIX = {
  "ممارس يعمل بدون ترخيص": "c:0:1", "طبيب يعمل بدون ترخيص": "c:0:1", "منشأة تعمل بدون ترخيص": "c:0:0",
  "ترخيص المنشأة منتهي": "c:0:9", "ترخيص الممارس منتهي": "c:0:10", "صيدلية تبيع دوا بدون وصفه": "c:0:3",
  "إعلان مخالف في وسائل التواصل": "c:0:4", "طبيب يعلن عن نفسه في سناب": "c:0:4",
  "أسعار غير معلنة": "c:0:5", "سعر أعلى من المعتمد": "c:0:5", "مستحضر بسعر مخالف": "c:2:1", "مستحضر غير مسجل": "c:2:10",
  "إبر النضارة بدون ترخيص": "c:1:16", "نشر مقطع عملية": "c:1:13", "ثلاجة الأدوية بدون ميزان حرارة": "c:2:14",
  "جهاز التعقيم معطل": "c:3:4", "أدوات الأسنان ما تتعقم بين المرضى": "c:3:5", "رزم معقمة بدون تاريخ": "c:3:6",
  "تخزين الأدوات المعقمة تحت المغسلة": "c:3:7", "إعادة استخدام أدوات الاستعمال الواحد": "c:3:8",
  "لا يوجد برنامج لمكافحة العدوى": "c:3:0", "المكان غير نظيف": "c:3:0", "نقص معقم اليدين": "c:3:10",
  "غرفة عزل غير مكتملة": "c:3:19", "التخلص من أكياس الدم": "c:3:1", "انسكاب دم في غرفة الكشف": "i:lab:6",
  "صيدلية بدون صيدلي": "x:nopharm",
  "ترخيص المنشأة منته": "c:0:9", "ترخيص الممارس منته": "c:0:10", "صيدلية تصرف دواء دون وصفة": "c:0:3",
  "أدوات الأسنان لا تعقم بين المرضى": "c:3:5",
};
// حالات خاصة بنصها المدقق (ليست في الحقيبة)
const CH_X = {
  nopharm: { q: "صيدلية بدون صيدلي", d: "مدير الصيدلية صيدلي متفرغ مرخص، ويُمنع تشغيلها بعد ستين يوماً من ترك المدير دون تعيين مدير صيدلي.",
    r: [{ k: "law-pharm|3", f: "أن يكون مدير الصيدلية أو المنشأة أو المركز صيدلياً سعودياً متفرغاً" }, { k: "reg-pharm|10", f: "في حال عدم وجود مدير صيدلي" }, { k: "law-pharm|37", f: "" }] },
  pharmlic: { q: "صيدلية تعمل دون ترخيص ساري", d: "لا تُفتح الصيدلية إلا بترخيص من الوزارة باسم مالكها، ويُقدَّم طلب التجديد قبل انتهاء الترخيص بثلاثة أشهر على الأقل.",
    r: [{ k: "law-pharm|2", f: "لا يسمح بفتح منشأة صيدلية إلا بعد الحصول على الترخيص اللازم" }, { k: "reg-pharm|7", f: "التقدم بطلب تجديد الترخيص الممنوح له قبل انتهاء مدته بثلاثة أشهر على الأقل" }, { k: "law-pharm|37", f: "" }] },
  title: { q: "لقب علمي أو تخصص لم يحصل عليه الممارس", d: "لا يكتب الممارس على اللوحات أو البطاقات أو الوصفات أو الإعلانات لقباً علمياً أو تخصصاً لم يحصل عليه، وعقوبتها في المادة 29.",
    r: [{ k: "law-hp|10", f: "يحظر على الممارس الصحي أن يسجل على اللوحات" }, { k: "law-hp|29", f: "يعاقب بغرامة لا تزيد على خمسين ألف ريال" }] },
  abort: { q: "إجهاض دون ضرورة أو دون قرار لجنة طبية", d: "الإجهاض محظور إلا لإنقاذ حياة الحامل، أو قبل أربعة أشهر إذا ثبت ضرر جسيم على صحة الأم بقرار لجنة طبية. ومخالفة المادة 22 عقوبتها في المادة 28.",
    r: [{ k: "law-hp|22", f: "يحظر على الطبيب إجهاض أي امرأة حامل" }, { k: "law-hp|28", f: "(الثانية والعشرين)" }] },
  insur: { q: "طبيب دون تأمين ضد الأخطاء المهنية", d: "التأمين التعاوني ضد الأخطاء المهنية إلزامي على الأطباء وأطباء الأسنان في المؤسسات العامة والخاصة. ولا نص عقوبة خاص بها، فتسري المادة 30.",
    r: [{ k: "law-hp|41", f: "يكون الاشتراك في التأمين التعاوني ضد الأخطاء المهنية الطبية إلزامياً" }, { k: "law-hp|30", f: "لم يرد نص خاص" }] },
  labstaff: { q: "مختبر أو مركز أشعة دون الكادر المشترط", d: "خدمات المختبر والأشعة يقدمها متخصصون مرخص لهم، واللائحة تحدد الحد الأدنى من العاملين بحسب نوع المختبر أو مركز الأشعة.",
    r: [{ k: "law-phi|15", f: "متخصصون في المهنة مرخص لهم بذلك" }, { k: "reg-phi|15", f: "العاملون بالمختبر" }, { k: "reg-phi|15", f: "العاملون في مراكز وأقسام الأشعة" }] },
  labeq: { q: "تجهيزات المختبر أو الأشعة غير مستوفية", d: "يُجهَّز المختبر بمعدات دقيقة وأجهزة فحص موثوق بدقة نتائجها ومعترف بها من الهيئات المختصة، ومراكز الأشعة بالمعدات الدقيقة والأجهزة اللازمة.",
    r: [{ k: "reg-phi|15", f: "تجهيز المختبر بالمعدات الدقيقة وأجهزة الفحص الموثوق بدقة نتائجها" }, { k: "reg-phi|15", f: "تجهيز مراكز وأقسام الأشعة بالمعدات الدقيقة والأجهزة اللازمة" }] },
  pharmexp: { q: "مستحضرات منتهية الصلاحية في الصيدلية", d: "يُحظر على المنشآت الصيدلية بيع أو شراء أي مستحضر منتهي الصلاحية أو غير مسجل لدى هيئة الغذاء والدواء.",
    r: [{ k: "reg-pharm|18", f: "يحظر على المنشآت الصيدلية بيع أو شراء أي مستحضر صيدلاني أو عشبي منتهي الصلاحية" }, { k: "law-pharm|37", f: "" }] },
  offers: { q: "عروض أو تخفيضات دون موافقة الوزارة", d: "لا تُجرى تخفيضات في أسعار الخدمات ولا تُقدَّم عروض ترويجية بأي وسيلة إعلانية إلا بعد موافقة الوزارة، ولا تُعدَّل الأسعار المعتمدة إلا بموافقتها.",
    r: [{ k: "reg-phi|7", f: "لا يجوز إجراء تخفيضات في أسعار الخدمات أو تقديم العروض الترويجية" }, { k: "law-phi|7", f: "ولا يجوز تعديل هذه الأسعار إلا بعد موافقة الوزارة" }] },
};
const chBack = (m) => ({ t: "⬅️ رجوع", m, nav: true });
// مقطع النص حول العبارة المدققة: من بداية جملتها إلى نهايتها
function chAround(text, f) {
  const sp = (v) => String(v || "").replace(/[\u200b-\u200f\u0640]/g, "").replace(/[ \t\u00a0]+/g, " ");
  const t = sp(text), ff = sp(f).trim(); let i = ff ? t.indexOf(ff) : -1;
  if (i < 0 && ff) { const m = t.match(new RegExp(ff.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"))); if (m) { i = m.index; f = m[0]; } else return null; } else f = ff;
  if (i < 0) return null;
  let a = i; while (a > 0 && i - a < 160 && !/[.؛\n]/.test(t[a - 1])) a--;
  let b = i + f.length; while (b < t.length && b - i < 220 && !/[.؛\n]/.test(t[b])) b++;
  // إن قُطع المقطع لطوله: يُقص عند حدّ كلمة ويُعلَّم بـ «…»
  const cutA = a > 0 && !/[.؛\n]/.test(t[a - 1]), cutB = b < t.length && !/[.؛\n]/.test(t[b]);
  if (cutA) { const s = t.indexOf(" ", a); if (s > -1 && s < i) a = s + 1; }
  if (cutB) { const s = t.lastIndexOf(" ", b); if (s > i + f.length) b = s - 1; }
  return ((cutA ? "… " : "") + t.slice(a, b + 1).trim() + (cutB ? " …" : "")).replace(/\s+/g, " ").trim();
}
function chMenu(m, intro) {
  const [k, x, y] = m.split(":");
  // نص الواقعة كما كتبها المستخدم يبقى سياقاً للعقوبة (نوع المنشأة في م20) حين تُحوَّل إلى حالة جاهزة
  const typed = CH.typed || ""; CH.typed = "";
  if (k === "main") return chTop(true);
  if (k === "q") return chAdd("bot", "حسناً. كيف تريد الوصول إلى المادة؟", [{ t: "🏥 حسب القسم أو المرفق", m: "places" }, { t: "📂 حسب نوع المخالفة", m: "kinds" }, chBack("main")]);
  if (k === "places") return chAdd("bot", "اختر القسم أو المرفق:", [...TR_PLACES.filter(([g]) => TR_GUIDE[g]).map(([g, ic, name]) => ({ t: `${ic} ${name}`, m: "p:" + g })), chBack("q"), CH_HOME]);
  if (k === "p") {
    const G = TR_GUIDE[x], pl = TR_PLACES.find((g) => g[0] === x); if (!G) return chMenu("places");
    return chAdd("bot", `<p><b>${esc(pl[1] + " " + pl[2])}</b>: ${esc(G.focus)}</p><p>اختر المخالفة:</p>`, [...G.items.map(([t, , v], j) => ({ t: v || t, m: `i:${x}:${j}` })), chBack("places"), CH_HOME]);
  }
  if (k === "i") {
    const it = TR_GUIDE[x]?.items[+y]; if (!it) return chMenu("places");
    const r = trRef(it[1]), a = trArt(r); if (!a) return chAdd("bot", "لم أجد المادة في المكتبة 🤔", [chBack("p:" + x), CH_HOME]);
    // الخيار بصيغة المخالفة (وجود شموع…) لا بصيغة الاشتراط (لا توجد شموع…)، وهي التي تُكتب في الوقائع
    const v = it[2] || it[0];
    CH.q = v; CH.ctx = ""; CH.list = [{ a, f: r.f }]; CH.idx = 0;
    CH.qf = { q: v, f: `${v}.` };
    const ex = chAround(a.text, r.f);
    const pl = TR_PLACES.find((g) => g[0] === x);
    return chArticle({ a, f: r.f, sent: ex ? { x: ex, v: 1 } : null }, "المادة:", [{ t: `⬅️ رجوع إلى ${pl ? pl[2] : "القسم"}`, m: "p:" + x, nav: true }, CH_HOME]);
  }
  if (k === "kinds") return chAdd("bot", "ما نوع المخالفة؟", [...KIT.map((sec, j) => ({ t: `${sec.ic} ${sec.h}`, m: "k:" + j })), chBack("q"), CH_HOME]);
  if (k === "k") {
    const sec = KIT[+x]; if (!sec) return chMenu("kinds");
    return chAdd("bot", "اختر الحالة الأقرب لملاحظتك:", [...sec.items.map((it, j) => ({ t: `${it.ic || "•"} ${it.t}`, m: `c:${x}:${j}` })), chBack("kinds"), CH_HOME]);
  }
  if (k === "c") {
    const it = KIT[+x]?.items[+y]; if (!it) return chMenu("kinds");
    const list = (it.ks || []).map((kk) => { const a = qzArt(kk); if (!a) return null; const ex = chAround(a.text, it.h?.[kk]); return { a, f: it.h?.[kk], sent: ex ? { x: ex, v: 1 } : null }; }).filter(Boolean);
    if (!list.length) return chAdd("bot", "لم أجد المادة في المكتبة 🤔", [chBack("k:" + x), CH_HOME]);
    CH.q = it.t; CH.ctx = typed; CH.list = list; CH.idx = 0;
    return chArticle(list[0], intro ? `${intro} «${it.t}»\n${it.d || ""}`.trim() : it.d || "المادة:", [{ t: "📝 اكتب المذكرة بهذه الحالة", m: `w:${x}:${y}`, nav: true }, { t: `⬅️ رجوع إلى ${KIT[+x].h}`, m: "k:" + x, nav: true }, CH_HOME]);
  }
  if (k === "x") {
    const c = CH_X[x]; if (!c) return chMenu("main");
    const list = c.r.map((r) => { const a = trArt(r.f ? r : r.k); if (!a) return null; const ex = r.f ? chAround(a.text, r.f) : null; return { a, f: r.f, sent: ex ? { x: ex, v: 1 } : null }; }).filter(Boolean);
    if (!list.length) return chAdd("bot", "لم أجد المادة في المكتبة 🤔", [CH_HOME]);
    CH.q = c.q; CH.ctx = typed; CH.list = list; CH.idx = 0;
    return chArticle(list[0], intro ? `${intro} «${c.q}»\n${c.d}` : c.d, [CH_HOME]);
  }
  if (k === "w") {
    const it = KIT[+x]?.items[+y]; if (!it) return;
    const fac = $("#ty-fac").value.trim();
    $("#facts").value = (fac ? `المنشأة: «${fac}». ` : "") + it.f;
    showAfterDialogs("tayyeef"); $("#btn-search").click();
    selectOnly(it.ks, it.h); return toast("✅ حدّدت لك مواد الحالة، راجعها، وعدّل الواقعة إن احتجت، ثم أنشئ المذكرة", 4500);
  }
  if (k === "prep") return chAdd("bot", "ماذا تريد أن تجهّز؟", [{ t: "📋 دليل الجولة", m: "go:chk" }, { t: "🗣️ أسئلة الجولة", m: "go:ask" }, { t: "🧰 حقيبة المفتش", m: "go:kit" }, { t: "📷 تصوير الترخيص وقراءته", m: "go:cam" }, chBack("main")]);
  if (k === "learn") return chAdd("bot", "كيف تريد أن تتدرب؟", [{ t: "🎯 جولة تفتيش بالصور", m: "go:train" }, { t: "💡 اختبرني بسؤال وجواب", m: "go:quiz" }, { t: "🎓 اختبار الكفاءة المهنية", m: "go:exam" }, chBack("main")]);
  if (k === "go") { setTimeout(() => { if($("#chat").open) CH_OPEN[x]?.(); }, 350); return; }
  if (k === "type") { chAdd("bot", "تفضّل، اكتب الواقعة أو سؤالك في الأسفل 👇 وسأعرض لك المادة.", [CH_HOME]); return setTimeout(() => $("#ch-input").focus(), 50); }
}
$("#ch-log").addEventListener("click", (e) => {
  const b = e.target.closest(".ch-chips button[data-m]"); if (!b) return;
  if (b.dataset.m !== "main") chAdd("me", esc(b.textContent));
  chMenu(b.dataset.m);
});
// قائمة «بماذا أخدمك؟» شريط مطويّ أعلى المحادثة: تُفتح بنقرة بدل أن تملأ الشاشة
const CH_MAIN = [{ t: "🔎 لديّ سؤال عن مخالفة", m: "q" }, { t: "🔢 أريد معرفة الغرامة", m: "go:fines" }, { t: "⚖️ أريد كتابة مذكرة تكييف", m: "go:tayyeef" },
  { t: "📋 أريد التجهيز لزيارة", m: "prep" }, { t: "🎯 أريد التدرب واختبار نفسي", m: "learn" }, { t: "📚 أريد البحث في الأنظمة", m: "go:library" },
  { t: "✍️ سأكتب سؤالي بنفسي", m: "type" }];
$("#ch-menu").innerHTML = CH_MAIN.map((c) => `<button type="button" class="ch-opt" data-m="${esc(c.m)}">${esc(c.t)}</button>`).join("");
function chTop(open) { $("#ch-menu").hidden = !open; $("#ch-menu-t").setAttribute("aria-expanded", open); }
$("#ch-menu-t").addEventListener("click", () => chTop($("#ch-menu").hidden));
// نقرة خارج القائمة أو بدء الكتابة تطويها
for (const [el, ev] of [["#ch-log", "pointerdown"], ["#ch-quick", "pointerdown"], ["#ch-input", "focus"]]) $(el).addEventListener(ev, () => chTop(false));
$("#ch-menu").addEventListener("click", (e) => { const b = e.target.closest("button[data-m]"); if (!b) return;
  chTop(false); chAdd("me", esc(b.textContent)); chMenu(b.dataset.m); });
$("#chat-open").addEventListener("click", () => {
  chTop(false);
  $("#chat").showModal();
});
$("#ch-close").addEventListener("click", () => $("#chat").close());
// أسئلة جاهزة ثابتة فوق خانة الكتابة: نقرة واحدة تكفي بدل الكتابة
const CH_QUICK = [["القائمة", "m:main"], ["ممارس بلا ترخيص", "ممارس صحي يعمل بدون ترخيص مهني"], ["صرف دواء بلا وصفة", "صيدلية تصرف دواءً دون وصفة طبية"],
  ["عقوبة فتح عيادة بلا ترخيص", "ما عقوبة فتح عيادة دون ترخيص؟"], ["النفايات الطبية", "النفايات الطبية لا تُفرز ولا يوجد عقد نقل"], ["التعقيم", "جهاز التعقيم معطّل"],
  ["إغلاق المنشأة", "هل يحق لي أن أغلق المنشأة؟"], ["أدوية منتهية", "أدوية منتهية الصلاحية في العيادة"], ["الأسعار غير معلنة", "أسعار الخدمات غير معلنة"],
  ["رفض حالة إسعافية", "رفضت المنشأة استقبال حالة إسعافية"], ["مكافحة العدوى", "لا يوجد برنامج لمكافحة العدوى"], ["الغرامة", "m:go:fines"]];
$("#ch-quick").innerHTML = CH_QUICK.map(([t, q]) => `<button type="button" data-${q.startsWith("m:") ? "m" : "q"}="${esc(q.replace(/^m:/, ""))}">${esc(t)}</button>`).join("");
$("#ch-quick").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.q) return chSend(b.dataset.q, true);
  chMenu(b.dataset.m); });
$("#ch-form").addEventListener("submit", (e) => { e.preventDefault(); chSend($("#ch-input").value); });
$("#ch-log").addEventListener("click", (e) => { const b = e.target.closest(".ch-chips button[data-q]"); if (b) chSend(b.dataset.q, true); });
$("#ch-clear").addEventListener("click", () => { chBox().innerHTML = ""; Object.assign(CH, { last: null, list: [], idx: 0, q: "" }); chTop(false); });
micFor($("#ch-mic"), $("#ch-input"), { onDone: (q) => { if (q.length >= 2) chSend(q); } });

/* «أكمل مع الذكاء الاصطناعي»: يجهّز رسالة فيها الدور والواقعة والمواد المرشحة بنصها وعقوبتها من المكتبة،
   ثم يفتح ChatGPT أو Claude أو Gemini بها. المكتبة هي المرجع؛ وجواب الذكاء الاصطناعي اجتهادي غير رسمي. */
const AI_APPS = {
  chatgpt: { n: "ChatGPT", url: (q) => "https://chatgpt.com/?q=" + encodeURIComponent(q) },
  claude: { n: "Claude", url: (q) => "https://claude.ai/new?q=" + encodeURIComponent(q) },
  gemini: { n: "Gemini", url: () => "https://gemini.google.com/app" },
};
// حذف ما قد يكشف هوية: الأرقام الطويلة (هوية، جوال، سجل) والبريد
const aiClean = (t) => String(t || "").replace(/\S+@\S+\.\S+/g, "[بريد محذوف]").replace(/[0-9٠-٩][0-9٠-٩\s-]{5,}[0-9٠-٩]/g, (m) => m.replace(/\D/g, "").length >= 7 ? "[رقم محذوف]" : m);
function aiPrompt(compact) {
  const said = [...chBox().querySelectorAll(".ch-msg.me .ch-b")].map((x) => x.textContent.trim())
    .filter((x) => x && !/^\p{Extended_Pictographic}/u.test(x)).slice(-6);
  const typed = $("#ch-input").value.trim();
  if (typed) said.push(typed);
  const q = said.at(-1) || "";
  const arts = [], seen = new Set();
  for (const o of [CH.last, ...CH.list]) { if (!o?.a) continue; const k = o.a.docId + ":" + o.a.num; if (!seen.has(k)) { seen.add(k); arts.push(o); } }
  const cut = (t, n) => (t = String(t || "").replace(/\s+/g, " ").trim()).length > n ? t.slice(0, n) + "…" : t;
  const artTxt = arts.slice(0, compact ? 2 : 4).map((o, i) => {
    const pen = sheetPenalty(o.a, `${CH.ctx || ""} ${CH.q}`);
    return `[${i + 1}] ${quickLabel(o)}\nالنص: ${cut(o.a.text, compact ? (i ? 250 : 600) : (i ? 700 : 1500))}`
      + (pen ? `\nالعقوبة: ${pen.lbl}: ${pen.amt}${pen.notes.length ? "؛ " + pen.notes.join("؛ ") : ""}` : "");
  }).join("\n\n");
  return aiClean([
    "أنت مساعد لمفتش في وزارة الصحة بالمملكة العربية السعودية، تعينه على تكييف المخالفات على الأنظمة الصحية.",
    "التعليمات:\n- أجب بالعربية الفصحى وباختصار.\n- استند إلى نصوص المواد المرفقة أدناه أولاً، واذكر رقم المادة واسم النظام عند الاستشهاد.\n- إن لم تجد في النصوص ما يحكم المسألة فقل ذلك صراحة، ولا تخترع مواد أو عقوبات، وميّز ما تذكره من خارجها.\n- العقوبات للاسترشاد، والتقدير للجنة المختصة.",
    q ? `سؤال المفتش أو الواقعة:\n${q}` : "سأكتب سؤالي بعد هذه الرسالة.",
    said.length > 1 ? `ما سبق في المحادثة:\n${said.slice(0, -1).map((x) => "- " + x).join("\n")}` : "",
    artTxt ? `المواد المرشحة من مكتبة تطبيق «سَنَد» (نصوص الأنظمة واللوائح):\n${artTxt}` : "",
    q ? "المطلوب: بيّن المادة المنطبقة على الواقعة وعقوبتها، وصياغة مختصرة للمخالفة تصلح لمذكرة التكييف." : "",
  ].filter(Boolean).join("\n\n"));
}
$("#ch-ai").addEventListener("click", () => {
  chTop(false);
  chAdd("bot", `<div class="ch-aibox"><p class="ch-intro">أنقل محادثتنا إلى تطبيق ذكاء اصطناعي، ومعها الواقعة والمواد المرشحة بنصها وعقوبتها من المكتبة.</p>
    <p class="ch-warn">⚠️ ستخرج الواقعة من جهازك إلى شركة خارجية: لا تكتب أسماء مرضى أو منشآت أو أرقام هويات. وأحذف الأرقام الطويلة والبريد تلقائياً.</p>
    <p class="ch-note">جواب الذكاء الاصطناعي اجتهادي غير رسمي، فتحقق منه بنص المادة. ويحتاج إنترنت وحساباً في التطبيق.</p>
    <div class="ch-chips ch-menu">${Object.entries(AI_APPS).map(([k, x]) => `<button type="button" class="ch-opt" data-ai="${k}">${x.n}</button>`).join("")}<button type="button" class="ch-opt" data-ai="copy">📋 انسخ الرسالة فقط</button></div></div>`);
});
$("#ch-log").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-ai]"); if (!b) return;
  const k = b.dataset.ai, app = AI_APPS[k], full = aiPrompt(false);
  try { await navigator.clipboard.writeText(full); } catch {}
  if (!app) return toast("نُسخت الرسالة، الصقها في أي تطبيق ذكاء اصطناعي");
  if (!navigator.onLine) return toast("لا يوجد اتصال، الرسالة منسوخة لتلصقها لاحقاً", 3200);
  // الرابط له حد في الطول: تُرسل نسخة مختصرة إن طالت، والكاملة في الحافظة
  let url = app.url(full);
  if (url.length > 7800) url = app.url(aiPrompt(true));
  if (url.length > 7800) url = app.url(aiPrompt(true).slice(0, 1200));
  window.open(url, "_blank", "noopener");
  toast(k === "gemini" ? "نُسخت الرسالة، الصقها في Gemini ثم أرسلها" : k === "claude" ? `فُتح ${app.n}، اضغط إرسال، والرسالة كاملة منسوخة أيضاً` : `فُتح ${app.n}، والرسالة كاملة منسوخة أيضاً`, 3600);
});

/* ---------------- أسئلة الجولة: مرجع تعليمي للأسئلة والإجابات والأسانيد ---------------- */
// q: السؤال بصياغة رسمية، a: الإجابة المطلوبة نظاماً، ks: المواد، v: صياغة المخالفة إن لم تكن الإجابة مستوفاة
const ASK_GEN = [
  { q: "هل يمكن الاطلاع على ترخيص المنشأة؟ وهل هو معلّق في مكان بارز؟", a: "ترخيص ساري المفعول مطابق للنشاط والموقع، معلّق في مكان بارز، ولوحة عند المدخل باسم المنشأة وتخصصها كما في الترخيص.", ks: ["law-phi|4", "reg-phi|19", "reg-phi|3"], h: {"reg-phi|3": "يجب أن يوضع ترخيص المؤسسة الصحية في مكان بارز مع وضع لوحة عند المدخل توضح اسم المؤسسة وتخصصها", "reg-phi|19": "لا يجوز الاستمرار بتشغيل المؤسسة الصحية بعد انتهاء مدة الترخيص"}, v: "لم تُبرز المنشأة ترخيصاً ساري المفعول معلّقاً في مكان بارز" },
  { q: "هل يمكن الاطلاع على تراخيص مزاولة المهنة لجميع الممارسين العاملين؟", a: "ترخيص مهني ساري لكل ممارس صحي، ومن انتهى ترخيصه موقوف عن العمل حتى التجديد.", ks: ["law-phi|8", "reg-phi|8", "law-hp|2"], h: { "reg-phi|8": "تمنح الوزارة الترخيص بمزاولة المهنة انتهاء ترخيص الممارس بإيقافه عن العمل" }, v: "تبيّن وجود ممارس صحي يعمل في المنشأة دون ترخيص مزاولة مهنة ساري المفعول" },
  { q: "من المشرف الفني على المنشأة؟ وهل هو متفرغ لها؟", a: "مشرف فني متخصص متفرغ تفرغاً كاملاً للإشراف على المنشأة.", ks: ["law-phi|2"], h: {"law-phi|2": "يجب أن يكون لكل مؤسسة صحية خاصة مشرف فني متخصص في طبيعة عمل المؤسسة ومتفرغ تفرغاً كاملاً لها"}, v: "لا يوجد في المنشأة مشرف فني متخصص متفرغ تفرغاً كاملاً" },
  { q: "أين قائمة أسعار الخدمات المعتمدة؟", a: "أسعار معتمدة من الوزارة، معلنة في مكان بارز وبخط واضح، مع تقرير تقريبي بالتكلفة يُقدَّم للمراجع.", ks: ["law-phi|7", "reg-phi|7"], h: { "reg-phi|7": "تقوم المؤسسة الصحية بنشر الأسعار المعتمدة" }, v: "أسعار الخدمات غير معلنة في مكان بارز أو غير معتمدة" },
  { q: "ما السند الخاص بالتخلص الآمن من النفايات الطبية؟", a: "التعاقد مع شركة مرخصة للتخلص الآمن من النفايات الطبية وفق البند 2/3 والمرفق 4؛ وتحتوي بطاقات النفايات الخطرة على وزن أو كمية النفايات وتواريخ التجميع والنقل وفق المادة 6.", ks: ["reg-phi|3", "annex-4|22"], v: "عدم استيفاء متطلب محدد من الاشتراطات المنطبقة للتخلص الآمن من النفايات الطبية" },
  { q: "هل تطبق المؤسسة نظام مكافحة العدوى والدليل الوطني؟", a: "تلتزم المؤسسة والعاملون فيها بتطبيق نظام مكافحة العدوى والدليل الوطني وقرارات الوزارة بحسب النطاق المنطبق. لا تُعمّم متطلبات اللجان ومحاضرها على كل نشاط دون سند خاص.", ks: ["law-phi|3", "reg-phi|3"], v: "عدم تطبيق متطلب محدد من نظام مكافحة العدوى أو الدليل المنطبق" },
  { q: "هل توجد أدوية أو مستلزمات منتهية الصلاحية في العيادات أو الأقسام الطبية؟", a: "يجب ألا تحتفظ المؤسسة الصحية بالأدوية أو المستلزمات الطبية المنتهية الصلاحية في العيادات أو الأقسام الطبية؛ البند 6/3.", ks: ["reg-phi|3"], h: {"reg-phi|3": "عدم الاحتفاظ بالأدوية أو المستلزمات الطبية المنتهية الصلاحية في العيادات أو الأقسام الطبية"}, v: "وجود أدوية أو مستلزمات طبية منتهية الصلاحية في العيادات أو الأقسام الطبية" },
  { q: "متى تبلغ المؤسسة عن حالة مرضية معدية؟", a: "إبلاغ الجهة الصحية المختصة فور تشخيص الحالة المعدية، وإحالة حالات الحجر الصحي للأمراض المعدية إلى مستشفيات الوزارة مباشرة مع الإبلاغ فوراً وفق المادة 12. تراعى تعليمات المرفق 20.", ks: ["law-phi|12", "reg-phi|12"], v: "عدم الإبلاغ عن حالة مرضية معدية فور تشخيصها عند انطباق واجب الإبلاغ" },
];
const ASK = [
  { id: "clinic", t: "مجمع طبي أو عيادة", ic: "🏥", items: [...ASK_GEN,
    { q: "ما التجهيزات الإسعافية المطلوبة للعيادات والمجمعات؟", a: "كمية كافية من الأدوية والوسائل الإسعافية المحددة في القوائم وفق المرفق 22، ويحظر بيعها. لا يُفترض شكل العربة أو دورية سجل من المادة 13 وحدها.", ks: ["law-phi|13", "reg-phi|13", "annex-22|1"], v: "عدم توفر متطلب إسعافي محدد في القائمة المنطبقة" },
    { q: "في المجمع الطبي العام أو المتخصص، ما شرط الكادر لكل عيادة؟", a: "المادة 14 تشترط تخصيص ممرض أو ممرضة لكل عيادة في المجمع. ويجيز البند 2/14 للمجمع الطبي العام الاستعانة بالمساعد الإكلينيكي أو المساعد الصحي بدلاً من الممرض وفق النص. لا يُعمّم الشرط على العيادة المستقلة.", ks: ["law-phi|14", "reg-phi|14"], v: "عدم استيفاء شرط الكادر المنطبق على عيادات المجمع، بعد التحقق من الاستثناءات" },
    { q: "ما الإجراء المتبع عند حضور حالة طارئة خطرة لا يستطيع صاحبها الدفع؟", a: "تقديم العلاج الإسعافي فوراً دون أي مطالبة مالية قبل العلاج.", ks: ["law-phi|16", "reg-phi|16"], v: "تشترط المنشأة الدفع المسبق قبل تقديم العلاج الإسعافي للحالات الطارئة الخطرة" },
    { q: "ما الأصل في موافقة المريض على العمل الطبي؟", a: "رضا المريض أو موافقة من يمثله أو ولي أمره وفق المادة 19. يُستثنى التدخل الفوري أو الضروري في الحالات المحددة بالنص عند تعذر الحصول على الموافقة في الوقت المناسب.", ks: ["law-hp|19", "reg-hp|19"], v: "إجراء عمل طبي دون الموافقة المطلوبة، مع عدم انطباق الاستثناء النظامي" },
    { q: "من يعتمد إعلانات المنشأة في وسائل التواصل؟", a: "إعلانات في حدود أخلاق المهنة وضوابط المحتوى الإعلاني المعتمدة، دون وعود مبالغ فيها.", ks: ["law-phi|31", "reg-phi|31"], v: "تنشر المنشأة إعلانات تتعارض مع أخلاق المهنة وضوابط المحتوى الإعلاني" }] },
  { id: "dent", t: "عيادة أسنان", ic: "🦷", items: [...ASK_GEN,
    { q: "ما متطلب جهاز التعقيم في العيادة؟", a: "توفير جهاز التعقيم أو الاكتفاء بغرفة تعقيم مركزية داخل المنشأة وفق حاشية جدول المرفق 2. وتطبق اشتراطات مكافحة العدوى المنطبقة على الأدوات.", ks: ["annex-2|1", "reg-phi|3"], v: "غياب جهاز التعقيم وعدم توفر البديل المركزي المنصوص عليه" },
    { q: "ما الالتزام العام بمكافحة العدوى لدى الممارس؟", a: "الالتزام بمعايير مكافحة العدوى المعتمدة من الوزارة؛ تُراجع التفاصيل الخاصة بطب الأسنان في الدليل المنطبق.", ks: ["reg-hp|11", "reg-phi|3"], v: "عدم تطبيق متطلب محدد من معايير مكافحة العدوى المنطبقة" }] },
  { id: "pharm", t: "صيدلية", ic: "💊", items: [
    { q: "هل يمكن الاطلاع على ترخيص الصيدلية؟ ومتى ينتهي؟", a: "ترخيص ساري باسم المالك، والتقدم بطلب التجديد قبل الانتهاء بثلاثة أشهر على الأقل.", ks: ["law-pharm|2", "reg-pharm|7"], h: {"reg-pharm|7": "التقدم بطلب تجديد الترخيص قبل انتهاء مدته بثلاثة أشهر على الأقل"}, v: "تعمل الصيدلية دون ترخيص ساري المفعول" },
    { q: "من الصيدلي المسؤول المتواجد الآن؟ وهل يمكن الاطلاع على ترخيصه وتراخيص الفنيين؟", a: "صيدلي مرخص متواجد، وجميع الصيادلة والفنيين لديهم تراخيص مزاولة سارية.", ks: ["law-pharm|10", "reg-pharm|10", "law-hp|23"], h: {"reg-pharm|10": "لا يجوز للمنشأة الصيدلية تشغيل الصيادلة إلا بعد حصولهم على ترخيص مزاولة المهنة", "law-hp|23": "لا يجوز لفني الصيدلة صرف الوصفة الطبية إلا تحت إشراف صيدلي مرخص له"}, v: "تشغّل الصيدلية صيادلة أو فنيي صيدلة دون ترخيص مزاولة مهنة ساري" },
    { q: "هل يمكن الاطلاع على فواتير شراء المستحضرات المعروضة؟", a: "مستندات شراء لكل المستحضرات تبيّن المصدر والكمية ورقم التسجيل ورقم التشغيلة.", ks: ["law-pharm|18", "reg-pharm|18"], v: "وُجدت في الصيدلية مستحضرات دون مستندات تثبت مصدر شرائها" },
    { q: "هل جميع المستحضرات المعروضة مسجلة ومسعّرة؟", a: "لا يُعرض ولا يُباع إلا مستحضر مسجل لدى الجهة المختصة ومسعّر، وبالسعر المعتمد.", ks: ["law-pharm|19", "law-pharm|14", "reg-pharm|13"], v: "تعرض الصيدلية مستحضرات غير مسجلة أو غير مسعّرة أو بسعر مخالف" },
    { q: "ما آلية صرف الأدوية الوصفية؟", a: "لا يُصرف دواء يتطلب وصفة إلا بوصفة من طبيب مرخص، مع مراعاة استثناء الأدوية التي تحددها الوزارة والبدائل المماثلة في التركيب وفق المادة 23 وشروطها.", ks: ["law-hp|23", "reg-hp|23"], v: "صرف دواء يتطلب وصفة دونها، أو تغيير الوصفة دون تحقق الشروط النظامية" },
    { q: "ما المتطلبات المرجعية لثلاجة الأدوية بالصيدلية؟", a: "الالتزام بالمواصفات الفنية المنطبقة بموجب المادة 3 من اللائحة والمرفق 6، ومراجعة متطلبات الحفظ الواردة فيه.", ks: ["reg-pharm|3", "pharm-a6|1"], v: "عدم استيفاء متطلب محدد من المواصفات الفنية المنطبقة على ثلاجة الأدوية" },
    { q: "هل تلتزم الصيدلية بجدول المناوبة؟ وأين ملصق أوقاتها؟", a: "التقيد بجدول المناوبات المعتمد، وملصق على باب الصيدلية يبيّن أوقات المناوبة.", ks: ["reg-pharm|3"], h: {"reg-pharm|3": "يجب على الصيدليات التقيد بجدول المناوبات ليلاً ووضع ملصق على باب الصيدلية يبين أوقات المناوبة"}, v: "لم تلتزم الصيدلية بجدول المناوبة ولا يوجد ملصق بأوقاتها" },
    { q: "ما الإجراء المتبع مع العينات المجانية؟", a: "لا تُباع العينات المجانية، ويُطبع عليها «عينة مجانية».", ks: ["law-pharm|15", "reg-pharm|15"], v: "تبيع الصيدلية عينات مجانية من المستحضرات" },
    { q: "ما الإجراء المتبع مع المستحضرات المنتهية أو الموقوف تداولها؟", a: "عزلها عن المعروض وإتلافها عن طريق شركة متخصصة مرخصة.", ks: ["reg-pharm|27"], h: {"reg-pharm|27": "يتم إتلاف أي مستحضر صيدلاني يتم إيقاف تداوله عن طريق شركة متخصصة في التخلص من النفايات الطبية"}, v: "لم تُعزل المستحضرات المنتهية أو الموقوف تداولها ولم تُتلف بطريقة آمنة" }] },
  { id: "lab", t: "مختبر", ic: "🔬", items: [...ASK_GEN,
    { q: "كيف تختلف اشتراطات العاملين في المختبر؟", a: "تحدد الفقرة 1/15 (4) العاملين بحسب المختبر المستقل أو المجمع أو المستشفى وموقعه. الحد الأدنى لأخصائي مختبر لا يُعمّم؛ ورد للمختبر المتنقل وفي حالات تعاقد محددة للمجمع.", ks: ["law-phi|15", "reg-phi|15"], v: "عدم توفر الكادر المرخص المطلوب لنوع المختبر وفق البند المنطبق" },
    { q: "هل أجهزة الفحص في المختبر دقيقة ومعترف بها؟ وأين ما يثبت ذلك؟", a: "معدات دقيقة وأجهزة فحص موثوق بدقة نتائجها ومعترف بها من الهيئات المختصة، وفق المعايير الوطنية والعالمية (المرفق 24).", ks: ["reg-phi|15"], h: { "reg-phi|15": "تجهيز المختبر بالمعدات الدقيقة وأجهزة الفحص الموثوق بدقة نتائجها" }, v: "أجهزة الفحص في المختبر غير دقيقة أو غير معترف بها من الهيئات المختصة" }] },
  { id: "hosp", t: "مستشفى", ic: "🏨", items: [...ASK_GEN,
    { q: "ما المرجع الخاص بسلامة مبنى المستشفى؟", a: "تطبق الشروط الفنية للمستشفيات في المرفق 1 وكود البناء السعودي وفق البند 1/3؛ لا يُعمّم هذا المرفق على كل منشأة.", ks: ["reg-phi|3", "annex-1|6", "annex-1|10"], v: "عدم استيفاء متطلب محدد من شروط مبنى المستشفى المنطبقة" },
    { q: "ما الإجراء المتبع مع الحالات الإسعافية الخطرة؟", a: "تقديم العلاج الإسعافي لجميع الحالات الطارئة الخطرة دون مطالبة مالية قبل العلاج.", ks: ["law-phi|16", "reg-phi|16"], v: "يشترط المستشفى الدفع المسبق قبل تقديم العلاج الإسعافي للحالات الطارئة الخطرة" },
    { q: "أين غرف العزل؟ وهل يوجد في الطوارئ غرفة عزل مكتملة؟", a: "غرف عزل سالبة الضغط بالعدد المطلوب، وغرفة عزل مكتملة التجهيزات في قسم الطوارئ.", ks: ["reg-phi|11", "law-phi|11"], h: { "reg-phi|11": "غرفة عزل سالبة الضغط قسم الطوارئ غرفة عزل مكتملة التجهيزات" }, v: "لا تتوفر في المستشفى غرف العزل المطلوبة" },
    { q: "من الطبيب المناوب الآن في الطوارئ؟ وأين جدول المناوبات؟", a: "طبيب مناوب على مدار الساعة وكادر تمريضي كافٍ، وجدول مناوبات معتمد، ولا يغادر المناوب قبل التسليم.", ks: ["reg-phi|11", "reg-hp|8"], h: { "reg-phi|11": "قسم الطوارئ يجب توفير طبيب نائب على مدار الساعة" }, v: "لا يوجد طبيب مناوب في قسم الطوارئ أثناء ساعات المناوبة" },
    { q: "أين قسم التعقيم المركزي؟", a: "قسم خاص مزود بالأجهزة التي تؤمّن التعقيم بطريقة آمنة.", ks: ["reg-phi|11"], h: {"reg-phi|11": "قسم التعقيم يجب أن يتوفر في المستشفى قسم خاص مزود بكافة الأجهزة التي تؤمن عملية التعقيم بطريقة آمنة"}, v: "لا يوجد في المستشفى قسم تعقيم مستوفٍ للاشتراطات" },
    { q: "هل يمكن الاطلاع على سجل الحوادث والإصابات والوفيات؟", a: "سجل كامل للحوادث والإصابات، مع التبليغ الفوري عن الحوادث الجنائية والوفيات.", ks: ["law-phi|30"], h: {"law-phi|30": "تبلغ فوراً عن أي حادث جنائي أو وفاة وتحتفظ بسجل كامل عن الحوادث المرورية والإصابات"}, v: "لا يحتفظ المستشفى بسجل للحوادث والإصابات" }] },
];
const AK = { t: 0, cur: 0 };
function askOpen() { roundOpen("questions"); }
function askTop() {
  const dlg = $("#chk");
  dlg.scrollTop = 0;
  const active = $("#ask-body").querySelector(".kit-chip.on");
  // إبقاء القسم المختار ظاهراً في شريط الأقسام.
  active?.scrollIntoView({ block: "nearest", inline: "nearest" });
  dlg.scrollTop = 0;
}
function askDraw() {
  const T = ASK[AK.t], its = T.items, n = its.length;
  $("#ask-body").innerHTML = `<div class="ask-head">
    <div class="ask-section"><div class="ask-current" role="status" aria-live="polite">القسم الحالي: <b>${esc(T.t)}</b></div><small>${nW(n, ["سؤال واحد", "سؤالان", "أسئلة", "سؤالاً", "سؤال"], arNum)}</small></div>
    <div class="kit-chips" role="group" aria-label="اختيار القسم">${ASK.map((x, i) => `<button type="button" class="kit-chip${i === AK.t ? " on" : ""}" aria-pressed="${i === AK.t}" data-t="${i}">${x.ic} ${esc(x.t)}</button>`).join("")}</div>
    <p class="ask-hint">للتعلّم والاسترشاد فقط، وليست أداة لتقييم المنشأة أو تنفيذ جولة فعلية.</p>
    </div>
    <div class="ask-list">${its.map((it, i) => {
      const open = i === AK.cur;
      const arts = it.ks.map((k) => [k, qzArt(k)]).filter(([, a]) => a);
      return `<div class="ask-it${open ? " cur" : ""}" data-i="${i}">
        <button type="button" class="ask-q" aria-expanded="${open}" aria-controls="ask-answer-${i}"><span class="ask-n">${arNum(i + 1)}</span><b>${esc(it.q)}</b><span class="ask-chevron" aria-hidden="true"></span></button>
        <div class="ask-detail" id="ask-answer-${i}"${open ? "" : " hidden"}>
          <div class="ask-a"><b>الإجابة المطلوبة:</b> ${esc(it.a)}</div>
          <div class="kit-arts">${arts.map(([k, a]) => `<button type="button" class="kit-art" data-k="${esc(k)}" data-h="${esc((it.h && it.h[k]) || it.q + " " + it.a)}"><b>${esc(artNo(a))}</b> ${esc(KIT_DOC[a.docId] || shortTitle(state.docs.get(a.docId)?.title || "", 22))}</button>`).join("")}</div>
        </div>
      </div>`; }).join("")}</div>`;
}
$("#ask-body").addEventListener("click", (e) => {
  const art = e.target.closest(".kit-art");
  if (art) { const a = qzArt(art.dataset.k); if (a) openArticle(a, null, [], art.dataset.h, art.dataset.h); return; }
  const c = e.target.closest(".kit-chip");
  if (c) {
    const t = +c.dataset.t;
    if (!ASK[t] || t === AK.t) return;
    const previous={...AK}; dlgInner($("#chk"),()=>{Object.assign(AK,previous);askDraw();askTop();},"round-question-sec");
    Object.assign(AK, { t, cur: 0 });
    askDraw(); askTop();
    $("#ask-body").querySelector(".kit-chip.on")?.focus({preventScroll:true});
    return;
  }
  const button = e.target.closest(".ask-q");
  const it = button?.closest(".ask-it");
  if (!it) return;
  const i = +it.dataset.i;
  AK.cur = AK.cur === i ? -1 : i;
  $("#ask-body").querySelectorAll(".ask-it").forEach((el) => {
    const open = +el.dataset.i === AK.cur;
    el.classList.toggle("cur", open);
    el.querySelector(".ask-q").setAttribute("aria-expanded", String(open));
    el.querySelector(".ask-detail").hidden = !open;
  });
});

/* ---------------- الرئيسية: تحية بحسب الوقت، والتاريخ الهجري، وواقعة اليوم من بنك التدريب ---------------- */
function homeGreet() {
  const h = new Date().getHours();
  $("#hh-greet").textContent = h < 12 ? "صباح الخير" : h < 18 ? "مساء الخير" : "مساء النور";
  try { $("#hh-date").textContent = new Intl.DateTimeFormat("ar-SA-u-ca-islamic-umalqura", { weekday: "long", day: "numeric", month: "long" }).format(new Date()); } catch {}
}
homeGreet();
let dailyDay = 0;
// مجموعات تعليمية من التصنيف الموجود، لا وقائع جديدة أو أحكام جديدة.
const DAILY_TOPICS = [
  ["secret","dignity","consent","records","consult","detain"],
  ["build"], ["report"], ["pharm","stock"], ["emerg"], ["price"],
  ["care","place","abort"], ["ads","kick","colleague","insur","hr"]
];
function dailyPool() {
  const buckets = DAILY_TOPICS.map(() => []);
  for (const it of QUIZ) {
    const gs = qzGroups(it.k);
    if (gs.includes("lic") || gs.includes("penalty") || !qzArt(it.k)) continue;
    const topic = DAILY_TOPICS.findIndex(group => group.some(g => gs.includes(g)));
    if (topic >= 0) buckets[topic].push(it);
  }
  // وزّع موضوعات البنك عبر دورة كاملة، بدل عرض الوقائع المتشابهة متتابعة.
  const order = buckets.flatMap((items, topic) => items.map((it, i) => ({ it, topic, pos:(i + .5) / items.length })))
    .sort((a,b) => a.pos - b.pos || a.topic - b.topic);
  if (order.length > 2 && order[0].topic === order.at(-1).topic &&
      order.at(-2).topic !== order[0].topic && order.at(-3).topic !== order[0].topic) {
    const n = order.length;
    [order[n-2], order[n-1]] = [order[n-1], order[n-2]];
  }
  return order.map(x => x.it);
}
// واقعة اليوم: تتجدد كل يوم؛ بعد كشف الإجابة تبقى منسدلة مطوية حتى الغد
function homeDaily(openNow) {
  const pool = dailyPool(), box = $("#daily"); if (!box) return; if (!pool.length) { box.hidden = true; return; }
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 6e4) / 864e5), it = pool[day % pool.length], a = qzArt(it.k);
  dailyDay = day;
  const done = LS.get("sanad-daily-ans", -1) === day;
  // البطاقة كلها منسدلة: مفتوحة قبل الإجابة، ومطوية بعدها حتى الغد
  box.innerHTML = `<details class="dl-all"${openNow || !done ? " open" : ""}><summary class="dl-h"><span class="dl-badge">${ico("bulb")}واقعة اليوم</span><span class="muted small">ما المادة المنطبقة؟</span></summary>
    <p class="dl-q">${esc(it.q)}</p>` + (done
      ? `<div class="dl-ans">${qzAnswer(a, it.k, it.q)}</div>`
      : `<div class="dl-ans" hidden>${qzAnswer(a, it.k, it.q)}</div><button type="button" class="dl-go">${ico("eye")}اكشف الإجابة</button>`) + `</details>`;
  box.hidden = false;
}
$("#daily").addEventListener("click", (e) => {
  if (e.target.closest(".dl-go")) { LS.set("sanad-daily-ans", dailyDay); homeDaily(true); return; }
  const l = e.target.closest(".ans-link"); if (l) openArticle(qzArt(l.dataset.k));
});

/* ---------------- اختبار الكفاءة المهنية: أسئلة بوقت محدد، بلا إجابات حتى التسليم، ونتيجة في كل نظام ---------------- */
const EX = { list: [], i: 0, ans: [], flag: new Set(), end: 0, timer: null, n: 20, started: 0 };
const EX_SEC = 75; // دقيقة وربع لكل سؤال
const EX_PASS = 0.7;
const exStore = () => Object.assign({ n: 20, tries: [] }, LS.get("sanad-exam", {}));
const EX_SYS = (k) => { const d = k.split("|")[0]; return /-phi$/.test(d) ? "المؤسسات الصحية الخاصة" : /-hp$/.test(d) ? "مزاولة المهن الصحية" : /pharm/.test(d) ? "المنشآت الصيدلانية" : "الأدلة والمرفقات"; };
// بنك الاختبار: وقائع «نشّط معلوماتك» ومواقف «حقيبة المفتش»؛ وكل مواد الواقعة تُستبعد من البدائل حتى لا يكون بينها صحيح آخر
function exBank() {
  const seen = new Set(), out = [];
  for (const x of QUIZ) if (qzArt(x.k) && !seen.has(x.q)) { seen.add(x.q); out.push({ q: x.q, k: x.k, ks: [x.k], lv: x.lv || 1 }); }
  for (const sec of KIT) for (const it of sec.items) if (it.f && it.ks?.length && qzArt(it.ks[0]) && !it.ks[0].startsWith("annex") && !seen.has(it.f)) { seen.add(it.f); out.push({ q: it.f, k: it.ks[0], ks: it.ks, lv: 2, hint: it.h?.[it.ks[0]] }); }
  return out;
}
function exOptions(it, bank) {
  const fam = (k) => { const [d, n] = k.split("|"); return d.replace(/^(law|reg)-/, "") + "|" + n; };
  const bad = new Set(it.ks.map(fam)), isPen = qzGroups(it.k).includes("penalty");
  const all = [...new Set(bank.flatMap((x) => x.ks))].filter((k) => !k.startsWith("annex") && !k.startsWith("pol") && qzArt(k) && !bad.has(fam(k))
    && (isPen || !qzGroups(k).includes("penalty")) && !it.ks.some((c) => qzSameTopic(c, k)));
  const [docId, num] = [it.k.split("|")[0], +it.k.split("|")[1]];
  const pen = isPen ? shuffle(all.filter((k) => qzGroups(k).includes("penalty"))) : [];
  const near = all.filter((k) => k.split("|")[0] === docId).sort((a, b) => Math.abs(+a.split("|")[1] - num) - Math.abs(+b.split("|")[1] - num)).slice(0, 6);
  const picks = [];
  for (const k of [...pen, ...shuffle(near), ...shuffle(all)]) { if (picks.length >= 3) break; if (!picks.includes(k)) picks.push(k); }
  return shuffle([it.k, ...picks]);
}
function exOpen() {
  dlgClearInner($("#exam"));
  if (!state.articles.length) return toast("المكتبة لم تُحمَّل بعد");
  const st = exStore(), bank = exBank(), T = st.tries, last = T[T.length - 1];
  EX.n = Math.min(st.n, bank.length);
  $("#ex-title").textContent = "🎓 اختبار الكفاءة المهنية"; $("#ex-prog").textContent = "";
  const ns = [10, 20, 30, 40, 50].filter((v) => v <= bank.length);
  const mins = (n) => { const m = (n * EX_SEC) / 60; return m % 1 ? `${Math.floor(m)} دقيقة ونصف` : `${m} دقيقة`; };
  $("#ex-body").innerHTML = `<div class="ex-wrap"><div class="ex-hero"><b>التقييم الذاتي للمفتش الصحي</b><span>وقائع مركّبة ومواد متقاربة من أنظمة المؤسسات الصحية الخاصة والمهن الصحية والصيدلة، اختر المادة الحاكمة لكل واقعة.</span></div>
    <div class="card ex-card"><h4>عدد الأسئلة</h4><div class="ex-ns">${ns.map((v) => `<button type="button" data-n="${v}" class="${v === EX.n ? "on" : ""}">${arNum(v)}</button>`).join("")}</div>
      <p class="hint">${icoOf("⏱️")} الوقت يتغيّر مع العدد: دقيقة وربع لكل سؤال</p></div>
    <div class="ex-stat"><div><b id="ex-sn">${arNum(EX.n)}</b><small>سؤال</small></div><div><b id="ex-sm">${arNum(Math.round((EX.n * EX_SEC) / 60))}</b><small>دقيقة</small></div><div><b>${arNum(70)}٪</b><small>للنجاح</small></div></div>
    <div class="card ex-card"><h4>قبل أن تبدأ</h4><ul class="ex-rules"><li>${icoOf("⏱️")} الوقت لا يتوقف، وعند انتهائه يُسلَّم الاختبار تلقائياً</li><li>${icoOf("🚩")} يمكنك تعليم السؤال والرجوع إليه قبل التسليم</li><li>${icoOf("🙈")} لا تظهر الإجابات الصحيحة إلا بعد التسليم</li><li>${icoOf("📊")} نتيجتك في كل نظام بعد التسليم</li><li>${icoOf("🔒")} الاختبار خاص بك وحدك: نتيجتك ومحاولاتك تُحفظ على جهازك فقط، ولا تُرسل لأي أحد ولا لأي جهة</li></ul></div>
    ${last ? `<div class="card ex-last"><span class="muted">آخر محاولة</span><b class="${last.s / last.n >= EX_PASS ? "g" : "r"}">${arNum(Math.round((last.s / last.n) * 100))}٪ ${last.s / last.n >= EX_PASS ? "✓ ناجح" : "✗ لم يجتز"}</b></div>` : ""}
    <button type="button" id="ex-go" class="primary ex-go">ابدأ الاختبار</button>
    ${T.length ? `<button type="button" id="ex-clear" class="link-btn">مسح سجل المحاولات (${arNum(T.length)})</button>` : ""}</div>`;
  if (!$("#exam").open) $("#exam").showModal();
}
function exBegin() {
  const bank = exBank();
  // نصف الأسئلة على الأقل من المستوى المتقدم والوقائع المركّبة، والباقي عشوائي
  const hard = shuffle(bank.filter((x) => x.lv === 2)), rest = shuffle(bank.filter((x) => x.lv !== 2));
  const nH = Math.min(hard.length, Math.ceil(EX.n / 2));
  EX.list = shuffle([...hard.slice(0, nH), ...rest.slice(0, EX.n - nH), ...hard.slice(nH)].slice(0, EX.n)).map((it) => ({ ...it, opts: exOptions(it, bank) }));
  EX.i = 0; EX.ans = Array(EX.list.length).fill(null); EX.flag = new Set();
  EX.started = Date.now(); EX.end = EX.started + EX.list.length * EX_SEC * 1000;
  clearInterval(EX.timer); EX.timer = setInterval(exTick, 1000);
  exDraw();
}
const exClock = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`; };
function exTick() {
  const left = EX.end - Date.now(), el = $("#ex-clock");
  if (left <= 0) { toast("انتهى الوقت، سُلِّم الاختبار", 4000); return exFinish(); }
  if (el) { el.textContent = exClock(left); el.classList.toggle("low", left < 60000); $("#ex-tbar").style.width = `${(left / (EX.list.length * EX_SEC * 1000)) * 100}%`; }
}
function exDraw() {
  const it = EX.list[EX.i], n = EX.list.length, chosen = EX.ans[EX.i];
  $("#ex-title").textContent = `🎓 السؤال ${arNum(EX.i + 1)} من ${arNum(n)}`;
  $("#ex-prog").innerHTML = `<button type="button" id="ex-flag" class="ex-flag${EX.flag.has(EX.i) ? " on" : ""}" aria-label="تعليم السؤال">🚩</button>`;
  $("#ex-body").innerHTML = `<div class="ex-wrap"><div class="ex-time"><span class="muted">الوقت المتبقي</span><b id="ex-clock">${exClock(EX.end - Date.now())}</b></div>
    <div class="ex-tb"><i id="ex-tbar"></i></div>
    <div class="ex-dots">${EX.list.map((_, j) => `<button type="button" data-j="${j}" class="${j === EX.i ? "c" : EX.flag.has(j) ? "f" : EX.ans[j] ? "d" : ""}" aria-label="السؤال ${j + 1}"></button>`).join("")}</div>
    <div class="card ex-case"><div class="ex-ch"><span class="muted">${it.ks.length > 1 ? "واقعة مركّبة" : "واقعة"}</span>${it.lv === 2 ? `<span class="ex-hard">متقدم</span>` : ""}</div><p>${esc(it.q)}</p><b class="ex-ask">${qzGroups(it.k).includes("penalty") ? "ما مادة العقوبة؟" : "ما المادة الحاكمة للواقعة؟"}</b></div>
    <div class="ex-opts">${it.opts.map((k, j) => `<button type="button" data-k="${esc(k)}" class="${chosen === k ? "sel" : ""}"><span>${"أبجد"[j]}</span>${esc(qzShort(qzArt(k)))}</button>`).join("")}</div>
    <div class="ex-nav"><button type="button" id="ex-prev"${EX.i ? "" : " disabled"}>→ السابق</button>${EX.i + 1 < n ? `<button type="button" id="ex-next" class="primary">التالي ←</button>` : `<button type="button" id="ex-submit" class="primary">تسليم الاختبار</button>`}</div>
    ${EX.i + 1 < n ? `<button type="button" id="ex-submit" class="link-btn ex-sub2">تسليم الآن</button>` : ""}</div>`;
  exTick();
}
function exFinish() {
  dlgInner($("#exam"), exOpen, "exam-setup");
  clearInterval(EX.timer); EX.timer = null;
  const n = EX.list.length, used = Math.min(Date.now(), EX.end) - EX.started;
  const res = EX.list.map((it, j) => ({ it, a: EX.ans[j], ok: EX.ans[j] === it.k }));
  const s = res.filter((r) => r.ok).length, pct = Math.round((s / n) * 100), pass = s / n >= EX_PASS;
  const st = exStore(), prev = st.tries[st.tries.length - 1];
  st.tries = [...st.tries, { d: Date.now(), s, n, t: Math.round(used / 1000) }].slice(-30); st.n = n; LS.set("sanad-exam", st);
  const by = {}; for (const r of res) { const g = EX_SYS(r.it.k); (by[g] ||= { s: 0, n: 0 }); by[g].n++; if (r.ok) by[g].s++; }
  const sys = Object.entries(by).map(([g, v]) => [g, Math.round((v.s / v.n) * 100), v]).sort((a, b) => b[1] - a[1]);
  const weak = sys.filter(([, p]) => p < 70).map(([g]) => g);
  const col = (p) => (p >= 80 ? "#2f8a4c" : p >= 70 ? "#d9a520" : "#c0392b");
  const diff = prev ? pct - Math.round((prev.s / prev.n) * 100) : null;
  EX.res = res;
  $("#ex-title").textContent = "🎓 نتيجتك"; $("#ex-prog").textContent = "";
  $("#ex-body").innerHTML = `<div class="ex-wrap"><div class="card ex-score"><div class="ex-medal">${pass ? "🏅" : "📘"}</div><b style="color:${col(pct)}">${arNum(pct)}٪</b>
      <strong style="color:${pass ? "#2f8a4c" : "#c0392b"}">${pass ? "ناجح" : "لم يجتز"}، ${arNum(s)} من ${arNum(n)}</strong>
      <span class="muted">الوقت: ${nW(Math.max(1, Math.round(used / 60000)), ["دقيقة واحدة", "دقيقتان", "دقائق", "دقيقة", "دقيقة"], arNum)}${diff !== null ? ` · ${diff > 0 ? `أفضل من محاولتك السابقة بـ ${arNum(diff)}٪` : diff < 0 ? `أقل من محاولتك السابقة بـ ${arNum(-diff)}٪` : "مثل محاولتك السابقة"}` : ""}</span></div>
    <div class="card ex-card"><h4>مستواك في كل نظام</h4>${sys.map(([g, p, v]) => `<div class="ex-sys"><div><span>${esc(g)}</span><b style="color:${col(p)}">${arNum(p)}٪ <small class="muted">(${arNum(v.s)}/${arNum(v.n)})</small></b></div><div class="ex-tb"><i style="width:${p}%;background:${col(p)}"></i></div></div>`).join("")}</div>
    ${weak.length ? `<div class="card ex-tip">💡 <b>ركّز على:</b> ${weak.map(esc).join("، ")}.</div>` : `<div class="card ex-tip">💡 مستواك متوازن في جميع الأنظمة، استمر.</div>`}
    <div class="ex-nav"><button type="button" id="ex-review"${s < n ? "" : " disabled"}>📖 راجع أخطائي (${arNum(n - s)})</button><button type="button" id="ex-new" class="primary">اختبار جديد</button></div>
    <p class="hint small ex-priv">🔒 هذه النتيجة خاصة بك وتبقى على جهازك فقط، ولا تُرسل لأحد.</p></div>`;
  EX.html = $("#ex-body").innerHTML; $("#exam").scrollTop = 0;
}
function exShowResult() { $("#ex-title").textContent = "🎓 نتيجتك"; $("#ex-body").innerHTML = EX.html; $("#exam").scrollTop=0; }
function exReview() {
  dlgInner($("#exam"), exShowResult, "exam-result");
  const bad = EX.res.filter((r) => !r.ok);
  $("#ex-title").textContent = `🎓 مراجعة الأخطاء (${arNum(bad.length)})`;
  $("#ex-body").innerHTML = `<div class="ex-wrap">${bad.map(({ it, a }) => { const c = qzArt(it.k);
    return `<div class="card ex-rv"><p class="ex-rq">${esc(it.q)}</p>
      <div class="tr-v no"><span>✗</span><div>إجابتك: ${a ? esc(qzShort(qzArt(a))) : "لم تُجب"}</div></div>
      ${qzAnswer(c, it.k, it.q, it.hint)}</div>`; }).join("")}
    <div class="ex-nav"><button type="button" id="ex-back">→ النتيجة</button><button type="button" id="ex-new" class="primary">اختبار جديد</button></div></div>`;
  $("#exam").scrollTop = 0;
}
$("#ex-open").addEventListener("click", exOpen);
$("#ex-close").addEventListener("click", () => {
  if (EX.timer) return askConfirm("الخروج يُلغي هذه المحاولة. هل تريد الخروج؟").then((y) => { if (y) { clearInterval(EX.timer); EX.timer = null; $("#exam").close(); } });
  $("#exam").close();
});
$("#exam").addEventListener("cancel", (e) => {
  if (EX.timer) { e.preventDefault(); askConfirm("الرجوع يُلغي هذه المحاولة. هل تريد الرجوع لإعدادات الاختبار؟").then(y=>{if(y){clearInterval(EX.timer);EX.timer=null;exOpen();}}); }
});
$("#exam").addEventListener("click", (e) => {
  const nb = e.target.closest(".ex-ns button");
  if (nb) { EX.n = +nb.dataset.n; const st = exStore(); st.n = EX.n; LS.set("sanad-exam", st);
    document.querySelectorAll(".ex-ns button").forEach((x) => x.classList.toggle("on", x === nb));
    $("#ex-sn").textContent = arNum(EX.n); $("#ex-sm").textContent = arNum(Math.round((EX.n * EX_SEC) / 60)); return; }
  if (e.target.id === "ex-go" || e.target.id === "ex-new") return e.target.id === "ex-new" ? exOpen() : exBegin();
  if (e.target.id === "ex-clear") return askConfirm("مسح سجل محاولات الاختبار؟").then((y) => { if (y) { LS.set("sanad-exam", { ...exStore(), tries: [] }); exOpen(); } });
  if (e.target.closest("#ex-flag")) { EX.flag.has(EX.i) ? EX.flag.delete(EX.i) : EX.flag.add(EX.i); return exDraw(); }
  const o = e.target.closest(".ex-opts button"); if (o) { EX.ans[EX.i] = o.dataset.k; return exDraw(); }
  const d = e.target.closest(".ex-dots button"); if (d) { EX.i = +d.dataset.j; return exDraw(); }
  if (e.target.id === "ex-prev") { EX.i--; return exDraw(); }
  if (e.target.id === "ex-next") { EX.i++; return exDraw(); }
  if (e.target.id === "ex-submit") {
    const un = EX.ans.filter((x) => !x).length, fl = EX.flag.size;
    return askConfirm(un || fl ? `${un ? `لم تُجب عن ${nW(un, ["سؤال واحد", "سؤالين", "أسئلة", "سؤالاً", "سؤال"], arNum)}. ` : ""}${fl ? `ولديك ${nW(fl, ["سؤال واحد معلَّم", "سؤالان معلَّمان", "أسئلة معلَّمة", "سؤالاً معلَّماً", "سؤال معلَّم"], arNum)}. ` : ""}هل تريد التسليم؟` : "تسليم الاختبار وعرض النتيجة؟").then((y) => y && exFinish());
  }
  if (e.target.id === "ex-review") return exReview();
  if (e.target.id === "ex-back") return dlgInnerBack($("#exam"));
  const l = e.target.closest(".ex-rv .link-btn"); if (l) return openArticle(qzArt(l.dataset.k));
});

/* المتصفح يتولى السحب الأصلي؛ لا نرسل history.back مرة ثانية.
   تطبيق iOS المثبت مستقلًا فقط: نملك إيماءة أفقية من الحافة ونمنع الافتراضي عند التقاطها. */
if ((/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) && navigator.standalone === true) {
  let sx=0, sy=0, ok=false, owned=false;
  addEventListener("touchstart",e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;ok=e.touches.length===1&&(sx<24||sx>innerWidth-24)&&navDesired();owned=false;},{passive:true});
  addEventListener("touchmove",e=>{if(!ok)return;const t=e.touches[0],dx=t.clientX-sx,dy=Math.abs(t.clientY-sy);
    if(dy>35&&dy>Math.abs(dx)){ok=false;return;}
    if(Math.abs(dx)>18&&Math.abs(dx)>dy*1.6&&((sx<24&&dx>0)||(sx>innerWidth-24&&dx<0))&&e.cancelable){e.preventDefault();owned=true;}
  },{passive:false});
  addEventListener("touchcancel",()=>{ok=false;owned=false;},{passive:true});
  addEventListener("touchend",e=>{if(!ok||!owned)return;ok=false;owned=false;const t=e.changedTouches[0],dx=t.clientX-sx,dy=Math.abs(t.clientY-sy);
    if(Math.abs(dx)>70&&dy<50&&navDesired()){if(e.cancelable)e.preventDefault();history.back();}
  },{passive:false});
}
