import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
const base=process.env.REVIEW_URL||'http://127.0.0.1:8765';
const cases=[['desktop',{viewport:{width:1440,height:900}}],['iPhone',devices['iPhone 13']],['Android',devices['Pixel 7']],['iPad',devices['iPad Mini']],['Android tablet',{viewport:{width:800,height:1280},isMobile:true,hasTouch:true,deviceScaleFactor:2}]];
try{
 for(const [name,options] of cases){
 const ctx=await browser.newContext({...options,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base?r.continue():r.abort()});
 // Stub the account client. No remote auth, registration, notification or checkout.
 await ctx.route('https://esm.sh/**',r=>r.fulfill({contentType:'application/javascript',body:'export const createClient=()=>({auth:{getSession:async()=>({data:{session:null}})}})'}));
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 for(const path of ['/products/partner-link/','/products/partner-link/account.html','/products/partner-link/legal.html']){
 await page.goto(base+path,{waitUntil:'domcontentloaded'});
 assert.match(await page.title(),/KUMIRATO/);
 if(path.endsWith('account.html'))await page.locator('#login').waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),name+' overflow '+path);
 }
 assert.deepEqual(errors,[],name+' JS errors');console.log('PASS '+name+' LP/account/legal viewport; no external requests');await ctx.close();
 }
}finally{await browser.close()}
