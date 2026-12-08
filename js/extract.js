// استخراج النص من ملفات PDF و Word و TXT داخل الجهاز
let pdfjs = null;

async function loadPdf() {
  if (!pdfjs) {
    pdfjs = await import("../vendor/pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
  }
  return pdfjs;
}

async function pdfToText(buf, onProgress) {
  const lib = await loadPdf();
  const pdf = await lib.getDocument({ data: buf }).promise;
  const pages = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(`قراءة الصفحة ${p} من ${pdf.numPages}`);
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    // تجميع العناصر في أسطر حسب الإحداثي الرأسي، وترتيبها من اليمين لليسار
    const rows = [];
    for (const it of content.items) {
      if (!("str" in it) || !it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      let row = rows.find((r) => Math.abs(r.y - y) < 3);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push({ x, s: it.str });
    }
    rows.sort((a, b) => b.y - a.y);
    pages.push(rows.map((r) => r.items.sort((a, b) => b.x - a.x).map((i) => i.s).join(" ")).join("\n"));
  }
  return pages.join("\n");
}

export async function fileToText(file, onProgress) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return pdfToText(await file.arrayBuffer(), onProgress);
  if (name.endsWith(".docx")) {
    if (!window.mammoth) {
      await new Promise((res, rej) => {
        const s = document.createElement("script");
        s.src = new URL("../vendor/mammoth.browser.min.js", import.meta.url).href;
        s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }
    const r = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
    return r.value;
  }
  if (name.endsWith(".doc")) throw new Error("صيغة .doc القديمة غير مدعومة. احفظ الملف بصيغة .docx أو PDF.");
  return await file.text();
}

// نسبة الحروف العربية — لاكتشاف ملفات PDF المصوّرة أو المشوّهة
export function arabicRatio(text) {
  const letters = (text.match(/\p{L}/gu) || []).length;
  const ar = (text.match(/[؀-ۿﭐ-﷿ﹰ-﻿]/g) || []).length;
  return letters ? ar / letters : 0;
}

// اكتشاف النص المقلوب الناتج عن ربط الحروف (ligatures) في ملفات PDF المصدّرة من Word
export function looksGarbled(text) {
  const words = text.split(/\s+/).filter((w) => w.length > 2);
  if (words.length < 50) return false;
  const bad = words.filter((w) => /^(امل|اإل|إال|اال)/.test(w)).length;
  return bad / words.length > 0.012;
}
