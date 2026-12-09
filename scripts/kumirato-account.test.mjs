import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../products/partner-link/account.html',import.meta.url),'utf8');
const source=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/^\s*import .*?;\s*/,'');
async function setup(session,info,err=null){
 const nodes=new Map();
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:true,addEventListener(){},textContent:''});return nodes.get(id)};
 const db={auth:{getSession:async()=>({data:{session}})},rpc:async()=>({data:info,error:err})};
 await vm.runInNewContext('(async()=>{'+source+'})()', {createClient:()=>db,document:{getElementById:el},location:{search:''},URLSearchParams,URL,crypto:globalThis.crypto});
 return el;
}
test('signed out shows login only',async()=>{const e=await setup(null,null);assert.equal(e('login').hidden,false);assert.equal(e('account').hidden,true);assert.equal(e('register').hidden,true)});
test('new company can register and logout',async()=>{const e=await setup({}, {registered:false});assert.equal(e('register').hidden,false);assert.equal(e('logout').hidden,false);assert.equal(e('account').hidden,true)});
test('active company can launch and cannot duplicate checkout',async()=>{const e=await setup({}, {registered:true,admin:true,managed:true,allowed:true,has_open_contract:true});assert.equal(e('account').hidden,false);assert.equal(e('launch').hidden,false);assert.equal(e('checkout').hidden,true)});
test('unpaid company cannot launch',async()=>{const e=await setup({}, {registered:true,admin:true,managed:true,allowed:false,has_open_contract:false});assert.equal(e('launch').hidden,true);assert.equal(e('checkout').hidden,false)});
test('worker cannot access billing controls',async()=>{const e=await setup({}, {registered:true,admin:false,managed:true,allowed:true});assert.equal(e('account').hidden,true);assert.equal(e('logout').hidden,false)});
test('RPC failure hides account',async()=>{const e=await setup({},null,Error('offline'));assert.equal(e('account').hidden,true);assert.equal(e('register').hidden,true)});

test('legacy internal admin cannot access commercial billing',async()=>{const e=await setup({}, {registered:true,admin:true,managed:false,allowed:true});assert.equal(e('account').hidden,true);assert.equal(e('register').hidden,true);assert.equal(e('logout').hidden,false)});
test('canceled company with open contract cannot launch or duplicate checkout',async()=>{const e=await setup({}, {registered:true,admin:true,managed:true,allowed:false,has_open_contract:true});assert.equal(e('launch').hidden,true);assert.equal(e('checkout').hidden,true)});

async function signupFixture({valid=true, failure=null, confirmed=false}={}){
 const nodes=new Map(), events=[];
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:true,addEventListener(){},textContent:'',value:'',reportValidity:()=>valid});return nodes.get(id)};
 const db={
   auth:{
     getSession:async()=>({data:{session:confirmed?{user:{id:'qa-verified'}}:null}}),
     signUp:async payload=>{events.push(['signup',JSON.parse(JSON.stringify(payload))]);return {error:failure};},
   },
   rpc:async name=>{events.push(['rpc',name]);return {data:{registered:false},error:null};}
 };
 const location={origin:'http://127.0.0.1:8765',pathname:'/products/partner-link/account.html',search:'?review=ignored'};
 await vm.runInNewContext('(async()=>{'+source+'})()', {createClient:()=>db,document:{getElementById:el},location,URLSearchParams,URL,crypto:globalThis.crypto});
 el('email').value='synthetic@example.invalid';
 el('password').value='Synthetic-fixture-not-a-secret';
 return {el,events};
}
test('signup requests same-origin confirmation and does not treat the pending email as login',async()=>{
 const {el,events}=await signupFixture();
 await el('signup').onclick();
 assert.deepEqual(events,[['signup',{email:'synthetic@example.invalid',password:'Synthetic-fixture-not-a-secret',options:{emailRedirectTo:'http://127.0.0.1:8765/products/partner-link/account.html'}}]]);
 assert.match(el('status').textContent,/確認メール/);
 assert.equal(el('password').value,'');
 assert.equal(el('register').hidden,true);
 assert.equal(el('account').hidden,true);
});
test('invalid signup never calls auth; a failed signup clears the password and does not advance',async()=>{
 const bad=await signupFixture({valid:false});
 await bad.el('signup').onclick();
 assert.deepEqual(bad.events,[]);
 const fail=await signupFixture({failure:new Error('fixture rejected')});
 await fail.el('signup').onclick();
 assert.match(fail.el('status').textContent,/登録できませんでした/);
 assert.equal(fail.el('password').value,'');
 assert.equal(fail.el('account').hidden,true);
});
test('a returned verified session reaches company registration, not checkout before company setup',async()=>{
 const {el,events}=await signupFixture({confirmed:true});
 assert.deepEqual(events,[['rpc','orxelia_partner_link_billing_status']]);
 assert.equal(el('register').hidden,false);
 assert.equal(el('account').hidden,true);
});

test('form presents explicit renewal terms and a separate confirmation destination',()=>{
 for(const marker of ['契約回数の縛りなし','初回請求日','月額自動更新に同意','このボタンだけでは契約は成立しません','legal.html#privacy'])assert.ok(html.includes(marker),marker);
});
async function checkoutFixture({info={registered:true,admin:true,managed:true,allowed:false,has_open_contract:false},url='https://checkout.stripe.com/example'}={}){
 const nodes=new Map(),calls=[],redirects=[];
 const el=id=>{if(!nodes.has(id))nodes.set(id,{hidden:true,checked:true,addEventListener(){},textContent:''});return nodes.get(id)};
 const db={auth:{getSession:async()=>({data:{session:{user:{id:'fixture'}}}}),signOut:async()=>({error:null})},rpc:async()=>({data:info}),functions:{invoke:async(name,params)=>{calls.push(params.body);return {data:{url}}}}};
 await vm.runInNewContext('(async()=>{'+source+'})()', {createClient:()=>db,document:{getElementById:el},location:{search:'',assign:u=>redirects.push(u)},URLSearchParams,URL,crypto:globalThis.crypto});
 return {el,calls,redirects};
}
test('checkout requires a fresh explicit consent and the correct action-specific Stripe destination',async()=>{
 const f=await checkoutFixture();assert.equal(f.el('terms').checked,false);
 await f.el('checkout').onclick();assert.equal(f.calls.length,0);
 f.el('terms').checked=true;await f.el('checkout').onclick();assert.equal(f.calls[0].termsVersion,'2026-12-07-draft');assert.equal(f.redirects.length,1);
 const bad=await checkoutFixture({url:'https://billing.stripe.com/example'});bad.el('terms').checked=true;await bad.el('checkout').onclick();assert.equal(bad.redirects.length,0);
 const closed=await checkoutFixture({info:{registered:true,admin:true,managed:true,allowed:true,has_open_contract:true}});closed.el('terms').checked=true;await closed.el('checkout').onclick();assert.equal(closed.calls.length,0);
});

test('commercial launch never links to the legacy internal company application',()=>{
 assert.match(html,/id="launch" href="workflow\.html"/);
 assert.ok(!html.includes('experiments/tobita-partner-schedule'));
 const gate=readFileSync(new URL('../products/partner-link/workflow.html',import.meta.url),'utf8');
 assert.match(gate,/利用開始準備中/);
 assert.ok(!gate.includes('supabase.co'));
 assert.ok(!gate.includes('experiments/tobita-partner-schedule'));
});
