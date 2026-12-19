import { BACKUP_META, validateBackup } from "./audit.js";
// تخزين محلي على الجهاز (IndexedDB) — يعمل بدون إنترنت
const DB_NAME = "tayyeef";
const DB_VER = 2;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("articles")) {
        const s = db.createObjectStore("articles", { keyPath: "id" });
        s.createIndex("docId", "docId");
      }
      if (!db.objectStoreNames.contains("history")) db.createObjectStore("history", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "key" });
      if (!db.objectStoreNames.contains("letters")) db.createObjectStore("letters", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function tx(stores, mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    let failure;
    t.oncomplete = () => failure ? reject(failure) : resolve(result);
    t.onerror = () => reject(failure || t.error);
    t.onabort = () => reject(failure || t.error || new Error("أُلغي الحفظ"));
    const abort = (err) => { failure = err; try { t.abort(); } catch { reject(err); } };
    try { Promise.resolve(fn(t)).then((r) => (result = r), abort); } catch (err) { abort(err); }
  }));
}

const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const db = {
  getAll: (store) => tx([store], "readonly", (t) => reqP(t.objectStore(store).getAll())),
  get: (store, key) => tx([store], "readonly", (t) => reqP(t.objectStore(store).get(key))),
  put: (store, val) => tx([store], "readwrite", (t) => { t.objectStore(store).put(val); }),
  del: (store, key) => tx([store], "readwrite", (t) => { t.objectStore(store).delete(key); }),

  async getMeta(key, def = null) { const r = await this.get("meta", key); return r ? r.value : def; },
  setMeta(key, value) { return this.put("meta", { key, value }); },

  // حفظ نظام كامل مع مواده (يستبدل النسخة السابقة بنفس المعرّف)
  saveDocument(doc, articles) {
    return tx(["docs", "articles"], "readwrite", async (t) => {
      const as = t.objectStore("articles");
      const keys = await reqP(as.index("docId").getAllKeys(doc.id));
      for (const k of keys) as.delete(k);
      t.objectStore("docs").put({ ...doc, count: articles.length });
      articles.forEach((a, i) => as.put({ ...a, id: `${doc.id}#${i}`, docId: doc.id, seq: i }));
    });
  },

  // حفظ عدة وثائق دفعة واحدة: [[doc, articles], ...]
  saveDocuments(list) {
    return tx(["docs", "articles"], "readwrite", async (t) => {
      const as = t.objectStore("articles"), ds = t.objectStore("docs");
      for (const [doc, articles] of list) {
        const keys = await reqP(as.index("docId").getAllKeys(doc.id));
        for (const k of keys) as.delete(k);
        ds.put({ ...doc, count: articles.length });
        articles.forEach((a, i) => as.put({ ...a, id: `${doc.id}#${i}`, docId: doc.id, seq: i }));
      }
    });
  },

  deleteDocument(docId) {
    return tx(["docs", "articles"], "readwrite", async (t) => {
      const as = t.objectStore("articles");
      const keys = await reqP(as.index("docId").getAllKeys(docId));
      for (const k of keys) as.delete(k);
      t.objectStore("docs").delete(docId);
    });
  },

  async exportAll() {
    const stores = ["docs", "articles", "history", "letters", "meta"];
    const [docs, articles, history, letters, meta] = await tx(stores, "readonly",
      t => Promise.all(stores.map(s => reqP(t.objectStore(s).getAll()))));
    return { app: "tayyeef", version: 2, exportedAt: new Date().toISOString(), docs, articles, history, letters, meta: meta.filter(r => BACKUP_META.includes(r.key)) };
  },

  importAll(data) {
    validateBackup(data);
    return tx(["docs", "articles", "history", "letters", "meta"], "readwrite", async (t) => {
      const ds = t.objectStore("docs"), as = t.objectStore("articles");
      const accepted = new Set(), skipped = [];
      for (const d of data.docs) {
        const current = await reqP(ds.get(d.id));
        // المرجع المدمج الحالي لا يُستبدل بنسخة قديمة من جهاز آخر.
        if (current?.source === "bundled" || d.source === "bundled") { skipped.push(d.id); continue; }
        for (const k of await reqP(as.index("docId").getAllKeys(d.id))) as.delete(k);
        ds.put(d); accepted.add(d.id);
      }
      let articles = 0;
      for (const a of data.articles) if (accepted.has(a.docId)) { as.put(a); articles++; }
      for (const h of data.history) t.objectStore("history").put(h);
      for (const l of data.letters) t.objectStore("letters").put(l);
      for (const m of data.meta || []) t.objectStore("meta").put(m);
      return { docs: accepted.size, articles, skipped: skipped.length };
    });
  },
};
