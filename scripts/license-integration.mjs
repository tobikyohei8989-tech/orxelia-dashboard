// Node 24. An empty, disposable PostgreSQL database is provisioned by the shell runner.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {completeDevelopment} from './development-checkpoint.mjs';
import {compileCatalog,reviewCatalog,salesAssets} from '../templates/sales/phase3.mjs';
import {licenseRevision} from '../templates/sales/license.mjs';
import {licenseAdapter} from '../templates/sales/license-adapter.mjs';

const root=process.env.PHASE3_ROOT;
assert.ok(root?.startsWith('/'));
const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
assert.equal(git('rev-parse','HEAD'),licenseRevision);
assert.equal(git('status','--porcelain'),'');
const load=path=>import(pathToFileURL(root+'/phase3/'+path));
const service=await load('tests/license/service.mjs');
const {health,localPool}=await load('tests/license/health.mjs');
const {webhook}=await load('supabase/functions/_shared/webhook.ts');
const src=readFileSync(new URL('./orxelia-proposal-pipeline.mjs',import.meta.url),'utf8');
const stages=src.slice(src.indexOf("if(['approved_for_development','developing'].includes(proposal.status))"),
 src.indexOf('} catch (error) {\n if (error.message==='));
assert.ok(stages.startsWith('if('));
const merchant=randomUUID(),buyer=randomUUID(),email='buyer@example.invalid';
const verifySession=async token=>token==='mock'?{sub:buyer,email,email_verified:true}:null;
const pass=label=>console.log('PASS '+label);
async function stage(p,mapping){
 let row=structuredClone(p);
 await vm.runInNewContext('(async()=>{let claimedStage,latestQuality={passed:true};'+stages+'})()',{
  process:{env:{ORXELIA_PHASE3_REVIEWED_TEST_JSON:mapping}},proposal:p,salesAssets,reviewCatalog,completeDevelopment,
  api:async url=>{
   assert.ok(url.includes('owner_id=eq.'+merchant)&&url.includes('id=eq.'+p.adoption_review_id));
   return [{id:p.adoption_review_id,owner_id:merchant,outcome:'adopted',finalized_at:p.approved_at}];
  },
  brief:()=>'',generateHtml:async()=>'<article>'+p.title+'</article>',test:async()=>({passed:true}),
  buildProductPage:async()=>'<p>sample</p>',console:{log(){}},
  update:async(id,fields,state,version)=>{
   assert.equal(id,row.id);assert.equal(state,row.status);assert.equal(version,row.updated_at);
   row={...row,...structuredClone(fields),updated_at:String(+version+1)};
   return row;
  }
 });
 return row;
}
async function product(tag,amount,guestBinding){
 const row=await stage({id:randomUUID(),adoption_review_id:randomUUID(),owner_id:merchant,title:'試験商品'+tag,
  approved_at:'2026-12-27T00:00:00Z',status:'approved_for_development',updated_at:'0',
  brief:{license_request:{mode:'one_time',guestBinding}}});
 assert.equal(row.status,'development_ready');
 const draft=row.brief.sales_phase3;
 const {proposal_id,review_id,prototype_sha256,name}=draft;
 const ids={stripePriceId:'price_'+tag,stripeProductId:'prod_'+tag};
 const approval={proposal_id,review_id,prototype_sha256,name,...ids,license:{...draft.license,...ids},
   amountJpy:amount,licenseScope:'社内利用'+tag,usageUnit:'契約',termsVersion:'2026-12-27-v1'};
 const price={type:'one_time',recurring:null,unit_amount:amount,id:ids.stripePriceId,product:ids.stripeProductId,
   billing_scheme:'per_unit',active:true,livemode:false,currency:'jpy',tax_behavior:'inclusive'};
 return {row:{...row,status:'sales_review_requested'},entry:{draft,price,approval}};
}
const A=await product('A',5980,true),B=await product('B',7980,false);
const entries=[A.entry,B.entry],mapping=JSON.stringify(entries);
const {products,catalog}=compileCatalog(entries);
assert.equal(Object.keys(products).length,2);
for(const x of [A,B]){
 const view=(await stage(x.row,mapping)).sales_review.phase3;
 assert.equal(view.status,'test_preview');assert.equal(view.checkoutEnabled,false);
 assert.deepEqual(view.product.license,x.entry.approval.license);
 assert.equal(view.product.config.stripeMode,'test');assert.equal(view.product.config.checkoutEnabled,false);
 assert.deepEqual(Object.keys(view.catalog),[x.entry.price.id]);
}
pass('I01 two independently generated and reviewed products');
for(const change of [
 e=>delete e.draft.license,e=>delete e.approval.license,e=>delete e.draft.license.accessRequired,
 e=>e.draft.license=B.entry.draft.license,e=>e.approval.license=B.entry.approval.license,
 e=>e.approval.stripePriceId=B.entry.price.id,e=>e.approval.stripeProductId=B.entry.price.product,
 e=>e.draft.appId=B.entry.draft.appId,e=>e.price.livemode=true,e=>e.draft.checkoutEnabled=true,
 e=>e.approval.license.guestBinding=false,e=>e.price.type='recurring',
 e=>{e.approval.license.accessRequired=false;e.draft.license.accessRequired=false;}
]){
 const bad=structuredClone(A.entry);change(bad);
 assert.throws(()=>compileCatalog([bad,B.entry]));
 const held=(await stage(A.row,JSON.stringify([bad,B.entry]))).sales_review.phase3;
 assert.equal(held.status,'held');assert.equal(held.checkoutEnabled,false);
}
const revoked=await stage({...A.row,adoption_review_id:null},mapping);
assert.equal(revoked.sales_review.phase3.status,"held");
const missing=structuredClone(A.row);
delete missing.brief.sales_phase3.license;
assert.equal((await stage(missing,mapping)).sales_review.phase3.status,'held');
pass('I02 binding mix-ups and incomplete saved/reviewed policies held');
const db=await localPool();
const q=async(sql,args)=>(await db.query(sql,args)).rows;
const now=1797777000;
async function open(x,tag){
 const {draft,price}=x.entry;
 const {license,scope}=products[draft.appId];
 const adapter=licenseAdapter({draft,saved:x.row.brief.sales_phase3,mapping,db,service,verifySession});
 const attempt=randomUUID(),account=randomUUID(),customer='cus_'+tag,intent='pi_'+tag,charge='ch_'+tag,session='cs_'+tag;
 const amount=price.unit_amount;
 await q(`insert into license_lab.orders(attempt,account,owner_id,app,scope,customer,session_id,intent,charge,price,product,amount,auth_user_id)
  values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
  [attempt,account,merchant,license.appId,scope,customer,session,intent,charge,price.id,price.product,amount,license.guestBinding?null:buyer]);
 const metadata={sales_attempt:attempt,sales_account:account},common={customer,currency:'jpy',livemode:false};
 const deliver=async(id,type,parts=[],status)=>{
  const dispute=type.startsWith('charge.dispute');
  const remote=dispute?'dp_'+tag:parts.length?charge:session;
  const pi={...common,id:intent,amount,metadata,amount_received:amount,status:'succeeded',latest_charge:charge};
  const stripe=async path=>{
   if(path==='disputes/'+remote)return {...common,id:remote,charge,payment_intent:intent,status};
   if(path==='payment_intents/'+intent)return pi;
   if(path==='charges/'+charge)return {...common,id:charge,payment_intent:intent,amount,amount_captured:amount,
     created:now,paid:true,captured:true,disputed:false,amount_refunded:parts.reduce((a,b)=>a+b,0)};
   if(path.split('?')[0]==='checkout/sessions/'+session)return {...common,id:session,metadata,status:'complete',
     mode:'payment',payment_status:'paid',amount_total:amount,payment_intent:intent,line_items:{has_more:false,data:[{price,quantity:1}]}};
   if(path==='refunds?charge='+charge+'&limit=100')return {has_more:false,data:parts.map((value,i)=>({...common,
    amount:value,object:'refund',id:'re_'+tag+i,charge,payment_intent:intent,status:'succeeded'}))};
   throw Error('unexpected Stripe mock path');
  };
  const ports={stripe,licenseEvent:service.licenseEvents(db,stripe),
   verify:async()=>({id,type,created:now,livemode:false,data:{object:{id:remote}}}),
   price:key=>{assert.equal(key,license.stripePriceId);return catalog[key];},
   rpc:async(name,args)=>{
    if(name==='sales_claim_webhook')return {claimed:true,version:1};
    if(name==='sales_sync_version')return {version:1};
    assert.equal(name,'sales_apply_webhook');
    return service.receive(db,args.p_event,type,now,{...args.p_data,account:args.p_account});
   }};
  return webhook(new Request('https://mock.invalid',{method:'POST',headers:{'stripe-signature':'mock'},body:'fixture'}),ports);
 };
 const request=async(lid,token,auth=true)=>(
  await adapter.access(new Request('https://mock.invalid/'+(token?'bind':'access'),{
   method:'POST',headers:auth?{authorization:'Bearer mock'}:{},
   body:JSON.stringify({license_id:lid,token,appId:A.entry.draft.appId})}))).status;
 const row=async()=>(await q('select * from license_lab.rights where attempt=$1',[attempt]))[0];
 return {adapter,attempt,deliver,request,row,intent};
}
try{
 for(const file of ['ledger.sql','lifecycle.sql'])await db.query(readFileSync(root+'/phase3/tests/license/'+file,'utf8'));
 const a=await open(A,'A'),b=await open(B,'B');
 await assert.rejects(a.adapter.guestClaim(b.attempt,email));
 await assert.rejects(b.adapter.guestClaim(b.attempt,email));
 const token=await a.adapter.guestClaim(a.attempt,email);
 const paid='checkout.session.completed';
 await Promise.all([a.deliver('paidA',paid),a.deliver('paidA',paid),b.deliver('paidB',paid)]);
 const la=(await a.row()).license_id,lb=(await b.row()).license_id;
 assert.ok(la&&lb&&la!==lb);
 assert.equal(await a.request(la,null,false),401);
 assert.equal(await a.request(la),403);
 assert.equal(await b.request(la,token),403);
 assert.equal(await a.request(la,token),200);
 assert.equal(await a.request(la,token),403);
 pass('I03 actual webhook, guest policy, unauthenticated/unbound denial, bind once');
 assert.equal(await a.request(la),200);assert.equal(await b.request(lb),200);
 assert.equal(await a.request(lb),403);assert.equal(await b.request(la),403);
 pass('I04 same buyer cannot reuse a license across products in either direction');
 await a.deliver('partial','charge.refunded',[500]);
 assert.equal((await a.row()).effective,'suspended');assert.equal(await a.request(la),403);
 assert.equal(await b.request(lb),200);
 await q('select license_lab.restore($1,$2,$3,500,$4)',[a.attempt,merchant,randomUUID(),'fixture']);
 assert.equal(await a.request(la),200);
 pass('I05 partial refund suspended, approved restoration, B unaffected');
 await a.deliver('open','charge.dispute.created',[],'needs_response');
 assert.equal((await a.row()).effective,'disputed');assert.equal(await a.request(la),403);
 await a.deliver('won','charge.dispute.closed',[],'won');
 assert.equal(await a.request(la),200);
 pass('I06 dispute block and safe recovery');
 await a.deliver('full','charge.refunded',[500,5480]);
 assert.equal((await a.row()).effective,'revoked');assert.equal(await a.request(la),403);
 assert.equal(await b.request(lb),200);
 pass('I07 full refund revoked, B still active');
 const snapshots=[a,b].map(x=>({intent:x.intent,paid:true,refunded:x===a?5980:0,blocked:false,lost:false,state:x===a?'revoked':'active'}));
 await q('update license_lab.orders set refunded=100 where attempt=$1',[b.attempt]);
 assert.equal(await b.request(lb),403);
 const audit=await health(db,snapshots);console.log(JSON.stringify(audit));
 assert.ok(audit.alert);assert.equal(audit.drift[0].intent,b.intent);
 for(const expected of [1,0]){
  const report=await health(db,snapshots,true);console.log(JSON.stringify(report));
  assert.equal(report.alert,false);assert.equal(report.repaired,expected);
  assert.equal(await b.request(lb),200);assert.equal(await a.request(la),403);
  assert.equal((await b.row()).license_id,lb);assert.equal((await a.row()).refunded,5980);
 }
 pass('I08 drift detected, repaired once, no duplicate issuance or refund');
}finally{await db.end();}
