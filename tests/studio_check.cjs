// Browser interactions, exports and responsive geometry. Existing Playwright only.
const pw=require(process.env.PLAYWRIGHT_PATH||process.env.HOME+'/.claude/skills/gstack/node_modules/playwright');
const path=require('path'),fs=require('fs'),assert=require('assert');
const root=path.resolve(__dirname,'..'),dest=process.argv[2];
if(!dest)throw Error('Evidence directory required');
(async()=>{const reports=[];
for(const engine of ['chromium','webkit']){const browser=await pw[engine].launch();try{
for(const width of [390,1280,1920]){const page=await browser.newPage({viewport:{width,height:width===390?844:800},deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.goto('file://'+root+'/web/index.html');await page.setInputFiles('#file',root+'/tests/fixtures/sunset_sample.png');
const settle=()=>page.waitForFunction(()=>ready&&!workerBusy&&!pendingRender&&appliedToken===token&&springs.size===0);
await settle();
assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
if(width>900){assert(await page.evaluate(()=>{const c=document.querySelector('.card');return c.scrollHeight<=c.clientHeight;}),'desktop controls must all fit at 800px');}
else{assert(await page.evaluate(()=>document.querySelector('#side').getBoundingClientRect().top>=590));await page.click('#grabber');await settle();assert(await page.evaluate(()=>sheetOpen));await page.screenshot({path:dest+'/'+engine+'-expanded-390.png'});}
const thumbs=await page.evaluate(()=>[...document.querySelectorAll('.chip canvas')].map(c=>c.toDataURL()));assert.equal(new Set(thumbs).size,10);
await page.locator('#colors').fill('24');await page.locator('#colors').dispatchEvent('change');await settle();await page.waitForTimeout(150);
assert.notDeepEqual(await page.evaluate(()=>[...document.querySelectorAll('.chip canvas')].map(c=>c.toDataURL())),thumbs);
await page.click('[data-v="mint"]');await settle();
const cached=await page.evaluate(()=>previewKey);await page.click('[data-v="sepia"]');await settle();assert.equal(await page.evaluate(()=>previewKey),cached);
await page.check('#dither');await settle();await page.uncheck('#dither');await settle();
if(width===390){await page.click('#grabber');await settle();assert.equal(await page.evaluate(()=>sheetOpen),false);
 const grab=await page.locator('#grabber').boundingBox();await page.mouse.move(grab.x+100,grab.y+22);await page.mouse.down();await page.mouse.move(grab.x+100,150,{steps:12});await page.mouse.up();await settle();assert(await page.evaluate(()=>sheetOpen),'drag expands sheet');
 await page.locator('#grabber').focus();await page.keyboard.press('Enter');await settle();assert.equal(await page.evaluate(()=>sheetOpen),false,'keyboard closes after drag');
}
const stage=await page.locator('#stage').boundingBox();
await page.mouse.move(stage.x+stage.width/2,stage.y+stage.height/2);await page.mouse.down();assert(await page.evaluate(()=>compare));await page.mouse.up();assert.equal(await page.evaluate(()=>compare),false);
await page.locator('#originalBtn').focus();await page.keyboard.down('Space');assert(await page.evaluate(()=>compare));await page.keyboard.up('Space');assert.equal(await page.evaluate(()=>compare),false);
assert.equal(await page.locator('#split').count(),0);assert.equal(await page.locator('#compareBtn').count(),0);
await page.click('[data-zoom="2"]');assert.equal(await page.evaluate(()=>zoom),2);
await page.mouse.move(stage.x+stage.width*.3,stage.y+stage.height*.3);await page.mouse.down();await page.mouse.move(stage.x+stage.width*.3+35,stage.y+stage.height*.3+24,{steps:5});await page.mouse.up();assert(await page.evaluate(()=>panX>20&&panY>10));
await page.mouse.wheel(0,-100);await page.waitForTimeout(80);assert(await page.evaluate(()=>zoom>2));
await page.screenshot({path:dest+'/'+engine+'-zoom-'+width+'.png'});
await page.click('[data-zoom="1"]');assert(await page.evaluate(()=>zoom===1&&panX===0&&panY===0));
// Chromium sends actual two-finger touch events through the browser input stack.
if(engine==='chromium'){
 const session=await page.context().newCDPSession(page),x=stage.x+stage.width*.35,y=stage.y+stage.height*.5;
 const points=d=>[{x,y,id:1},{x:x+d,y,id:2}];
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(60)});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(80)});
 await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(120)});
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
 assert(await page.evaluate(()=>zoom>1),'pinch zoom');await session.detach();
}
await page.click('[data-zoom="1"]');
for(const id of ['dlPng','dlSvg']){const waiting=page.waitForEvent('download');await page.click('#'+id);const download=await waiting;await download.saveAs(dest+'/'+engine+'-'+width+'-'+download.suggestedFilename());assert.equal(await download.failure(),null);}
const oldToken=await page.evaluate(()=>token);await page.setInputFiles('#file',root+'/examples/src/cat-mustang-crop.png');await page.waitForFunction(t=>token>t,oldToken);await settle();assert(await page.evaluate(()=>zoom===1&&!compare));assert.notDeepEqual(await page.evaluate(()=>[...document.querySelectorAll('.chip canvas')].map(c=>c.toDataURL())),thumbs);
await page.screenshot({path:dest+'/'+engine+'-portrait-'+width+'.png'});
assert.deepEqual(errors,[]);reports.push({engine,width,errors,checks:'layout, preview refresh/cache, palettes, toggles, hold-original pointer/keyboard, zoom/pan/wheel, downloads, replace photo'});await page.close();
}}finally{await browser.close();}}
console.log(JSON.stringify(reports,null,2));})().catch(e=>{console.error(e);process.exitCode=1;});
