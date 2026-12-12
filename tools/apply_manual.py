# يستبدل نص صفحات مرفقات منسوخة يدوياً من صور PDF الرسمية: ملفات <docId>_<page>.txt في مجلد
# الصفحة الأطول من MAX حرف تُجزّأ عند حدود الأسطر: «9 ج1»، «9 ج2» (كما في بقية المرفقات)
import json, os, sys, time, glob, re
LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data','library.json')
MAX = 1800
L = json.load(open(LIB)); D = {d['id']: d for d in L['docs']}

def split(t):
    parts, cur = [], ''
    for ln in t.split('\n'):
        if cur and len(cur) + 1 + len(ln) > MAX: parts.append(cur); cur = ln
        else: cur = cur + '\n' + ln if cur else ln
    return parts + [cur]

n = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.txt'))):
    doc, page = re.match(r'(.+)_(\d+)\.txt$', os.path.basename(f)).groups()
    arts = D[doc]['articles']
    idx = [i for i, a in enumerate(arts) if str(a['num']).split()[0] == page]
    if not idx:  # صفحة ساقطة من المكتبة: تُدرج في موضعها بحسب رقمها
        at = sum(1 for a in arts if int(str(a['num']).split()[0]) < int(page))
        arts.insert(at, {'num': int(page), 'label': page, 'text': '', 'page': True}); idx = [at]
    assert idx == list(range(idx[0], idx[-1] + 1)), (doc, page, idx)
    ps = split(open(f).read().strip())
    base = arts[idx[0]]
    new = [dict(base, label=page if len(ps) == 1 else f'{page} ج{k+1}', text=p) for k, p in enumerate(ps)]
    if [a['text'] for a in arts[idx[0]:idx[-1]+1]] != ps or len(new) != len(idx): n += 1
    arts[idx[0]:idx[-1]+1] = new
L['version'] = int(time.time() * 1000)
json.dump(L, open(LIB, 'w'), ensure_ascii=False, separators=(',', ':'))
print('pages replaced', n)
