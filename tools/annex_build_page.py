# يبني نص صفحة من طبقة نص PDF الرسمي: يجمع أجزاء السطر الواحد (حسب الموضع العمودي) بترتيب من اليمين لليسار، والجداول صفاً صفاً، وينظّف بقايا الحروف المخفية
# الاستخدام: python3 tools/annex_build_page.py <ملف.pdf> <رقم الصفحة>   أو   python3 tools/annex_build_page.py <ملف.pdf> <مجلد الإخراج> <صفحات...> (لأداة apply_manual.py)
import sys,re,os,json
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import annex_pdf_text as A, pymupdf
V=A.vocab()
OK={'ما','أم','إما','أما','اما','مما','أمام','إمام','ماء'}
JUNK=re.compile(r'^[أاإآم]+$')
def clean_tok(w):
    if JUNK.match(w) and w not in OK: return ''
    m=re.match(r'^(.*?[ء-ي])([أإا][أإاآم]*|م[أإاآم]+)$',w)  # لاحقة زائدة: المعويةأأ، تعقيممإمإام
    if m and V[w]==0 and (V[m.group(1)]>0 or len(m.group(2))>=2):
        w=m.group(1)
    m=re.match(r'^([أإا][أإاآم]*?)([ء-ي].*)$',w)  # سابقة زائدة: أأجرام
    if m and V[w]==0 and V[m.group(2)]>0 and len(m.group(1))>=2: w=m.group(2)
    return w
def clean(t):
    out=[]
    for ln in t.split('\n'):
        toks=[clean_tok(w) if re.search(r'[ء-ي]',w) else w for w in ln.split(' ')]
        ln=re.sub(r' {2,}',' ',' '.join(x for x in toks if x!='')).strip()
        ln=re.sub(r'\s*\|\s*',' | ',ln).strip()
        ln=re.sub(r'(?<![\w.])(\d+(?:\.\d+)*) \.([A-Z]{2,})\b',r'\2.\1',ln)
        out.append(ln)
    return '\n'.join(x for x in out if x.strip() and x.strip()!='|' and not re.fullmatch(r'\d{1,3}',x.strip()))
def rows_of(lines):
    rows=[]
    for bb,t in sorted(lines,key=lambda x:(x[0][1]+x[0][3])/2):
        yc=(bb[1]+bb[3])/2; h=bb[3]-bb[1]
        for r in rows:
            if abs(r['y']-yc)<max(3,min(h,r['h'])*0.45): r['it'].append((bb,t)); break
        else: rows.append({'y':yc,'h':h,'it':[(bb,t)]})
    return [' '.join(t for bb,t in sorted(r['it'],key=lambda x:-x[0][2])) for r in sorted(rows,key=lambda r:r['y'])]
def page(doc,p):
    pg=doc[p-1]; TB=A.tables(pg)
    inside=lambda bb:any(bb[1]>=t[1]-1 and bb[3]<=t[3]+1 for t,_ in TB)
    H=pg.rect.height
    body=[(bb,t) for bb,t in A.lines(pg) if not inside(bb) and not (t.strip()==str(p) and bb[1]<H*0.15) and t.strip() not in ('[اكتب هنا]',)]
    blocks=[(t[1],'T',rows) for t,rows in TB]
    segs=[]; cur=[]
    # نصوص قبل/بين/بعد الجداول بحسب موضعها
    tops=sorted(blocks)
    groups={i:[] for i in range(len(tops)+1)}
    for bb,t in body:
        i=sum(1 for b in tops if b[0]<=bb[1]); groups[i].append((bb,t))
    out=['وزارة الصحة','Ministry of Health']
    for i in range(len(tops)+1):
        out+=rows_of(groups[i])
        if i<len(tops):
            out.append('[جدول]'); out+=[' | '.join(r) for r in tops[i][2] if any(c.strip() for c in r)]
    return clean('\n'.join(out))
if __name__=='__main__':
    d=pymupdf.open(sys.argv[1])
    if len(sys.argv)>3:
        for p in map(int,sys.argv[3:]): open(os.path.join(sys.argv[2],f'annex-3_{p}.txt'),'w').write(page(d,p)+'\n')
    else: print(page(d,int(sys.argv[2])))
