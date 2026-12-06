import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSessionHandler} from './sessions.mjs';
const priceId='price_kumirato';
const sub=(id)=>({status:'active',items:{data:[{price:{id}}],has_more:false}});
async function run(subs,enabled=true,approved="test-v1",submitted="test-v1",open=[]){
 let created=0;
 const stripe={subscriptions:{list:()=>({async *[Symbol.asyncIterator](){yield* subs;}})},checkout:{sessions:{list:async()=>({data:open}),create:async()=>{created++;return {id:'cs_test',url:'https://checkout.stripe.com/test'}}}},prices:{retrieve:async()=>({currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1},tax_behavior:'inclusive',active:true})}};
 const handler=makeSessionHandler({authenticate:async()=>({id:'user'}),loadCustomer:async()=>({id:'customer',stripe_customer_id:'cus_test',checkout_attempt_id:'attempt'}),saveCheckout:async()=>{},stripe,priceId,origin:'https://example.invalid',checkoutEnabled:enabled,approvedTermsVersion:approved});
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
test("matching open checkout reused",async()=>assert.deepEqual(await run([],true,"test-v1","test-v1",[{metadata:{app_id:"partner-link",terms_version:"test-v1"},url:"https://checkout.stripe.com/test"}]),{status:200,created:0}));
