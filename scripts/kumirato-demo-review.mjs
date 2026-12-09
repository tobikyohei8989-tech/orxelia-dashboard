import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const base=process.env.REVIEW_URL||'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
try {
 for(const [name,options] of [['PC',{viewport:{width:1440,height:900}}],['iPhone',devices['iPhone 13']],['Android',devices['Pixel 7']],['iPad',devices['iPad Mini']],['Android tablet',{viewport:{width:800,height:1280},isMobile:true,hasTouch:true}]]) {
  const ctx=await browser.newContext(options);
  await ctx.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  const page=await ctx.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base+'/products/partner-link/',{waitUntil:'domcontentloaded'});
  const host=page.locator('#demo iframe');
  await host.scrollIntoViewIfNeeded(); // lazy iframe must enter viewport before querying its contents
  const demo=host.contentFrame();
  await demo.locator('[data-date="13"]').waitFor({state:'visible',timeout:15000}).catch(e=>{throw new Error(name+' demo did not initialize; JS errors: '+JSON.stringify(errors),{cause:e})});
  await demo.locator('#send').waitFor({state:'visible',timeout:10000});
  const start=performance.now();
  await demo.locator('[data-date="13"]').click();
  await demo.locator('#send').click();
  assert.equal(await demo.locator('#pendingCount').textContent(),'(1)');
  await demo.locator('#role-worker').click();
  await demo.locator('#accept').click();
  await demo.locator('[data-date="13"].matched').waitFor();
  await demo.locator('[data-date="13"]').click();
  await demo.locator('#dayDetails').getByText('店舗エアコン工事（サンプル）').waitFor();
  const elapsed=Math.round(performance.now()-start);
  await demo.locator('#close-detail').click();
  await demo.locator('#fresh').click();
  await demo.locator('#role-admin').click();
  await demo.locator('[data-date="12"]').click();
  await demo.locator('#send').click();
  await demo.locator('#role-worker').click();
  await demo.locator('#decline').click();
  assert.equal(await demo.locator('#historyCount').textContent(),'(1)');
  assert.equal(await demo.locator('.matched').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS '+name+' demo accept, details, reset, decline; five clicks '+elapsed+'ms (automated, not human time)');
  await ctx.close();
 }
} finally {await browser.close();}
