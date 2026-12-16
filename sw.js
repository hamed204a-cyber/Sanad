// يحفظ التطبيق كاملاً على الجهاز ليعمل بدون إنترنت
const CACHE = "sanad-v1.10.36";
const SHELL = [
  "./", "index.html", "styles.css", "manifest.webmanifest",
  "js/app.js", "js/db.js", "js/text.js", "js/legal.js", "js/extract.js",
  "vendor/ai.bundle.js", "vendor/export.bundle.js", "js/ocr.js", "js/classify.js", "js/fines.js", "js/annexmap.js", "js/dialect.js", "js/train.js", "js/chat.js", "js/chkdata.js", "js/icons.js", "js/letters.js", "js/healthdays.js", "img/waste-room.webp", "img/waste-room-bad.webp", "img/pharm-bad.webp", "img/ster-bad.webp", "img/exam-bad.webp", "img/ster-good.webp", "img/lab-bad.webp", "img/lab-good.webp", "img/er-bad.webp", "img/er-good.webp", "img/store-good.webp", "img/store-bad.webp", "img/store-bad2.webp", "img/pharm-bad2.webp", "img/pharm-good2.webp", "img/ward-bad.webp", "img/ward-good.webp", "img/xray-bad.webp", "img/cos-bad.webp", "img/cos-good.webp", "img/xray-good.webp", "img/exam-good.webp", "img/dent-bad.webp", "img/pharm-good.webp", "img/dent-good.webp", "img/exam-mix.webp", "img/dent-mix.webp", "img/ster-mix.webp", "img/pharm-mix.webp", "img/store-mix.webp", "img/lab-mix.webp", "img/er-mix.webp", "img/waste-mix.webp", "img/cos-mix.webp", "img/er-mix2.webp", "img/waste-mix2.webp", "img/cos-mix2.webp", "img/proc-mix.webp", "img/dial-mix.webp", "img/fire-mix.webp",
  "vendor/tesseract/tesseract.esm.min.js", "vendor/tesseract/worker.min.js", "vendor/tesseract/lang/ara.traineddata.gz.b64.txt", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs", "vendor/mammoth.browser.min.js", "vendor/qrcode.js", "vendor/pdf-lib.esm.min.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "data/library.json", "orig/index.json", "fonts/majalla.ttf", "fonts/khalid-art.ttf", "fonts/plex-ar-400-arabic.woff2", "fonts/plex-ar-600-arabic.woff2", "fonts/plex-ar-700-arabic.woff2", "fonts/plex-ar-400-latin.woff2", "fonts/plex-ar-600-latin.woff2", "fonts/plex-ar-700-latin.woff2", "img/letterhead.png", "img/tpl-default.jpg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE && k !== "sanad-orig").map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // طلبات الذكاء الاصطناعي تمر مباشرة
  if (url.pathname.includes("/orig/") && url.pathname.endsWith(".pdf")) return; // نسخ الأصول الرسمية: يقرأ العارض منها أجزاءً بحسب الصفحة، فلا تُخزن كاملة
  if (url.pathname.endsWith(".apk")) return; // ملف التثبيت لا يُخزن (كبير ويتجدد)
  if (url.pathname.endsWith("/data/library.json")) {
    // الشبكة أولاً لتصل تحديثات المكتبة، ثم النسخة المحفوظة
    // رد غير سليم (خطأ في الخادم أو بوابة شبكة) لا يحل محل النسخة المحفوظة
    e.respondWith(fetch(e.request).then((r) => { if (!r.ok) return caches.match(e.request).then((hit) => hit || r); const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); return r; }).catch(() => caches.match(e.request)));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok) { const cp = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, cp)); }
    return r;
  })).catch(() => (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())));
});

// حالة الجاهزية بدون إنترنت: كم ملفاً من ملفات التطبيق محفوظ على الجهاز، وإعادة تحميل الناقص أو الكل عند الطلب
async function offlineStatus() {
  const c = await caches.open(CACHE);
  const miss = [];
  for (const u of SHELL) if (!(await c.match(u, { ignoreSearch: true }))) miss.push(u);
  return { t: "offline-status", cache: CACHE, total: SHELL.length, have: SHELL.length - miss.length, miss };
}
self.addEventListener("message", (e) => {
  const d = e.data || {}, reply = (x) => (e.ports && e.ports[0] ? e.ports[0].postMessage(x) : e.source && e.source.postMessage(x));
  if (d.t === "offline-status") e.waitUntil(offlineStatus().then(reply));
  else if (d.t === "offline-refill") e.waitUntil(caches.open(CACHE).then(async (c) => {
    // ملف ملف حتى لا يُفشل ملفٌ واحد تعذّر تحميله تحميلَ البقية
    let failed = 0;
    for (const u of SHELL) { try { const r = await fetch(new Request(u, { cache: "reload" })); if (r.ok) await c.put(u, r); else failed++; } catch { failed++; } }
    return { ...(await offlineStatus()), failed };
  }).then(reply));
});
