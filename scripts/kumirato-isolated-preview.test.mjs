import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {isolated,renderIsolated} from './kumirato-isolated-preview.mjs';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
const sources={account:await read('products/partner-link/account.html'),index:await read('supabase/review/kumirato-billing-session/index.ts'),sessions:await read('supabase/review/kumirato-billing-session/sessions.mjs'),publishable:'sb_publishable_onlyTestFixture'};
const artifact=renderIsolated(sources);
const account=artifact['site/products/partner-link/account.html'];
const legal=artifact['site/products/partner-link/legal.html'];
const server=artifact['edge/'+isolated.slug+'/index.ts'];
const sessionSource=artifact['edge/'+isolated.slug+'/sessions.mjs'];
test('isolated front only uses staging auth, review function and matching test terms',()=>{
 assert.ok(account.includes(isolated.endpoint));
 assert.ok(!account.includes('yzlxcfncdtojajlhihap'));
 assert.ok(account.includes("db.functions.invoke('"+isolated.slug+"'"));
 assert.ok(account.includes('location.origin !== "'+isolated.origin+'"'));
 assert.ok(account.includes('termsVersion:name===\'checkout\'?"'+isolated.terms+'"'));
 assert.ok(legal.includes(isolated.terms));
 assert.ok(!account.includes('2026-12-07-draft'));
 assert.ok(!account.includes('experiments/tobita-partner-schedule'));
});
test('build rejects unsupported keys or unknown input source, and does not rewrite checked-in pages',()=>{
 for(const key of ['', 'sk_test_fixture0123456', 'sb_secret_fixture0123456', 'sb_publishable_wrong</script>']){
   assert.throws(()=>renderIsolated({...sources,publishable:key}));
 }
 assert.throws(()=>renderIsolated({...sources,account:sources.account.replace('2026-12-07-draft','different')}));
 assert.throws(()=>renderIsolated({...sources,sessions:sources.sessions.replace('consentCheckoutUrl(existing)','different(existing)')}));
 assert.ok(sources.account.includes('2026-12-07-draft'));
});
test('boot guard blocks wrong project, origin, test user, key, term, price or mode',()=>{
 const begin=server.indexOf('const origin='),end=server.indexOf('const testLoopback=');
 const guard=new Function('Deno',server.slice(begin,end));
 const env={KUMIRATO_REVIEW_ORIGIN:isolated.origin,KUMIRATO_REVIEW_PRICE_ID:'price_1UaVl1Ij0yMjD0WQmM8iO79C',KUMIRATO_REVIEW_STRIPE_SECRET_KEY:'rk_test_fixture',SUPABASE_URL:isolated.endpoint,KUMIRATO_REVIEW_MODE:'test',KUMIRATO_REVIEW_TERMS_VERSION:isolated.terms,KUMIRATO_REVIEW_TEST_USER_ID:'00000001-0001-0001-0001-000000000001'};
 assert.doesNotThrow(()=>guard({env:{get:k=>env[k]}}));
 for(const [k,v] of [['KUMIRATO_REVIEW_TEST_USER_ID',''],['KUMIRATO_REVIEW_TERMS_VERSION','draft-v1'],['KUMIRATO_REVIEW_PRICE_ID','other'],['KUMIRATO_REVIEW_ORIGIN','https://example.invalid'],['SUPABASE_URL','https://example.invalid'],['KUMIRATO_REVIEW_STRIPE_SECRET_KEY','sk_live_fake'],['KUMIRATO_REVIEW_MODE','live']]){
  assert.throws(()=>guard({env:{get:key=>key===k?v:env[key]}}));
 }
 assert.match(server,/sandboxPrice\.livemode!==false/);
 assert.match(server,/data\.user\.id!==testUser/);
});
const {makeSessionHandler}=await import('data:text/javascript;base64,'+Buffer.from(sessionSource).toString('base64'));
const params={id:'cs_test_fixture',livemode:false,url:'https://checkout.stripe.com/fixture',consent_collection:{terms_of_service:'required'},metadata:{app_id:'partner-link',terms_version:isolated.terms}};
async function submit({terms=isolated.terms,newSession=params,existing=null}={}){
 let saved=0;
 const stripe={subscriptions:{list:()=>({async *[Symbol.asyncIterator](){}})},checkout:{sessions:{list:async()=>({data:existing?[existing]:[]}),create:async p=>{
 assert.deepEqual(p.consent_collection,{terms_of_service:'required'});
 assert.equal(p.metadata.terms_version,isolated.terms);
 assert.ok(p.success_url.startsWith(isolated.origin+'/products/partner-link/account.html'));
 return newSession;
 }}},prices:{retrieve:async()=>({currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1},tax_behavior:'inclusive',active:true})}};
 const h=makeSessionHandler({authenticate:async()=>({id:'test-user'}),loadCustomer:async()=>({id:'example',stripe_customer_id:'cus_test_example',checkout_attempt_id:'attempt'}),saveCheckout:async()=>saved++,stripe,priceId:'fixture',origin:isolated.origin,checkoutEnabled:true,approvedTermsVersion:isolated.terms});
 const r=await h(new Request(isolated.origin,{method:'POST',body:JSON.stringify({action:'checkout',termsVersion:terms,requestId:'12345678-1234-1234-1234-123456789012'})}));
 return [r.status,saved,Boolean((await r.json()).url)];
}
test('matched pair reaches consent-guarded Checkout with mocked Stripe only',async()=>{
 assert.deepEqual(await submit(),[200,1,true]);
 assert.deepEqual(await submit({existing:params}),[200,0,true]);
 assert.deepEqual(await submit({terms:'2026-12-07-draft'}),[503,0,false]);
});
test('unknown or live sessions cannot leave through either new or reused routes',async()=>{
 for(const livemode of [true,undefined]){
  assert.deepEqual(await submit({newSession:{...params,livemode}}),[503,0,false]);
  assert.deepEqual(await submit({existing:{...params,livemode}}),[409,0,false]);
 }
});
