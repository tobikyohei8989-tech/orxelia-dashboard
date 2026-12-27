// Real CLI, synthetic keys and receipts. Replace fetch before loading the CLI.
import {test} from 'node:test'
import {spawnSync} from 'node:child_process'
import {generateKeyPairSync,randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {seal} from '../../scripts/morning-bridge.mjs'

const pair=()=>generateKeyPairSync('rsa',{modulusLength:3072})
const pem=k=>k.export({format:'pem',type:'pkcs8'})
const keys=pair()
const batch={reviewDate:new Date(Date.now()+32400000).toISOString().slice(0,10),
  runId:randomUUID(),complete:true,noCandidates:true,items:[]}
const box=seal(batch,keys.publicKey)
const env={BOX:box,MORNING_PRIVATE_KEY:pem(keys.privateKey),
  MORNING_OWNER_ID:randomUUID(),MORNING_TASK_TOKEN:randomUUID()}
const cli=fileURLToPath(new URL('../../scripts/morning-bridge.mjs',import.meta.url))
const stub=`
let calls=0
globalThis.fetch=async (url,opts)=>{
  calls++
  const i=JSON.parse(opts.body)
  if(i.candidate_id!==null||i.decision!=='rejected'||i.decision_reason!=='当日審査対象の候補なし')process.exit(89)
  const mode=process.env.MODE
  const sensitive=process.env.MORNING_TASK_TOKEN+' '+process.env.BOX+' '+opts.body
  if(mode==='network')throw Error(sensitive)
  if(mode==='bad-json')return new Response(sensitive)
  if(mode==='mismatch')return Response.json({error:sensitive})
  if(mode==='ok')return Response.json({...i,requested_run_id:i.run_id,review_id:crypto.randomUUID(),outcome:'rejected',proposal_id:null})
  return new Response(sensitive,{status:Number(mode)})
}
process.on('exit',()=>{if(calls!==Number(process.env.EXPECTED))process.exitCode=90})
`
function check(code,patch={},mode='none'){
  const r=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),cli,'deliver'],{
    env:{...env,...patch,MODE:mode,EXPECTED:mode==='none'?'0':'1'},encoding:'utf8',timeout:10000
  })
  if(r.error) throw Error("CLI spawn failed: "+r.error.code)
  assert.equal(r.status,code?1:0)
  // Boolean assertions prevent an unexpected secret leaking through assertion diffs.
  assert.ok(r.stderr===(code?'Morning bridge failed ['+code+']\n':''),'unsafe or missing diagnostic')
  assert.ok(r.stdout===(code?'':'Review receipts verified\n'),'unexpected output')
}
for(const [label,code,patch] of [
  ['invalid envelope','ENVELOPE',{BOX:'bad'}],
  ['missing key','KEY_MISSING',{MORNING_PRIVATE_KEY:''}],
  ['lost PEM newlines','KEY_FORMAT',{MORNING_PRIVATE_KEY:env.MORNING_PRIVATE_KEY.replaceAll('\n',' ')}],
  ['wrong key','DECRYPT',{MORNING_PRIVATE_KEY:pem(pair().privateKey)}],
  ['invalid authentication tag','DECRYPT',{BOX:box.split('.').slice(0,3).join('.')+'.'+Buffer.alloc(16).toString('base64url')}],
  ['stale date','REVIEW_DATE',{BOX:seal({...batch,reviewDate:'2000-01-01'},keys.publicKey)}],
  ['incomplete batch','INPUT',{BOX:seal({...batch,complete:false},keys.publicKey)}],
  ['missing owner','OWNER_MISSING',{MORNING_OWNER_ID:''}],
  ['short token','CONFIG',{MORNING_TASK_TOKEN:'bad'}]
])test(label,()=>check(code,patch))
for(const status of [400,401,403,409,503])test('HTTP '+status,()=>check('HTTP_'+status,{},String(status)))
test('transport error',()=>check('SEND',{},'network'))
test('receipt parse',()=>check('RECEIPT_JSON',{},'bad-json'))
test('receipt mismatch',()=>check('RECEIPT_CHECK',{},'mismatch'))
test('no candidates',()=>check(null,{},'ok'))
