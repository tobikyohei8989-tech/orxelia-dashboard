import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import {spawn} from 'node:child_process';import assert from 'node:assert/strict';
const base='https://soqsewhbmvenemviirow.supabase.co',key="sb_publishable_mg8M08ysU1ooad_O3x7MAQ_hCWxfiOp",fixture={"site":"132c86e0-e1ac-473f-afd6-bcd6ef89c501","item":"1fa87edd-741b-4149-b8a3-021c6dce04c3","existing":false};
const html=fs.readFileSync('qa/photo-check-v5/signup/index.html','utf8').replace(/connect-src https:\/\/soqsewhbmvenemviirow\.supabase\.co/,"connect-src 'self'");
const app=fs.readFileSync('qa/photo-check-v5/signup/app.js','utf8').replace('"https://soqsewhbmvenemviirow.supabase.co"','location.origin+"/qa"');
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
const dir=fs.mkdtempSync(os.tmpdir()+'/photo-qa-edge-');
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
 '--headless=new', '--remote-debugging-port=0', '--user-data-dir='+dir,
 '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
 '--disable-background-networking', '--disable-sync', '--disable-component-update',
 '--disable-domain-reliability', '--metrics-recording-only', '--no-first-run',
 '--disable-default-apps', '--disable-quic',
 '--proxy-server='+origin, '--proxy-bypass-list=127.0.0.1;localhost',
 '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost',
 'about:blank',
];
const edge=spawn(process.env.ORXELIA_HEADLESS_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',browserArgs,{windowsHide:true,stdio:'ignore'});
let socket,token,dirty=false;
async function wait(check,label,timeoutMs=40000){
 const deadline=Date.now()+timeoutMs;
 let cause;
 do {
  try{const value=await check();if(value)return value;}catch(error){cause=error;}
  if(Date.now()<deadline) await new Promise(resolve=>setTimeout(resolve,150));
 }while(Date.now()<deadline);
 throw new Error(label,{cause});
}
try{
const port=await wait(()=>fs.readFileSync(dir+'/DevToolsActivePort','utf8').split(/\r?\n/)[0],'Edge unavailable');
console.log('Edge port ready'); const tabs=await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();socket=new WebSocket(tabs.find(x=>x.type==='page').webSocketDebuggerUrl);await wait(()=>socket.readyState===1,'CDP socket');
let i=0;const calls=new Map();const c=(method,params={})=>new Promise((ok,fail)=>{const id=++i;const timer=setTimeout(()=>{calls.delete(id);fail(Error('CDP timeout '+method))},10000);calls.set(id,[(v)=>{clearTimeout(timer);ok(v)},(v)=>{clearTimeout(timer);fail(v)}]);socket.send(JSON.stringify({id:i,method,params}));});
socket.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&calls.has(m.id)){const [ok,fail]=calls.get(m.id);calls.delete(m.id);m.error?fail(Error(m.error.message)):ok(m.result);}if(m.method==='Fetch.requestPaused'){
 const {requestId,request}=m.params;
 const allowed=browserRequestAllowed(request.url,origin);
 void c(allowed?'Fetch.continueRequest':'Fetch.failRequest',allowed?{requestId}:{requestId,errorReason:'BlockedByClient'}).catch(()=>{});
}if(m.method==='Runtime.exceptionThrown')console.error('QA browser exception',m.params.exceptionDetails.text);if(m.method==='Page.javascriptDialogOpening')void c('Page.handleJavaScriptDialog',{accept:true});});
const e=async expression=>{const r=await c('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;};
const idle=()=>wait(()=>e('document.body.getAttribute("aria-busy") !== "true"'),'app operation idle');
console.log('CDP ready'); await c('Page.enable'); await c('Runtime.enable'); await c('Fetch.enable',{patterns:[{urlPattern:'*'}]}); await c('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:3,mobile:true});
const navigation=c('Page.navigate',{url:origin+'/signup/index.html'});
await Promise.race([navigation.then(result=>{if(result.errorText)throw new Error(result.errorText);}),wait(()=>e(`location.pathname==='/signup/index.html' && document.readyState!=='loading' &&
 [...document.querySelectorAll('#login input[name=email],#login input[name=password]')].filter(input=>input.getClientRects().length).length===2`),'DOMContentLoaded and visible login form')]);
await wait(()=>e(`location.pathname==='/signup/index.html' && document.readyState!=='loading' && [...document.querySelectorAll('#login input[name=email],#login input[name=password]')].filter(input=>input.getClientRects().length).length===2`),'DOMContentLoaded and visible login form');
console.log('PASS headless login form visible');
if(!process.env.ORXELIA_PHOTO_QA_PASSWORD) throw Error('ORXELIA_PHOTO_QA_PASSWORD required');
for(let attempt=0;attempt<3&&!token;attempt++){
await e(`(()=>{const f=document.querySelector('#login');f.elements.email.value='photoqa5-a@orxelia.local';f.elements.password.value=${JSON.stringify(process.env.ORXELIA_PHOTO_QA_PASSWORD)};f.requestSubmit()})()`);
try { token=await wait(()=>e('sessionStorage.getItem("orxelia-photoqa5-onboarding")'),'QA sign-in'); }
catch(error){if(attempt===2)throw error; await c('Page.reload',{ignoreCache:true}); await wait(()=>e('!!document.querySelector("#signup")'),'signup after retry');}
}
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
}finally{
 if(dirty&&token){const x=await fetch(base+'/storage/v1/object/photoqa5-private',{method:'DELETE',headers:{apikey:key,Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[fixture.site+'/'+fixture.item+'.jpg']})});console.log('QA object cleanup HTTP',x.status);}
 socket?.close();edge.kill();srv.close();
}
