import test from 'node:test';
import assert from 'node:assert/strict';
import {kumiratoSandbox as c,assertSandboxCatalog} from './kumirato-sandbox-config.mjs';
const account={id:c.accountId};
const price={id:c.priceId,product:c.productId,livemode:false,active:true,unit_amount:3980,currency:'jpy',tax_behavior:'inclusive',recurring:{interval:'month',interval_count:1}};
test('verified sandbox catalog accepted',()=>assert.equal(assertSandboxCatalog(account,price),c));
test('other account rejected',()=>assert.throws(()=>assertSandboxCatalog({id:'other'},price)));
for(const [key,value] of Object.entries({livemode:true,id:'other',product:'other',active:false,unit_amount:3990,currency:'usd',tax_behavior:'exclusive',recurring:{interval:'year',interval_count:1}})){
 test('reject mismatched '+key,()=>assert.throws(()=>assertSandboxCatalog(account,{...price,[key]:value})));
}
