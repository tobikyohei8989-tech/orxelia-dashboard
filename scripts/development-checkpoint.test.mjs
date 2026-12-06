import test from 'node:test';
import assert from 'node:assert/strict';
import {completeDevelopment,reusablePrototype} from './development-checkpoint.mjs';
const fixture=()=>({id:'test',status:'approved_for_development',title:'test',brief:{solution:'original'},test_report:{}});
const result={html:'<html>working</html>',browser:{passed:true},quality:{passed:true}};
test('product page failure preserves tested prototype for retry',async()=>{
 let p=fixture(),calls=0;
 const generate=async()=>{calls++;return result};
 const save=async fields=>{p={...p,...fields}};
 await assert.rejects(completeDevelopment({proposal:p,generate,save,makeProductPage:async()=>{throw Error('page failed')}}),/page failed/);
 assert.equal(reusablePrototype(p).html,result.html);
 const done=await completeDevelopment({proposal:p,generate,save,makeProductPage:async()=> 'page'});
 assert.equal(calls,1);assert.equal(done.productPage,'page');
 assert.equal(reusablePrototype({...p,brief:{solution:'changed'}}),null);
 assert.equal(reusablePrototype({...p,prototype_html:'tampered'}),null);
});
test('failed prototype never becomes reusable',async()=>{
 let saved=false;
 await completeDevelopment({proposal:fixture(),generate:async()=>({...result,browser:{passed:false}}),save:async()=>{saved=true},makeProductPage:async()=>{throw Error('must not run')}});
 assert.equal(saved,false);
});
