import {randomBytes,publicEncrypt,privateDecrypt,createCipheriv,createDecipheriv} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {submitMorningReview} from './submit-morning-review.mjs'

const b64=b=>b.toString('base64url')
const jst=()=>new Date(Date.now()+32400000).toISOString().slice(0,10)
export function seal(value,publicKey){
  const key=randomBytes(32),iv=randomBytes(12)
  const c=createCipheriv('aes-256-gcm',key,iv)
  const payload=Buffer.concat([c.update(JSON.stringify(value)),c.final()])
  const box=[publicEncrypt({key:publicKey,oaepHash:'sha256'},key),iv,payload,c.getAuthTag()].map(b64).join('.')
  if(box.length>64000) throw Error('too large')
  return box
}

export async function deliver(box,env,send=fetch){
  if(!box||box.length>64000||box.split('.').length!==4) throw Error('invalid envelope')
  const [wrapped,iv,payload,tag]=box.split('.').map(s=>Buffer.from(s,'base64url'))
  if(tag.length!==16||iv.length!==12) throw Error('invalid lengths')
  const key=privateDecrypt({key:env.MORNING_PRIVATE_KEY,oaepHash:'sha256'},wrapped)
  const d=createDecipheriv('aes-256-gcm',key,iv)
  d.setAuthTag(tag)
  const {reviewDate,runId,items,complete,noCandidates}=JSON.parse(Buffer.concat([d.update(payload),d.final()]).toString())
  if(reviewDate!==jst()||complete!==true||!Array.isArray(items)||noCandidates!==(items.length===0)||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(runId)||!env.MORNING_OWNER_ID) throw Error('invalid batch')
  return submitMorningReview({endpoint:'https://yzlxcfncdtojajlhihap.supabase.co/functions/v1/morning-review',
    token:env.MORNING_TASK_TOKEN,ownerId:env.MORNING_OWNER_ID,reviewDate,runId,items},send)
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{
    if(process.argv[2]==='seal'){
      console.log(JSON.stringify({envelope:seal(JSON.parse(readFileSync(0,'utf8')),readFileSync(process.argv[3]))}))
    }else if(process.argv[2]==='deliver'){
      await deliver(process.env.BOX,process.env)
      console.log('Review receipts verified')
    }else throw Error()
  }catch{console.error('Morning bridge failed');process.exitCode=1}
}
