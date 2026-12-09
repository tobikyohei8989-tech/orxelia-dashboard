import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const code=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const block=code.split('// Read only; the billing RPC enforces administrator authorization on the server.')[1].split('function implementedProductsPanel(){')[0];
function node(){return {textContent:'',children:[],append(n){this.children.push(n)},replaceChildren(){this.textContent='';this.children=[]}}}
async function exercise({token='test-token',status=200,payload={}}={}){
 const target=node();let listener,calls=0;const button={disabled:false,parentElement:{querySelector:()=>target}};
 vm.runInNewContext(block,{document:{addEventListener:(_,fn)=>listener=fn,createElement:node},localStorage:{getItem:()=>JSON.stringify(token?{access_token:token}:null)},window:{ORXELIA_PUBLISHABLE_KEY:'test-publishable'},fetch:async(url)=>{assert.match(url,/\/rpc\/orxelia_partner_link_billing_overview$/);calls++;return {status,ok:status===200,json:async()=>payload}}});
 await listener({target:{closest:()=>button}});
 assert.equal(button.disabled,false);return {target,calls};
}
test('billing panel requires login before requesting data',async()=>{const r=await exercise({token:null});assert.equal(r.calls,0);assert.match(r.target.textContent,/ログイン/)});
test('billing panel fails closed on forbidden',async()=>{const r=await exercise({status:403});assert.match(r.target.textContent,/アクセス権/);assert.equal(r.target.children.length,0)});
test('billing panel filters other products and renders name as text',async()=>{const r=await exercise({payload:{customers:[{id:'1',name:'<img onerror=alert(1)>'}],contracts:[{customer_id:'1',app_id:'partner-link',access_state:'active'},{customer_id:'1',app_id:'other',access_state:'active'}]}});assert.equal(r.target.children[0].textContent,'KUMIRATO契約：1件');assert.equal(r.target.children[1].children[0].textContent,'<img onerror=alert(1)> — 利用中')});
test('old product label is normalized only at display, not in the contract ID',()=>{
 const line=code.match(/^function kumiratoDisplayName[^\n]+$/m)?.[0];assert.ok(line);
 const display=vm.runInNewContext(line+';kumiratoDisplayName');
 assert.equal(display('パートナーリンク（手配）'),'KUMIRATO（手配）');
 assert.equal(display('Partner Link'),'KUMIRATO');
 assert.equal(display('GENBA ARC'),'GENBA ARC');
 assert.ok(code.includes("c.app_id==='partner-link'"));
});
