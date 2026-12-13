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
    Promise.resolve(fn(t)).then((r) => (result = r));
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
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

  deleteDocument(docId) {
    return tx(["docs", "articles"], "readwrite", async (t) => {
      const as = t.objectStore("articles");
      const keys = await reqP(as.index("docId").getAllKeys(docId));
      for (const k of keys) as.delete(k);
      t.objectStore("docs").delete(docId);
    });
  },

  async exportAll() {
    const [docs, articles, history, letters] = await Promise.all([this.getAll("docs"), this.getAll("articles"), this.getAll("history"), this.getAll("letters")]);
    return { app: "tayyeef", version: 1, exportedAt: new Date().toISOString(), docs, articles, history, letters };
  },

  importAll(data) {
    return tx(["docs", "articles", "history", "letters"], "readwrite", (t) => {
      for (const d of data.docs || []) t.objectStore("docs").put(d);
      for (const a of data.articles || []) t.objectStore("articles").put(a);
      for (const h of data.history || []) t.objectStore("history").put(h);
      for (const l of data.letters || []) if (l && l.id) t.objectStore("letters").put(l);
    });
  },
};
