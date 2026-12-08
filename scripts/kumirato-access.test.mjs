import test from 'node:test';
import assert from 'node:assert/strict';
import {createKumiratoAccess} from './kumirato-access.mjs';
const base={id:'sub_a',customer:'cus_a',livemode:false,status:'active',items:{has_more:false,data:[{price:{id:'price_a',product:'prod_a'},current_period_end:4102444800}]}};
function check(member,subscription=base,billing={customerId:'cus_a',subscriptionId:'sub_a'}){
 return createKumiratoAccess({resolveMembership:async()=>member,resolveBilling:async()=>billing,retrieve:async()=>subscription,productId:'prod_a',priceId:'price_a',mode:'test'})({});
}
const admin={companyId:'company_a',role:'admin'};
test('active company subscription permits access',async()=>assert.equal((await check(admin)).allowed,true));
test('unauthenticated caller denied',async()=>assert.equal((await check(null)).allowed,false));
test('worker remains free',async()=>assert.equal((await check({companyId:'company_a',role:'worker'},null,null)).allowed,true));
test('unsubscribed company denied',async()=>assert.equal((await check(admin,null,null)).allowed,false));
test('canceled and overdue denied',async()=>{for(const status of ['canceled','past_due','unpaid'])assert.equal((await check(admin,{...base,status})).allowed,false)});
test('other customer denied',async()=>assert.equal((await check(admin,{...base,customer:'cus_b'})).allowed,false));
test('other product denied',async()=>assert.equal((await check(admin,{...base,items:{has_more:false,data:[{price:{id:'price_b',product:'prod_b'},current_period_end:4102444800}]}})).allowed,false));
test('unknown role denied',async()=>assert.equal((await check({companyId:'company_a',role:'unknown'})).allowed,false));
