// أدوات مستقلة لا تعتمد على واجهة المتصفح، لتسهيل اختبار الحالات الحدّية.
export function answerStats(total, answers) {
  const counts = { ok: 0, no: 0, skip: 0, unanswered: 0 };
  for (let i = 0; i < total; i++) {
    const v = answers[i]?.v;
    if (v === "ok" || v === "no" || v === "skip") counts[v]++;
    else counts.unanswered++;
  }
  const applicable = counts.ok + counts.no;
  return { ...counts, applicable, answered: total - counts.unanswered,
    percent: applicable ? Math.round(counts.ok / applicable * 100) : null,
    complete: !counts.unanswered, allOk: !counts.unanswered && applicable > 0 && !counts.no };
}
export function validOrigIndex(x) {
  return x && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length > 0 &&
    Object.entries(x).every(([u, f]) => /^https:\/\//.test(u) && typeof f === "string" && /^[A-Za-z0-9_.-]+\.pdf$/i.test(f));
}
export function validLibrary(x) {
  return x && Number.isFinite(x.version) && Array.isArray(x.docs) && x.docs.length > 0 &&
    x.docs.every(d => d && typeof d.id === "string" && typeof d.title === "string" && Array.isArray(d.articles) && d.articles.every(a => a && typeof a.text === "string"));
}
export const BACKUP_META = ["facilities", "tpl", "fontData", "ltrFonts", "ltrHead", "ltrLearn", "recipGroups", "pendingEvidence"];
export const BACKUP_PREFS = ["author", "org", "sigTitle", "model", "topk", "fnBasket", "sanad-theme", "sanad-fs", "sanad-night", "sanad-pins", "sanad-recent", "sanad-qz", "sanad-exam", "sanad-train-seen", "sanad-train-last", "sanad-train-best", "sanad-artfs", "sanad-ltr-title", "sanad-ltr-auto", "sanad-tile-order", "sanad-tile-off", "sanad-round-tile-v1", "sanad-tool-cam", "sanad-bk-every", "sanad-daily-ans"];
// لا تُنسخ مفاتيح الاتصال أو رمز القفل أو بيانات استرجاعه.
export function encodeBackup(_k, v) {
  if (v instanceof ArrayBuffer) {
    const a = new Uint8Array(v); let s = "";
    for (let i=0;i<a.length;i+=32768) s += String.fromCharCode(...a.subarray(i,i+32768));
    return { __sanadBinary: btoa(s) };
  }
  return v;
}
export function decodeBackup(_k, v) {
  if (v && typeof v === "object" && Object.keys(v).length === 1 && typeof v.__sanadBinary === "string") {
    return Uint8Array.from(atob(v.__sanadBinary), c => c.charCodeAt(0)).buffer;
  }
  return v;
}
const obj = v => !!v && typeof v === "object" && !Array.isArray(v);
const strings = v => Array.isArray(v) && v.every(x=>typeof x==="string");
const facs = v => Array.isArray(v) && v.every(f=>obj(f) && (typeof f.name==="string" || typeof f.lic==="string") && ["name","lic","type","city","sup","exp","id"].every(k=>f[k]==null||typeof f[k]==="string"));
function validMeta({key,value:v}) {
  if (key==="facilities") return facs(v);
  if (key==="fontData") return v===null || v instanceof ArrayBuffer;
  if (key==="ltrFonts") return Array.isArray(v) && v.every(f=>obj(f)&&typeof f.name==="string"&&/^ml-[\p{L}\p{N}-]+$/u.test(f.fam)&&f.data instanceof ArrayBuffer);
  if (key==="recipGroups") return Array.isArray(v) && v.every(obj);
  if (key==="pendingEvidence") return Array.isArray(v) && v.every(obj);
  if (key==="ltrLearn") return obj(v) && Object.values(v).every(x=>typeof x==="string");
  return v===null || obj(v);
}
function validPref(k,v) {
  if (typeof v!=="string") return false;
  if (["author","org","sigTitle","model"].includes(k)) return true;
  if (k==="topk") return /^\d+$/.test(v)&&+v>=1&&+v<=40;
  if (k==="sanad-theme") return ["auto","dark","light","night","glass"].includes(v);
  if (k==="sanad-fs") return ["0.9","1","1.15","1.3"].includes(v);
  if (["sanad-ltr-title","sanad-ltr-auto","sanad-round-tile-v1"].includes(k)) return ["0","1"].includes(v);
  let x; try{x=JSON.parse(v);}catch{return false;}
  if (k==="sanad-tool-cam") return typeof x==="boolean";
  if (k==="sanad-bk-every") return [0,7,30].includes(x);
  if (k==="sanad-artfs") return typeof x==="number"&&x>=.5&&x<=3;
  if (k==="sanad-daily-ans") return typeof x==="string"||typeof x==="number";
  if (["sanad-recent","sanad-tile-order","sanad-tile-off"].includes(k)) return strings(x);
  if (k==="fnBasket") return Array.isArray(x)&&x.every(r=>obj(r)&&typeof r.id==="string"&&obj(r.o));
  if (k==="sanad-pins") return Array.isArray(x)&&x.every(r=>obj(r)&&typeof r.k==="string"&&typeof r.id==="string"&&typeof r.label==="string");
  if (k==="sanad-night") return obj(x)&&typeof x.auto==="boolean"&&[x.from,x.to].every(t=>typeof t==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(t));
  if(k==="sanad-qz") return obj(x)&&Array.isArray(x.rounds)&&obj(x.miss);
  if(k==="sanad-exam") return obj(x)&&Array.isArray(x.tries);
  return obj(x);
}
export function validateBackup(x) {
  if (!x || x.app !== "tayyeef" || ![1,2].includes(x.version)) throw new Error("الملف ليس نسخة احتياطية مدعومة من سَنَد.");
  const stores = ["docs","articles","history","letters"];
  for (const s of stores) {
    if (x[s] === undefined && x.version === 1) x[s] = [];
    if (!Array.isArray(x[s]) || x[s].some(r => !r || typeof r !== "object" || typeof r.id !== "string" || !r.id)) throw new Error("بنية السجلات غير صالحة: " + s);
    if (new Set(x[s].map(r=>r.id)).size !== x[s].length) throw new Error("توجد سجلات مكررة في النسخة.");
  }
  const docs = new Set(x.docs.map(d=>d.id));
  const counts = new Map(); for (const a of x.articles) counts.set(a.docId, (counts.get(a.docId)||0)+1);
  if (x.docs.some(d=>typeof d.title !== "string" || (d.count!=null && d.count!==(counts.get(d.id)||0))) || x.articles.some(a=>typeof a.text !== "string" || !docs.has(a.docId))) throw new Error("بيانات الوثائق والمواد غير متسقة.");
  if (x.meta !== undefined && (!Array.isArray(x.meta) || x.meta.some(r=>!r || !BACKUP_META.includes(r.key) || !Object.hasOwn(r,"value") || !validMeta(r)) || new Set(x.meta.map(r=>r.key)).size !== x.meta.length)) throw new Error("بيانات الإعدادات غير صالحة.");
  if (x.prefs !== undefined && (!x.prefs || typeof x.prefs !== "object" || Array.isArray(x.prefs) || Object.entries(x.prefs).some(([k,v])=>!BACKUP_PREFS.includes(k)||!validPref(k,v)))) throw new Error("تفضيلات النسخة غير صالحة.");
  if (x.facilities !== undefined && !facs(x.facilities)) throw new Error("بيانات المنشآت غير صالحة.");
  return x;
}
