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
