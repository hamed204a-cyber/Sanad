// قراءة ضوئية (OCR) داخل الجهاز — مجانية وتعمل بدون إنترنت بعد أول تحميل
let workerP = null;
let progressCb = null;
const V = (p) => new URL("../vendor/" + p, import.meta.url).href;

async function getWorker() {
  if (!workerP) {
    workerP = (async () => {
      const mod = await import("../vendor/tesseract/tesseract.esm.min.js");
      const createWorker = mod.createWorker || mod.default.createWorker;
      // بيانات اللغة العربية مخزّنة نصاً (gzip+base64) لتعمل على أي استضافة؛ يفكّها العامل بنفسه
      const wrap = `const LANG=${JSON.stringify(V("tesseract/lang/ara.traineddata.gz.b64.txt"))};
const _f=self.fetch.bind(self);
self.fetch=async(u,o)=>{ if(String(u).endsWith("/ara.traineddata")){ const t=(await (await _f(LANG)).text()).trim();
 const b=atob(t),a=new Uint8Array(b.length); for(let i=0;i<b.length;i++)a[i]=b.charCodeAt(i);
 return new Response(a,{status:200}); } return _f(u,o); };
importScripts(${JSON.stringify(V("tesseract/worker.min.js"))});`;
      const w = await createWorker("ara", 1, {
        workerPath: URL.createObjectURL(new Blob([wrap], { type: "text/javascript" })),
        workerBlobURL: false,
        corePath: V("tesseract/"),
        langPath: V("tesseract/lang"),
        gzip: false,
        cacheMethod: "none",
        logger: (m) => progressCb?.(m),
      });
      await w.setParameters({ tessedit_pageseg_mode: "4" });
      return w;
    })();
    workerP.catch(() => { workerP = null; });
  }
  return workerP;
}

// تحويل الصورة إلى تدرّج رمادي وتحجيمها لتسريع القراءة وتحسينها
export async function prepareImage(src, maxW = 2400) {
  const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  ctx.filter = "grayscale(1) contrast(1.25)";
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}

const BIDI = /[‎‏‪-‮⁦-⁩﻿]/g;
export function cleanOcr(t) {
  return t.normalize("NFKC").replace(BIDI, "").split("\n").map((l) => {
    const m = l.trim().match(/^[:\s]*[\)\(]?\s*([0-9٠-٩]+)\s*[\(\)]?\s*[:\s]*((?:ال)?ماد[ةه])\s*$/);
    return m ? `${m[2]} (${m[1]}):` : l.trim();
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export async function ocrCanvas(canvas, onProgress) {
  progressCb = (m) => {
    if (m.status === "recognizing text") onProgress?.(`قراءة النص ${Math.round(m.progress * 100)}٪`);
    else if (/load|initializ/.test(m.status)) onProgress?.("تحميل محرك القراءة...");
  };
  const w = await getWorker();
  const { data } = await w.recognize(canvas);
  return cleanOcr(data.text);
}

// قراءة مع درجة الثقة لكل كلمة: أسطر من كلمات {t, low} لتظليل الكلمات المشكوك فيها
export async function ocrCanvasLines(canvas, onProgress) {
  progressCb = (m) => {
    if (m.status === "recognizing text") onProgress?.(`قراءة النص ${Math.round(m.progress * 100)}٪`);
    else if (/load|initializ/.test(m.status)) onProgress?.("تحميل محرك القراءة...");
  };
  const w = await getWorker();
  const { data } = await w.recognize(canvas, {}, { text: true, blocks: true });
  const cl = (s) => String(s || "").normalize("NFKC").replace(BIDI, "").trim();
  const lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) {
    for (const l of p.lines || []) { const ws = (l.words || []).map((x) => ({ t: cl(x.text), low: x.confidence < 60 })).filter((x) => x.t); if (ws.length) lines.push(ws); }
    lines.push([]);
  }
  if (!lines.some((l) => l.length)) return cleanOcr(data.text || "").split("\n").map((l) => (l.trim() ? l.trim().split(/\s+/).map((t) => ({ t, low: false })) : []));
  return lines;
}

export async function ocrImageFile(file, onProgress) {
  return ocrCanvas(await prepareImage(file), onProgress);
}

// صفحات PDF → صور → نص
export async function pdfPagesToCanvases(file, { maxPages = 20, scale = 2.2, onProgress } = {}) {
  const lib = await import("../vendor/pdf.min.mjs");
  lib.GlobalWorkerOptions.workerSrc = V("pdf.worker.min.mjs");
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  const n = Math.min(pdf.numPages, maxPages);
  for (let i = 1; i <= n; i++) {
    onProgress?.(`تجهيز الصفحة ${i} من ${n}`);
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale });
    const c = document.createElement("canvas");
    c.width = vp.width; c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    out.push(c);
  }
  return { canvases: out, total: pdf.numPages };
}

export async function ocrPdf(file, { maxPages = 200, onProgress } = {}) {
  const { canvases, total } = await pdfPagesToCanvases(file, { maxPages, onProgress });
  const pages = [];
  for (let i = 0; i < canvases.length; i++) {
    pages.push(await ocrCanvas(canvases[i], (m) => onProgress?.(`صفحة ${i + 1} من ${canvases.length}: ${m}`)));
  }
  return { text: pages.join("\n"), pages: canvases.length, total };
}

// صورة مضغوطة لحفظها مع المذكرة
export function canvasToJpeg(canvas, maxW = 1400, q = 0.82) {
  const scale = Math.min(1, maxW / canvas.width);
  const c = document.createElement("canvas");
  c.width = Math.round(canvas.width * scale); c.height = Math.round(canvas.height * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return { dataUrl: c.toDataURL("image/jpeg", q), width: c.width, height: c.height };
}
