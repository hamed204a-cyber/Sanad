// محرك النصوص العربية: التطبيع، تقسيم المواد، البحث (BM25)

const TASHKEEL = /[ؐ-ًؚ-ٰٟۖ-ۭـ]/g;

export function toWesternDigits(s) {
  return s
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

// تطبيع للبحث فقط (لا يغيّر النص المعروض)
export function norm(s) {
  return toWesternDigits(String(s || "").normalize("NFKC"))
    .replace(TASHKEEL, "")
    .replace(/[إأآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .toLowerCase();
}

const STOP = new Set(
  "في من على الى إلى عن مع او أو و ثم ان أن إن كان كانت يكون تكون هذا هذه ذلك تلك التي الذي الذين اللذين اللتين ما ماذا لا لم لن قد كل اي أي بين حتى عند غير بعد قبل منه منها فيه فيها عليه عليها له لها به بها هو هي هم هن نحن انا أنا انت هل كيف متى اين لماذا اذا إذا وقد ولا ولم وهو وهي او كما ايضا أيضا يتم تم حيث فقط مثل لدى لدي حول ضد دون عبر خلال وفق وفقا طبقا بشأن شأن بدون الا إلا وان وإن فان فإن حسب بحسب اعلى أعلى اقل أقل المعتمد معتمد".split(" ").map(norm)
);

const PREFIXES = ["وبال", "وكال", "فبال", "وال", "بال", "كال", "فال", "لل", "ال", "وب", "ول", "فل", "و", "ف", "ب", "ل"];
const SUFFIXES = ["يات", "ات", "ون", "ين", "ان", "تين", "تان", "ها", "هم", "هن", "كم", "نا", "يه", "ه", "ي", "ا"];

// كلمات «ان» فيها من أصلها لا علامة مثنى (حيوان ≠ حيوي)
const KEEP_AN = new Set(["حيوان", "انسان", "مكان", "زمان", "بيان", "لسان", "ميدان", "عنوان", "ديوان", "سرطان", "ضمان", "امان", "ايمان", "ادمان", "احسان", "نسيان", "بستان", "برهان", "طغيان", "بنيان", "استبيان", "ميزان", "عدوان", "نقصان", "فقدان", "رمضان", "سلطان", "الوان", "اسنان", "اذان"]);
export function stem(w) {
  let t = w;
  for (const p of PREFIXES) {
    if (t.startsWith(p) && t.length - p.length >= 3) { t = t.slice(p.length); break; }
  }
  if (KEEP_AN.has(t)) return t;
  for (const s of SUFFIXES) {
    if (t.endsWith(s) && t.length - s.length >= 3) { t = t.slice(0, -s.length); break; }
  }
  return t;
}

export function tokenize(s) {
  const out = [];
  for (const raw of norm(s).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || raw.length < 2 || STOP.has(raw)) continue;
    out.push(stem(raw));
  }
  return out;
}

/* ---------- الأعداد الترتيبية العربية ---------- */
const UNITS = {
  اول: 1, اولي: 1, حادي: 1, حاديه: 1, واحد: 1,
  ثاني: 2, ثانيه: 2, ثالث: 3, ثالثه: 3, رابع: 4, رابعه: 4,
  خامس: 5, خامسه: 5, سادس: 6, سادسه: 6, سابع: 7, سابعه: 7,
  ثامن: 8, ثامنه: 8, تاسع: 9, تاسعه: 9, عاشر: 10, عاشره: 10,
};
const TENS = {
  عشرون: 20, عشرين: 20, ثلاثون: 30, ثلاثين: 30, اربعون: 40, اربعين: 40,
  خمسون: 50, خمسين: 50, ستون: 60, ستين: 60, سبعون: 70, سبعين: 70,
  ثمانون: 80, ثمانين: 80, تسعون: 90, تسعين: 90,
  مائه: 100, مئه: 100, ماءه: 100, مايه: 100, مائتان: 200, مائتين: 200, مئتان: 200, مئتين: 200,
};

const N_UNITS = Object.fromEntries(Object.entries(UNITS).map(([k, v]) => [norm(k), v]));
const N_TENS = Object.fromEntries(Object.entries(TENS).map(([k, v]) => [norm(k), v]));

function bareWord(w) {
  let t = norm(w).replace(/[^\p{L}\p{N}]/gu, "");
  if (t.startsWith("وال")) t = t.slice(3);
  else if (t.startsWith("ال")) t = t.slice(2);
  else if (t.startsWith("و") && t.length > 3) t = t.slice(1);
  return t;
}

function isOrdinalWord(w) {
  const b = bareWord(w);
  return b in N_UNITS || b in N_TENS || b === "عشر" || b === "عشره" || b === "بعد";
}

export function ordinalToNumber(words) {
  let total = 0, unit = 0, any = false;
  for (const w of words) {
    const b = bareWord(w);
    if (b in N_UNITS) { unit = N_UNITS[b]; total += unit; any = true; }
    else if (b === "عشر" || b === "عشره") { total += 10; any = true; }
    else if (b in N_TENS) { total += N_TENS[b]; any = true; }
  }
  return any ? total : null;
}

/* ---------- تقسيم النص إلى مواد ---------- */
const HEAD_RE = /^[\s\(\[«"]*(?:ال)?ماد[ةه]\s*[\(\[]?\s*(.*)$/;

export function parseHeading(line) {
  const n = line.normalize("NFKC").replace(TASHKEEL, "").trim();
  const m = n.match(HEAD_RE);
  if (!m) return null;
  let rest = toWesternDigits(m[1]).trim();
  let num = null, label = "";

  const dm = rest.match(/^(\d{1,4})(\s*(?:مكرر(?:ة|ه)?|\/\s*\d+))?/);
  if (dm) {
    num = parseInt(dm[1], 10);
    label = dm[0].trim();
    rest = rest.slice(dm[0].length);
  } else {
    const words = rest.split(/\s+/);
    const used = [];
    for (const w of words) {
      const clean = w.replace(/[\(\)\[\]:：\-–—،,.]/g, "");
      if (clean && isOrdinalWord(clean) && used.length < 7) used.push(clean);
      else break;
    }
    num = ordinalToNumber(used);
    if (num == null) return null;
    label = used.join(" ");
    // إزالة الكلمات المستخدمة من بقية السطر
    let idx = 0;
    for (const u of used) idx = rest.indexOf(u, idx) + u.length;
    rest = rest.slice(idx);
    const mk = rest.match(/^\s*(مكرر(?:ة|ه)?)/);
    if (mk) { label += " " + mk[1]; rest = rest.slice(mk[0].length); }
  }
  const hadDelimiter = /^\s*[\)\]»"]?\s*[:：\-–—]/.test(rest) || /^\s*[\)\]]/.test(rest);
  rest = rest.replace(/^\s*[\)\]»"]?\s*[:：\-–—]?\s*/, "");
  // استبعاد الإحالات داخل الجمل: "المادة الثالثة من هذا النظام ..."
  if (!hadDelimiter && rest && /^(من|في|من هذا|من هذه|بعد|الواردة|المشار|السابقة|المذكورة|اعلاه|أعلاه)(?=\s|$|[،,.])/.test(rest)) return null;
  if (!hadDelimiter && rest.length > 0 && rest.length < 4) return null;
  return { num, label, rest };
}

export function splitArticles(text) {
  const lines = String(text).replace(/\r/g, "").split("\n");
  const articles = [];
  let preamble = [];
  let cur = null, lastNum = 0;
  for (const line of lines) {
    const h = line.trim().length < 400 ? parseHeading(line) : null;
    const accept = h && (lastNum === 0 || h.num > lastNum || h.num === 1 || /مكرر|\//.test(h.label));
    if (accept) {
      if (cur) articles.push(cur);
      cur = { num: h.num, label: h.label, lines: h.rest ? [h.rest] : [] };
      lastNum = h.num;
    } else if (cur) cur.lines.push(line);
    else preamble.push(line);
  }
  if (cur) articles.push(cur);
  return {
    preamble: cleanText(preamble.join("\n")),
    articles: articles.map((a) => ({ num: a.num, label: a.label, text: cleanText(a.lines.join("\n")) })).filter((a) => a.text.length > 0),
  };
}

export function cleanText(t) {
  return t.replace(/[ \t ]+/g, " ").replace(/\n{3,}/g, "\n\n").split("\n").map((l) => l.trim()).join("\n").trim();
}

/* ---------- مرادفات وعبارات المصطلحات النظامية ---------- */
const SYN_WORDS = [
  "منشاه مؤسسه مستشفي مجمع عياده",
  "يعمل تعمل يزاول تزاول زاول مزاوله ممارسه يمارس تمارس فتح",
  "طبيب ممارس",
  "تصنيف تسجيل",
  "ترخيص رخصه",
  "اعلان دعايه",
  "سعر اسعار",
  "خطا اهمال",
  "ليزر يزر",
  "غرفه موقع مخزن مستودع",
  "حراره تكييف",
  "سالب سلبي",
  "طوارئ طارئه اسعاف اسعافي",
  "دواء ادويه",
  "بيع يبيع تبيع صرف يصرف تصرف",
];
const SYN = SYN_WORDS.map((g) => new Set(g.split(" ").map((w) => tokenize(w)[0]).filter(Boolean)));
// كلمات الواقعة مع مرادفاتها، ومطابقة بالبادئة للكلمات الطويلة (حرار ← حرارته)
export function termMatcher(text) {
  const ts = new Set(tokenize(text));
  for (const t of [...ts]) for (const g of SYN) if (g.has(t)) for (const o of g) ts.add(o);
  const list = [...ts];
  return (w) => list.find((t) => w === t || (t.length >= 4 && w.startsWith(t))) || null;
}
// مثل termMatcher لكن يعيد الكلمة الأصلية من البحث ومعها هل كانت المطابقة بمرادف
export function origMatcher(text) {
  const map = new Map();
  for (const t of new Set(tokenize(text))) {
    if (!map.has(t) || map.get(t)[1]) map.set(t, [t, false]);
    for (const g of SYN) if (g.has(t)) for (const o of g) if (!map.has(o)) map.set(o, [t, true]);
  }
  // الجذع قد يقصّ أكثر من اللازم (إعلان ← اعل)، فتُضاف الكلمة نفسها دون «ال» وأخواتها لتطابق «إعلانية»
  for (const raw of norm(text).split(/[^\p{L}\p{N}]+/u)) {
    if (!raw || STOP.has(raw)) continue;
    const st = stem(raw), bare = raw.replace(/^(وبال|وال|بال|فال|كال|لل|ال)(?=..)/, "");
    if (bare.length >= 4 && st.length < 4 && !map.has(bare)) map.set(bare, [st, false]);
    // «وصفة» يقصّها الجذع إلى «صفه» (كأن الواو حرف عطف) بينما «الوصفة/بوصفه» ← «وصف»: يُضاف «وصف» أيضاً
    const b2 = bare.replace(/ه$/, "");
    if (b2 !== bare && b2.length >= 3 && st.length < 4 && st !== b2 && !map.has(b2)) map.set(b2, [st, false]);
  }
  const list = [...map.keys()];
  return (w) => { const k = list.find((t) => w === t || (t.length >= 4 && w.startsWith(t))); return k ? map.get(k) : null; };
}
const PHRASES = [
  { q: /(دون|بدون|بلا|غير)( \S+){0,3} (ترخيص|رخصه|تصريح)/, a: /(دون|بغير|بدون) (ترخيص|رخصه)/ },
];

// مسافة التحرير (حذف/إضافة/استبدال/تبديل حرفين متجاورين) مع توقف مبكر
function editDist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let pp = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (pp && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, pp[j - 2] + 1);
      cur.push(v); if (v < low) low = v;
    }
    if (low > max) return max + 1;
    pp = prev; prev = cur;
  }
  return prev[b.length];
}

/* ---------- فهرس البحث BM25 ---------- */
// ألفاظ الشكاوى الشائعة التي قد لا ترد في المكتبة بصيغتها: لا تُصحَّح إلى كلمة قريبة الرسم (ملغي ≠ ملفي)
const KEEP = new Set("ملغي ملغى ملغيه ملغية ملغاه ملغاة مسحوب مسحوبه موقوف موقوفه مغلق مغلقه مقفل مقفله منتهي منتهيه سكليف زكام رشح مزور مزوره مزيف مزيفه مضروب مضروبه تجارب شاش مناوب مناوبه خلوه فيلر بوتكس بوتوكس حجامه حجامة افشى افشي أفشى فضح سيفتي اوتوكلاف كوفيد كورونا سناب مشهوره مشهور قدام هذاك ذولا وشلون ابغى يبغى شايل يجيب يروح يصير بكرا فلوس شايب عجوز سواق خدامه دكان بسطه مريول منشفه فوطه بالوعه غايب غايبه مداوم اوفر تايم بريك يسب يشتم عربون اعرف تعرف نعرف يعرف".split(" ").map((w) => norm(w)));

export class SearchIndex {
  constructor() { this.clear(); }
  clear() { this.docs = []; this.post = new Map(); this.lens = []; this.avg = 1; this.titleTok = []; this.keysByLen = null; this.toks = []; }

  build(articles, docTitles) {
    this.clear();
    let total = 0;
    articles.forEach((a, i) => {
      // صفحة إنجليزية مترجمة: تدخل ترجمتها العربية في البحث حتى يصل إليها المفتش بالعربية
      const toks = tokenize(a.tr ? a.text + "\n" + a.tr : a.text);
      this.docs.push(a);
      this.toks.push(toks);
      this.lens.push(toks.length);
      total += toks.length;
      this.titleTok.push(new Set(tokenize(docTitles.get(a.docId) || "")));
      const tf = new Map();
      for (const t of toks) tf.set(t, (tf.get(t) || 0) + 1);
      for (const [t, c] of tf) {
        let arr = this.post.get(t);
        if (!arr) this.post.set(t, (arr = []));
        arr.push(i, c);
      }
    });
    this.avg = articles.length ? total / articles.length : 1;
    this.normTexts = articles.map((a) => norm(a.tr ? a.text + " " + a.tr : a.text));
    // جودة النص: جداول مستخرجة بخطوط «|» أو نصوص مشوّهة (حروف لاتينية وأرقام متناثرة) تُخفَّض
    this.quality = articles.map((a) => {
      const t = a.text, nonSpace = t.replace(/\s/g, "").length || 1;
      const ar = (t.match(/[\u0600-\u06FF]/g) || []).length / nonSpace;
      const pipes = (t.match(/\|/g) || []).length;
      let q = 1;
      if (pipes >= 4) q *= pipes >= 12 ? 0.45 : 0.65;
      if (ar < 0.6) q *= 0.7;
      return q;
    });
    this.heads = articles.map((a) => new Set(tokenize(a.text.slice(0, 160))));
  }

  // تصحيح الأخطاء الإملائية في كلمات البحث (الصدلية ← الصيدلية): كلمة غير موجودة في المكتبة
  // تُستبدل بأقرب كلمة شائعة في المكتبة (فرق حرف واحد، أو حرفين في الكلمات الطويلة)
  df(t) { const a = this.post.get(t); return a ? a.length / 2 : 0; }
  correct(query) {
    if (!this.docs.length) return query;
    if (!this.keysByLen) { this.keysByLen = new Map(); for (const k of this.post.keys()) { const L = k.length; if (!this.keysByLen.has(L)) this.keysByLen.set(L, []); this.keysByLen.get(L).push(k); } }
    const fixed = new Map();
    for (const w of query.split(/[^\p{L}\p{N}]+/u)) {
      const nw = norm(w);
      if (nw.length < 4 || STOP.has(nw) || KEEP.has(nw) || fixed.has(w)) continue;
      const st = stem(nw);
      if (st.length < 3) continue;
      const own = this.df(st);
      if (own > 0) continue; // كلمة موجودة في المكتبة لا تُصحَّح (عمولة ≠ عملة)
      // فعل بضمير الجماعة أو المخاطب (فصلوا، طردوه، منعوها) أصله موجود في المكتبة: لا يُصحَّح إلى كلمة أخرى (فصلوا ≠ فكلوا)
      const bare = nw.replace(/(وها|وهم|وهن|وه|وا|ون)$/, "");
      if (bare !== nw && bare.length >= 3 && (this.df(stem(bare)) > 0 || this.df(bare) > 0)) continue;
      if (st.length >= 4 && own === 0) { let pre = 0; for (const k of this.post.keys()) if (k.startsWith(st) && (pre += this.df(k)) > 3) break; if (pre > 3) continue; }
      // فعل مضارع لمصدر موجود (تشغل/يشغل ← تشغيل، توظف ← توظيف) لا يُصحَّح إلى كلمة أخرى
      const verb = st.slice(0, -1) + "ي" + st.slice(-1);
      if (this.df(verb) > 0 || (/^[يتن]/.test(st) && this.df("ت" + verb.slice(1)) > 0)) continue;
      const maxD = st.length >= 7 ? 2 : 1;
      let best = null;
      for (let L = st.length - maxD; L <= st.length + maxD; L++) for (const k of this.keysByLen.get(L) || []) {
        const d = editDist(st, k, maxD); if (d > maxD) continue;
        const f = this.df(k); if (f < 20) continue;
        if (!best || d < best.d || (d === best.d && f > best.f)) best = { k, d, f };
      }
      if (!best) continue;
      if (st.includes(best.k) || best.k.includes(st)) continue; // زيادة حرف أو نقصه في الطرف صيغة أخرى للكلمة لا خطأ إملائي (تكلم/كلم)
      const i = nw.indexOf(st);
      let out = nw.slice(0, i) + best.k + nw.slice(i + st.length);
      if (/[ةه]$/.test(w)) out = out.replace(/ه$/, "ة");
      fixed.set(w, out);
    }
    if (!fixed.size) return query;
    return query.split(/([^\p{L}\p{N}]+)/u).map((w) => fixed.get(w) || w).join("");
  }

  search(query, { limit = 25, docIds = null, boostDocs = null } = {}) {
    // «أعلى من الطبيعي / غير طبيعي» وصفٌ لا موضوع، فلا يُبحث به
    query = norm(query).replace(/(من|عن|غير) ?ال?طبيعي(ه)?/g, " ");
    const qt = [...new Set(tokenize(query))];
    if (!qt.length || !this.docs.length) return [];
    const N = this.docs.length, k1 = 1.4, b = 0.75;
    const scores = new Map();
    const matched = new Map();
    const direct = new Map(); // مطابقة بلفظ الواقعة نفسه (لا بمرادف)
    // توسيع الاستعلام بمرادفات المصطلحات النظامية (منشأة ← مؤسسة، يعمل ← يزاول…)
    const terms = qt.map((t) => [t, t, 1]);
    for (const t of qt) for (const g of SYN) if (g.has(t)) for (const o of g) if (o !== t && !qt.includes(o)) terms.push([o, t, 0.7]);
    for (const [t, orig, w] of terms) {
      // مطابقة كاملة + مطابقة بالبادئة للكلمات الطويلة
      const keys = [t];
      if (t.length >= 4) for (const k of this.post.keys()) if (k !== t && k.startsWith(t)) keys.push(k);
      for (const key of keys) {
        const arr = this.post.get(key);
        if (!arr) continue;
        const df = arr.length / 2;
        const idf = w * Math.log(1 + (N - df + 0.5) / (df + 0.5)) * (key === t ? 1 : 0.6);
        for (let j = 0; j < arr.length; j += 2) {
          const i = arr[j], tf = arr[j + 1];
          const s = idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * this.lens[i]) / this.avg)));
          scores.set(i, (scores.get(i) || 0) + s);
          if (!matched.has(i)) matched.set(i, new Set());
          matched.get(i).add(orig);
          if (w === 1) { if (!direct.has(i)) direct.set(i, new Set()); direct.get(i).add(orig); }
        }
      }
    }
    const phrases = PHRASES.filter((p) => p.q.test(norm(query)));
    const nq = norm(query).trim();
    const out = [];
    for (const [i, s0] of scores) {
      const a = this.docs[i];
      if (docIds && !docIds.has(a.docId)) continue;
      let s = s0;
      const cover = matched.get(i).size / qt.length;
      s *= 0.6 + cover; // مكافأة تغطية كلمات الاستعلام
      for (const t of qt) if (this.titleTok[i].has(t)) s += 0.4;
      if (nq.length > 6 && this.normTexts[i].includes(nq)) s *= 1.5;
      if (boostDocs) { const f = boostDocs instanceof Map ? boostDocs.get(a.docId) : boostDocs.has(a.docId) ? 1.35 : 0; if (f) s *= f; }
      for (const p of phrases) if (p.a.test(this.normTexts[i])) s *= 2;
      if (a.docId.startsWith("law-")) s *= 1.25; // النص النظامي الأصل مقدَّم على المرفقات
      s *= this.quality[i];
      // كلمات البحث في عنوان الصفحة أو أولها (مثل «مراقبة غرفة الضغط السالب») ⇒ هي موضوعها
      const inHead = qt.filter((t) => this.heads[i].has(t)).length;
      if (qt.length > 1 && inHead >= Math.min(qt.length, 2)) s *= 1.3;
      out.push({ i, article: a, score: s, terms: [...matched.get(i)], exact: direct.get(i)?.size || 0, nq: qt.length });
    }
    out.sort((x, y) => y.score - x.score);
    // تقارب الكلمات: إذا وردت كلمتان متتاليتان من الواقعة متجاورتين في النص (مثل «درجة حرارته») فهو أدق صلة
    if (qt.length > 1) {
      const head = out.slice(0, 40);
      const same = (w, t) => w === t || (t.length >= 4 && w.startsWith(t));
      for (const r of head) {
        const toks = this.toks[r.i];
        const pos = qt.map((t) => { const p = []; toks.forEach((w, k) => { if (same(w, t)) p.push(k); }); return p; });
        let pairs = 0;
        for (let k = 0; k + 1 < qt.length && pairs < 3; k++)
          if (pos[k].length && pos[k + 1].length && pos[k].some((x) => pos[k + 1].some((y) => Math.abs(x - y) <= 3))) pairs++;
        r.score *= 1 + 0.2 * pairs;
      }
      out.sort((x, y) => y.score - x.score);
    }
    return out.slice(0, limit);
  }
}

// إبراز كلمات البحث داخل نص معروض (بعد الهروب من HTML)
export function highlight(escapedText, terms) {
  if (!terms || !terms.length) return escapedText;
  const words = escapedText.split(/([\p{L}\p{N}ً-ٰٟ]+)/u);
  const set = new Set(terms);
  return words.map((w) => {
    if (!/[\p{L}\p{N}]/u.test(w)) return w;
    const s = stem(norm(w));
    for (const t of set) if (s === t || (t.length >= 4 && s.startsWith(t))) return `<mark>${w}</mark>`;
    return w;
  }).join("");
}
