import {randomUUID} from 'node:crypto';import http from 'node:http';import fs from 'node:fs';import {chromium} from 'playwright';import assert from 'node:assert/strict';
const base='https://soqsewhbmvenemviirow.supabase.co',key="sb_publishable_mg8M08ysU1ooad_O3x7MAQ_hCWxfiOp",fixture={"site":"132c86e0-e1ac-473f-afd6-bcd6ef89c501","item":"1fa87edd-741b-4149-b8a3-021c6dce04c3","existing":false};
const html=fs.readFileSync('qa/photo-check-v5/signup/index.html','utf8').replace(/connect-src https:\/\/soqsewhbmvenemviirow\.supabase\.co/,"connect-src 'self'");
const app=fs.readFileSync('qa/photo-check-v5/signup/app.js','utf8').replace('"https://soqsewhbmvenemviirow.supabase.co"','location.origin+"/qa"');
const fresh=process.env.ORXELIA_PHOTO_FRESH_QA==='true';
const adminKey=process.env.ORXELIA_QA_SUPABASE_SERVICE_KEY;
const fixtureEmail=fresh?'e2e-new-'+randomUUID()+'@example.com':null;
const fixturePassword=fresh?randomUUID()+'Aa1!':null;
let fixtureUserId, fixtureJwt;
async function paidFixture(action){
 const r=await fetch(base+'/functions/v1/photoqa5-paid-fixture',{method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),headers:{apikey:adminKey,Authorization:'Bearer '+adminKey,'Content-Type':'application/json'},body:JSON.stringify({action,userId:fixtureUserId,email:fixtureEmail})});
 if(!r.ok)throw Error('Sandbox paid fixture '+action+' HTTP '+r.status);
 return r.json();
}
async function adminAuth(path,method,body){
 if(!adminKey) throw Error('Isolated QA service key missing');
 const r=await fetch(base+'/auth/v1/admin/users'+path,{method,redirect:'error',signal:AbortSignal.timeout(10000),
  headers:{apikey:adminKey,Authorization:'Bearer '+adminKey,'Content-Type':'application/json'},
  body:body===undefined?undefined:JSON.stringify(body)});
 if(!r.ok) throw Error('Isolated admin operation HTTP '+r.status);
 return r.status===204?null:r.json();
}
const srv=http.createServer(async(req,res)=>{
try {
if(!req.url.startsWith('/')||req.url.startsWith('//')){res.writeHead(403);return res.end();}
if(!req.url.startsWith('/qa/')){
 const pathname=new URL(req.url,'http://127.0.0.1').pathname;
 if(pathname==='/signup/'||pathname==='/signup/index.html'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});return res.end(html);}
 if(pathname==='/signup/app.js'){res.writeHead(200,{'Content-Type':'application/javascript; charset=utf-8'});return res.end(app);}
 res.writeHead(404);return res.end();
}
const url=new URL(base+req.url.slice(3));
if(url.origin!==base||!/^\/(auth|rest|storage|functions)\/v1\//.test(url.pathname)){res.writeHead(403);return res.end();}
const bytes=[];for await(const b of req)bytes.push(b);const headers={};for(const k of ['apikey','authorization','content-type','cache-control'])if(req.headers[k])headers[k]=req.headers[k];
if(fresh && url.pathname==='/auth/v1/signup' && req.method==='POST'){
 const input=JSON.parse(Buffer.concat(bytes).toString('utf8'));
 if(fixtureUserId||input.email!==fixtureEmail||input.password!==fixturePassword){res.writeHead(403);return res.end('{}');}
 const created=await adminAuth('','POST',{email:fixtureEmail,password:fixturePassword,email_confirm:true});
 fixtureUserId=created.id;
 if(!fixtureUserId)throw Error('Missing isolated user ID');
 res.writeHead(200,{'content-type':'application/json'});return res.end('{}');
}
if(fresh && url.pathname==='/functions/v1/photoqa5-onboarding-checkout'&&req.method==='POST'){
 const action=JSON.parse(Buffer.concat(bytes).toString('utf8')).action;
 if(['sync','cancel'].includes(action)){
  if(!fixtureJwt||headers.authorization!=='Bearer '+fixtureJwt){res.writeHead(401);return res.end('{}');}
  const result=await paidFixture(action);
  res.writeHead(200,{'content-type':'application/json'});return res.end(JSON.stringify(result));
 }
}
const r=await fetch(url,{method:req.method,headers,body:bytes.length?Buffer.concat(bytes):undefined,redirect:'error',signal:AbortSignal.timeout(10000)});if(url.pathname.includes('/token')||url.pathname.includes('onboarding-checkout'))console.log('QA HTTP',url.pathname,r.status);res.writeHead(r.status,{'content-type':r.headers.get('content-type')||'application/octet-stream'});res.end(Buffer.from(await r.arrayBuffer()));
}catch{res.writeHead(502);res.end('{}');}});
// The browser has no direct external route. The Node relay above accepts only the isolated API.
srv.on('connect', (_request, socket) => socket.destroy());
console.log('boot'); await new Promise(r=>srv.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+srv.address().port;
for(const route of ['/signup/','/signup/index.html','/signup/app.js']){
 const response=await fetch(origin+route,{signal:AbortSignal.timeout(5000)});
 assert.equal(response.status,200,route);
 const content=await response.text();
 assert.ok(route.endsWith('.js') ? content.includes('photoqa5-onboarding-checkout') : content.includes('id="login"'),route);
 console.log('PASS local HTTP 200',route);
}
function browserRequestAllowed(value, allowedOrigin) {
 try {
  const url = new URL(value);
  return url.origin === allowedOrigin && !url.username && !url.password &&
    (url.pathname.startsWith('/signup/') || url.pathname.startsWith('/qa/'));
 } catch { return false; }
}
assert.equal(browserRequestAllowed(origin+'/signup/index.html',origin),true);
assert.equal(browserRequestAllowed(origin+'/qa/auth/v1/token',origin),true);
assert.equal(browserRequestAllowed('https://soqsewhbmvenemviirow.supabase.co',origin),false);
assert.equal(browserRequestAllowed('https://dc.services.visualstudio.com/v2/track',origin),false);

const browserArgs = [
 '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
 '--disable-background-networking','--disable-sync','--disable-component-update',
 '--disable-domain-reliability','--metrics-recording-only','--no-first-run',
 '--disable-default-apps','--disable-quic',
 '--proxy-server='+origin,'--proxy-bypass-list=127.0.0.1;localhost',
 '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
];
const wait=async(check,label,timeout=40000)=>{
 const deadline=Date.now()+timeout;
 do{if(await check())return; await new Promise(r=>setTimeout(r,150));}while(Date.now()<deadline);
 throw Error(label);
};
let browser,token,dirty=false;
try {
 browser=await chromium.launch({headless:true,args:browserArgs});
 const context=await browser.newContext({viewport:{width:390,height:844},permissions:['camera'],serviceWorkers:'block'});
 await context.route('**/*',route=>browserRequestAllowed(route.request().url(),origin)?route.continue():route.abort('blockedbyclient'));
 const page=await context.newPage();
 const e=expression=>page.evaluate(expression);
 const idle=()=>wait(()=>e('document.body.getAttribute("aria-busy") !== "true"'),'app operation idle');
 page.on('dialog',dialog=>dialog.accept());
 page.on('pageerror',()=>console.error('QA browser page error'));
 await page.goto(origin+'/signup/index.html',{waitUntil:'domcontentloaded',timeout:20000});
 await page.locator('#login input[name=email]').waitFor({state:'visible'});
 await page.locator('#login input[name=password]').waitFor({state:'visible'});
 console.log('PASS Chromium login form visible');
 const password=process.env.ORXELIA_PHOTO_QA_PASSWORD;
 if(fresh){
   await page.locator('#login input[name=email]').fill(fixtureEmail);
   await page.locator('#login input[name=password]').fill(fixturePassword);
   await page.locator('#signup').click();
   await page.waitForFunction(()=>document.getElementById('message').textContent.includes('確認メール'));
   assert.ok(fixtureUserId,'Isolated browser signup created a confirmed test identity');
   await page.locator('#login button[type=submit],#login button:not([type])').first().click();
 }else if(password){
   await page.locator('#login input[name=email]').fill('photoqa5-a@orxelia.local');
   await page.locator('#login input[name=password]').fill(password);
   await page.locator('#login button[type=submit],#login button:not([type])').first().click();
 }else{
   const service=process.env.ORXELIA_QA_SUPABASE_SERVICE_KEY;
   if(!service) throw Error('Isolated service key missing');
   const generated=await fetch(base+'/auth/v1/admin/generate_link',{method:'POST',redirect:'error',
    headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
    body:JSON.stringify({type:'magiclink',email:'photoqa5-a@orxelia.local'})});
   if(!generated.ok) throw Error('Isolated QA session generation HTTP '+generated.status);
   const {hashed_token}=await generated.json();
   const verified=await fetch(base+'/auth/v1/verify',{method:'POST',redirect:'error',
    headers:{apikey:key,'Content-Type':'application/json'},
    body:JSON.stringify({type:'magiclink',token_hash:hashed_token})});
   if(!verified.ok) throw Error('Isolated QA session verification HTTP '+verified.status);
   const auth=await verified.json();
   if(auth.user?.email!=='photoqa5-a@orxelia.local'||!auth.access_token) throw Error('Unexpected QA identity');
   await page.evaluate(jwt=>sessionStorage.setItem('orxelia-photoqa5-onboarding',jwt),auth.access_token);
   await page.reload({waitUntil:'domcontentloaded'});
 }
 await wait(async()=>{token=await e('sessionStorage.getItem("orxelia-photoqa5-onboarding")');return Boolean(token);},'Isolated QA session');
if(fresh){
 await wait(()=>e('!document.querySelector("#workspace").hidden'),'new account workspace');
 assert.equal(await page.locator('#sites option').count(),0,'Unpaid signup received a site');
 const probe=await page.evaluate(async jwt=>{
  const r=await fetch('/qa/functions/v1/photoqa5-onboarding-checkout?product=photo-check-v5',{
   method:'POST',headers:{Authorization:'Bearer '+jwt,'Content-Type':'application/json'},
   body:JSON.stringify({action:'probe',termsVersion:'photo-v5-qa-1'})});
  return {status:r.status,body:await r.json()};
 },token);
 assert.equal(probe.status,200);assert.equal(probe.body.price,'test_verified');
 console.log('PASS fresh isolated signup, browser login, no unpaid site, Sandbox price guard');
 fixtureJwt=token;
 const paid=await paidFixture('start');
 assert.deepEqual(paid,{state:'active',cancelAtPeriodEnd:false,paid:true});
 await page.locator('#sync').click();
 await page.locator('#sites option').filter({hasText:'サンプル現場'}).waitFor({state:'attached'});
 await idle();
 assert.equal(await page.locator('#items article').count(),2);
 await page.locator('#finish').click();
 await page.waitForFunction(()=>document.getElementById('message').textContent.includes('必須写真が未撮影'));
 for(let i=0;i<2;i++){
  await idle();
  await page.locator('#items button').filter({hasText:'カメラ'}).first().click();
  await page.waitForFunction(()=>document.querySelector('video').readyState>=2);
  await page.locator('#shutter').click();
  await page.waitForFunction(()=>document.getElementById('message').textContent.includes('写真を保存'));
 }
 await idle();
 await page.locator('#finish').click();
 await page.waitForFunction(()=>document.getElementById('progress').textContent==='確認完了');
 await idle();
 await page.locator('#cancel-plan').click();
 await page.locator('#confirm-cancel').click();
 await page.waitForFunction(()=>document.getElementById('billing-message').textContent.includes('次回更新停止済み'));
 const canceled=await paidFixture('sync');
 assert.deepEqual(canceled,{state:'cancels_at_period_end',cancelAtPeriodEnd:true,paid:true});
 console.log('PASS paid Sandbox subscription, starter site, both photos, cancellation from active');

} else {
await wait(()=>e('!document.querySelector("#workspace").hidden && document.querySelector("#sites").options.length>0'),'site data');
console.log('PASS browser authenticated, site listed, signup control present');
await idle(); await e('document.querySelector("#sync").click()');
try{await wait(()=>e('document.querySelector("#billing-message").textContent.includes("契約を確認")'),'Stripe test sync');}catch(err){console.log('App status',await e('document.querySelector("#message").textContent'));throw err;}
await idle(); await e('document.querySelector("#finish").click()');
await wait(()=>e('document.getElementById("message").textContent.includes("必須写真が未撮影")'),'missing picture gate');
console.log('PASS Stripe sandbox sync and incomplete-photo rejection');
await idle(); const clicked=await e(`(()=>{const b=[...document.querySelectorAll('#items button')].find(x=>x.textContent.includes('カメラ'));if(!b)return false;b.click();return true})()`);assert.equal(clicked,true);
await wait(()=>e('document.querySelector("video").readyState>=2'),'fake camera');
const existingPhoto=await fetch(base+'/storage/v1/object/authenticated/photoqa5-private/'+fixture.site+'/'+fixture.item+'.jpg',{method:'HEAD',headers:{apikey:key,Authorization:'Bearer '+token}});
assert.ok([400,404].includes(existingPhoto.status),'Refusing to overwrite existing photo or proceed without fixture access');
dirty=true;await e('document.querySelector("#shutter").click()');
await wait(()=>e('document.getElementById("message").textContent.includes("写真を保存")'),'photo saved');
await idle(); await e('document.querySelector("#finish").click()');
await wait(()=>e('document.getElementById("progress").textContent==="確認完了"'),'completion');
console.log('PASS fake camera upload and completion');
await idle(); await e('document.querySelector("#cancel-plan").click()');
await wait(()=>e('!document.querySelector("#cancel-confirmation").hidden'),'cancel confirmation visible');
await e('document.querySelector("#confirm-cancel").click()');
await wait(()=>e('document.getElementById("billing-message").textContent.includes("次回更新停止済み")'),'cancel status rendered');
console.log('PASS cancellation boundary');
}
}finally{
 if(dirty&&token){const x=await fetch(base+'/storage/v1/object/photoqa5-private',{method:'DELETE',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[fixture.site+'/'+fixture.item+'.jpg']})});console.log('QA object cleanup HTTP',x.status);}
 try{if(fixtureUserId){assert.deepEqual(await paidFixture('cleanup'),{cleanup:true});console.log('PASS fresh Stripe and isolated data cleaned');}}finally{await browser?.close();srv.close();}
}
