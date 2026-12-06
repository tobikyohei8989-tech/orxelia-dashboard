import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {createBillingService} from './stripe-billing-service.mjs';
test('signed event retrieves and stores subscription; duplicate skips retrieval',async()=>{
 const queries=[];let claimed=false,reads=0;
 const pool={connect:async()=>({release(){},async query(sql,args){queries.push(sql);if(sql.includes('INSERT INTO orxelia_billing.processed_events')){const rowCount=claimed?0:1;claimed=true;return {rowCount};}return {rowCount:1};}})};
 const webhookSecret='whsec_fake_test';
 const service=createBillingService({pool,secret:'sk_test_fake',webhookSecret,mode:'test',fetcher:async()=>{reads++;return {ok:true,json:async()=>({id:'sub_test',livemode:false,customer:'cus_test',status:'active',items:{has_more:false,data:[{id:'si_test',price:{id:'price_test',product:'prod_test'},current_period_end:2000000000}]}})};}});
 const raw=Buffer.from(JSON.stringify({id:'evt_test',type:'customer.subscription.updated',livemode:false,data:{object:{id:'sub_test'}}}));
 const t=Math.floor(Date.now()/1000);
 const signature='t='+t+',v1='+createHmac('sha256',webhookSecret).update(t+'.').update(raw).digest('hex');
 assert.equal((await service({raw,signature})).status,'processed');
 assert.equal((await service({raw,signature})).status,'duplicate');
 assert.equal(reads,1);
 assert.ok(queries.some(q=>q.includes('INSERT INTO orxelia_billing.subscription_items')));
 assert.equal(queries.filter(q=>q==='COMMIT').length,2);
});
