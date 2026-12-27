import {generateKeyPairSync,randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {deliver,seal} from '../../scripts/morning-bridge.mjs'
const {publicKey,privateKey}=generateKeyPairSync('rsa',{modulusLength:3072})
const env={MORNING_PRIVATE_KEY:privateKey,MORNING_OWNER_ID:randomUUID(),MORNING_TASK_TOKEN:randomUUID()}
let calls=0
const send=async(url,opts)=>{
  calls++
  assert.equal(url.hostname,'yzlxcfncdtojajlhihap.supabase.co')
  assert.equal(opts.headers.authorization,'Bearer '+env.MORNING_TASK_TOKEN)
  const i=JSON.parse(opts.body)
  assert.equal(i.owner_id,env.MORNING_OWNER_ID)
  return Response.json({...i,requested_run_id:i.run_id,review_id:randomUUID(),outcome:i.decision,proposal_id:i.candidate_id})
}
const x={complete:true,noCandidates:false,reviewDate:new Date(Date.now()+32400000).toISOString().slice(0,10),runId:randomUUID(),items:[{candidateId:randomUUID(),assessment:{decision:'adopted',owner_id:'override'}}]}
const box=seal(x,publicKey)
assert(!box.includes(x.runId))
assert.equal((await deliver(box,env,send)).adopted,1)
assert.equal((await deliver(seal({...x,noCandidates:true,items:[]},publicKey),env,send)).adopted,0)
for(const bad of [box.slice(0,-4),seal({...x,items:[]},publicKey),seal({...x,complete:false},publicKey),seal({...x,reviewDate:'2000-01-01'},publicKey)])await assert.rejects(deliver(bad,env,send))
await assert.rejects(deliver(box,{...env,MORNING_TASK_TOKEN:''},send))
assert.equal(calls,2)
console.log('PASS encrypted adopted, no candidates, owner binding, tamper, empty, incomplete, stale, missing token')
