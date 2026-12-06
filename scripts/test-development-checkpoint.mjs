import test from 'node:test';
import { strict as assert } from 'node:assert';
import { completeDevelopment, reusablePrototype } from './development-checkpoint.mjs';

const initial = () => ({
 id:'proposal-1', title:'受付の試作品',
 status:'approved_for_development',
 brief:{problem:'電話の取りこぼし',priority_rank:2,product_page_html:'old'},
 test_report:{preapproval_trial:{passed:true},passed:true},
 prototype_html:'old valid HTML',
 design_review:'Keep the layout'
});
const verified = () => ({ html:'<html>candidate</html>',browser:{passed:true},quality:{passed:true} });
async function checkpoint(p=initial()) {
 let snapshot;
 await assert.rejects(completeDevelopment({
  proposal:p, generate:verified,
  save:fields=>{snapshot={...p,...fields};},
  makeProductPage:()=>{throw Error('Draft rejected');}
 }),/Draft rejected/);
 return snapshot;
}
test('draft failure leaves private validated HTML and never marks the stage passed', async () => {
 const saved=await checkpoint();
 assert.equal(saved.prototype_html,verified().html);
 assert.equal(saved.test_report.passed,false);
 assert.equal(saved.test_report.preapproval_trial.passed,true);
 assert.equal(saved.status,'approved_for_development');
});
test('on retry generate and browser tests run once; only draft repeats', async () => {
 let current=initial();
 let generated=0,drafts=0,saved=0;
 const run=()=>completeDevelopment({
  proposal:current,
  generate:()=>{generated++;return verified();},
  save:fields=>{saved++;current={...current,...fields};},
  makeProductPage:html=>{assert.equal(html,verified().html);if(++drafts===1)throw Error('provider unavailable');return 'landing';}
 });
 await assert.rejects(run(),/provider unavailable/);
 const ready=await run();
 assert.equal(ready.productPage,'landing');
 assert.deepEqual([generated,drafts,saved],[1,2,1]);
});
test('changed design, brief, project id, or revision invalidates saved work',async()=>{
 const saved=await checkpoint();
 for(const delta of [{design_review:'new guidance'},{brief:{...saved.brief,problem:'changed'}},{id:'another-project'},{revision_number:7}]){
  assert.equal(reusablePrototype({...saved,...delta}),null);
 }
});
test('tampered HTML and stale checkpoint policy are rejected',async()=>{
 const saved=await checkpoint();
 assert.equal(reusablePrototype({...saved,prototype_html:'other html'}),null);
 saved.test_report.development_checkpoint.version=0;
 assert.equal(reusablePrototype(saved),null);
});
test('queue priority and prior landing page are not generation inputs',async()=>{
 const saved=await checkpoint();
 assert.equal(reusablePrototype({...saved,brief:{...saved.brief,priority_rank:1,product_page_html:'other'}})?.html,verified().html);
});
test('revision requests reuse only the exact same request and revision',async()=>{
 const saved=await checkpoint({...initial(),status:'prototype_revision_requested',prototype_revision_number:2,prototype_revision_request:'Change the labels'});
 assert.ok(reusablePrototype(saved));
 assert.equal(reusablePrototype({...saved,prototype_revision_request:'Change the layout'}),null);
 assert.equal(reusablePrototype({...saved,prototype_revision_number:3}),null);
});
test('a failed browser or submission gate never saves a checkpoint or builds the draft',async()=>{
 for (const failure of [{browser:{passed:false}},{quality:{passed:false}}]) {
  const result=await completeDevelopment({
   proposal:initial(),generate:()=>({...verified(),...failure}),
   save:()=>assert.fail('saved without passing'),makeProductPage:()=>assert.fail('product page generation should not happen')
  });
  assert.equal(result.productPage,undefined);
 }
});
test('when the guarded save fails, do not continue product generation',async()=>{
 await assert.rejects(completeDevelopment({
  proposal:initial(),generate:verified,save:()=>{throw Error('Stage changed concurrently');},
  makeProductPage:()=>assert.fail('processed a changed stage')
 }),/Stage changed concurrently/);
});
