// الفهم الذكي في «حاورني» (تجريبي): نموذج صغير متعدد اللغات يعمل على الجهاز نفسه، بلا مفتاح ولا اشتراك ولا خروج من التطبيق.
// يُنزَّل مرة واحدة (نحو 130 ميغا) ثم يعمل بدون إنترنت. لا يكتب النموذج شيئاً ولا يجزم بمادة:
// يقيس قرب الواقعة من الحالات المدققة مسبقاً (الحقيبة ودليل الجولة)، ويقترح أقربها ليختار المفتش، والمادة تُعرض من نصها في المكتبة.
const MODEL = "Xenova/paraphrase-multilingual-MiniLM-L12-v2";
const VEC_CACHE = "sanad-ai-vecs";
let tf = null, ext = null, loading = null, idx = null;

export const smartOn = () => localStorage.getItem("smartOn") === "1";
export const smartReady = () => !!ext;

async function lib() {
  if (tf) return tf;
  tf = await import("../vendor/tf/transformers.min.js");
  tf.env.allowLocalModels = false;
  tf.env.useBrowserCache = true;
  tf.env.backends.onnx.wasm.wasmPaths = new URL("../vendor/tf/", import.meta.url).href;
  return tf;
}

// onProg(نسبة 0..100) أثناء التنزيل الأول
export function smartLoad(onProg) {
  if (ext) return Promise.resolve(ext);
  if (loading) return loading;
  const got = new Map();
  loading = lib().then((t) => t.pipeline("feature-extraction", MODEL, {
    dtype: "q8", device: "wasm",
    progress_callback: (p) => {
      if (p.status !== "progress" || !p.total) return;
      got.set(p.file, [p.loaded, p.total]);
      let a = 0, b = 0; for (const [l, s] of got.values()) { a += l; b += s; }
      onProg?.(Math.round((a / b) * 100));
    },
  })).then((e) => (ext = e)).catch((err) => { loading = null; throw err; });
  return loading;
}

const embed = async (arr) => (await ext(arr, { pooling: "mean", normalize: true })).tolist();
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };

// cases: [{ code, t }] — تمثيل الحالات يُحسب مرة ويُحفظ على الجهاز، ويُعاد حسابه إن تغيّرت الحالات
export async function smartIndex(cases) {
  const key = hash(MODEL + "|" + cases.map((c) => c.code + "=" + c.t).join("|"));
  if (idx?.key === key) return idx;
  const url = `./ai-vecs/${key}.json`;
  let vecs = null;
  try { const r = await (await caches.open(VEC_CACHE)).match(url); if (r) vecs = await r.json(); } catch {}
  if (!vecs || vecs.length !== cases.length) {
    await smartLoad();
    vecs = [];
    for (let i = 0; i < cases.length; i += 16) vecs.push(...(await embed(cases.slice(i, i + 16).map((c) => c.t))).map((v) => v.map((x) => Math.round(x * 1e4) / 1e4)));
    try { const c = await caches.open(VEC_CACHE); for (const k of await c.keys()) await c.delete(k); await c.put(url, new Response(JSON.stringify(vecs), { headers: { "content-type": "application/json" } })); } catch {}
  }
  idx = { key, cases, vecs };
  return idx;
}

// أقرب k حالات للواقعة، مع درجة القرب (للعرض فقط، لا للجزم)
export async function smartSuggest(text, k = 3) {
  if (!idx) return [];
  await smartLoad();
  const [q] = await embed([text]);
  return idx.vecs.map((v, i) => ({ ...idx.cases[i], s: v.reduce((s, x, j) => s + x * q[j], 0) }))
    .sort((a, b) => b.s - a.s).slice(0, k);
}

export async function smartRemove() {
  ext = null; loading = null; idx = null;
  localStorage.removeItem("smartOn");
  await Promise.all(["sanad-ai-lib", "transformers-cache", VEC_CACHE].map((c) => caches.delete(c).catch(() => {})));
}
