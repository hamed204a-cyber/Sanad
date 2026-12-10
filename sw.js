// يحفظ التطبيق كاملاً على الجهاز ليعمل بدون إنترنت
const CACHE = "sanad-v1.9.27";
const SHELL = [
  "./", "index.html", "styles.css", "manifest.webmanifest",
  "js/app.js", "js/db.js", "js/text.js", "js/legal.js", "js/extract.js",
  "vendor/ai.bundle.js", "vendor/export.bundle.js", "js/ocr.js", "js/classify.js", "js/fines.js", "js/annexmap.js", "js/dialect.js", "js/train.js", "js/chat.js", "img/waste-room.webp", "img/waste-room-bad.webp", "img/pharm-bad.webp", "img/ster-bad.webp", "img/exam-bad.webp", "img/ster-good.webp", "img/lab-bad.webp", "img/lab-good.webp", "img/er-bad.webp", "img/er-good.webp", "img/store-good.webp", "img/store-bad.webp", "img/store-bad2.webp", "img/pharm-bad2.webp", "img/pharm-good2.webp", "img/ward-bad.webp", "img/ward-good.webp", "img/xray-bad.webp", "img/cos-bad.webp", "img/cos-good.webp", "img/xray-good.webp", "img/exam-good.webp", "img/dent-bad.webp", "img/pharm-good.webp", "img/dent-good.webp",
  "vendor/tesseract/tesseract.esm.min.js", "vendor/tesseract/worker.min.js", "vendor/tesseract/lang/ara.traineddata.gz.b64.txt", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs", "vendor/mammoth.browser.min.js", "vendor/qrcode.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "data/library.json", "fonts/majalla.ttf", "fonts/khalid-art.ttf", "img/letterhead.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // طلبات الذكاء الاصطناعي تمر مباشرة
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
