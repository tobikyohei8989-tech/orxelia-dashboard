// Fresh isolated cluster after morning-run.cjs. Supabase RPC transport is replaced by
// a socket-only pg adapter with a separate committed statement per RPC.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {morningHandler} from '../../supabase/functions/morning-review/handler.mjs';
import {submitMorningReview} from '../../scripts/submit-morning-review.mjs';
const {Pool}=createRequire(import.meta.url)('pg');
const host=process.env.TEST_SOCKET;
assert(host?.startsWith('/'));
const pool=new Pool({host,port:55674,user:'reviewer',database:process.env.TEST_DATABASE||'postgres',statement_timeout:8000});
const q=async(s,p)=>(await pool.query(s,p)).rows;
const uuid=()=>crypto.randomUUID(),token=uuid();
const sql={
 record_morning_review:'select public.record_morning_review($1) as r',
 finalize_morning_review:'select public.finalize_morning_review($1) as r',
 read_morning_result:'select public.read_morning_result($1,$2) as r'
};
let dropAfter='',calls=0;
const client=()=>({async rpc(name,args){
 calls++;
 const c=await pool.connect();
 try{
  await c.query('set role service_role');
  const result=(await c.query(sql[name],Object.values(args))).rows[0].r;
  if(dropAfter===name){dropAfter='';throw Error('lost response')}
  return {data:result};
 }finally{await c.query('reset role');c.release()}
}});
const pass=(name,result)=>console.log('PASS',name,JSON.stringify(result));
try{
 const [{day,local}]=await q("select (now() at time zone 'Asia/Tokyo')::date::text as day,inet_server_addr() is null as local");
 assert(local);
 if(!process.argv.includes('--reuse'))await q(readFileSync('database/changes/isolated_morning_intake.sql','utf8'));
 for(const fn of ['record_morning_review(jsonb)','finalize_morning_review(uuid)','read_morning_result(uuid,uuid)']){
  const acl=await q("select rolname,has_function_privilege(rolname,$1,'EXECUTE') ok from pg_roles where rolname in ('anon','authenticated','service_role')",['public.'+fn]);
  assert(acl.length===3&&acl.every(x=>x.ok===(x.rolname==='service_role')));
 }
 pass('ACL','three functions: service_role only among API roles');
 const fixture=readFileSync('database/tests/morning.sql','utf8');
 const make=()=>({owner_id:uuid(),review_date:day,run_id:uuid(),candidate_id:uuid(),title:'ＤＸ 事業・案',
  score:80,score_breakdown:JSON.parse(fixture.match(/points jsonb:='([^']+)'/)[1]),
  mandatory_checks:JSON.parse(fixture.match(/checks jsonb:= '([^']+)'/)[1]),
  evidence:{sources:['https://example.invalid/review']},decision:'adopted',decision_reason:'fixture'});
 const send=async(x,status=200,bearer=token,owner=x.owner_id)=>{
  const request=new Request('https://fixture.invalid',{method:'POST',headers:{authorization:'Bearer '+bearer,'content-type':'application/json'},body:JSON.stringify(x)});
  const res=await morningHandler({owner,token,client})(request),j=await res.json();
  assert.equal(res.status,status,JSON.stringify(j));
  if(status===200){
   assert.equal(j.review_date,x.review_date);assert.equal(j.requested_run_id,x.run_id);assert(j.review_id&&j.run_id);
   const [row]=await q('select r.outcome,p.id from public.orxelia_idea_reviews r left join public.orxelia_proposals p on p.adoption_review_id=r.id where r.id=$1',[j.review_id]);
   assert.equal(j.outcome,row.outcome);assert.equal(j.proposal_id,row.id??null);
  }
  return j;
 };
 async function counts(x,n,m){
  const [r]=await q('select (select count(*)::int from public.orxelia_idea_reviews where owner_id=$1) reviews,(select count(*)::int from public.orxelia_proposals where owner_id=$1) proposals',[x.owner_id]);
  assert.deepEqual(r,{reviews:n,proposals:m});return r;
 }
 const a=make(),adopt=await send(a);
 assert.equal(adopt.outcome,'adopted');assert(adopt.proposal_id);assert.equal(adopt.normalized_title,'dx事業案');
 pass('1 adopted',{...adopt,...await counts(a,1,1)});
 const b=make();b.decision='rejected';b.score=79;b.score_breakdown.first_revenue=19;b.mandatory_checks.duplicate_checked='fail';
 assert.equal((await send(b)).outcome,'rejected');
 const [hist]=await q('select score,mandatory_checks,decision_reason from public.orxelia_idea_reviews where owner_id=$1',[b.owner_id]);
 assert.equal(hist.score,79);assert.equal(hist.mandatory_checks.duplicate_checked,'fail');assert.equal(hist.decision_reason,b.decision_reason);
 pass('2 rejected',await counts(b,1,0));
 assert.equal((await send({...b,candidate_id:uuid(),title:'別案',decision:'on_hold'})).outcome,'on_hold');
 pass('multiple candidates one run',await counts(b,2,0));
 const empty={...make(),candidate_id:null,title:null,score:null,score_breakdown:{},mandatory_checks:{},evidence:{},decision:'rejected',decision_reason:'当日審査対象の候補なし'};
 const zero=await send(empty);assert.equal(zero.outcome,'rejected');assert.equal(zero.candidate_id,null);
 assert.deepEqual(await send(empty),zero);
 await send({...make(),owner_id:empty.owner_id},409);
 pass('3 no candidates',{...zero,...await counts(empty,1,0)});
 assert.deepEqual(await send(a),adopt);
 const retry=await send({...a,run_id:uuid()});assert.equal(retry.review_id,adopt.review_id);assert.equal(retry.run_id,a.run_id);
 await send({...a,score:81},409);
 pass('4 retry, new run, conflict',await counts(a,1,1));
 const concurrent=make(),multi=await Promise.all([send(concurrent),send(concurrent),send(concurrent)]);
 assert.deepEqual(multi[0],multi[1]);assert.deepEqual(multi[0],multi[2]);pass('parallel retry',await counts(concurrent,1,1));
 for(const step of ['record_morning_review','finalize_morning_review']){
  const x=make();dropAfter=step;await send(x,503);
  await counts(x,1,step==='record_morning_review'?0:1);
  assert.equal((await send(x)).outcome,'adopted');pass('retry after '+step,await counts(x,1,1));
 }
 for(const mode of ['tamper','unknown','181']){
  const x=make();
  if(mode==='tamper')x.score=99;
  if(mode==='unknown')x.mandatory_checks.legal_risk_checked='unknown';
  if(mode==='181')x.title='あ'.repeat(181);
  const result=await send(x);
  assert.equal(result.outcome,mode==='181'?'title_length_invalid':'incomplete');
  pass('5 '+mode,{outcome:result.outcome,...await counts(x,1,0)});
 }
 for (const withCandidate of [true,false]) {
  const x=make(),handler=morningHandler({owner:x.owner_id,token,client});
  const input={endpoint:'https://fixture.invalid/morning-review',token,ownerId:x.owner_id,
    reviewDate:x.review_date,runId:x.run_id,items:withCandidate?[{candidateId:x.candidate_id,assessment:x}]:[]};
  const receipt=await submitMorningReview(input,(url,opts)=>handler(new Request(url,opts)));
  assert.equal(receipt.adopted,Number(withCandidate));assert.equal(receipt.results.length,1);
  pass('scheduler to handler to DB',await counts(x,1,Number(withCandidate)));
 }
 const bad=make(),before=calls;
 await send(bad,401,'bad');await send(bad,403,token,uuid());await send({...bad,threshold:0},400);
 delete bad.mandatory_checks.duplicate_checked;await send(bad,400);assert.equal(calls,before);
 pass('invalid auth, owner, override, missing check: zero RPCs',await counts(bad,0,0));
}finally{await pool.end()}
