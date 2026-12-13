# استخراج نص مرفقات الوزارة من ملفات PDF النصية (Word) بدقة: يصلح انقلاب حروف الربط مع «ل»، وترتيب الأرقام والتشكيل، والمسافات داخل الكلمات، ويقرأ الجداول خليةً خلية.
# الاستخدام: python3 tools/annex_pdf_text.py <ملف.pdf> <رقم الصفحة>   (يحتاج: pip install pymupdf)
import pymupdf,sys,re,unicodedata,os
AR=re.compile(r'[ء-يٮ-ۓ]')
DIA=re.compile(r'[ً-ْٰ]')
LTR=re.compile(r'[0-9A-Za-z٠-٩]')
def W(c): return c['bbox'][2]-c['bbox'][0]
def segs_of(chars):
    chars=[c for c in chars if c['c']!='‏' and c['c']!='‎']
    segs=[]; dias=[]; i=0
    while i<len(chars):
        c=chars[i]; ch=c['c']
        if DIA.match(ch): dias.append(c); i+=1; continue
        if AR.match(ch) and W(c)<0.05 and i+1<len(chars) and chars[i+1]['c']=='ل':
            b=chars[i+1]; segs.append({'t':'ل'+ch,'x0':b['bbox'][0],'x1':b['bbox'][2],'ltr':False}); i+=2; continue
        if LTR.match(ch):
            j=i; t=''; x0=1e9; x1=-1e9
            while j<len(chars) and (LTR.match(chars[j]['c']) or (chars[j]['c'] in './,:-%' and j+1<len(chars) and LTR.match(chars[j+1]['c']) and j>i)):
                t+=chars[j]['c']; x0=min(x0,chars[j]['bbox'][0]); x1=max(x1,chars[j]['bbox'][2]); j+=1
            run=sorted(chars[i:j],key=lambda c:c['bbox'][0]); t=''.join(c['c'] for c in run)
            segs.append({'t':t,'x0':x0,'x1':x1,'ltr':True}); i=j; continue
        segs.append({'t':ch,'x0':c['bbox'][0],'x1':c['bbox'][2],'ltr':False}); i+=1
    # attach diacritics to the base whose box contains it (prefer arabic letters)
    for dc in dias:
        x=dc['bbox'][0]; best=None
        for s in segs:
            if AR.match(s['t'][-1]) and s['x0']-0.2<=x<=s['x1']+0.2:
                if best is None or abs((s['x0']+s['x1'])/2-x)<abs((best['x0']+best['x1'])/2-x): best=s
        if best is None and segs: best=min(segs,key=lambda s:abs((s['x0']+s['x1'])/2-x))
        if best: best['t']+=dc['c']
    return segs
NEUT=set(' ,.&-_/()[]:%+')
MIR={'(':')',')':'(','[':']',']':'['}
def ltr_runs(segs):
    # الكلمات اللاتينية المتتالية في سطر عربي تُقرأ من اليسار لليمين: «Auto Hematology Counter» لا «Counter Hematology Auto»
    out=[]; i=0; n=len(segs)
    while i<n:
        if not segs[i]['ltr']: out.append(segs[i]); i+=1; continue
        j=i; last=i
        while j+1<n and (segs[j+1]['ltr'] or segs[j+1]['t'] in NEUT):
            j+=1
            if segs[j]['ltr']: last=j
        run=segs[i:last+1]
        if len(run)>1: run=[dict(s,t=MIR.get(s['t'],s['t'])) for s in reversed(run)]
        out+=run; i=last+1
    return out
WING={'\uf0fc':'✓','\uf0a7':'•','\uf0d8':'•','\uf076':'•'}
def line_text(l):
    chars=[c for s in l['spans'] for c in s['chars']]
    # رموز Wingdings في الملفات المحوّلة من العروض: علامة الصح والنقطة
    chars=[dict(c,c=WING.get(c['c'],c['c'])) for c in chars]
    segs=segs_of(chars)
    segs.sort(key=lambda s:-(s['x0']+s['x1'])/2)
    segs=ltr_runs(segs)
    t=''.join(s['t'] for s in segs)
    # lone letters split from their word (e.g. «كرس ي»)
    t=re.sub(r'(?<=[ب-ي]) (?=[يةى](?:\s|$|[.،:؛]))',' ',t)
    return joinsplit(re.sub(r'\s+',' ',t).strip())
import json
VOC=None
def vocab():
    global VOC
    if VOC is None:
        from collections import Counter
        VOC=Counter()
        d=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data','library.json')))
        for x in d['docs']:
            for a in x['articles']: VOC.update(re.findall(r'[\u0621-\u064A]+',a['text']))
    return VOC
def joinsplit(t):
    V=vocab()
    def rep(m):
        a,b=m.group(1),m.group(2)
        return a+b if V[a+b]>0 and ((len(b)==1 and b not in 'وأإ') or V[a+b]>=V[b]) else m.group(0)
    prev=None
    while prev!=t: prev=t; t=re.sub(r'([\u0621-\u064A]+) ([\u0621-\u064A]{1,2})(?![\u0621-\u064A])',rep,t)
    return t
def lines(pg,clip=None):
    r=pg.get_text('rawdict',clip=clip) if clip else pg.get_text('rawdict'); L=[]
    for b in r['blocks']:
        for l in b.get('lines',[]):
            t=line_text(l)
            if t: L.append((l['bbox'],t))
    return L
KEEP_EMPTY=os.environ.get('KEEP_EMPTY')=='1'  # إبقاء الخلايا الفارغة حتى لا تنزاح الأعمدة (جداول العلامات ✓)
def tables(pg):
    out=[]
    for tb in pg.find_tables().tables:
        rows=[]
        for row in tb.rows:
            cells=[]
            for cb in row.cells:
                if cb is None: continue
                txt=[t for _,t in lines(pg,pymupdf.Rect(cb))]
                s=' '.join(txt).strip()
                if s or KEEP_EMPTY: cells.append((cb[0],s))
            cells.sort(key=lambda c:-c[0])
            rows.append([c[1] for c in cells])
        out.append((tb.bbox,rows))
    return out
if __name__=='__main__':
    d=pymupdf.open(sys.argv[1]); p=int(sys.argv[2])-1
    TB=tables(d[p])
    inside=lambda bb:any(bb[1]>=t[1]-1 and bb[3]<=t[3]+1 for t,_ in TB)
    for bb,t in lines(d[p]):
        if not inside(bb): print(t)
    for bb,rows in TB:
        print('[جدول]')
        for r in rows: print(' | '.join(r))
