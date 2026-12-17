import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

const src=readFileSync(new URL('./retention.mjs',import.meta.url),'utf8')
async function simulate(mode,started=false,age=720){
 const old={id:'sub_old',livemode:true,customer:'cus_a',status:'canceled',
  metadata:{app_id:'room-ready',facility_id:mode==='other'?'b':'a'}}
 if(mode==='active')old.status='active'
 const job={facility_id:'a',subscription_id:old.id,confirmed_at:new Date(Date.now()-age*3600000).toISOString(),started_at:started?'prior':null}
 const calls={list:0,rpc:0,deleted:0}
 const process={env:{RR_SERVICE_ROLE_KEY:'mock',RR_STRIPE_SECRET_KEY:'rk_live_mock'}}
 const fetch=async(url,opt)=>{
  const u=new URL(url),p=u.pathname
  assert.equal(opt.redirect,'error')
  if(p==='/v1/account')return Response.json({id:src.match(/acct_\w+/)[0]})
  if(p.endsWith('/rr_retention'))return Response.json([job])
  if(p.endsWith('/sub_old'))return Response.json(old)
  if(p==='/v1/subscriptions'){
   calls.list++
   assert.equal(u.searchParams.get('customer'),old.customer)
   if(mode==='offline')throw Error()
   if(mode==='503')return new Response(null,{status:503})
   const data=[old]
   if(mode==='renewed'||(mode==='late'&&calls.list===2))data.push({...old,id:'sub_new',status:'active'})
   return Response.json({data,has_more:mode==='partial'})
  }
  if(p.endsWith('/rr_purge_page'))return Response.json(calls.rpc++?[]:[mode==='path'?'b/photo':'a/photo'])
  if(opt.method==='DELETE'){
   if(mode==='interrupt')throw Error()
   calls.deleted++
   return Response.json([])
  }
  throw Error()
 }
 await runInNewContext('(async()=>{'+src+'})()',{fetch,process,AbortSignal,console:{log(){},error(){}}})
 return {...calls,failed:process.exitCode===1}
}
test('interrupted after RPC, renewed before resume',async()=>{
 assert.deepEqual(await simulate('interrupt'),{list:2,rpc:1,deleted:0,failed:true})
 assert.deepEqual(await simulate('renewed',true),{list:1,rpc:0,deleted:0,failed:true})
})
for(const mode of ['offline','503','partial','active','other','path','renewed','late']){
 test(mode,async()=>{
  const r=await simulate(mode,mode!=='renewed')
  assert.equal(r.deleted,0)
  assert.equal(r.failed,true)
  assert.equal(r.rpc,['path','late'].includes(mode)?1:0)
 })
}
test('before cutoff',async()=>assert.deepEqual(await simulate('ok',false,719),{list:0,rpc:0,deleted:0,failed:false}))
for(const started of [false,true])test('normal deletion, resume='+started,async()=>{
 assert.deepEqual(await simulate('ok',started),{list:3,rpc:2,deleted:1,failed:false})
})
