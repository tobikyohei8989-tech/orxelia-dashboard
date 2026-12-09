import test from 'node:test';
import assert from 'node:assert/strict';
import {subscriptionEntitlement as evaluate} from './stripe-entitlement.mjs';
const now=1000000;
const sub={livemode:false,customer:'cus_a',status:'active',items:{has_more:false,data:[{price:{id:'price_a',product:'prod_a'},current_period_end:2000}]}};
const input={subscription:sub,customerId:'cus_a',productId:'prod_a',priceId:'price_a',mode:'test',now};
test('valid product subscription grants access',()=>assert.equal(evaluate(input).allowed,true));
test('other product and customer never inherit access',()=>{assert.equal(evaluate({...input,productId:'prod_b'}).allowed,false);assert.equal(evaluate({...input,customerId:'cus_b'}).allowed,false)});
test('cancellation and failed payment deny target access',()=>{for(const status of ['canceled','unpaid','past_due','incomplete'])assert.equal(evaluate({...input,subscription:{...sub,status}}).allowed,false)});
test('expired or wrong environment denied',()=>{assert.equal(evaluate({...input,now:2000000}).allowed,false);assert.equal(evaluate({...input,mode:'live'}).allowed,false)});
test('incomplete item list denied',()=>assert.equal(evaluate({...input,subscription:{...sub,items:{...sub.items,has_more:true}}}).allowed,false));

test('30-day trial is valid immediately before expiry and denied at exact boundary',()=>{const trialEnd=30*86400+1000;const trial={...sub,status:'trialing',trial_end:trialEnd,items:{has_more:false,data:[{...sub.items.data[0],current_period_end:trialEnd}]}};assert.equal(evaluate({...input,subscription:trial,now:trialEnd*1000-1}).allowed,true);assert.equal(evaluate({...input,subscription:trial,now:trialEnd*1000}).allowed,false);});
test('scheduled cancellation retains paid period but never grants beyond it',()=>{const scheduled={...sub,cancel_at_period_end:true,cancel_at:2000};assert.equal(evaluate({...input,subscription:scheduled,now:1999999}).allowed,true);assert.equal(evaluate({...input,subscription:scheduled,now:2000000}).allowed,false);});
