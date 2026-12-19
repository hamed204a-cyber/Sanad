import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {createHash} from "node:crypto";
import vm from "node:vm";
import {talk} from "../js/chat.js";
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
  const cls={remove(){},toggle(){}};
  const props={};
  const dlg={open:false,scrollTop:100,showModal(){this.open=true;},close(){this.open=false;},
    classList:cls,style:{setProperty(k,v){props[k]=v;}},addEventListener(event,fn){handlers[event]=fn;}};
  const body={
    innerHTML:"",
    querySelector:(s)=>s===".kit-chip.on"?{scrollIntoView(){},focus(){focused=true;}}:null,
    querySelectorAll:()=>cards,
    addEventListener:(event,fn)=>{handlers.body=fn;}
  };
  const make=(id)=>({hidden:false,setAttribute(k,v){this[k]=v;},addEventListener:(event,fn)=>{handlers[id]=fn;}});
  const req=make("reqbody");
  const els={"#chk":dlg,"#ask-body":body,"#chk-body":req,"#chk-up":make("up"),"#chk-ttl":make("ttl"),"#chk-prog":make("prog"),
    "#chk .qz-top":{offsetHeight:120,classList:cls},"#round-requirements":make("requirements"),"#round-questions":make("questions"),"#fac-type":{value:""}};
  let draws=0, ups=0;
  const CK={sec:null,q:""};
  const context=vm.createContext({
    $:id=>els[id], esc:String, arNum:String, nW:String,
    qzArt:k=>keys.get(k), artNo:a=>a.num, KIT_DOC:{}, state:{docs}, shortTitle:String,
    openArticle:a=>{opened=a;}, CK, CHK_SEC:[{id:"lab",items:[1,2],t:"المختبر"}], FAC_CHK:{}, ckSave(){}, ico:String,
    dlgInner(){}, chkDraw(){draws++;vm.runInContext("chkHeader()",context);}, chkUp(){ups++;CK.sec=null;}, requestAnimationFrame:fn=>fn()
  });
  vm.runInContext(app.slice(app.indexOf("const ROUND ="),app.indexOf("function chkDraw()")),context);
  vm.runInContext(src,context);
  vm.runInContext(app.split("\n").find(line=>line.startsWith('$("#chk").addEventListener("cancel",')),context);
  const state=()=>vm.runInContext("({t:AK.t,cur:AK.cur,count:ASK[AK.t].items.length})",context);
  const click=(map)=>handlers.body({target:{closest:s=>map[s]||null}});
  handlers.requirements(); assert(dlg.open); assert(!req.hidden); assert(body.hidden); assert.equal(draws,1);
  assert.equal(els["#round-requirements"]["aria-pressed"],"true");
  assert.equal(props["--chk-top"],"120px");
  CK.sec="lab"; dlg.scrollTop=135; req.innerHTML="search preserved";
  handlers.questions(); assert(dlg.open); assert(req.hidden); assert(!body.hidden); assert.match(body.innerHTML,/القسم الحالي: <b>مجمع طبي أو عيادة/);
  assert(els["#chk-up"].hidden); assert(els["#chk-prog"].hidden);
  assert.equal(els["#round-questions"]["aria-pressed"],"true");
  handlers.cancel({preventDefault(){assert.fail("questions should close normally");}}); assert.equal(ups,0);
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
  dlg.scrollTop=141; handlers.requirements();
  assert(!req.hidden); assert(body.hidden); assert.equal(req.innerHTML,"search preserved"); assert.equal(draws,1);
  assert.equal(CK.sec,"lab"); assert.equal(dlg.scrollTop,135); assert(!els["#chk-up"].hidden); assert(!els["#chk-prog"].hidden);
  handlers.questions(); assert.equal(state().t,3); assert.equal(state().cur,-1); assert.equal(dlg.scrollTop,141);
  handlers.requirements(); let prevented=false;handlers.cancel({preventDefault(){prevented=true;}});assert(prevented);assert.equal(ups,1);
  dlg.close(); assert(!dlg.open);
  vm.runInContext("askOpen()",context); assert(dlg.open); assert(!body.hidden);assert.equal(state().cur,0);
});
test("Merged guide first, old tile preferences migrated once, layout and backup",()=>{
  const app=readFileSync("js/app.js","utf8"), html=readFileSync("index.html","utf8");
  const src=app.slice(app.indexOf("const TILE_KEY ="),app.indexOf("function tilesOrder()"));
  assert.match(html,/<div class="home-tiles">\s*<button[^>]+id="chk-open"/);
  assert(!/id="(?:ask-open|ask-close|ask)"/.test(html));
  assert.match(html,/id="round-questions"[^>]+aria-controls="ask-body"/);
  assert.match(html,/id="ask-body" hidden/);
  for (const [off,expected] of [[[],[]],[["chk-open"],[]],[["ask-open"],[]],[["ask-open","chk-open","kit-open"],["kit-open","chk-open"]]]) {
    const m=new Map([["sanad-tile-order",JSON.stringify(["tr-open","ask-open","kit-open","chk-open","quiz-open"])],["sanad-tile-off",JSON.stringify(off)]]);
    const ctx=vm.createContext({localStorage:{getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v)}});
    vm.runInContext(src+"\nroundTilePrefs()",ctx);
    assert.deepEqual(JSON.parse(m.get("sanad-tile-order")),["chk-open","tr-open","kit-open","quiz-open"]);
    assert.deepEqual(JSON.parse(m.get("sanad-tile-off")),expected);
    m.set("sanad-tile-order",'["quiz-open","chk-open"]');vm.runInContext("roundTilePrefs()",ctx);
    assert.deepEqual(JSON.parse(m.get("sanad-tile-order")),["quiz-open","chk-open"]);
    assert.equal(validateBackup({...base,prefs:{"sanad-round-tile-v1":"1"}}).prefs["sanad-round-tile-v1"],"1");
  }
  assert.equal(talk("افتح أسئلة الجولة").act,"ask");
  assert.equal(talk("افتح دليل الجولة").act,"chk");
});
test("Daily case rotates 51 existing referenced non-licensing cases without repeat or adjacent topic",()=>{
  const app=readFileSync("js/app.js","utf8"), keys=new Set(lib.docs.flatMap(d=>d.articles.map(a=>d.id+"|"+a.num)));
  const ctx=vm.createContext({qzArt:k=>keys.has(k)});
  vm.runInContext(app.slice(app.indexOf("const QUIZ ="),app.indexOf("const QZ =")),ctx);
  vm.runInContext(app.split("\n").find(l=>l.startsWith("const qzGroups =")),ctx);
  vm.runInContext(app.slice(app.indexOf("const DAILY_TOPICS ="),app.indexOf("// واقعة اليوم:")),ctx);
  const order=vm.runInContext("dailyPool()",ctx);
  assert.equal(order.length,51); assert.equal(new Set(order.map(x=>x.q)).size,51);
  const topics=vm.runInContext("dailyPool().map(it=>DAILY_TOPICS.findIndex(g=>g.some(x=>qzGroups(it.k).includes(x))))",ctx);
  for (let i=0;i<order.length;i++){
    assert(keys.has(order[i].k));
    assert(!vm.runInContext(`qzGroups(${JSON.stringify(order[i].k)}).some(g=>g==="lic"||g==="penalty")`,ctx));
    assert.notEqual(topics[i],topics[(i+1)%topics.length]);
  }
  assert.equal(JSON.stringify(order),JSON.stringify(vm.runInContext("dailyPool()",ctx)));
});
test("Main quick search accepts three meaningful words; punctuation does not count",()=>{
  const app=readFileSync("js/app.js","utf8"), html=readFileSync("index.html","utf8");
  const els={"#qs-input":{value:""},"#qs-results":{},"#qs-home":{}};
  let searches=0;
  const ctx=vm.createContext({$:id=>els[id], document:{querySelector:()=>({})},
    state:{articles:[{}]}, QS:{get:()=>null}, qsCompute:q=>{searches++;return {q,top:[]};}, tokenize:q=>q.split(" "), esc:String});
  vm.runInContext(app.slice(app.indexOf("const QS_MIN_WORDS ="),app.indexOf('$("#qs-home").addEventListener')),ctx);
  for (const q of ["جهاز التعقيم","جهاز التعقيم ###","؟؟!!"]) {
    els["#qs-input"].value=q;vm.runInContext("runQuick()",ctx); assert.equal(searches,0);
    assert.match(els["#qs-results"].innerHTML,/ثلاث كلمات/);
  }
  for (const q of ["جهاز التعقيم معطل","مريض في الطوارئ","صِيانة، جهاز، التعقيم","سجل التعقيم غير موجود"]) {
    const n=searches;els["#qs-input"].value=q;vm.runInContext("runQuick()",ctx);assert.equal(searches,n+1);
  }
  assert.match(html,/id="qs-word-note"[^>]*>٣ كلمات على الأقل/);
  assert(!app.includes("أربع كلمات"));
});

test("Navigation: one previous screen, nested dialogs, cancel, rapid close/open, skipped levels",()=>{
 const app=readFileSync("js/app.js","utf8");
 const ev={},micro=[],pending=[];let stack=[null],pos=0,shown="search";
 const hist={get state(){return stack[pos]},replaceState(s){stack[pos]=s},pushState(s){stack=stack.slice(0,pos+1);stack.push(s);pos++},back(){this.go(-1)},go(n){pending.push(n)}};
 function flush(){let i=0;while(micro.length||pending.length){assert(++i<100,"history loop");while(micro.length)micro.shift()();if(pending.length){pos+=pending.shift();assert(pos>=0&&pos<stack.length);ev.popstate({state:stack[pos]});}}}
 function back(n=-1){hist.go(n);flush()}
 class Dialog{constructor(){this.open=false;this.handlers={};this.isConnected=true;this.scrollTop=0}showModal(){this.open=true}close(){this.open=false;this.handlers.close?.()}addEventListener(k,f){this.handlers[k]=f}dispatchEvent(e){this.handlers.cancel?.(e);return !e.defaultPrevented}}
 const ctx=vm.createContext({HTMLDialogElement:Dialog,history:hist,addEventListener:(k,f)=>ev[k]=f,TA:{pushed:false},show(v){shown=v},tilesArrange(){},Event,queueMicrotask:f=>micro.push(f),window:{scrollY:15,scrollTo(){}},console});
 vm.runInContext(app.slice(app.indexOf("const DLG ="),app.indexOf("// أيقونة المشاركة")),ctx);
 const exec=s=>vm.runInContext(s,ctx); const guide=new Dialog(),art=new Dialog(),pdf=new Dialog(),confirm=new Dialog();
 Object.assign(ctx,{guide,art,pdf,confirm,section:"hiv"});
 // Main views: every transition and the previous scroll position.
 exec('viewStep("library");viewStep("tayyeef");viewStep("fines");viewStep("settings")'); assert.equal(pos,4);
 back();assert.equal(shown,"fines");back();assert.equal(shown,"tayyeef");back();assert.equal(shown,"library");back();assert.equal(shown,"search");
 guide.showModal();exec('dlgInner(guide,()=>section=null,"round-sec")');art.showModal();pdf.showModal();
 assert.equal(pos,4);back();assert(!pdf.open&&art.open&&guide.open);assert.equal(ctx.section,"hiv");
 back();assert(!art.open&&guide.open);assert.equal(ctx.section,"hiv");
 back();assert(guide.open);assert.equal(ctx.section,null);back();assert(!guide.open);
 guide.showModal();ctx.section="hiv";exec('dlgInner(guide,()=>section=null,"round-sec")');
 back(-2);assert(guide.open);assert.equal(ctx.section,null);assert.equal(pos,1);back();assert(!guide.open);
 // A programmatic close followed by another modal must not consume the new one.
 guide.showModal();guide.close();art.showModal();flush();assert(art.open);assert.equal(pos,1);back();assert(!art.open);
 // Pending close reconciliation ignores its own pop, then restores newly opened guard.
 guide.showModal();guide.close();micro.shift()();art.showModal();flush();assert(art.open);assert.equal(pos,1);
 // A protected dialog remains open if cancellation is vetoed, including nested confirmations.
 art.handlers.cancel=e=>{e.preventDefault();confirm.showModal()};back();assert(art.open&&confirm.open);assert.equal(pos,2);
 back();assert(!confirm.open&&art.open);art.handlers.cancel=null;back();assert(!art.open);
 // Reopen a dialog and its inner page after routing to a main view.
 guide.showModal();exec('dlgInner(guide,()=>section=null,"round-sec");showAfterDialogs("fines")');flush();assert(!guide.open);assert.equal(pos,1);
 back();assert(guide.open);assert.equal(shown,"search");assert.equal(pos,2);back();assert(guide.open);back();assert(!guide.open);
 // Back from arranging tiles leaves home only after closing arrangement.
 exec('TA.pushed=true;dlgSync()');back();assert(!ctx.TA.pushed);assert.equal(pos,0);
 const css=readFileSync("styles.css","utf8");
 assert.match(css,/#qs-input[^\n]+font-size:\s*max\(16px, 1rem\) !important/);
 assert.match(app,/navigator\.standalone === true/);assert.match(app,/touchcancel/);
});
test("Device navigation isolated from app tabs; persistent home tile swap",()=>{
 const html=readFileSync("index.html","utf8"), css=readFileSync("devices.css","utf8"),app=readFileSync("js/app.js","utf8"),device=readFileSync("js/devices.js","utf8");
 assert(html.indexOf('id="fn-open"')<html.indexOf('id="quiz-open"'));assert(html.indexOf('id="devices-open"')>html.indexOf('id="tr-open"'));
 assert.match(app,/sanad-fine-device-swap-v1/);assert.match(app,/id==="devices-open"\?"fn-open":id==="fn-open"\?"devices-open":id/);
 assert(css.includes("nav.device-tabs{position:sticky;inset:auto;top:var(--qzh,0px)"));
 assert(css.includes("html.glass #devices-root nav.device-tabs{background:#10302d"));
 assert(!css.includes("#devices-root .tabs")); assert(device.includes('device-tabs'));assert(device.includes("rememberPage()"));
});
test("Devices: all card IDs, defined image keys, declared source, quiz answers, official page and local original",()=>{
 const raw=readFileSync("js/devices-data.js","utf8"),p=JSON.parse(raw.slice("export default ".length).trim().replace(/;$/,""));
 const {cards,sources,categories}=p.data;
 assert.equal(cards.length,89);assert.equal(new Set(cards.map(c=>c.id)).size,89);
 const ref=k=>assert(sources[k],k); const img=k=>assert(p.images[k.split(":")[0]],k);
 for(const c of cards){assert(categories[c.cat]);img(c.img);c.ds.forEach(ref);c.numbers.forEach(x=>ref(x[2]));[...c.req,...c.eyes,...c.uses].forEach(x=>ref(x[1]));c.components.forEach(x=>ref(x[2]));(c.parts||[]).forEach(x=>{ref(x.src);assert(x.x>=0&&x.x<=100&&x.y>=0&&x.y<=100)});(c.variants||[]).forEach(x=>ref(x[2]));ref(c.comparison.src);c.comparison.imgs.forEach(img);ref(c.quiz.src);assert(Number.isInteger(c.quiz.answer)&&c.quiz.answer>=0&&c.quiz.answer<c.quiz.options.length);assert(c.scope);}
 for(const s of Object.values(sources)){assert(s.authority&&s.meta&&s.loc&&s.kind);assert(/^https:\/\//.test(s.url));assert(s.page>=1);if(s.local)assert(readFileSync(s.local).subarray(0,5).equals(Buffer.from("%PDF-")));}
 const code=readFileSync("js/devices.js","utf8");
 assert.match(code,/chosen&&ok/);assert.match(code,/chosen&&!ok/);
 assert.match(code,/index===q.answer/);
});
test("Settings compact rows, unchanged choices, one accordion panel open",()=>{
 const css=readFileSync("styles.css","utf8"),html=readFileSync("index.html","utf8"),app=readFileSync("js/app.js","utf8");
 const group=id=>html.split('id="'+id+'"')[1].split("</div>")[0];
 assert.equal((group("ap-theme").match(/<button/g)||[]).length,5);
 assert.equal((group("ap-fs").match(/<button/g)||[]).length,4);
 assert.match(css,/#view-settings \.ap-card \.ap-theme-grid \{ grid-template-columns:repeat\(5,minmax\(0,1fr\)\); \}/);
 assert.match(css,/#view-settings \.ap-card \.ap-font-grid \{ grid-template-columns:repeat\(4,minmax\(0,1fr\)\); \}/);
 assert.match(css,/#view-settings \.ap-card \.nt-field input \{[^}]+flex:none;[^}]+height:40px; min-height:40px; max-height:40px;/);
 assert(!css.includes("flex: 1 1 7.5em"));
 assert.match(css,/#view-settings > \.card \{ padding:10px; margin-bottom:5px; border-radius:14px; \}/);
 assert.match(css,/#view-settings > \.card\.st-fold:not\(\.st-open\) \{ padding:0; \}/);
 assert.match(css,/#view-settings > \.card\.st-fold:not\(\.st-open\) > \.st-h \{ min-height:44px; padding:5px 10px; \}/);
 assert.match(css,/#view-settings \.ap-card \.nt-times \{[^}]+repeat\(2,minmax\(0,1fr\)\)/);
 const count=(html.split('id="view-settings"')[1].split("</section>")[0].match(/class="card(?: |")/g)||[]).length;
 assert(count>10);
 const cards=Array.from({length:count},()=>{const state={open:false,aria:"false"};return {state,classList:{toggle(k,v){assert.equal(k,"st-open");state.open=v}},querySelector(){return {setAttribute(k,v){assert.equal(k,"aria-expanded");state.aria=v}}}}});
 const ctx=vm.createContext({document:{querySelectorAll:()=>cards},cards});
 vm.runInContext(app.slice(app.indexOf("function setSettingsOpen("),app.indexOf("// بطاقات الإعدادات: أيقونة")),ctx);
 for(let i=0;i<count;i++){vm.runInContext("setSettingsOpen(cards["+i+"])",ctx);for(let j=0;j<count;j++){assert.equal(cards[j].state.open,j===i);assert.equal(cards[j].state.aria,String(j===i));}}
 vm.runInContext("setSettingsOpen(null)",ctx);assert(cards.every(c=>!c.state.open&&c.state.aria==="false"));
 assert(app.includes('setSettingsOpen(open?c:null)'));
 assert(app.includes('if (view !== "settings") setSettingsOpen(null)'));
 assert(app.includes('setSettingsOpen($("#contact"))'));
 assert(app.includes('function openAbout() { show("settings"); const c = $("#about"); setSettingsOpen(c);'));
});
console.log(n,"test groups passed");
