import test from 'node:test';
import assert from 'node:assert/strict';
import {readStripeCatalog,matchStripeProduct} from './stripe-catalog.mjs';
const product={id:'prod_example',active:true,livemode:false,default_price:'price_example',metadata:{orxelia_proposal_id:'example'}};
const price={id:'price_example',product:product.id,active:true,livemode:false,currency:'jpy',unit_amount:3980,recurring:{interval:'month',interval_count:1}};
const catalog={mode:'test',products:[product],prices:[price]};
test('match verified product and recurring price',()=>assert.equal(matchStripeProduct(catalog,{id:'example'}).price_id,price.id));
test('unmapped product cannot be linked by name',()=>assert.equal(matchStripeProduct(catalog,{id:'other',title:'example'}).status,'unmapped'));
test('duplicate products require review',()=>assert.equal(matchStripeProduct({...catalog,products:[product,{...product,id:'prod_duplicate'}]},{id:'example'}).status,'ambiguous'));
test('conflicting metadata rejected',()=>assert.equal(matchStripeProduct(catalog,{id:'other',brief:{stripe_registration:{mode:'test',product_id:product.id}}}).status,'conflict'));
test('inactive price requires review',()=>assert.equal(matchStripeProduct({...catalog,prices:[{...price,active:false}]},{id:'example'}).status,'review_required'));
test('wrong key environment rejected before network',async()=>await assert.rejects(readStripeCatalog({secret:'sk_test_fake',mode:'live',fetcher:()=>assert.fail('network')}),/environment mismatch/));
test('catalog uses only GET and reads both resources',async()=>{
 const actual=await readStripeCatalog({secret:'sk_test_fake',mode:'test',fetcher:async(url,options)=>{
 assert.equal(options.method,'GET');
 return {ok:true,json:async()=>({data:url.includes('/products?')?[product]:[price],has_more:false})};
 }});
 assert.deepEqual(actual,catalog);
});
