# خريطة صفحات المواد الطويلة: لكل مادة تمتد على أكثر من صفحة في ملف الجهة (pdfPage)، تُحدَّد صفحة كل فقرة
# بمطابقة كلماتها بنص الصفحة (طبقة النص، أو قراءة ضوئية بـ tesseract للملفات الممسوحة)، وتُحفظ في المادة:
# pgAt = [[موضع الحرف في النص، رقم الصفحة], …]، فيفتح «الأصل» صفحة البند المقصود لا أول صفحة المادة.
# الاستخدام: python3 tools/page_breaks.py [معرف الوثيقة …]   (يكتب data/library.json)
import json, re, subprocess, os, sys, tempfile
LIB = 'data/library.json'
lib = json.load(open(LIB, encoding='utf-8')); M = json.load(open('orig/index.json', encoding='utf-8'))
TMP = os.path.join(tempfile.gettempdir(), 'sanad_pb'); os.makedirs(TMP, exist_ok=True)
sk = lambda s: re.sub(r'[^ء-يA-Za-z0-9]', '', re.sub('ى', 'ي', re.sub('ة', 'ه', re.sub('[لاأإآءٱ]', '', re.sub(r'[ً-ْـ]', '', s or '')))))
words = lambda s: [w for w in (sk(x) for x in re.findall(r'[؀-ۿA-Za-z0-9]{3,}', s)) if len(w) >= 3]
def npages(f):
    o = subprocess.run(['pdfinfo', f], capture_output=True, text=True).stdout
    return int(re.search(r'Pages:\s+(\d+)', o).group(1))
cache = {}
def page_sk(f, p):
    if (f, p) in cache: return cache[(f, p)]
    t = subprocess.run(['pdftotext', '-f', str(p), '-l', str(p), f, '-'], capture_output=True, text=True).stdout
    out = os.path.join(TMP, re.sub(r'\W', '_', f) + f'-{p}')
    if len(sk(t)) < 200:  # ممسوح أو طبقة نص فارغة: قراءة ضوئية
        if not os.path.exists(out + '.txt'):
            subprocess.run(['pdftoppm', '-f', str(p), '-l', str(p), '-r', '200', '-gray', '-singlefile', '-png', f, out])
            subprocess.run(['tesseract', out + '.png', out, '-l', 'ara', '--psm', '6'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env={**os.environ, 'OMP_THREAD_LIMIT': '1'})
        t = open(out + '.txt', encoding='utf-8').read()
    cache[(f, p)] = sk(t); return cache[(f, p)]
only = set(sys.argv[1:]); n_art = 0
for d in lib['docs']:
    if only and d['id'] not in only: continue
    f = M.get(d.get('url', '')); arts = [a for a in d['articles'] if (a.get('pdfPage') or 0) > 0]
    if not f or not arts: continue
    f = 'orig/' + f; N = npages(f)
    starts = sorted({a['pdfPage'] for a in arts})
    for a in arts:
        a.pop('pgAt', None)
        p0 = a['pdfPage']; nxt = [s for s in starts if s > p0]; p1 = min(nxt[0] if nxt else p0 + 3, N)
        if p1 <= p0: continue
        rng = list(range(p0, p1 + 1)); cur = p0; at = [[0, p0]]
        # وحدة المطابقة جملة (أو 10 كلمات من الفقرة الطويلة) لأن الفقرة الواحدة قد تنقسم بين صفحتين
        segs = []
        for m in re.finditer(r'[^.\n؛:]+', a['text']):
            ws_m = list(re.finditer(r'\S+', m.group(0)))
            for k in range(0, len(ws_m), 10):
                g = ws_m[k:k + 10]; segs.append((m.start() + g[0].start(), m.group(0)[g[0].start():g[-1].end()]))
        for pos, seg in segs:
            ws = words(seg)
            if len(ws) >= 4:
                sc = {p: sum(w in page_sk(f, p) for w in ws) / len(ws) for p in rng if p >= cur}
                best = max(sc, key=lambda p: (sc[p], -p))
                if best != cur and sc[best] >= 0.7 and sc[best] > sc.get(cur, 0) + 0.25:
                    cur = best; at.append([pos, cur])
        if len(at) > 1: a['pgAt'] = at; n_art += 1
json.dump(lib, open(LIB, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('مواد بخريطة صفحات:', n_art)
