import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {createHash} from "node:crypto";
import vm from "node:vm";
import {answerStats, validOrigIndex, validLibrary, encodeBackup, decodeBackup, validateBackup} from "../js/audit.js";
import {computeFine, guessViolation, VIOLATIONS, fineMarkdown} from "../js/fines.js";
let n=0;
function test(name,fn){fn();console.log("PASS",name);n++;}
test("Incomplete cannot be perfect",()=>{const r=answerStats(3,{0:{v:"ok"},1:{v:"skip"}});assert.equal(r.unanswered,1);assert.equal(r.allOk,false);assert.equal(r.percent,100);});
test("All skipped is no percentage",()=>{const r=answerStats(2,{0:{v:"skip"},1:{v:"skip"}});assert.equal(r.percent,null);assert.equal(r.allOk,false);});
test("Answered failure, skipped and completion",()=>{const r=answerStats(3,{0:{v:"ok"},1:{v:"no"},2:{v:"skip"}});assert.equal(r.percent,50);assert.equal(r.complete,true);assert.equal(r.allOk,false);});
test("Fully met",()=>assert.equal(answerStats(2,{0:{v:"ok"},1:{v:"skip"}}).allOk,true));
test("Classify facility and individual",()=>{for(const [f,v,c] of [["مركز أشعة غير مرخص","phi20","lab"],["مركز علاج طبيعي دون ترخيص","phi20","support"],["عيادة بها طبيب دون ترخيص","hp28","clinic"],["مركز غير مرخص","phi20",""]]) {const a=guessViolation(f,"license");assert.equal(a.violation,v);assert.equal(a.facility,c);} assert.equal(guessViolation("عدم وجود ترخيص","license").violation,"");});
test("No assumed location category",()=>assert.equal(computeFine("phi20",{}).need,"facility"));
test("Milk article disputed",()=>{const r=computeFine("bms21");assert.equal(r.review,true);assert.equal(r.exact,null);assert.equal(fineMarkdown(r),"");});
test("All municipal entries: first base only, repeat held, invalid integer held",()=>{for(const v of VIOLATIONS.filter(v=>v.kind==="muni")){for(const cls of [1,2,3,4,5]){const r=computeFine(v.id,{cls,size:"l",count:1,times:1});assert.equal(r.exact,v.fines[cls-1]);assert.equal(r.conditional,!v.grave && /^ينطبق/.test(v.warn));for(const times of [2,3]) {const s=computeFine(v.id,{cls,times});assert.equal(s.exact,null);assert.equal(s.review,true);assert.equal(fineMarkdown(s),"");}assert.equal(computeFine(v.id,{count:1.5}).review,true);}}});
const lib=JSON.parse(readFileSync("data/library.json"));
const idx=JSON.parse(readFileSync("orig/index.json")), hashes=JSON.parse(readFileSync("orig/checksums.json"));
test("Bundled schemas and PDF integrity",()=>{assert(validLibrary(lib));assert(validOrigIndex(idx)); assert(!validLibrary({docs:[]}));assert(!validOrigIndex({"invalid":"a.pdf"}));for(const file of new Set(Object.values(idx))) {const p="orig/"+file,b=readFileSync(p);assert.equal(b.subarray(0,5).toString(),"%PDF-");assert.equal(createHash("sha256").update(b).digest("hex"),hashes[p]);}assert.equal(Object.keys(hashes).length,new Set(Object.values(idx)).size);});
test("Every question reference exists",()=>{const app=readFileSync("js/app.js","utf8"); const src=app.slice(app.indexOf("const ASK_GEN ="),app.indexOf("const AK ="));const list=vm.runInNewContext(src+"\nASK");const keys=new Set(lib.docs.flatMap(d=>d.articles.map(a=>d.id+"|"+a.num)));let total=0;for(const t of list)for(const it of t.items){assert(it.q&&it.a&&it.ks.length);for(const k of it.ks)assert(keys.has(k),k);total++;}console.log(total,"question instances");});
test("Service worker includes entire shell and training images",()=>{const sw=readFileSync("sw.js","utf8"), app=readFileSync("js/train.js","utf8");const arr=vm.runInNewContext(sw.slice(0,sw.indexOf("async function validResponse"))+"\nSHELL"); for(const u of arr)assert(existsSync(u),u);for(const m of app.matchAll(/img\/[a-z0-9-]+\.webp/g))assert(arr.includes(m[0]),m[0]);console.log(arr.length,"shell assets");});
const base={app:"tayyeef",version:2,docs:[{id:"doc",title:"test",count:1}],articles:[{id:"doc#0",docId:"doc",text:"test"}],history:[],letters:[],meta:[{key:"fontData",value:new Uint8Array([1,2,3]).buffer}],prefs:{"sanad-theme":"glass"}};
test("Restore and preserve binary",()=>{const b=validateBackup(JSON.parse(JSON.stringify(base,encodeBackup),decodeBackup));assert.deepEqual([...new Uint8Array(b.meta[0].value)],[1,2,3]);});
test("Reject mismatched content/keys/types and secrets",()=>{for(const x of [{...base,app:"x"},{...base,articles:[]},{...base,articles:[{...base.articles[0],docId:"bad"}]},{...base,meta:[{key:"apiKey",value:"secret"}]},{...base,prefs:{apiKey:"secret"}},{...base,prefs:{"sanad-theme":"bad"}},{...base,prefs:{"sanad-tile-order":"{}"}},{...base,history:[{id:"dup"},{id:"dup"}]}])assert.throws(()=>validateBackup(x));});
test("Read old backup",()=>assert.equal(validateBackup({app:"tayyeef",version:1,docs:[],articles:[],history:[]}).letters.length,0));
test("Round questions: selected category, expandable answers, references and no facility scoring",()=>{
  const app=readFileSync("js/app.js","utf8");
  const src=app.slice(app.indexOf("const ASK_GEN ="),app.indexOf("/* ---------------- الرئيسية: تحية"));
  const docs=new Map(lib.docs.map(d=>[d.id,d]));
  const keys=new Map(lib.docs.flatMap(d=>d.articles.map(a=>[d.id+"|"+a.num,{...a,docId:d.id}])));
  const handlers={}; let opened=null; let cards=[]; let focused=false;
  const dlg={open:false,scrollTop:100,showModal(){this.open=true;},close(){this.open=false;}};
  const body={
    innerHTML:"",
    querySelector:(s)=>s===".kit-chip.on"?{scrollIntoView(){},focus(){focused=true;}}:null,
    querySelectorAll:()=>cards,
    addEventListener:(event,fn)=>{handlers.body=fn;}
  };
  const make=(id)=>({addEventListener:(event,fn)=>{handlers[id]=fn;}});
  const els={"#ask":dlg,"#ask-body":body,"#ask-open":make("open"),"#ask-close":make("close")};
  const context=vm.createContext({
    $:id=>els[id], esc:String, arNum:String, nW:String,
    qzArt:k=>keys.get(k), artNo:a=>a.num, KIT_DOC:{}, state:{docs}, shortTitle:String,
    openArticle:a=>{opened=a;}
  });
  vm.runInContext(src,context);
  const state=()=>vm.runInContext("({t:AK.t,cur:AK.cur,count:ASK[AK.t].items.length})",context);
  const click=(map)=>handlers.body({target:{closest:s=>map[s]||null}});
  handlers.open(); assert(dlg.open); assert.match(body.innerHTML,/القسم الحالي: <b>مجمع طبي أو عيادة/);
  for (const [i,name] of ["مجمع طبي أو عيادة","عيادة أسنان","صيدلية","مختبر","مستشفى"].entries()){
    click({".kit-chip":{dataset:{t:String(i)}}});
    assert.equal(state().t,i); assert.equal(state().cur,0);
    assert(body.innerHTML.includes("القسم الحالي: <b>"+name+"</b>"));
    assert.equal((body.innerHTML.match(/aria-pressed="true"/g)||[]).length,1);
    assert.equal((body.innerHTML.match(/aria-expanded="true"/g)||[]).length,1);
    assert(!/data-v="(?:ok|no|skip)"|ask-sum|ask-tay|غير مستوفاة|لا ينطبق على المنشأة، تخط/.test(body.innerHTML));
  }
  click({".kit-chip":{dataset:{t:"3"}}}); assert(focused); assert.equal(dlg.scrollTop,0);
  cards=Array.from({length:state().count},(_,i)=>{
    const panel={hidden:i!==0},button={expanded:i===0?"true":"false",setAttribute(k,v){this.expanded=v;}},card={dataset:{i:String(i)},classList:{toggle(){}},querySelector:s=>s===".ask-q"?button:panel};
    button.closest=()=>card;return card;
  });
  const second=cards[1].querySelector(".ask-q");click({".ask-q":second});
  assert.equal(state().cur,1);assert(cards[0].querySelector(".ask-detail").hidden);assert.equal(second.expanded,"true");assert(!cards[1].querySelector(".ask-detail").hidden);
  click({".ask-q":second});assert.equal(state().cur,-1);assert(cards[1].querySelector(".ask-detail").hidden);
  const k=vm.runInContext("ASK[AK.t].items[0].ks[0]",context);
  click({".kit-art":{dataset:{k,h:"شاهد"}}});assert.equal(opened,keys.get(k));
  handlers.close();assert(!dlg.open);
});
console.log(n,"test groups passed");
