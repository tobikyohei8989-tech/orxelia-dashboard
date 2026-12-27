import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import vm from 'node:vm';
import {completeDevelopment} from './development-checkpoint.mjs';
import {salesAssets,compileCatalog,reviewCatalog} from '../templates/sales/phase3.mjs';

const src=readFileSync(new URL('./orxelia-proposal-pipeline.mjs',import.meta.url),'utf8');
const stages=src.slice(src.indexOf("if(['approved_for_development','developing'].includes(proposal.status))"),src.indexOf('} catch (error) {\n if (error.message==='));
assert.ok(stages.startsWith('if('));
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function proposal(n){
 return {id:uid(n),owner_id:uid(30),adoption_review_id:uid(n+10),title:'商品'+n,
   approved_at:'2026-12-20T00:00:00Z',brief:{},updated_at:'0',status:'approved_for_development'};
}
function review(p){
 return async url=>{
  assert.ok(url.includes('owner_id=eq.'+p.owner_id)&&url.includes('id=eq.'+p.adoption_review_id));
  return [{id:p.adoption_review_id,owner_id:p.owner_id,outcome:'adopted',finalized_at:p.approved_at}];
 };
}
async function stage(p,html,passed=true,reviewed){
 let row=structuredClone(p);
 await vm.runInNewContext('(async()=>{let claimedStage,latestQuality={passed:true};'+stages+'})()',{
  process:{env:{ORXELIA_PHASE3_REVIEWED_TEST_JSON:reviewed}},proposal:p,salesAssets,reviewCatalog,completeDevelopment,api:review(p),console:{log(){}},
  brief:()=>'',generateHtml:async()=>html,test:async()=>({passed}),buildProductPage:async()=>'<p>draft</p>',
  update:async(id,fields,state,version)=>{
   assert.equal(id,row.id);assert.equal(state,row.status);assert.equal(version,row.updated_at);
   row={...row,...structuredClone(fields),updated_at:String(+row.updated_at+1)};
   return row;
  }
 });
 return row;
}
test('initial, revision, stale draft and sales review',async()=>{
 const p=await stage(proposal(1),'prototype1');
 assert.equal(p.status,'development_ready');
 const revised=await stage({...p,status:'prototype_revision_requested',prototype_revision_request:'revise'},'prototype2');
 assert.notEqual(p.brief.sales_phase3.prototype_sha256,revised.brief.sales_phase3.prototype_sha256);
 const ready=await stage({...revised,status:'sales_review_requested'});
 assert.equal(ready.sales_review.phase3.status,'held');
 assert.match(ready.sales_review.items.at(-1),/税込月額/);
 const stale=await stage({...ready,prototype_html:'changed'});
 assert.match(stale.sales_review.items.at(-1),/再確認/);
 assert.equal(stale.sales_review.items.length,ready.sales_review.items.length);
 assert.equal((await stage(proposal(2),'poor',false)).brief.sales_phase3,undefined);
});
test('fail closed on deleted, rejected, missing approval, owner mismatch and outage',async()=>{
 const p=proposal(1);
 for(const patch of [{status:'rejected'},{brief:{classification:'internal_validation_not_commercial_proposal'}},{brief:{dashboard_deleted_at:'now'}},{approved_at:null},{adoption_review_id:null}]){
  assert.ok(!(await salesAssets({...p,...patch},'test',review(p)))?.appId);
 }
 for(const api of [async()=>[],async()=>{throw Error()},async()=>[{...(await review(p)('id=eq.'+p.adoption_review_id+'&owner_id=eq.'+p.owner_id))[0],owner_id:uid(90)}]]){
  assert.equal((await salesAssets(p,'test',api)).status,'held');
 }
});
async function entry(n){
 const draft=(await stage(proposal(n),'sample'+n)).brief.sales_phase3;
 const {proposal_id,review_id,prototype_sha256,name}=draft;
 const approval={proposal_id,review_id,prototype_sha256,name,usageUnit:'件',monthlyAmountJpy:1000*n,monthlyLimit:50*n,
  stripeProductId:'prod_Test'+n,stripePriceId:'price_Test'+n,termsVersion:'2026-12-27-v1'};
 const price={id:approval.stripePriceId,product:approval.stripeProductId,unit_amount:approval.monthlyAmountJpy,
  active:true,currency:'jpy',livemode:false,billing_scheme:'per_unit',tax_behavior:'inclusive',
  recurring:{interval:'month',interval_count:1,usage_type:'licensed'}};
 return {draft,approval,price};
}
test('two distinct catalogs, deny rebinding and live prices',async()=>{
 const [a,b]=await Promise.all([entry(1),entry(2)]);
 const out=compileCatalog([a,b]);
 const p=await stage(proposal(1),'sample1');
 const result=await stage({...p,status:'sales_review_requested'},null,true,JSON.stringify([a,b]));
 assert.equal(result.sales_review.phase3.status,'test_preview');
 assert.deepEqual(Object.keys(result.sales_review.phase3.catalog),[a.price.id]);
 assert.equal(result.sales_review.phase3.product.config.checkoutEnabled,false);
 const revision=await stage({...result,status:'prototype_revision_requested',prototype_revision_request:'change'},'new');
 assert.equal(revision.sales_review.phase3,null);
 assert.equal(reviewCatalog(a.draft,JSON.stringify([b])),null);
 assert.equal(reviewCatalog(a.draft,'invalid'),null);
 assert.deepEqual(Object.values(out.catalog).map(x=>x.limit),[50,100]);
 assert.ok(Object.values(out.products).every(p=>!p.config.checkoutEnabled));
 for(const bad of [a,{...b,approval:a.approval},{...b,price:{...b.price,livemode:true}},
  {...b,approval:{...b.approval,prototype_sha256:a.draft.prototype_sha256}},
  {...b,approval:{...b.approval,stripePriceId:a.price.id}}])assert.throws(()=>compileCatalog([a,bad]));
});
test('Phase 3 checkout with synthetic ports only',{skip:!process.env.PHASE3_ROOT},async()=>{
 const {checkout}=await import(process.env.PHASE3_ROOT+'/phase3/supabase/functions/_shared/commerce.ts');
 const entries=[await entry(1),await entry(2)];
 const {catalog,products}=compileCatalog(entries);
 for(const [i,e] of entries.entries()){
  const account=uid(50+i),attempt=uid(60+i),customer='cus_'+i;
  const offer=products[e.draft.appId].approved_offer.prices[e.price.id];
  let sessions=0,bound=0;
  const ports={
   user:async()=>({id:uid(30),role:'authenticated',is_anonymous:false}),
   price:key=>catalog[key],redirect:()=> 'https://example.invalid/',
   stripe:async(path,data)=>{
    if(path.startsWith('prices/'))return entries.find(x=>path==='prices/'+x.price.id).price;
    assert.equal(path,'checkout/sessions');sessions++;
    assert.equal(data['metadata[sales_account]'],account);assert.equal(data['line_items[0][price]'],e.price.id);
    return {id:'cs_'+i,url:'https://example.invalid/',customer,mode:'subscription',amount_total:e.price.unit_amount};
   },
   rpc:async(name,args)=>{
    assert.equal(args.p_account,account);
    if(name==='sales_create_checkout')return {created:true,id:attempt,offer:{...offer,price:e.price.id,customer,quantity:1}};
    assert.equal(name,'sales_bind_checkout');assert.equal(args.p_attempt,attempt);bound++;return {status:'open'};
   }
  };
  const request=price=>new Request('https://example.invalid/',{method:'POST',headers:{authorization:'Bearer fixture'},
    body:JSON.stringify({account,request_id:uid(80+i),price,quantity:1})});
  assert.equal((await checkout(request(e.price.id),ports)).attempt,attempt);
  await assert.rejects(checkout(request(entries[1-i].price.id),ports),/offer_conflict/);
  assert.equal(sessions,1);assert.equal(bound,1);
 }
});
