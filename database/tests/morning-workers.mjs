// No network, production credentials or actual notifications.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {finalizeMorningReview} from '../../review-finalizer.mjs';
const read=p=>readFileSync(p,'utf8');
const pipeline=read('scripts/orxelia-proposal-pipeline.mjs');
const section=(from,to)=>{const a=pipeline.indexOf(from),b=pipeline.indexOf(to,a+1);assert(a>=0&&b>a);return pipeline.slice(a,b)};
const pass=id=>console.log(id,'PASS');
assert(!pipeline.includes('dailyPrototype')&&!pipeline.includes('ORXELIA_DAILY_PROPOSAL_OWNER_ID'));
let rows=[],writes=0;
const api=async(path,options={})=>{
 const q=new URLSearchParams(path.split('?')[1]);
 const matched=rows.filter(row=>[...q].every(([key,test])=>{
  if(!['id','status','updated_at'].includes(key))return true;
  if(test.startsWith('in.'))return test.slice(4,-1).split(',').includes(row[key]);
  return test.startsWith('eq.')?row[key]===test.slice(3):row[key]!==test.slice(4);
 }));
 if(options.method==='PATCH')for(const row of matched){Object.assign(row,JSON.parse(options.body));writes++}
 return matched;
};
const code=section('const idFilter','async function geminiCompletion')+section('const readyStages','// Maintenance-only')
 .replace("await import('./stripe-catalog.mjs')","fakeCatalog");
const ctx={api,console,process:{env:{ORXELIA_STRIPE_CATALOG_KEY:'fixture',ORXELIA_STRIPE_CATALOG_MODE:'test'}},
 fakeCatalog:{readStripeCatalog:async()=>[],matchStripeProduct:()=>({status:'matched'})}};
vm.runInNewContext(code,ctx);
const rejected={id:'r',status:'rejected',design_status:'pending',brief:{},updated_at:'2000-01-01',error_message:'Gemini stage retry scheduled: X'};
rows=[rejected];
assert.equal(ctx.isReady(rejected,Date.now()),false);
assert.equal(await ctx.selectProposal(),undefined);pass('D04');
assert(!ctx.isReady({...rejected,error_message:null},Date.now()));
assert(!pipeline.includes("proposal.status==='rejected'"));pass('D05');
const audit=read('scripts/orxelia-evidence-audit.mjs').match(/const candidates=await db\('([^']+)'/)[1];
assert.equal((await api(audit)).length,0);pass('D06');
const query=pipeline.match(/const rows=await api\('(orxelia_proposals[^']+status=in\.\([^']+)'\);/)[1];
assert.equal((await api(query)).length,0);pass('D07');
rows.push({status:'approved_for_development',id:'ok',updated_at:'now',brief:{}});
assert.equal((await ctx.selectProposal()).id,'ok');
await ctx.update('ok',{status:'developing'},'approved_for_development',rows[1].updated_at);
assert.equal(rows[1].status,'developing');pass('D08');
await ctx.syncStripeCatalogReadOnly();
assert(!rejected.brief.stripe_registration&&rows[1].brief.stripe_registration);
assert.equal(writes,2);pass('D09');
rows[1].status='rejected';
await assert.rejects(ctx.update('ok',{status:'development_ready'},'developing',rows[1].updated_at),/Stage changed concurrently/);
assert.equal(rows[1].status,'rejected');assert.equal(writes,2);pass('D10');
const id=crypto.randomUUID();
const mock={rpc:async(name,args)=>{
 assert.equal(name,'finalize_morning_review');assert.deepEqual(args,{p_review_id:id});
 return {data:{review_id:id,outcome:'no_adoption',proposal_id:null}};
}};
assert.equal((await finalizeMorningReview(mock,id)).outcome,'no_adoption');pass('RPC adapter');
let push,displayed=0;
vm.runInNewContext(read('push-sw.js'),{self:{addEventListener:(type,f)=>{if(type==='push')push=f},registration:{showNotification:()=>{displayed++;return Promise.resolve()}}}});
push({data:{json:()=>({status:'rejected',title:'fixture'})},waitUntil(){}});
console.log('Push receiver mock: rejected payload displayed =',displayed,'(sender unavailable)');
