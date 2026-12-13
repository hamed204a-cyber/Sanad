import fs from "fs";
const R = "/home/user/Sanad/js/";
function grab(src, start) {
  const i = src.indexOf(start); let j = src.indexOf("=", i) + 1, d = 0, k = j, q = null;
  for (; k < src.length; k++) { const c = src[k];
    if (q) { if (c === "\\") k++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === "`") q = c; else if ("[{(".includes(c)) d++; else if ("]})".includes(c)) { d--; if (!d) break; } }
  return eval("(" + src.slice(j, k + 1) + ")");
}
const app = fs.readFileSync(R + "app.js", "utf8");
const KIT = grab(app, "const KIT = ["), CHX = grab(app, "const CH_X = {"), FIX = grab(app, "const CH_FIX = {");
const { TR_GUIDE: TRG } = await import(R + "train.js");
export const cases = [];
KIT.forEach((s, x) => s.items.forEach((it, y) => cases.push({ code: `c:${x}:${y}`, t: it.t, texts: [it.t, it.f, it.d].filter(Boolean) })));
for (const [g, G] of Object.entries(TRG)) G.items.forEach((it, j) => cases.push({ code: `i:${g}:${j}`, t: it[2] || it[0], texts: [it[2], it[0]].filter(Boolean) }));
for (const [k, c] of Object.entries(CHX)) cases.push({ code: `x:${k}`, t: c.q, texts: [c.q, c.d] });
export { FIX };
if (process.argv[2] === "show") { console.log(cases.length); console.log(cases.slice(0, 3), cases.filter(c=>c.code.startsWith("i:")).slice(0,3)); }
