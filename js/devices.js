import payload from "./devices-data.js";
export function mountDevices({root,dialog,openReference,addStep,back}){
const {data,images,grid6}=payload;const assets={images:{},grid6};for(const [k,v] of Object.entries(images)){assets.images[k]=URL.createObjectURL(new Blob([Uint8Array.from(atob(v.split(",")[1]),c=>c.charCodeAt(0))],{type:"image/webp"}));}
root.innerHTML="<nav class=\"device-tabs\" aria-label=\"التنقل\"><button type=\"button\" data-view=\"catalog\" aria-current=\"page\">الموسوعة</button><button type=\"button\" data-view=\"sfda\">اشتراطات الهيئة</button><button type=\"button\" data-view=\"sources\">المراجع</button><button type=\"button\" data-view=\"roadmap\">خطة التغطية</button></nav><main>\n<section id=\"catalog-view\">\n<div class=\"hero\"><h1>موسوعة أجهزة سَنَد المصوّرة</h1><p>كل جهاز: اشتراطه ونطاقه وسنده الرسمي بالصفحة.</p></div><div class=\"note\">مرجع تعليمي لا يُصدر به قرار رقابي. الصور مولّدة للتعرّف على الجهاز فقط.</div>\n<div class=\"searchrow\"><input id=\"query\" type=\"search\" aria-label=\"ابحث عن جهاز\" placeholder=\"ابحث عن جهاز بالعربية أو الإنجليزية\"><button type=\"button\" id=\"clear-query\">مسح</button></div>\n<div class=\"filters\" id=\"filters\"></div><div class=\"bar\"><h2>الأجهزة الصحية</h2><span class=\"small\" id=\"count\" role=\"status\"></span></div><div class=\"catalog\" id=\"cards\"></div>\n</section>\n<section id=\"detail-view\" hidden></section>\n<section id=\"sfda-view\" hidden><div class=\"panel\"><h1>اشتراطات الهيئة العامة للغذاء والدواء</h1><p>التزامات المنشأة الصحية تجاه كل الأجهزة والمستلزمات الطبية، من نظام الأجهزة والمستلزمات الطبية ولائحته التنفيذية ومتطلبات النقل والتخزين.</p><div class=\"actions\"><a href=\"https://www.sfda.gov.sa/en/medical-equipment-list\" target=\"_blank\" rel=\"noopener\">التحقق من تسجيل جهاز لدى الهيئة</a></div></div><div id=\"sfda-list\"></div></section>\n<section id=\"sources-view\" hidden><div class=\"panel\"><h1>المراجع الأصلية</h1><p>روابط الوثائق الرسمية المنشورة على موقع وزارة الصحة، مع الأصول الموجودة في مكتبة سَنَد. افتح النص الأصلي للتحقق من النطاق والصفحة.</p><div class=\"note\">رقم المادة معروض بالصيغة الموجودة في رأس المرفق. أرقام الصفحات هي ترتيب صفحات ملف PDF. الملفات الرسمية منشورة على موقع وزارة الصحة؛ ومرجع الإذن بالتسويق رابط رسمي للهيئة العامة للغذاء والدواء يحتاج اتصالًا. تُصنّف المراجع حسب نوع الوثيقة؛ ولا تُعرض المعايير الفنية باعتبارها مواد نظامية. لم يتم التحقق من سريان كل نسخة عبر الإنترنت بصورة مستقلة.</div></div><div id=\"source-list\"></div></section>\n<section id=\"roadmap-view\" hidden><div class=\"panel\"><h1>خطة التغطية</h1><p>الأجهزة والمعلومات التي لم تُضف بعد لعدم توفر سند رسمي محدد لها. لا يُعرض كاشتراط إلا ما له نص.</p></div><div class=\"panel\"><h2>وثائق للاستكمال</h2><p>تُضاف أجهزتها بعد تدقيق الصف والصفحة.</p></div><div id=\"roadmap-list\"></div></section>\n</main>";
const $=s=>root.querySelector(s), e=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const source=k=>data.sources[k], offlineKeys=Object.fromEntries(Object.entries(data.sources).filter(([,s])=>s.local).map(([k,s])=>[k,s.local]));
const ratios={auto:'1448/1086',pack:'1536/1024',compare2:'1261/1247'};
function pic(key,alt,cl=''){
 let [base,q]=key.split(':'),kind=q===undefined?'whole':(q==='left'||q==='right'?'half':'sheet'),r=(base.startsWith('v7-device-')||base.startsWith('v8-')||base.startsWith('v9-')||base.startsWith('v10-')||base.startsWith('v10-'))?'1':(ratios[base]||'3/2');
 if(assets.grid6.includes(base)&&q!==undefined){let col=Number(q)%3,row=Math.floor(Number(q)/3);return '<div class="visual grid6 '+cl+'" style="aspect-ratio:1"><img alt="'+e(alt)+'" src="'+assets.images[base]+'" style="position:absolute;width:300%;height:200%;max-width:none;object-fit:fill;top:'+(-row*100)+'%;left:'+(-col*100)+'%"></div>'}
 if(kind==='half'){r='3/4';q=q==='left'?'0':'1'}
 return '<div class="visual '+kind+' '+cl+'" data-q="'+e(q??'0')+'" style="aspect-ratio:'+r+'"><img alt="'+e(alt)+'" src="'+assets.images[base]+'"></div>';
}
function refs(keys){let unique=[...new Set(keys)];if(!unique.length)return '';let info=unique.map(k=>{let s=source(k);return '<div class="ref-entry"><strong>'+e(s.authority)+'</strong> · '+e(s.kind)+'<div class="ref-doc">'+(s.parent?e(s.parent)+' · ':'')+e(s.shortTitle)+'</div><div>'+e(s.meta)+' · '+e(s.loc)+'</div><div class="ref-actions"><a href="'+e(s.url)+'" target="_blank" rel="noopener">فتح النص الأصلي</a>'+(offlineKeys[k]?'<button type="button" data-pdf="'+e(k)+'">عرض الأصل في سَنَد</button>':'')+'</div></div>'}).join('');return '<details class="inline-source"><summary>السند الرسمي'+(unique.length===1?' · '+e(source(unique[0]).kind):'')+'</summary><div class="refline">'+info+'</div></details>'}
function lines(items){return '<ul class="list">'+items.map(x=>'<li>'+e(x[0])+refs([x[1]])+'</li>').join('')+'</ul>'}
function sourceCard(k){let s=source(k);return '<article class="source-card"><span class="badge '+(s.kind==='معايير فنية'?'tech':'')+'">'+e(s.authority+' · '+s.kind)+'</span>'+(s.parent?'<div class="ref-parent">'+e(s.parent)+'</div>':'')+'<h3>'+e(s.title)+'</h3><div class="small">'+e(s.meta)+' · '+e(s.loc)+'</div><div class="actions"><a href="'+e(s.url)+'" target="_blank" rel="noopener">فتح المرجع الرسمي</a>'+(offlineKeys[k]?'<button data-pdf="'+e(k)+'">عرض الأصل في سَنَد</button>':'')+'</div></article>'}
let filter='all',current=null,view='catalog';
function norm(s){return String(s).toLowerCase().normalize('NFD').replace(/[\u064B-\u065F\u0670]/g,'').replace(/[أإآٱ]/g,'ا').replace(/ى/g,'ي').trim()}
function renderFilters(){$('#filters').innerHTML=[['all','الكل'],...Object.entries(data.categories)].map(([k,n])=>'<button data-cat="'+e(k)+'" class="'+(filter===k?'selected':'')+'" aria-pressed="'+(filter===k)+'">'+e(n)+'</button>').join('')}
function renderCatalog(){let q=norm($('#query').value),items=data.cards.filter(c=>(filter==='all'||c.cat===filter)&&(!q||norm([c.name,c.en,c.scope,c.desc,c.status,data.categories[c.cat],...c.req.map(x=>x[0])].join(' ')).includes(q)));$('#count').textContent=items.length+' بطاقة';$('#cards').innerHTML=items.map(c=>'<button class="dev-tile" type="button" data-open="'+e(c.id)+'">'+pic(c.img,c.name,'thumb')+'<div class="tile-body"><div class="badges"><span class="badge">'+e(data.categories[c.cat])+'</span></div><h3>'+e(c.name)+'</h3><small>'+e(c.en)+'</small><span class="badge '+(/مشروط|مفضّل|اختياري|إمكانية|يختلف/.test(c.status)?'warn':'')+'">'+e(c.status)+'</span></div></button>').join('')||'<div class="empty">ما فيه نتائج مطابقة. جرّب كلمة ثانية.</div>'}
function setView(v){dialog.classList.remove('hdr-hide');view=v;['catalog','detail','sfda','sources','roadmap'].forEach(x=>$('#'+x+'-view').hidden=x!==v);root.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-current',(b.dataset.view===(v==='detail'?'catalog':v))?'page':'false'));dialog.scrollTop=0}
function sfdaGroups(c){let hay=c.name+' '+c.en+' '+(data.categories[c.cat]||'');return (data.sfda||[]).filter(g=>!g.match||new RegExp(g.match).test(hay))}
function sfdaHtml(groups){return groups.map(g=>'<div class="sfda-group"><h3 class="topic-subheading">'+e(g.t)+'</h3>'+lines(g.items)+'</div>').join('')}
function allRefs(c){return [...new Set([...c.ds,...c.numbers.map(x=>x[2]),...c.req.map(x=>x[1]),...c.eyes.map(x=>x[1]),...c.uses.map(x=>x[1]),...c.components.map(x=>x[2]),c.comparison.src,c.quiz.src,...(c.parts||[]).map(p=>p.src),...(c.variants||[]).map(v=>v[2]),...sfdaGroups(c).flatMap(g=>g.items.map(x=>x[1]))])]}
function comparison(c){let v=c.comparison;if(!v||!v.good)return '';let two=v.imgs.length===2;return '<h3 class="topic-subheading">الصحيح والخاطئ</h3><div class="compare-grid">'+['good','bad'].map((type,i)=>'<article class="compare-card '+type+'"><span class="label">'+(i?'يحتاج انتباه':'الصحيح')+'</span>'+(two?pic(v.imgs[i],i?'الحالة التي تحتاج انتباه':'الحالة الصحيحة'):'')+(v.readings.length?'<div class="reading" dir="rtl">'+e(v.readings[i])+'</div>':'')+'<p>'+e(v[type])+'</p></article>').join('')+'</div>'+(v.detail?'<p class="caption">'+e(v.detail)+'</p>':'')+refs([v.src])}
function details(id){
 let c=data.cards.find(x=>x.id===id);if(!c)return;current=c;
 let pp=c.parts||[],hot=pp.length?'<div class="picture">'+pic(c.img,c.name)+pp.map((p,i)=>'<button type="button" class="hot" style="--x:'+p.x+'%;--y:'+p.y+'%" aria-pressed="'+(i===0)+'" data-part="'+i+'" aria-label="'+e(p.name)+'">'+(i+1)+'</button>').join('')+'</div><div class="point-toolbar"><span class="caption">اضغط على النقاط المرقمة</span><button type="button" id="toggle-points" class="quiet-button">إخفاء النقاط</button></div><div class="point-picker"'+(pp.length>1?'':' hidden')+'><label for="point-select" class="small">النقطة</label><select id="point-select" aria-label="اختر نقطة تعريفية">'+pp.map((p,i)=>'<option value="'+i+'">'+(i+1)+' · '+e(p.name)+'</option>').join('')+'</select></div><div class="partbox" id="part-info" aria-live="polite"></div>':pic(c.img,c.name);
 let about=(c.desc?'<p>'+e(c.desc)+'</p>'+refs(c.ds):'')+(c.uses.length?'<h3 class="topic-subheading">الاستخدام</h3>'+lines(c.uses):'')+(c.components.length?'<h3 class="topic-subheading">مكونات وردت في المرجع</h3><ul class="list">'+c.components.map(x=>'<li><b>'+e(x[0])+':</b> '+e(x[1])+refs([x[2]])+'</li>').join('')+'</ul>':'')+(c.variants.length?'<h3 class="topic-subheading">الأنواع</h3><ul class="list">'+c.variants.map(v=>'<li><b>'+e(v[0])+':</b> '+e(v[1])+refs([v[2]])+'</li>').join('')+'</ul>':'');
 let topics=[
  ['req','الاشتراطات',lines(c.req)+(c.numbers.length?'<h3 class="topic-subheading">أرقام ومدد محددة</h3><div class="facts">'+c.numbers.map(x=>'<article class="fact"><b>'+e(x[0])+'</b><p>'+e(x[1])+'</p>'+refs([x[2]])+'</article>').join('')+'</div>':'')],
  ['sfda','اشتراطات الهيئة','<p class="small">تنطبق على كل الأجهزة والمستلزمات الطبية في المنشأة.</p>'+sfdaHtml(sfdaGroups(c))+'<div class="actions"><a href="https://www.sfda.gov.sa/en/medical-equipment-list" target="_blank" rel="noopener">التحقق من تسجيل الجهاز</a></div>'],
  ['eyes','عين المفتش',(c.eyes.length?lines(c.eyes):'')+comparison(c)],
  ['about','التعريف',about],
  ['quiz','اختبر فهمك','<p><b>'+e(c.quiz.q)+'</b></p>'+c.quiz.options.map((q,i)=>'<button type="button" class="quiz-choice" aria-pressed="false" data-answer="'+i+'">'+e(q)+'</button>').join('')+'<div class="quiz-feedback" id="feedback" hidden role="status"></div>'],
  ['sources','المراجع',allRefs(c).map(sourceCard).join('')]
 ].filter(t=>t[2]);
 let body='<div class="panel device-card"><div class="device-toolbar"><button type="button" class="back quiet-button" data-back>الرجوع</button><span class="small">'+e(data.categories[c.cat])+'</span></div><div class="device-title"><h1>'+e(c.name)+'</h1><div class="english">'+e(c.en)+'</div></div><div class="device-scope"><span class="badge '+(/مشروط|مفضّل|اختياري|إمكانية|يختلف/.test(c.status)?'warn':'')+'">'+e(c.status)+'</span><p><b>النطاق:</b> '+e(c.scope)+'</p></div><div class="device-overview"><div class="device-visual">'+hot+'<p class="caption image-disclaimer">صورة مولّدة للتعرّف فقط.</p></div><div class="device-menu"><div class="topic-menu" aria-label="أقسام البطاقة">'+topics.map(t=>'<button type="button" class="topic-btn" data-topic="'+t[0]+'" aria-controls="topic-'+t[0]+'" aria-expanded="false"><span>'+t[1]+'</span><span aria-hidden="true" class="topic-chevron"></span></button>').join('')+'</div></div></div></div>';
 body+=topics.map(t=>'<section class="panel topic-body" id="topic-'+t[0]+'" data-topic-body="'+t[0]+'" hidden aria-labelledby="topic-title-'+t[0]+'"><div class="topic-header"><h2 id="topic-title-'+t[0]+'">'+t[1]+'</h2><button type="button" class="quiet-button" data-close-topic>إغلاق</button></div>'+t[2]+'</section>').join('');
 body+='<div class="actions device-footer"><button type="button" data-back>الموسوعة</button><button type="button" id="next" class="primary">الجهاز التالي</button></div>';
 $('#detail-view').innerHTML=body;setView('detail');if(pp.length)choosePart(0);
}
function choosePart(i){let p=current?.parts?.[i],box=$('#part-info');if(!p||!box)return;root.querySelectorAll('[data-part]').forEach(b=>{let on=Number(b.dataset.part)===i;b.setAttribute('aria-pressed',String(on));b.classList.toggle('selected',on)});let picker=$('#point-select');if(picker)picker.value=String(i);box.innerHTML='<div class="point-title"><span class="point-index">'+(i+1)+'</span><h3>'+e(p.name)+'</h3></div><p>'+e(p.text)+'</p>'+refs([p.src])}
function toggleTopic(key,scroll=true){let target=key?$('#topic-'+key):null,opening=!!target&&target.hidden;root.querySelectorAll('[data-topic-body]').forEach(p=>p.hidden=!(opening&&p===target));root.querySelectorAll('[data-topic]').forEach(b=>{let on=opening&&b.dataset.topic===key;b.setAttribute('aria-expanded',String(on));b.classList.toggle('selected',on)});if(scroll){let goal=opening?target:$('.device-menu');if(goal&&typeof goal.scrollIntoView==='function')goal.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'auto':'smooth'})}}
function selectQuizAnswer(index){
 let q=current?.quiz,feedback=$('#feedback');if(!q||!feedback||!Number.isInteger(index)||index<0||index>=q.options.length)return;
 let ok=index===q.answer;
 root.querySelectorAll('[data-answer]').forEach(x=>{
  let chosen=Number(x.dataset.answer)===index;
  x.classList.toggle('selected',false);
  x.classList.toggle('is-correct',chosen&&ok);
  x.classList.toggle('is-incorrect',chosen&&!ok);
  x.setAttribute('aria-pressed',String(chosen));
 });
 feedback.classList.toggle('is-correct',ok);
 feedback.classList.toggle('is-incorrect',!ok);
 feedback.hidden=false;
 feedback.innerHTML='<b class="quiz-result">'+(ok?'إجابة صحيحة':'إجابة خاطئة — راجع التوضيح')+'</b><p>'+e(q.why)+'</p>'+refs([q.src]);
}
function pdf(k,download){const s=source(k);if(s.local)openReference(s.local,s.url,s.page,s.title);else window.open(s.url,'_blank','noopener')}
function renderSources(){$('#source-list').innerHTML=Object.keys(data.sources).map(sourceCard).join('')}
function renderSfda(){$('#sfda-list').innerHTML=(data.sfda||[]).map(g=>'<div class="panel">'+'<h2>'+e(g.t)+'</h2>'+lines(g.items)+'</div>').join('')}
function renderRoadmap(){$('#roadmap-list').innerHTML=data.roadmap.map(g=>'<details class="panel road"><summary>'+e(g.title)+' ('+g.docs.length+')</summary><ul>'+g.docs.map(d=>'<li><a href="'+e(d.url)+'" target="_blank" rel="noopener">'+e(d.title)+'</a><div class="small">'+e(d.status)+'</div></li>').join('')+'</ul></details>').join('')}

function rememberPage(){
 const prior=view,id=current?.id,topic=root.querySelector('[data-topic-body]:not([hidden])')?.dataset.topicBody,y=dialog.scrollTop;
 const savedFilter=filter,savedQuery=$('#query').value;
 const point=root.querySelector('[data-part][aria-pressed=true]')?.dataset.part,answer=root.querySelector('[data-answer][aria-pressed=true]')?.dataset.answer;
 const hiddenPoints=$('#toggle-points')?.textContent==='إظهار النقاط';
 return ()=>{filter=savedFilter;$('#query').value=savedQuery;renderFilters();renderCatalog();
  if(prior==='detail'&&id){details(id);if(topic)toggleTopic(topic,false);if(point!==undefined)choosePart(+point);if(answer!==undefined)selectQuizAnswer(+answer);if(hiddenPoints){root.querySelectorAll('.hot').forEach(x=>x.hidden=true);if($('#toggle-points'))$('#toggle-points').textContent='إظهار النقاط';}}else setView(prior);
  dialog.scrollTop=y;
 };
}
root.addEventListener('click',ev=>{
 const b=ev.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.cat){filter=d.cat;renderFilters();renderCatalog()}
 else if(d.open){addStep(rememberPage());details(d.open);}
 else if(d.back!==undefined)back();
 else if(d.view&&d.view!==view){addStep(rememberPage());setView(d.view)}
 else if(d.part!==undefined)choosePart(+d.part);
 else if(d.topic!==undefined){const target=$('#topic-'+d.topic);if(!target.hidden){back();}else{const existing=root.querySelector('[data-topic-body]:not([hidden])');const old=existing?.dataset.topicBody;const y=dialog.scrollTop;addStep(()=>{if(old)toggleTopic(old,false);else toggleTopic(null,false);dialog.scrollTop=y;});toggleTopic(d.topic);}}
 else if(d.closeTopic!==undefined)back();
 else if(d.answer!==undefined)selectQuizAnswer(+d.answer);
 else if(d.pdf)pdf(d.pdf,false);
 else if(d.download)pdf(d.download,true);
 else if(b.id==='clear-query'){$('#query').value='';filter='all';renderFilters();renderCatalog()}
 else if(b.id==='toggle-points'){let hide=b.textContent==='إخفاء النقاط';root.querySelectorAll('.hot').forEach(x=>x.hidden=hide);b.textContent=hide?'إظهار النقاط':'إخفاء النقاط'}
 else if(b.id==='next'){let i=data.cards.indexOf(current);addStep(rememberPage());details(data.cards[(i+1)%data.cards.length].id)}
});
root.addEventListener('change',ev=>{if(ev.target.id==='point-select')choosePart(Number(ev.target.value))});
$('#query').addEventListener('input',renderCatalog);renderFilters();renderCatalog();renderSources();renderSfda();renderRoadmap();
return {reset(){setView('catalog');}};
}
