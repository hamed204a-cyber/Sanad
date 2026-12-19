// موسوعة الأجهزة v11: لا نصوص عامة بلا سند، أقسام فارغة لا تظهر، اشتراطات الهيئة بأسانيد مطابقة لصفحات ملفها المحفوظ.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const payload=JSON.parse(fs.readFileSync('js/devices-data.js','utf8').slice('export default '.length).trim().replace(/;$/,''));
const {cards,sources,sfda}=payload.data;
assert.equal(cards.length,98);
const GEN=['ورد هذا التجهيز ضمن الاشتراطات الخاصة','تجهيز منصوص عليه ضمن نطاق الخدمات','مثال مرئي للتعرف على الجهاز','تُراجع مطابقة نطاق الترخيص والسند'];
const all=JSON.stringify(cards);for(const g of GEN)assert(!all.includes(g),g);
for(const c of cards)assert(!c.components.some(x=>/^حدود (التوثيق|المصدر)$/.test(x[0])),c.id);
assert(sfda.length>=5);
const ck=JSON.parse(fs.readFileSync('orig/checksums.json','utf8')),ix=JSON.parse(fs.readFileSync('orig/index.json','utf8'));
for(const g of sfda)for(const [t,k] of g.items){const s=sources[k];assert(s&&t,k);assert(s.local&&fs.existsSync(s.local),k);assert(ck[s.local],k);assert(Object.values(ix).includes(s.local.slice(5)),k);assert(s.url.endsWith('#page='+s.page),k);}
const sw=fs.readFileSync('sw.js','utf8');for(const g of sfda)for(const [,k] of g.items)assert(sw.includes('"'+sources[k].local+'"'),k);
function el(dataset={}){let classes=new Set();return {dataset,innerHTML:'',textContent:'',hidden:false,value:'',attributes:{},classList:{toggle(k,v){if(v===undefined)v=!classes.has(k);v?classes.add(k):classes.delete(k);},contains:k=>classes.has(k)},setAttribute(k,v){this.attributes[k]=v},addEventListener(){},scrollIntoView(){}}}
const elements=new Map(),answers=[el({answer:'0'}),el({answer:'1'})],calls=[];
const get=s=>{if(!elements.has(s))elements.set(s,el());return elements.get(s)};
const root={innerHTML:'',querySelector:get,querySelectorAll(s){return s==='[data-answer]'?answers:[]},addEventListener(){}};
const ctx=vm.createContext({payload,root,dialog:{scrollTop:0,classList:{remove(){}}},window:{open(...a){calls.push(a)}},URL:{createObjectURL:()=>'blob:test'},Blob:class{},Uint8Array,atob,matchMedia:()=>({matches:false}),openReference:(...a)=>calls.push(a),addStep(){},back(){}});
const code=fs.readFileSync('js/devices.js','utf8').replace(/^import[^\n]*\n/,'').replace('export function mountDevices','function mountDevices').replace("return {reset(){setView('catalog');}};",'return {details,selectQuizAnswer,renderCatalog,pdf,choosePart,allRefs,sfdaGroups};');
vm.runInContext(code+'\nglobalThis.api=mountDevices({root,dialog,openReference,addStep,back});',ctx);
const api=ctx.api;let q=0,radi=0;
assert.equal(get('#count').textContent,'98 بطاقة');
assert(get('#sfda-list').innerHTML.includes('إنذار سلامة'));
for(const c of cards){
 api.details(c.id);const h=get('#detail-view').innerHTML;
 assert(h.includes(c.name),c.id);assert(!h.includes('src="undefined"'),c.id);
 for(const t of ['req','sfda','quiz','sources'])assert(h.includes('data-topic-body="'+t+'"'),c.id+' '+t);
 assert(!/<p><\/p>|<ul class="list"><\/ul>/.test(h),c.id);
 for(const k of api.allRefs(c))assert(sources[k],k);
 if(api.sfdaGroups(c).length>5)radi++;
 for(const i of [0,1]){api.selectQuizAnswer(i);assert.equal(answers[i].classList.contains('is-correct'),i===c.quiz.answer);q++;}
 for(const [i,p] of c.parts.entries()){api.choosePart(i);assert(get('#part-info').innerHTML.includes(p.name));}
}
assert(radi>0);
api.pdf('sfda-m26',false);assert.deepEqual(calls.at(-1),['orig/sfda_MDSysExc.pdf',sources['sfda-m26'].url,37,sources['sfda-m26'].title]);
console.log('PASS v11:',cards.length,'cards,',q,'answers,',radi,'imaging cards with QA group');
