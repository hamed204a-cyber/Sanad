const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:360,height:800},isMobile:true,hasTouch:true,locale:'ar-SA',serviceWorkers:'allow'});
 await context.addInitScript(()=>{
  localStorage.setItem('sanad-glass-def','1');localStorage.setItem('sanad-theme','glass');
  localStorage.setItem('sanad-tour','1');localStorage.setItem('sanad-disc-seen','1');
  localStorage.setItem('sanad-seen-ver',JSON.stringify('1.10.48'));
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8765/',{waitUntil:'networkidle',timeout:60000});
 await page.locator('#splash').waitFor({state:'hidden',timeout:60000}).catch(()=>{});
 await page.locator('.tabs [data-view="settings"]').click();
 const settings=page.locator('#view-settings'),appear=settings.locator('.ap-card'),heading=c=>c.locator(':scope > .st-h');
 const visibleCards=settings.locator(':scope > .card:not([hidden])');
 const assertSingle=async c=>{
  assert.equal(await settings.locator(':scope > .card.st-open').count(),1);
  assert.equal(await heading(c).getAttribute('aria-expanded'),'true');
  assert.equal(await settings.locator(':scope > .card:not(.st-open) > .st-h[aria-expanded="true"]').count(),0);
 };
 const assertCompact=async()=>{
  const info=await settings.evaluate(el=>[...el.querySelectorAll(':scope > .card:not([hidden]):not(.st-open)')].map(c=>({h:c.getBoundingClientRect().height,head:c.querySelector('.st-h').getBoundingClientRect().height,gap:parseFloat(getComputedStyle(c).marginBottom)})));
  for(const r of info){assert(r.h<=r.head+3,JSON.stringify(r));assert(r.gap<=6,JSON.stringify(r));assert(r.h>=44,JSON.stringify(r));}
 };
 const assertRow=async(group,count)=>{
  const data=await group.evaluate(g=>({g:g.getBoundingClientRect().toJSON(),items:[...g.children].map(b=>({rect:b.getBoundingClientRect().toJSON(),over:b.scrollWidth-b.clientWidth}))}));
  assert.equal(data.items.length,count);assert(Math.max(...data.items.map(i=>i.rect.top))-Math.min(...data.items.map(i=>i.rect.top))<2);
  for(const item of data.items){assert(item.rect.left>=data.g.left-1&&item.rect.right<=data.g.right+1,JSON.stringify(data));assert(item.over<=2,JSON.stringify(item));}
 };
 await assertCompact();await heading(appear).click();await assertSingle(appear);
 for(const width of [320,360,390,430,768]){
  await page.setViewportSize({width,height:800});
  for(const theme of ['auto','light','dark','night','glass']){
   await appear.locator('#ap-theme [data-v="'+theme+'"]').click();
   for(const scale of ['0.9','1','1.3']){
    await appear.locator('#ap-fs [data-v="'+scale+'"]').click();
    await assertRow(appear.locator('#ap-theme'),5);await assertRow(appear.locator('#ap-fs'),4);
    for(const id of ['nt-from','nt-to']){const r=await appear.locator('#'+id).boundingBox();assert(r.height<=41&&r.height>=39,JSON.stringify(r));}
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
   }
  }
  // Review every settings panel at the largest app font and verify the single-open invariant.
  await appear.locator('#ap-theme [data-v="glass"]').click();
  for(let i=1;i<await visibleCards.count();i++){
   const c=visibleCards.nth(i);await heading(c).click();await assertSingle(c);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow in settings section '+i);
   await assertCompact();
  }
  await heading(appear).click();await assertSingle(appear);
 }
 await appear.locator('#ap-fs [data-v="1"]').click();
 assert(await appear.locator('#nt-from').isDisabled());
 await appear.locator('#nt-auto').click();
 assert(await appear.locator('#nt-from').isEnabled());assert(await appear.locator('#nt-to').isEnabled());
 await appear.locator('#nt-from').fill('20:30');assert.equal(await appear.locator('#nt-from').inputValue(),'20:30');
 await appear.locator('#nt-auto').click();assert(await appear.locator('#nt-from').isDisabled());
 await heading(appear).click();assert.equal(await settings.locator(':scope > .card.st-open').count(),0);await assertCompact();
 assert.deepEqual(errors,[]);await browser.close();
 console.log('PASS settings compact, one-row choices, 40px time fields, all cards and one open panel, five widths and themes');
})().catch(e=>{console.error(e);process.exit(1)});
