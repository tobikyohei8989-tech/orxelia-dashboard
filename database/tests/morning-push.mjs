// Offline: execute the Edge handler and real receiver with no network or push credentials.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {finalizeMorningReview} from '../../review-finalizer.mjs';
const read=path=>readFileSync(path,'utf8');
const src=read('supabase/functions/orxelia-push/index.ts').replace(/^import webpush .*$/m,'');
const owner=crypto.randomUUID(),id=crypto.randomUUID();
const base={id:1,proposal_id:id,owner_id:owner,event_type:'approval',event_key:'one',title:'test',created_at:'2026-12-11'};
const link={id,owner_id:owner,status:'awaiting_first_approval',brief:{}};
async function test(mode,expected){
 let handler,push,checked=0,done=0,stored=0,shown=0,changed=false;
 const event={...base},proposal={...link},sent=[];
 if(mode==='D02')proposal.status='rejected';
 if(mode==='archived')proposal.brief={dashboard_deleted_at:'2026-12-12'};
 if(mode==='owner')proposal.owner_id=crypto.randomUUID();
 if(mode==='wrong-id')proposal.id=crypto.randomUUID();
 if(mode==='missing-status')delete proposal.status;
 if(mode==='missing-brief')delete proposal.brief;
 if(['missing-id','operational','unknown-type'].includes(mode))event.proposal_id=null;
 if(mode==='operational')event.event_type='system_maintenance';
 if(mode==='unknown-type')event.event_type='unknown';
 vm.runInNewContext(read('push-sw.js'),{self:{addEventListener(t,f){if(t==='push')push=f},
  registration:{showNotification(){shown++;return Promise.resolve()}}}});
 const webpush={setVapidDetails(){},async sendNotification(_,body){
  const data=JSON.parse(body);sent.push(data);
  push({data:{json:()=>data},waitUntil(){}});
 }};
 const fetch=async(url,opts)=>{
  const {pathname,searchParams:q}=new URL(url);
  if(pathname.endsWith('important_events'))return Response.json([event]);
  if(pathname.endsWith('subscriptions'))return Response.json(Array.from({length:mode==='two-subs'?2:1},(_,i)=>({id:i+1,created_at:'2026-01-01'})));
  if(pathname.endsWith('delivery')){
   if(opts.method==='POST'){stored++;return Response.json({})}
   done++;
   if(mode==='D03'||(mode==='two-subs'&&done===2)){proposal.status='rejected';changed=true}
   return Response.json([]);
  }
  if(pathname.endsWith('proposals')){
   checked++;
   assert.equal(done,checked);assert.equal(q.get('owner_id'),'eq.'+owner);assert.equal(q.get('id'),'eq.'+id);
   assert.equal(q.get('select'),'id,owner_id,status,brief');assert.equal(opts.cache,'no-store');
   if(mode==='network')throw Error('offline');
   if(mode==='http')return new Response('',{status:503});
   return Response.json(mode==='not-found'?[]:mode==='ambiguous'?[proposal,proposal]:[proposal]);
  }
  throw Error('unexpected request');
 };
 vm.runInNewContext(src,{webpush,fetch,URL,URLSearchParams,Response,console,
  Deno:{serve:f=>{handler=f},env:{get:k=>k==='SUPABASE_URL'?'https://fixture.invalid':'fixture'}}});
 const result=await handler(new Request('https://fixture.invalid',{method:'POST',headers:{'x-dispatch-secret':'fixture'}}));
 const r=await result.json();
 assert.equal(r.failed,0);assert.equal(sent.length,expected);assert.equal(stored,expected);assert.equal(shown,expected);
 assert.equal(r.sent,expected);
 if(['D02','D03','archived','two-subs'].includes(mode))assert.equal(r.suppressed,1);
 if(mode==='D03'||mode==='two-subs')assert(changed);
 if(!expected&&!r.suppressed)assert.equal(r.held,1);
 if(mode==='two-subs')assert.equal(checked,2);
 if(expected&&mode!=='operational'){
  assert.equal(sent[0].proposal_id,id);assert.equal(sent[0].status,'awaiting_first_approval');
  assert(!('brief' in sent[0]));
 }
 console.log(mode,'PASS',JSON.stringify(r),'reads='+checked,'display='+shown);
}
for(const name of ['D02','D03','archived','missing-id','not-found','owner','wrong-id','ambiguous','network','http','missing-status','missing-brief','unknown-type'])await test(name,0);
for(const name of ['normal','two-subs','operational'])await test(name,1);
const invalid=await finalizeMorningReview({rpc:async()=>({data:{review_id:id,outcome:'title_length_invalid',proposal_id:null}})},id);
assert.equal(invalid.outcome,'title_length_invalid');
console.log('invalid title adapter PASS');
