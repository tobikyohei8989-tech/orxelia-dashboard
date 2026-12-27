import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {salesAssets} from '../templates/sales/phase3.mjs';

const read = name => readFileSync(new URL(name,import.meta.url),'utf8');
// Execute the actual worker functions without loading credentials, Playwright or the CLI.
const worker = read('./orxelia-developer.mjs');
const start = worker.indexOf('class JobHeld');
const end = worker.lastIndexOf('try {\n  await develop();');
assert.ok(start>=0 && end>start);
const code = worker.slice(start,end)+'\n;({develop,requireProposal,JobHeld})';
const uid = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const approved = {
  id:uid(1), owner_id:uid(2), adoption_review_id:uid(3), status:'approved_for_development',
  approved_at:'2026-12-01T00:00:00Z', title:'試験商品', brief:{target:'テスト'}
};

function fixture(options={}) {
  const job={proposal_id:approved.id,owner_id:approved.owner_id,project:'fixture',
    report_date:'2026-12-01',status:'queued',...options.job};
  const state={rows:[{...approved}],calls:[],patches:[],files:[],warnings:[],reviews:0};
  const rest=async(resource,init={})=>{
    const [table,query]=resource.split('?');
    const params=new URLSearchParams(query);
    if(init.method==='PATCH'){
      const patch=JSON.parse(init.body);
      state.patches.push(patch);
      return [patch];
    }
    if(table==='orxelia_development_jobs')return [{...job}];
    if(table==='orxelia_pipeline')return [{project:job.project,phase:'development_requested'}];
    if(table==='orxelia_proposals'){
      assert.equal(params.get('id'),'eq.'+approved.id);
      assert.equal(params.get('owner_id'),'eq.'+approved.owner_id);
      const keys=params.get('select').split(',');
      return state.rows.map(r=>Object.fromEntries(keys.map(k=>[k,r[k]])));
    }
    if(table==='orxelia_idea_reviews'){
      state.reviews++;
      if(options.outage)throw Error('offline');
      options.duringReview?.(state.rows[0]);
      return [{id:uid(3),owner_id:uid(2),outcome:options.outcome??'adopted',finalized_at:approved.approved_at}];
    }
    throw Error('Unexpected mock route '+table);
  };
  const ok=()=>({passed:true,errors:[]});
  const api=vm.runInNewContext(code,{
    rest,process:{},path:{resolve:x=>x},qualityBrief:'',parseHTML:x=>x,
    console:{log(){},warn:(...args)=>state.warnings.push(args),error(){}},
    modelCall:async()=>{options.duringModel?.(state.rows[0]);return '<html>sample</html>'},
    reviewDesign:async()=>({status:'skipped'}),
    safeFile:async html=>state.files.push(html),testHTML:ok,
    checkPrototypeQuality:async()=>{
      options.afterQuality?.(state.rows[0]);
      return options.failQuality?{passed:false,errors:['quality']}:ok();
    },
    salesAssets:(row,html,lookup)=>{
      state.calls.push(row);
      return salesAssets(row,html,lookup);
    }
  });
  return Object.assign(state,api,{job,
    asset:()=>state.patches.find(p=>p.deliverables).deliverables.find(d=>d.type==='sales_assets')
  });
}
const noDelivery=f=>{
  assert.deepEqual(f.patches.map(p=>p.status||p.phase),['running','development_running']);
};
test('DEV01 passes all seven refreshed proposal fields',async()=>{
  const f=fixture({afterQuality:p=>{p.title='更新済み'}});
  await f.develop();
  assert.deepEqual(f.calls,[{...approved,title:'更新済み'}]);
  assert.equal(f.patches.at(-1).status,'completed');
});
test('DEV02 missing proposal_id skips job',async()=>{
  const f=fixture({job:{proposal_id:null}});
  await f.develop();
  assert.equal(f.patches.length,0);
  assert.equal(f.calls.length,0);
});
for(const [label,rows,message] of [
  ['DEV03 wrong owner',[{...approved,owner_id:uid(9)}],'Proposal link not verified'],
  ['DEV04 no row',[],'Proposal link not verified'],
  ['DEV05 duplicate rows',[approved,approved],'Proposal link not verified'],
  ['DEV06 rejected',[{...approved,status:'rejected'}],'Proposal rejected'],
  ['DEV07 archived',[{...approved,brief:{dashboard_deleted_at:'now'}}],'Proposal archived']
]){
  test(label,async()=>{
    const f=fixture();
    f.rows=rows;
    await assert.rejects(f.requireProposal(f.job),e=>e instanceof f.JobHeld && e.message===message);
    await f.develop(); // selectJob catches JobHeld and skips this job.
    assert.equal(f.warnings.length,1);
    assert.equal(f.patches.length+f.files.length+f.calls.length,0);
  });
}
test('DEV08 rejected during generation stops before save',async()=>{
  const f=fixture({duringModel:p=>{p.status='rejected'}});
  await assert.rejects(f.develop(),e=>e instanceof f.JobHeld && e.message==='Proposal rejected');
  noDelivery(f);
  assert.equal(f.files.length+f.calls.length,0);
});
for(const [label,options,reason] of [
  ['DEV09 missing approval',{afterQuality:p=>{p.approved_at=null}},'approval_unverified'],
  ['DEV11 rejected review',{outcome:'rejected'},'approval_unverified'],
  ['DEV12 lookup outage',{outage:true},'review_unavailable']
]){
  test(label,async()=>{
    const f=fixture(options);
    await f.develop();
    assert.deepEqual(f.asset().phase3,{status:'held',reason,checkoutEnabled:false});
  });
}
test('DEV10 legacy job without adoption ID generates no sales settings',async()=>{
  const f=fixture();
  delete f.rows[0].adoption_review_id;
  await f.develop();
  assert.equal(f.calls.length+f.reviews,0);
  assert.equal(f.asset().status,'not_started');
});
test('DEV13 changed or missing review ID blocks delivery, including during review',async()=>{
  for(const change of [p=>{p.adoption_review_id=uid(8)},p=>{delete p.adoption_review_id}]){
    for(const hook of ['afterQuality','duringReview']){
      const f=fixture({[hook]:change});
      await assert.rejects(f.develop(),e=>e instanceof f.JobHeld && e.message==='review_id_changed');
      assert.equal(f.calls.length,hook==='afterQuality'?0:1);
      noDelivery(f);
    }
  }
});
test('DEV14 quality failure never calls salesAssets',async()=>{
  const f=fixture({failQuality:true});
  await f.develop();
  assert.equal(f.calls.length,0);
  assert.equal(f.patches.at(-1).status,'failed');
});
test('DEV15 valid draft keeps checkout disabled',async()=>{
  const f=fixture();
  await f.develop();
  const draft=f.asset().phase3;
  assert.equal(draft.status,'draft');
  assert.equal(draft.review_id,uid(3));
  assert.equal(draft.checkoutEnabled,false);
});

const pipeline=read('./orxelia-proposal-pipeline.mjs');
const updateCode=pipeline.slice(pipeline.indexOf('const idFilter'),pipeline.indexOf('async function geminiCompletion'));
test('LOCK01 missing or invalid version rejects before PATCH',async()=>{
  const requests=[];
  const update=vm.runInNewContext(updateCode+'\nupdate',{api:async url=>{requests.push(url);return []}});
  const args=['p',{status:'failed'},'developing'];
  const missing=/Missing expectedUpdatedAt for optimistic lock/;
  await assert.rejects(update(...args),missing);
  for(const v of [undefined,null,'','   ',false,0,1,{},[]])await assert.rejects(update(...args,v),missing);
  assert.equal(requests.length,0);
  await assert.rejects(update(...args,approved.approved_at),/Stage changed concurrently/);
  assert.equal(requests.length,1);
  assert.equal(new URLSearchParams(requests[0].split('?')[1]).get('updated_at'),'eq.'+approved.approved_at);
});

test('LOCK02 stale workers exit cleanly on claim, retry or failure PATCH',async()=>{
  const stages=pipeline.slice(pipeline.indexOf('const initialStage='));
  for(const scenario of ['claim','retry','failure']){
    const patches=[];
    const exit=new Error('exit');
    const context={
      proposal:{...approved,status:'awaiting_selection',updated_at:'v1'},
      retryStage:{designing:'awaiting_selection'},stageRetryPrefix:'retry:',revisionRetryPrefix:'rev:',
      brief:()=>'',failedCheck:null,console:{log(){},error(){},warn(){}},
      process:{exit(code){assert.equal(code,0);throw exit}},
      generateHtml:async()=>{throw Error(scenario==='retry'?'Gemini unavailable: HTTP 503':'failure')},
      api:async(url,init)=>{
        if(!init)return [{status:'designing'}];
        const version=new URLSearchParams(url.split('?')[1]).get('updated_at');
        patches.push([JSON.parse(init.body).status,version]);
        if(scenario==='claim'||patches.length>1)return [];
        return [{...approved,status:'designing',updated_at:'v2'}];
      }
    };
    await assert.rejects(vm.runInNewContext('(async()=>{'+updateCode+stages+'})()',context),e=>e===exit);
    const expected=[['designing','eq.v1']];
    if(scenario!=='claim')expected.push([scenario==='retry'?'awaiting_selection':'failed','eq.v2']);
    assert.deepEqual(patches,expected);
  }
});

test('LIC01 developer includes the per-product policy and refuses incomplete requests',async()=>{
  for(const request of [undefined,{mode:'one_time',guestBinding:true},{mode:'one_time'}]){
    const f=fixture();
    f.rows[0]={...approved,brief:{license_request:request}};
    await f.develop();
    const draft=f.asset().phase3;
    assert.equal(draft.checkoutEnabled,false);
    if(request && request.guestBinding===undefined){
      assert.equal(draft.status,'held');
      continue;
    }
    assert.equal(draft.stripeMode,'test');
    assert.equal(draft.license.appId,'app-'+approved.id);
    assert.equal(draft.license.mode,request?.mode??'subscription');
    assert.equal(draft.license.guestBinding,request?.guestBinding??false);
    assert.equal(draft.license.accessRequired,true);
  }
});
test('LIC02 change of policy during adoption lookup aborts delivery',async()=>{
  const f=fixture({duringReview:p=>{p.brief={license_request:{mode:'one_time',guestBinding:true}}}});
  await assert.rejects(f.develop(),e=>e instanceof f.JobHeld&&e.message==='license_policy_changed');
  noDelivery(f);
});
