# يتحقق أن كل عبارة شاهد (f) في قوائم الفحص والتدريب موجودة حرفياً في نص المادة/الصفحة المحالة في المكتبة
# الاستخدام: python3 tools/verify_refs.py
import json,re,sys
lib=json.load(open('data/library.json',encoding='utf-8'))
T={}
for x in lib['docs']:
    for a in x['articles']:
        k=f"{x['id']}|{a['num']}"; T.setdefault(k,[]).append(a['text'])
sp=lambda s:re.sub(r'\s+',' ',re.sub(r'[\u200b-\u200f\u0640\u2066-\u2069]','',s.replace('\\"','"'))).strip()
T={k:[sp(c) for c in v] for k,v in T.items()}  # كل جزء من الصفحة على حدة، كما يبحث التطبيق
bad=0;n=0
def chk(src,k,f):
    global bad,n; n+=1
    if k not in T: print('NO-ART',src,k,f); bad+=1; return
    if not any(sp(f) in c for c in T[k]): print('MISSING',src,k,f); bad+=1
for k,f in re.findall(r'\[\s*"(?:[^"\\]|\\.)*"\s*,\s*"([a-z0-9-]+\|[^"]+)"\s*,\s*"((?:[^"\\]|\\.)+)"',open('js/chkdata.js',encoding='utf-8').read()): chk('chk',k,f)
for k,f in re.findall(r'k:\s*"([a-z0-9-]+\|[^"]+)"\s*,\s*f:\s*"((?:[^"\\]|\\.)+)"',open('js/train.js',encoding='utf-8').read()): chk('train',k,f)
print(f'{n} شاهد، {bad} غير مطابق'); sys.exit(1 if bad else 0)
