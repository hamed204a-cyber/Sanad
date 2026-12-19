// يحفظ التطبيق كاملاً على الجهاز ليعمل بدون إنترنت
const CACHE = "sanad-v1.10.49";
const SHELL = [
  "./", "index.html", "styles.css", "devices.css", "js/devices.js", "js/devices-data.js", "orig/Ministry_Rules_Documents_Medical-sterilization.pdf", "orig/eServices_Licences_Documents_0025.pdf", "orig/eServices_Licences_Documents_0056.pdf", "orig/eServices_Licences_Documents_0060.pdf", "orig/eServices_Licences_Documents_06.pdf", "orig/eServices_Licences_Documents_102.pdf", "orig/eServices_Licences_Documents_18.pdf", "orig/eServices_Licences_Documents_2.pdf", "orig/eServices_Licences_Documents_24.pdf", "orig/eServices_Licences_Documents_26.pdf", "orig/eServices_Licences_Documents_35.pdf", "orig/eServices_Licences_Documents_39.pdf", "orig/eServices_Licences_Documents_41.pdf", "orig/eServices_Licences_Documents_42.pdf", "orig/eServices_Licences_Documents_45.pdf", "orig/eServices_Licences_Documents_47.pdf", "orig/eServices_Licences_Documents_55.pdf", "manifest.webmanifest",
  "js/app.js", "js/db.js", "js/text.js", "js/legal.js", "js/extract.js",
  "vendor/ai.bundle.js", "vendor/export.bundle.js", "js/ocr.js", "js/classify.js", "js/fines.js", "js/annexmap.js", "js/dialect.js", "js/train.js", "js/chat.js", "js/chkdata.js", "js/icons.js", "js/letters.js", "js/healthdays.js", "img/waste-room.webp", "img/waste-room-bad.webp", "img/pharm-bad.webp", "img/ster-bad.webp", "img/exam-bad.webp", "img/ster-good.webp", "img/lab-bad.webp", "img/lab-good.webp", "img/er-bad.webp", "img/er-good.webp", "img/store-good.webp", "img/store-bad.webp", "img/store-bad2.webp", "img/pharm-bad2.webp", "img/pharm-good2.webp", "img/ward-bad.webp", "img/ward-good.webp", "img/xray-bad.webp", "img/cos-bad.webp", "img/cos-good.webp", "img/xray-good.webp", "img/exam-good.webp", "img/dent-bad.webp", "img/pharm-good.webp", "img/dent-good.webp", "img/exam-mix.webp", "img/dent-mix.webp", "img/ster-mix.webp", "img/pharm-mix.webp", "img/store-mix.webp", "img/lab-mix.webp", "img/er-mix.webp", "img/waste-mix.webp", "img/cos-mix.webp", "img/er-mix2.webp", "img/waste-mix2.webp", "img/cos-mix2.webp", "img/proc-mix.webp", "img/dial-mix.webp", "img/fire-mix.webp",
  "img/prep-mix.webp", "img/prep-mix2.webp", "img/prep-mix3.webp", "img/recep-mix.webp", "img/ster-decon.webp", "img/ster-mix2.webp", "img/ster-store.webp", "img/ward-mix.webp", "img/xray-mix.webp",
  "js/audit.js", "orig/checksums.json",
  "vendor/tesseract/tesseract.esm.min.js", "vendor/tesseract/worker.min.js", "vendor/tesseract/lang/ara.traineddata.gz.b64.txt", "vendor/pdf.min.mjs", "vendor/pdf.worker.min.mjs", "vendor/mammoth.browser.min.js", "vendor/qrcode.js", "vendor/pdf-lib.esm.min.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/apple-touch-icon.png",
  "data/library.json", "orig/index.json", "fonts/majalla.ttf", "fonts/khalid-art.ttf", "fonts/plex-ar-400-arabic.woff2", "fonts/plex-ar-600-arabic.woff2", "fonts/plex-ar-700-arabic.woff2", "fonts/plex-ar-400-latin.woff2", "fonts/plex-ar-600-latin.woff2", "fonts/plex-ar-700-latin.woff2", "img/letterhead.png", "img/tpl-default.jpg",
];

async function validResponse(u, r) {
  if (!r || !r.ok || r.status === 206) return false;
  const p = new URL(u, self.location.href).pathname;
  if (p.endsWith("/data/library.json")) {
    try { const x=await r.clone().json(); return Number.isFinite(x.version) && Array.isArray(x.docs) && x.docs.length>0 && x.docs.every(d=>d && typeof d.id==="string" && typeof d.title==="string" && Array.isArray(d.articles) && d.articles.every(a=>a && typeof a.text==="string")); } catch { return false; }
  }
  if (p.endsWith("/orig/index.json") || p.endsWith("/orig/checksums.json")) {
    try { const x=await r.clone().json(); return x && !Array.isArray(x) && Object.keys(x).length>0 && Object.entries(x).every(([k,v])=>p.endsWith("/index.json") ? /^https:\/\//.test(k)&&typeof v==="string"&&/^[A-Za-z0-9_.-]+\.pdf$/i.test(v) : /^orig\/[A-Za-z0-9_.-]+\.pdf$/i.test(k)&&typeof v==="string"&&/^[a-f0-9]{64}$/.test(v)); } catch { return false; }
  }
  if(p.endsWith(".pdf")) {try{return new TextDecoder().decode((await r.clone().arrayBuffer()).slice(0,5))==="%PDF-";}catch{return false;}}
  const type=r.headers.get("content-type") || "";
  // صفحات بوابات الشبكة لا تحل محل ملفات الشيفرة أو الصور.
  if (p.endsWith(".js") || p.endsWith(".mjs") || p.endsWith(".css") || p.endsWith(".webp") || p.endsWith(".png") || p.endsWith(".woff2") || p.endsWith(".ttf")) return !type.includes("text/html");
  return true;
}
self.addEventListener("install", (e) => {
  e.waitUntil((async()=>{
    const c=await caches.open(CACHE);
    // addAll عملية ذرية، ثم تحقق من الفهارس قبل تنشيط الإصدار.
    await c.addAll(SHELL.map(u=>new Request(u,{cache:"reload"})));
    for (const u of SHELL) if (!(await validResponse(u,await c.match(u)))) { await caches.delete(CACHE); throw new Error("invalid shell"); }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => /^sanad-v\d+\.\d+\.\d+$/.test(k) && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/orig/") && url.pathname.endsWith(".pdf")) return;
  if (url.pathname.endsWith(".apk")) return;
  // الفهرس وبصماته من الإصدار نفسه؛ لا تُخلط مخازن تطبيقات أخرى.
  e.respondWith((async()=>{
    const c=await caches.open(CACHE);
    const hit=await c.match(e.request,{ignoreSearch:true});
    if (url.pathname.endsWith("/data/library.json")) {
      try {const r=await fetch(e.request);if(await validResponse(e.request.url,r)){await c.put(e.request,r.clone());return r;}}catch{}
      return hit || Response.error();
    }
    if (hit) return hit;
    try { const r=await fetch(e.request); if(await validResponse(e.request.url,r)) { if(SHELL.some(u=>new URL(u,self.location.href).pathname===url.pathname)) await c.put(e.request,r.clone()); return r; } }
    catch {}
    return e.request.mode==="navigate" ? (await c.match("index.html")) || Response.error() : Response.error();
  })());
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
    for (const u of SHELL) { try { const r = await fetch(new Request(u, { cache: "reload" })); if (await validResponse(u,r)) await c.put(u, r); else failed++; } catch { failed++; } }
    return { ...(await offlineStatus()), failed };
  }).then(reply));
});
