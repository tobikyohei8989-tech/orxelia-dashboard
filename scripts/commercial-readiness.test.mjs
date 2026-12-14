import test from 'node:test';
import assert from 'node:assert/strict';
import { requiredEvidence, assessCommercialReadiness } from './commercial-readiness.mjs';
test('prototype alone cannot pass',()=>assert.equal(assessCommercialReadiness({prototype:{status:'verified'}}).readyForSalesReview,false));
test('all evidence requires references and dates',()=>{
 const e=Object.fromEntries(requiredEvidence.map(k=>[k,{status:'verified',reference:'synthetic-test',verifiedAt:'2026-12-15T00:00:00Z'}]));
 assert.equal(assessCommercialReadiness(e).readyForSalesReview,true);
 e.tenantIsolation.reference='';
 assert.deepEqual(assessCommercialReadiness(e).missing,['tenantIsolation']);
});
