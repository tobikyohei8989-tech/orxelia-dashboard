// Run only against a fresh disposable cluster; sockets only, no connection strings.
const {Client}=require('pg'),fs=require('node:fs'),assert=require('node:assert/strict');
const host=process.env.TEST_SOCKET;
assert(host?.startsWith('/'));
const client=()=>new Client({host,port:55674,database:process.env.TEST_DATABASE||'postgres',user:'reviewer',statement_timeout:8000});
const read=p=>fs.readFileSync(p,'utf8');
async function run(){
 const m=client();await m.connect();m.on('notice',n=>console.log(n.message));
 const q=async(s,p)=>(await m.query(s,p)).rows;
 try{
 console.log(await q("select version(),inet_server_addr(),current_setting('listen_addresses')"));
 if(!process.argv.includes('--reuse')){
 await q(`do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role; end if;
 end$$;
 create table public.orxelia_proposals(id uuid primary key default gen_random_uuid(),owner_id uuid not null,title text not null check(char_length(title) between 1 and 180),prototype_revision_number int not null default 1,prototype_html text,test_report jsonb,status text not null,design_status text not null,brief jsonb not null,created_at timestamptz default now());
 create table public.orxelia_development_jobs(owner_id uuid not null,report_date date not null,project text not null,
 status text not null default 'queued',created_at timestamptz not null default now(),updated_at timestamptz not null default now(),
 primary key(owner_id,report_date));
 insert into public.orxelia_development_jobs(owner_id,report_date,project,status)
 values(gen_random_uuid(),date '2026-01-01','legacy fixture','completed');
 create table public.orxelia_important_events(owner_id uuid,proposal_id uuid,event_type text,event_key text unique,title text);
 grant select,insert on public.orxelia_proposals to service_role;`);
 const legacy=await q('select * from public.orxelia_development_jobs');
 await q(read('database/changes/isolated_morning_review.sql'));
 assert.deepEqual(await q('select * from public.orxelia_development_jobs'),[{...legacy[0],proposal_id:null}]);
 console.log('legacy completed job unchanged, proposal_id NULL PASS');
 }
 const acl=await q("select rolname,has_function_privilege(rolname,'public.finalize_morning_review(uuid)','EXECUTE') ok from pg_roles where rolname in ('anon','authenticated','service_role')");
 console.log(acl);assert(acl.length===3&&acl.every(x=>x.ok===(x.rolname==='service_role')));
 await q(read('database/tests/morning.sql'));
 await q(read('database/tests/morning-delivery.sql'));
 await q("begin");
 try{
 const [old]=await q(`insert into public.orxelia_proposals(owner_id,title,status,design_status,brief)
 values(gen_random_uuid(),'archived','on_hold','pending','{"dashboard_deleted_at":"y","dashboard_previous_status":"rejected"}') returning id`);
 const [restored]=await q("update public.orxelia_proposals set status='on_hold',brief='{}' where id=$1 returning status",[old.id]);
 assert.equal(restored.status,'rejected');console.log('C08 trigger PASS');
 }finally{await q("rollback")}
 const owner=crypto.randomUUID();
 const checks=read('database/tests/morning.sql').match(/checks jsonb:= '([^']+)'/)[1];
 const points=read('database/tests/morning.sql').match(/points jsonb:='([^']+)'/)[1];
 for(const k of ['B07','B08']){
 const ids=await q(`insert into public.orxelia_idea_reviews(owner_id,title,candidate_id,review_date,decision,score,mandatory_checks,score_breakdown,evidence,decision_reason)
 select $1,$2::text||i,gen_random_uuid(),$3::date,'adopted',80,$4::jsonb,$5::jsonb,'{"sources":["fixture"]}','test' from generate_series(1,$6::int) i returning id`,
 [owner,k,k==='B07'?'2026-01-01':'2026-01-02',checks,points,k==='B07'?1:2]);
 const cs=Array.from({length:k==='B07'?3:2},client);
 try{
 await Promise.all(cs.map(async c=>{await c.connect();await c.query('set role service_role;begin')}));
 const out=await Promise.all(cs.map(async(c,i)=>{
 const start=new Date().toISOString();
 const id=ids[i%ids.length].id;
 const r=(await c.query('select public.finalize_morning_review($1) result',[id])).rows[0].result;
 await c.query('commit');console.log(k,c.processID,start,new Date().toISOString(),JSON.stringify(r));return r;
 }));
 const rows=await q('select id from public.orxelia_proposals where owner_id=$1 and left(title,3)=$2',[owner,k]);
 assert.equal(rows.length,1);
 if(k==='B07')assert(out.every(x=>x.proposal_id===rows[0].id));
 else assert.deepEqual(out.map(x=>x.outcome).sort(),['adopted','duplicate']);
 console.log(k,'PASS');
 if(k==='B07'){
   const retry=client();await retry.connect();
   try{
    await retry.query('set role service_role');
    const again=await retry.query('select public.finalize_morning_review($1) result',[ids[0].id]);
    assert.equal(again.rows[0].result.proposal_id,rows[0].id);
    assert.equal((await q('select id from public.orxelia_proposals where owner_id=$1',[owner])).length,1);
    console.log('B09 fresh connection after commit PASS');
   }finally{await retry.end()}
 }
 }finally{await Promise.all(cs.map(c=>c.end()))}
 }
 }finally{await m.end()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
