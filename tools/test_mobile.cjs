const { chromium, devices } = require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const c=await b.newContext({...devices['iPhone 13'],serviceWorkers:'allow'});
 const page=await c.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:8765/',{waitUntil:'networkidle',timeout:60000});
 await page.locator('#splash').waitFor({state:'hidden',timeout:60000}).catch(()=>{});
 await page.locator('#chk-open').click();await page.locator('[data-sec="hiv"]').click();
 assert.match(await page.locator('#chk-prog').innerText(),/العوز المناعي/);
 await page.locator('#chk-body .chk-art').first().click(); await page.locator('#art-dialog').waitFor({state:'visible'});
 await page.goBack();await page.locator('#art-dialog').waitFor({state:'hidden'});
 assert.match(await page.locator('#chk-prog').innerText(),/العوز المناعي/);
 await page.goBack();await page.locator('[data-sec="hiv"]').waitFor({state:'visible'});assert(await page.locator('#chk').isVisible());
 await page.goBack();await page.locator('#chk').waitFor({state:'hidden'});
 // Focus font in all application themes, including smallest configured text.
 for(const theme of ['glass','night','light','dark']){
  await page.evaluate(t=>{const html=document.documentElement;html.classList.toggle('glass',t==='glass');html.classList.toggle('night',t==='night');html.dataset.theme=t==='light'?'light':'dark';html.style.setProperty('--txt','12px');html.style.fontSize='12px';},theme);
  const fs=await page.locator('#qs-input').evaluate(el=>parseFloat(getComputedStyle(el).fontSize));assert(fs>=16,theme+' font '+fs);
 }
 await page.locator('#devices-open').click();await page.locator('#devices-root [data-open]').first().waitFor({state:'visible',timeout:30000});
 assert.equal(await page.locator('#devices-root [data-open]').count(),71);
 await page.locator('#devices-root #query').fill('غازات الدم');await page.locator('[data-open="dev-v8-blood-gas"]').click();
 assert.match(await page.locator('#devices-root #detail-view h1').innerText(),/غازات الدم/);
 await page.locator('#devices-root [data-topic="quiz"]').click();
 await page.locator('#devices-root [data-answer="0"]').click();assert(await page.locator('#devices-root [data-answer="0"].is-incorrect').count());
 await page.locator('#devices-root [data-answer="1"]').click();assert(await page.locator('#devices-root [data-answer="1"].is-correct').count());
 await page.goBack();await page.locator('#devices-root [data-topic-body="quiz"]').waitFor({state:'hidden'});
 await page.goBack();await page.locator('#devices-root #catalog-view').waitFor({state:'visible'});
 await page.locator('[data-open="dev-v8-blood-gas"]').click();await page.locator('#devices-root [data-topic="req"]').click();
 await page.locator('#devices-root #topic-req .inline-source summary').first().click();
 await page.locator('#devices-root #topic-req [data-pdf]').first().click();await page.locator('#pv').waitFor({state:'visible'});
 await page.waitForTimeout(2500);assert(!/تعذّر/.test(await page.locator('#pv-msg').innerText()));
 await page.goBack();await page.locator('#pv').waitFor({state:'hidden'});
 assert(await page.locator('#devices-root #topic-req').isVisible());
 await page.screenshot({path:'/tmp/sanad-mobile.jpg',fullPage:false});
 assert.deepEqual(errors,[]);
 console.log('PASS mobile viewport: article → HIV section → section list → home; ≥16px in four themes; encyclopedia 71 cards, answer colors, PDF, history');
 await b.close();
})().catch(e=>{console.error(e);process.exit(1)})
