import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const payload=JSON.parse(fs.readFileSync('js/devices-data.js','utf8').slice('export default '.length).trim().replace(/;$/,''));
const cards=payload.data.cards;
const fresh=cards.filter(c=>c.id.startsWith('dev-v10-'));
assert.equal(fresh.length,9);
assert.equal(fresh.filter(c=>c.status.includes('اختياري')).length,4);
const expectedPages={ 'v10-39-2-hearing':2,'v10-39-3-hearing':3,'v10-39-4-hearing':4,'v10-35-2-angle':2,'v10-35-14-sports':14 };
for(const [k,page] of Object.entries(expectedPages)){
  let s=payload.data.sources[k]; assert.equal(s.page,page); assert(s.url.endsWith('#page='+page)); assert(s.loc.startsWith('ص '+page+' ·'));
}
assert.equal(cards.length,98);
const html=fs.readFileSync(process.argv[2]||'../delivery/Sanad-Devices-Encyclopedia-v10.html','utf8');
const extract=id=>JSON.parse(html.match(new RegExp('<script type="application/json" id="'+id+'">([\\s\\S]*?)</script>'))[1]);
const data=extract('data'),assets=extract('assets');
assert.deepEqual(data,payload.data);assert.deepEqual(assets.images,payload.images);
for(const [k,v] of Object.entries(assets.pdfs))assert.deepEqual(Buffer.from(v.base64,'base64'),fs.readFileSync('orig/'+k));
function el(dataset={}){let classes=new Set();return {dataset,innerHTML:'',textContent:'',hidden:false,value:'',attributes:{},classList:{toggle(k,v){if(v===undefined)v=!classes.has(k);v?classes.add(k):classes.delete(k);},contains:k=>classes.has(k)},setAttribute(k,v){this.attributes[k]=v},addEventListener(){},scrollIntoView(){}}}
function mock(){
 const elements=new Map(),answers=[el({answer:'0'}),el({answer:'1'})],calls=[];
 function get(s){if(!elements.has(s))elements.set(s,el());return elements.get(s)}
 const root={innerHTML:'',querySelector:get,querySelectorAll(s){if(s==='[data-answer]')return answers;return []},addEventListener(){}}
 const document={...root,getElementById(id){if(id==='data')return {textContent:JSON.stringify(data)};if(id==='assets')return {textContent:JSON.stringify(assets)};return get('#'+id)},documentElement:{dataset:{}},body:{append(){}},createElement(){return {...el(),click(){calls.push([this.href])},remove(){}}}};
 const sandbox={payload,root,dialog:{scrollTop:0,classList:{remove(){}}},document,window:{scrollTo(){},open(...a){calls.push(a)}},URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},Blob:class{},Uint8Array,atob,setTimeout:()=>0,matchMedia:()=>({matches:false}),openReference:(...a)=>calls.push(a),addStep:()=>{},back:()=>{},console};
 return {ctx:vm.createContext(sandbox),get,answers,calls}
}
const standaloneScript=html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const code=fs.readFileSync('js/devices.js','utf8').replace(/^import[^\n]*\n/,'').replace('export function mountDevices','function mountDevices').replace('return {reset(){setView(\'catalog\');}};','return {reset(){setView("catalog")},details,selectQuizAnswer,renderCatalog,pdf,choosePart,setView,allRefs};');
let total=0,points=0;
for(const mode of ['standalone','integrated']){
 const m=mock();
 if(mode==='standalone'){vm.runInContext(standaloneScript+'\nglobalThis.api={details,selectQuizAnswer,renderCatalog,pdf,choosePart,setView,allRefs};',m.ctx)}
 else vm.runInContext(code+'\nglobalThis.api=mountDevices({root,dialog,openReference,addStep,back});',m.ctx);
 const api=m.ctx.api; assert.ok(api);
 assert.equal(m.get('#count').textContent,'98 بطاقة');
 assert.equal((m.get('#cards').innerHTML.match(/data-open=/g)||[]).length,98);
 for(const c of cards){
  api.details(c.id);
  const content=m.get('#detail-view').innerHTML;
  assert(content.includes(c.name),c.id);
  assert.equal((content.match(/data-topic-body=/g)||[]).length,6,c.id);
  assert(!content.includes('src="undefined"'),c.id);
  for(const k of api.allRefs(c))assert.ok(data.sources[k],k);
  for(const i of [0,1]){
   api.selectQuizAnswer(i);let ok=i===c.quiz.answer;
   assert.equal(m.answers[i].classList.contains('is-correct'),ok,c.id);
   assert.equal(m.answers[i].classList.contains('is-incorrect'),!ok,c.id);
   assert.equal(m.get('#feedback').classList.contains('is-correct'),ok,c.id);
   assert(m.get('#feedback').innerHTML.includes(ok?'إجابة صحيحة':'إجابة خاطئة'));
   total++;
  }
  for (const [i,pt] of c.parts.entries()){api.choosePart(i);assert(m.get('#part-info').innerHTML.includes(pt.name));points++;}
 }
 for(const c of cards.filter(c=>c.id.startsWith('dev-v10-'))){
  m.get('#query').value=c.en;api.renderCatalog();assert(m.get('#cards').innerHTML.includes(c.id),c.id);
 }
 for(const c of fresh)for(const k of c.ds){
  const s=data.sources[k]; api.pdf(k,false);
  if(mode==='integrated')assert.deepEqual(m.calls.at(-1),[s.local,s.url,s.page,s.title]);
  else assert(m.calls.at(-1)[0].endsWith('#page='+s.page));
 }
 m.get('#query').value='xx-no-test-card';api.renderCatalog();assert.equal(m.get('#count').textContent,'0 بطاقة');
 if(mode==='integrated'){
  api.pdf('v9-42-3-b13',false);
  assert.deepEqual(m.calls.at(-1),['orig/eServices_Licences_Documents_42.pdf','https://www.moh.gov.sa/eServices/Licences/Documents/42.pdf#page=3',3,data.sources['v9-42-3-b13'].title]);
 }else{
  api.pdf('v9-42-3-b13',false);assert.match(m.calls.at(-1)[0],/#page=3/);
 }
 console.log('PASS',mode,'98 cards, search, all quizzes, image points, source-page routing');
}
console.log('PASS',total,'answer cases,',points,'image point cases, 17 embedded originals');
