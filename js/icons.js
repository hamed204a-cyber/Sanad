// أيقونات خطية موحّدة (بأسلوب Lucide، رخصة ISC) بدل الرموز التعبيرية في الأزرار والعناوين.
// ico(name) يعيد SVG بلون النص وحجمه. وdecorateIcons يستبدل الرمز التعبيري في أول نص الزر أو العنوان بالأيقونة المقابلة،
// ويحذف الرموز التي لا مقابل رسمياً لها من الأزرار، ويراقب الصفحة ليشمل ما يُرسم لاحقاً.
const P = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  volume: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  quote: '<path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h8"/>',
  clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h6M9 18h3"/>',
  checklist: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM8.5 11.5l1.5 1.5 3-3M8.5 16.5l1.5 1.5 3-3M15 12h1M15 17h1"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
  save: '<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 3v5h7V3M8 21v-7h8v7"/>',
  share: '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="m8.3 10.7 7.4-4.2M8.3 13.3l7.4 4.2"/>',
  pen: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  book: '<path d="M4 19.5V5a2 2 0 0 1 2-2h13v15H6a2 2 0 0 0-2 2.5zM4 19.5A2 2 0 0 0 6 21h13"/><path d="M9 7h6M9 10.5h6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
  cap: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2.5 9 2.5 12 0v-5M22 9v6"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h.01M12 11h.01M15.5 11h.01"/>',
  briefcase: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18M11 13v2h2v-2"/>',
  ask: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M10 9.5a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2v.5M12 15.5h.01"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h.01M15.5 18h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  print: '<path d="M7 9V3h10v6M7 18H5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="7" y="14" width="10" height="7"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  building: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16M16 9h2a2 2 0 0 1 2 2v10M3 21h18"/><path d="M10 7v4M8 9h4M8 15h.01M12 15h.01"/>',
  scale: '<path d="M12 3v18M7 21h10M5 7h14"/><path d="M5 7l-3 7a3 3 0 0 0 6 0L5 7zM19 7l-3 7a3 3 0 0 0 6 0l-3-7z"/>',
  alert: '<path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  sparkles: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  pin: '<path d="M12 17v4M8 3h8l-1 6 3 3v2H6v-2l3-3z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.8-4M4 4v4h4M4 13a8 8 0 0 0 14.8 4M20 20v-4h-4"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  check: '<path d="m5 12 5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  back: '<path d="M9 6l6 6-6 6"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
  stetho: '<path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v2a5 5 0 0 0 10 0v-2"/><circle cx="20" cy="11" r="2"/>',
  pill: '<rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-45 12 12)"/><path d="m9.5 9.5 5 5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 3.5 6"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8 3h8l-2 6.4M10 9.4 8 3M12 12.5l.9 1.8 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8a8 8 0 0 0 16 0v-3a2 2 0 0 0-4 0"/>',
};
export const ico = (n, cls = "") => P[n] ? `<svg class="sv${cls ? " " + cls : ""}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>` : "";
// مقابل كل رمز تعبيري شائع في الواجهة
export const EMO = {
  "🔊": "volume", "🔈": "volume", "⏹": "stop", "⏹️": "stop", "📎": "quote", "📋": "clipboard", "☆": "star", "★": "star", "⭐": "star",
  "🗂️": "file", "🗂": "file", "📄": "file", "📃": "file", "📑": "file", "🧾": "file", "📝": "pen", "✍️": "pen", "✏️": "pen", "🖊️": "pen",
  "📷": "camera", "📸": "camera", "🖼️": "image", "💾": "save", "📤": "upload", "📥": "download", "⬇️": "download", "⬆️": "upload",
  "📚": "book", "📖": "book", "📘": "book", "🎯": "target", "🎓": "cap", "💬": "chat", "🧰": "briefcase", "🗣️": "ask", "🗣": "ask", "🧮": "calc", "🔢": "calc", "📂": "folder", "🏥": "building",
  "💡": "bulb", "🚩": "flag", "🗑️": "trash", "🗑": "trash", "🖨️": "print", "🔒": "lock", "🔐": "lock", "⚙️": "settings", "🏥": "building",
  "🏢": "building", "⚖️": "scale", "⚠️": "alert", "ℹ️": "info", "✨": "sparkles", "⏱️": "clock", "⏰": "clock", "📅": "calendar", "📆": "calendar",
  "📌": "pin", "🔗": "link", "🔄": "refresh", "🔁": "refresh", "👁️": "eye", "🔍": "search", "🔎": "search", "🎙️": "mic", "🎤": "mic",
  "🩺": "stetho", "💊": "pill", "🛡️": "shield", "👥": "users", "🏅": "medal", "🔔": "bell", "📁": "folder", "🔤": "search", "🧑‍⚕️": "stetho", "👨‍⚕️": "stetho",
  "✅": "check", "✔️": "check", "✓": "check", "❌": "x", "✖️": "x",
};
// رمز تعبيري (مع محدِّد التنويع والوصلات) في أول النص
const LEAD = /^\s*((?:\p{Extended_Pictographic}|[☆★✓])(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*)\s*/u;
const SEL = "button, .btn-like, summary, .link-btn, .tile-ic, .tool-ic, .up-ic, .fac-ic, .scw-ic, .kit-sec-h, .ch-chip, .chip, .qz-top > b, .qz-top > h3, dialog h3, dialog h4, .card > h3, .card > h4";
function fix(el) {
  if (el.dataset.ico === "1" || el.closest(".no-ico")) return;
  const tn = [...el.childNodes].find((n) => !(n.nodeType === 3 && !n.textContent.trim()));
  if (!tn || tn.nodeType !== 3) return;
  const m = tn.textContent.match(LEAD); if (!m) return;
  const name = EMO[m[1]] || EMO[m[1].replace(/️/g, "")];
  // زر صغير محتواه رمز فقط (مثل 🚩 أو ×): يُستبدل الرمز بالأيقونة دون نص
  const rest = tn.textContent.slice(m[0].length);
  if (name) { const s = document.createElement("span"); s.className = rest.trim() ? "ico-w" : "ico-w solo"; s.innerHTML = ico(name); el.insertBefore(s, tn); tn.textContent = rest; }
  else if (el.matches("button, .btn-like, .link-btn") && rest.trim()) tn.textContent = rest; // رمز بلا مقابل رسمي في زر نصي: يُحذف
  el.dataset.ico = "1";
}
export function decorateIcons(root = document.body) {
  if (root.matches?.(SEL)) fix(root);
  root.querySelectorAll?.(SEL).forEach(fix);
}
let q = new Set(), raf = 0;
export function watchIcons() {
  decorateIcons();
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === "characterData") { const p = m.target.parentElement?.closest(SEL); if (p) { delete p.dataset.ico; q.add(p); } continue; }
      for (const n of m.addedNodes) if (n.nodeType === 1) q.add(n); else if (n.nodeType === 3 && n.parentElement) { const p = n.parentElement.closest(SEL); if (p) { delete p.dataset.ico; q.add(p); } }
    }
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; const s = q; q = new Set(); s.forEach((n) => n.isConnected && decorateIcons(n)); });
  }).observe(document.body, { childList: true, subtree: true, characterData: true });
}
