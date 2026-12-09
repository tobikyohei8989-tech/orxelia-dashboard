import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSessionHandler} from './sessions.mjs';
const priceId='price_kumirato';
const expectedProductId='prod_kumirato';
const consentSession={id:"cs_test",url:"https://checkout.stripe.com/test",consent_collection:{terms_of_service:"required"}};
const sub=(id)=>({status:'active',items:{data:[{price:{id}}],has_more:false}});
async function run(subs,enabled=true,approved="test-v1",submitted="test-v1",open=[],options={}){
 let created=0;
 const stripe={subscriptions:{list:()=>({async *[Symbol.asyncIterator](){yield* subs;}})},checkout:{sessions:{list:async()=>({data:open}),create:async params=>{created++;options.onCreate?.(params);return Object.hasOwn(options,'session')?options.session:consentSession;}}},prices:{retrieve:async()=>options.price||({livemode:true,product:expectedProductId,currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1},tax_behavior:'inclusive',active:true})}};
 const handler=makeSessionHandler({authenticate:async()=>({id:'user'}),loadCustomer:async()=>({id:'customer',stripe_customer_id:'cus_test',checkout_attempt_id:'attempt'}),saveCheckout:async(...args)=>options.onSave?.(...args),stripe,priceId,expectedProductId,origin:'https://example.invalid',checkoutEnabled:enabled,approvedTermsVersion:approved});
 const res=await handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify({action:'checkout',termsVersion:submitted,requestId:'12345678-1234-1234-1234-123456789012'})}));
 return {status:res.status,created};
}
test('other product permits checkout',async()=>assert.deepEqual(await run([sub('price_other')]),{status:200,created:1}));
test('same product blocks duplicate',async()=>assert.deepEqual(await run([sub(priceId)]),{status:409,created:0}));
test('disabled checkout blocks creation',async()=>assert.deepEqual(await run([],false),{status:503,created:0}));
test('incomplete item list fails closed',async()=>assert.deepEqual(await run([{status:'active',items:{data:[],has_more:true}}]),{status:503,created:0}));

test("draft terms cannot be approved",async()=>assert.deepEqual(await run([],true,"draft-v1","draft-v1"),{status:503,created:0}));
test("wrong terms version cannot start checkout",async()=>assert.deepEqual(await run([],true,"test-v1","test-v2"),{status:503,created:0}));
test("missing approved terms cannot start checkout",async()=>assert.deepEqual(await run([],true,null,"test-v1"),{status:503,created:0}));

test("old open checkout cannot bypass approved terms",async()=>assert.deepEqual(await run([],true,"test-v1","test-v1",[{metadata:{app_id:"partner-link",terms_version:"old"},url:"https://checkout.stripe.com/test"}]),{status:409,created:0}));
test("matching open checkout reused",async()=>assert.deepEqual(await run([],true,"test-v1","test-v1",[{metadata:{app_id:"partner-link",terms_version:"test-v1"},...consentSession}]),{status:200,created:0}));

test("new checkout requests required Stripe consent before saving",async()=>{
 let saved;
 assert.deepEqual(await run([],true,"test-v1","test-v1",[],{
   onCreate:params=>assert.deepEqual(params.consent_collection,{terms_of_service:"required"}),
   onSave:(...args)=>{saved=args;},
 }),{status:200,created:1});
 assert.deepEqual(saved,["customer","attempt","cs_test"]);
});
test("same-version open checkout without required consent is not returned",async()=>{
 const old={...consentSession,metadata:{app_id:"partner-link",terms_version:"test-v1"}};
 for (const invalid of [null,{terms_of_service:"none"}]){
   assert.deepEqual(await run([],true,"test-v1","test-v1",[{...old,consent_collection:invalid}]),{status:409,created:0});
 }
});
test("same-version open checkout with non-Stripe redirect is not returned",async()=>{
 const old={...consentSession,metadata:{app_id:"partner-link",terms_version:"test-v1"},url:"https://checkout.stripe.com.example.invalid/test"};
 assert.deepEqual(await run([],true,"test-v1","test-v1",[old]),{status:409,created:0});
});
test("new Checkout fails closed without confirmed consent, an id, and a Stripe URL",async()=>{
 for (const session of [
   null,
   {...consentSession,consent_collection:null},
   {...consentSession,consent_collection:{terms_of_service:"none"}},
   {...consentSession,url:"https://checkout.stripe.com.example.invalid/test"},
   {...consentSession,url:"http://checkout.stripe.com/test"},
   {...consentSession,url:"https://user@checkout.stripe.com/test"},
   {...consentSession,url:null},
   {...consentSession,id:null}
 ]){
   let saved=false;
   assert.deepEqual(await run([],true,"test-v1","test-v1",[],{session,onSave:()=>{saved=true;}}),{status:503,created:1});
   assert.equal(saved,false);
 }
});

test('portal uses verified configuration and rejects mixed product customers',async()=>{
 for(const mixed of [false,true]){
  let calls=0;
  const stripe={subscriptions:{list:()=>({async *[Symbol.asyncIterator](){yield sub(mixed?'price_other':priceId);}})},billingPortal:{sessions:{create:async params=>{calls++;assert.equal(params.configuration,'bpc_1UkfMdIcxIrtGLMu0wxPu1IO');return {url:'https://billing.stripe.com/p/session/test'};}}}};
  const handler=makeSessionHandler({authenticate:async()=>({id:'user'}),loadCustomer:async()=>({id:'customer',stripe_customer_id:'cus_test'}),stripe,priceId,origin:'https://example.invalid'});
  const result=await handler(new Request('https://example.invalid',{method:'POST',body:JSON.stringify({action:'portal',requestId:'12345678-1234-1234-1234-123456789012'})}));
  assert.equal(result.status,mixed?409:200);assert.equal(calls,mixed?0:1);
 }
});

test('checkout rejects wrong product and test-mode price',async()=>{
 for (const price of [
  {livemode:true,product:'prod_other',currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1},tax_behavior:'inclusive',active:true},
  {livemode:false,product:expectedProductId,currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1},tax_behavior:'inclusive',active:true}
 ]){
  const result=await run([],true,'test-v1','test-v1',[],{price});
  assert.deepEqual(result,{status:503,created:0});
 }
});
