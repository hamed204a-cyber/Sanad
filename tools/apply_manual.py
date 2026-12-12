# يستبدل نص صفحات مرفقات منسوخة يدوياً من صور PDF الرسمية: ملفات <docId>_<page>.txt في مجلد
import json, os, sys, time, glob, re
LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data','library.json')
L = json.load(open(LIB)); D = {d['id']: d for d in L['docs']}
n = 0
for f in sorted(glob.glob(os.path.join(sys.argv[1], '*.txt'))):
    doc, page = re.match(r'(.+)_(\d+)\.txt$', os.path.basename(f)).groups()
    arts = [a for a in D[doc]['articles'] if str(a['num']).split()[0] == page]
    assert len(arts) == 1, (doc, page, len(arts))
    t = open(f).read().strip()
    if arts[0]['text'] != t: arts[0]['text'] = t; n += 1
L['version'] = int(time.time() * 1000)
json.dump(L, open(LIB, 'w'), ensure_ascii=False, separators=(',', ':'))
print('pages replaced', n)
