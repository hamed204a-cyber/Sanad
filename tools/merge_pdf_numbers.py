# دمج نص المرفق (OCR) مع طبقة نص PDF الرسمي: يُبقي كلمات المكتبة الصحيحة، ويستبدل فقط
# الأرقام المختلفة والرموز/الكلمات المشوهة بما يقابلها في PDF بعد محاذاة الكلمات.
# الاستخدام: python3 tools/merge_pdf_numbers.py <pages.json> <docId> [رقم الصفحة...]  → يطبع الفروق (لا يكتب)
import json, re, sys, difflib
from collections import Counter

LIB = '/home/user/sanad/data/library.json'
DIA = re.compile(r'[ً-ْٰـ]')
TOK = re.compile(r'[ء-يً-ْٰـ]+|[A-Za-z]+|[0-9٠-٩](?:[0-9٠-٩]|[.,،٫/](?=[0-9٠-٩]))*|[\\£¢]')
IND = str.maketrans('٠١٢٣٤٥٦٧٨٩٫،', '0123456789.,')

L = json.load(open(LIB))
R = Counter(); AN = Counter()
for d in L['docs']:
    for a in d['articles']:
        (AN if d['id'].startswith('annex') else R).update(DIA.sub('', w) for w in re.findall(r'[ء-يً-ْـ]+', a['text']))

def toks(s):
    return [(m.group(0), m.start(), m.end()) for m in TOK.finditer(s)]

def kind(t):
    if re.match(r'[0-9٠-٩]', t): return 'N'
    if t in '\\£¢': return 'G'
    if re.match(r'[A-Za-z]', t): return 'L'
    return 'A'

def numnorm(t):
    return t.translate(IND).replace(',', '.')

def merge(lib, pdf):
    lt, pt = toks(lib), toks(pdf)
    platin = {t.lower() for t, _, _ in pt if kind(t) == 'L'}
    def lkey(t):
        k = kind(t)
        if k == 'N': return '#N'
        if k == 'G': return '#G'
        if k == 'L': return t.lower() if t.lower() in platin else '#G'
        return DIA.sub('', t)
    def pkey(t):
        k = kind(t)
        if k == 'N': return '#N'
        if k == 'L': return t.lower()
        return DIA.sub('', t)
    def lbad(t):
        k = kind(t)
        if k in 'NG': return True
        if k == 'L': return t.lower() not in platin
        w = DIA.sub('', t); return R[w] == 0 and AN[w] <= 3
    def pgood(t):
        k = kind(t)
        if k in 'NL': return True
        return R[DIA.sub('', t)] >= 2
    pnums = {numnorm(t) for t, _, _ in pt if kind(t) == 'N'}
    lk = [lkey(t) for t, _, _ in lt]; pk = [pkey(t) for t, _, _ in pt]
    sm = difflib.SequenceMatcher(None, lk, pk, autojunk=False)
    edits = []; M = {}
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal':
            for a, b in zip(range(i1, i2), range(j1, j2)): M[a] = b
    W = lambda k: not k.startswith('#')
    def flanked(i1, i2, j1, j2):
        # كلمة مطابقة قبل المقطع وبعده مباشرة في الطرفين
        return i1 > 0 and M.get(i1 - 1) == j1 - 1 and W(lk[i1 - 1]) and M.get(i2) == j2 and W(lk[i2])
    skipped = []
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == 'equal':
            for a, b in zip(range(i1, i2), range(j1, j2)):
                if lk[a] == '#N' and numnorm(lt[a][0]) != numnorm(pt[b][0]):
                    # الرقم الملاصق لرموز مشوهة (مثل \A,0) لا يُستبدل جزئياً
                    s0, e0 = lt[a][1], lt[a][2]
                    chunk = re.search(r'\S*$', lib[:s0]).group(0) + re.match(r'\S*', lib[e0:]).group(0)
                    if numnorm(lt[a][0]) not in pnums and flanked(a, a + 1, b, b + 1) and not re.search(r'[\\£¢A-Za-z]', chunk):
                        edits.append((s0, e0, pt[b][0]))
                    else: skipped.append((lt[a][0], pt[b][0]))
        elif op == 'replace':
            L_ = lt[i1:i2]; P_ = pt[j1:j2]
            if len(P_) > len(L_) + 2 or len(L_) > len(P_) + 3: continue
            if not all(lbad(t) for t, _, _ in L_): continue
            if not all(pgood(t) for t, _, _ in P_): continue
            if ''.join(t for t, _, _ in L_) == ''.join(t for t, _, _ in P_): continue  # فرق مسافات فقط
            if any(kind(t) == 'N' for t, _, _ in L_) and not any(kind(t) == 'N' for t, _, _ in P_):
                skipped.append((' '.join(t for t, _, _ in L_), ' '.join(t for t, _, _ in P_))); continue
            if not any(kind(t) in 'NG' or kind(t) == 'L' for t, _, _ in L_):
                # كلمات عربية مشوهة فقط: اشترط التشابه
                a_ = ''.join(DIA.sub('', t) for t, _, _ in L_); b_ = ''.join(DIA.sub('', t) for t, _, _ in P_)
                # استبدال حرف بحرف فقط (طبقة PDF تُسقط أحياناً حروفاً كالباء)، أو زيادة همزة/ألف في المكتبة
                if not (len(a_) == len(b_) and sum(x != y for x, y in zip(a_, b_)) <= 2) and not (len(a_) == len(b_) + 1 and any(a_[:k] + a_[k+1:] == b_ for k in range(len(a_)) if a_[k] in 'إأا')): continue
            if any(kind(t) in 'NGL' for t, _, _ in L_) and not flanked(i1, i2, j1, j2):
                skipped.append((' '.join(t for t, _, _ in L_), ' '.join(t for t, _, _ in P_))); continue
            new = re.sub(r'\s+', ' ', pdf[P_[0][1]:P_[-1][2]])
            edits.append((L_[0][1], L_[-1][2], new))
    out = lib
    for s, e, n in sorted(edits, reverse=True):
        out = out[:s] + n + out[e:]
    return out, [(lib[s:e], n) for s, e, n in sorted(edits)], skipped

if __name__ == '__main__':
    P = json.load(open(sys.argv[1])); doc = sys.argv[2]; only = set(sys.argv[3:])
    D = {d['id']: d for d in L['docs']}[doc]
    for a in D['articles']:
        n = str(a['num']).split()[0]
        if only and n not in only: continue
        if not n.isdigit() or int(n) > len(P): continue
        _, ed, sk = merge(a['text'], P[int(n) - 1])
        for o, nw in ed: print(doc, a['num'], repr(o), '→', repr(nw))
        if sk: print('#SKIP', doc, a['num'], len(sk))

def apply_all(pages_dir):
    """يطبق الدمج على كل صفحات المرفقات ويكتب library.json (يعيد عدد التعديلات)."""
    import os, time
    n = 0
    for d in L['docs']:
        f = os.path.join(pages_dir, d['id'] + '.json')
        if not d['id'].startswith('annex') or not os.path.exists(f): continue
        P = json.load(open(f))
        for a in d['articles']:
            k = str(a['num']).split()[0]
            if not k.isdigit() or int(k) > len(P): continue
            new, ed, _ = merge(a['text'], P[int(k) - 1])
            if ed: a['text'] = new; n += len(ed)
    L['version'] = int(time.time() * 1000)
    json.dump(L, open(LIB, 'w'), ensure_ascii=False, separators=(',', ':'))
    return n
