// Disposable CI only. Real PostgreSQL RPCs, synthetic auth, no hosted network.
import {chromium} from 'playwright';
import pg from 'pg';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderWorkflow} from './kumirato-workflow-preview.mjs';
const {Pool}=pg;pg.types.setTypeParser(1082,x=>x);
assert.equal(process.env.PGHOST,'127.0.0.1');
assert.equal(process.env.PGDATABASE,'kumirato_fixture');
const pool=new Pool();
const a='00000000-0000-4000-8000-000000000011',w='00000000-0000-4000-8000-000000000012';
const users=[a,w],origin='http://127.0.0.1:8765',prefix='/products/partner-link/';
const pageUrl=origin+prefix+'workflow.html';
const root='experiments/tobita-partner-schedule/';
const source=readFileSync(root+'app.html','utf8');
const html=renderWorkflow(source,'sb_publishable_onlyTestFixture',users);
const moduleSource=`
export function createClient(){
 const uid=new URLSearchParams(location.search).get('qa');
 const send=async(payload)=>{const r=await fetch('/qa-bridge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...payload,uid})});return r.json()};
 const auth={getUser:async()=>({data:{user:{id:uid}}}),onAuthStateChange:()=>{},signOut:async()=>({error:null})};
 const rpc=(name,args={})=>send({rpc:name,args});
 const from=table=>{const q={table,filter:{},order:null,limit:null,range:null,single:false};const api={select:()=>api,eq:(k,v)=>{q.filter[k]=v;return api},order:(k,o)=>{q.order=[k,o.ascending];return api},limit:n=>{q.limit=n;return api},range:(x,y)=>{q.range=[x,y];return send(q)},maybeSingle:()=>{q.single=true;return send(q)},then:(ok,bad)=>send(q).then(ok,bad)};return api};
 const channel=()=>{const c={on:()=>c,subscribe:()=>c,unsubscribe:()=>{}};return c};
 return {auth,rpc,from,channel};
}`;
const rpcArgs={
 orxelia_partner_link_allowed:['p_owner'],
 tobita_match_set_capacity:['p_dates','p_slot','p_capacity'],
 tobita_match_send_capacity:['p_worker','p_job','p_dates','p_slot','p_meeting_time','p_meeting_place','p_headcount'],
 tobita_match_respond:['p_request','p_accept'],
 tobita_match_cancel:['p_request']
};
const tables={tobita_match_members:['user_id','owner_id'],tobita_match_availability:['owner_id','worker_id'],tobita_match_requests:['owner_id','worker_id','id'],tobita_match_events:['recipient_id','created_at']};
async function dbCall(body){
 if(!users.includes(body.uid))return {data:null,error:{message:'fixture auth rejected'}};
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  await client.query('SET LOCAL ROLE authenticated');
  await client.query("select set_config('request.jwt.claim.sub',$1,true)",[body.uid]);
  let data;
  if(body.rpc){
   const names=rpcArgs[body.rpc];if(!names)throw Error('fixture RPC not allowlisted');
   const args=names.map(k=>body.args[k]);
   const res=await client.query('select public.'+body.rpc+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') as v',args);
   data=res.rows[0]?.v??null;
  }else{
   const cols=tables[body.table];if(!cols)throw Error('fixture table not allowlisted');
   const params=[];const where=Object.entries(body.filter||{}).map(([k,v])=>{if(!cols.includes(k))throw Error('invalid field');params.push(v);return k+'=$'+params.length});
   let q='select * from public.'+body.table+(where.length?' where '+where.join(' and '):'');
   if(body.order){if(!cols.includes(body.order[0]))throw Error('invalid order');q+=' order by '+body.order[0]+(body.order[1]?' asc':' desc')}
   const limit=body.range?body.range[1]-body.range[0]+1:body.limit;
   if(limit!==null&&limit!==undefined){assert.ok(Number.isInteger(limit)&&limit>0&&limit<=500);q+=' limit '+limit}
   if(body.range){assert.ok(Number.isInteger(body.range[0])&&body.range[0]>=0);q+=' offset '+body.range[0]}
   const res=await client.query(q,params);data=body.single?res.rows[0]??null:res.rows;
  }
  await client.query('COMMIT');return {data,error:null};
 }catch(e){await client.query('ROLLBACK');return {data:null,error:{message:e.message}}}finally{client.release()}
}
const browser=await chromium.launch({headless:true});
try{
 await pool.query('insert into auth.users values ($1,now()),($2,now())',[a,w]);
 await pool.query('insert into public.fixture_contract values ($1,true)',[a]);
 await pool.query("insert into public.tobita_match_members values ($1,$1,'admin','QA admin'),($2,$1,'worker','QA worker')",[a,w]);
 const ctx=await browser.newContext({viewport:{width:390,height:844},timezoneId:"Asia/Tokyo"});
 await ctx.route('**/*',async r=>{
  const url=new URL(r.request().url());const path=url.pathname;
  if(url.origin===origin&&path===prefix+'workflow.html')return r.fulfill({contentType:'text/html',body:html});
  if(url.origin===origin&&path===prefix+'practical-core.js')return r.fulfill({contentType:'application/javascript',body:readFileSync(root+'practical-core.js','utf8')});
  if(url.origin===origin&&path==='/qa-bridge')return r.fulfill({json:await dbCall(r.request().postDataJSON())});
  if(url.hostname==='esm.sh')return r.fulfill({contentType:'application/javascript',body:moduleSource});
  return r.abort();
 });
 const worker=await ctx.newPage(),admin=await ctx.newPage();
 const errors=[];for(const p of [worker,admin])p.on('pageerror',e=>errors.push(e.message));
 await worker.goto(pageUrl+'?qa='+w);await worker.locator('#app').waitFor();
 const d=await worker.evaluate(()=>{const now=new Date();now.setDate(now.getDate()+1);return [now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-')});
 const day=worker.locator('[data-date="'+d+'"]');if(!await day.count())await worker.locator('#next').click();await day.click();
 await worker.locator('#availableHeadcount').fill('2');await worker.locator('[data-slot="all"]').click();
 await worker.locator('[data-date="'+d+'"].free').waitFor();
 await admin.goto(pageUrl+'?qa='+a);await admin.locator('#app').waitFor();
 const ad=admin.locator('[data-date="'+d+'"]');if(!await ad.count())await admin.locator('#next').click();await ad.click();
 await admin.locator('#jobName').fill('QA browser job');await admin.locator('#meetingTime').fill('07:30');await admin.locator('#meetingPlace').fill('QA site');
 await admin.locator('#send').click();await admin.getByText('QA browser job',{exact:true}).first().waitFor();
 await worker.locator('#reload').click();await worker.locator('[data-respond][data-accept="yes"]').click();await worker.locator('[data-date="'+d+'"].matched').waitFor();
 await admin.locator('#reload').click();await admin.locator('[data-date="'+d+'"].matched').waitFor();
 const rows=await pool.query('select status from public.tobita_match_requests where owner_id=$1',[a]);assert.equal(rows.rows[0]?.status,'confirmed');
 await pool.query('update public.fixture_contract set active=false where owner_id=$1',[a]);
 await admin.locator('#reload').click();await admin.locator('#app').waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('PASS browser UI -> actual isolated DB availability, request, acceptance and stop; auth and SDK transport simulated');
 await ctx.close();
}finally{await browser.close();await pool.end()}
