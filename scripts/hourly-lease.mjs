import {randomUUID,createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

export async function processCase(id, request, repo) {
  const actor=randomUUID()
  const rpc=(p_action,p_version,p_result)=>request('rpc/orxelia_lease',
    {p_id:id,p_actor:actor,p_action,p_version,p_result})
  const lease=await rpc('claim')
  if(lease.status!=='LOCK_ACQUIRED') return lease.status
  const {step,version}=lease
  let action='error', result
  try {
    const [item]=await request('orxelia_proposals?id=eq.'+id+'&lock_version=eq.'+version+
      '&locked_by=eq.'+actor+'&status=eq.development_ready&select=prototype_html,test_report,brief')
    if(!item) throw Error('proposal changed')
    const html=step==='prototype'?item.prototype_html:item.brief?.product_page_html
    if(!['prototype','sales_page'].includes(step)) throw Error('unregistered step')
    if(step==='prototype' && item.test_report?.passed!==true) throw Error('test report missing')
    if(!html?.trim() || !/<(html|main|body|section)\b/i.test(html)) throw Error('missing HTML structure')
    const digest=createHash('sha256').update(html).digest('hex')
    const next=step==='prototype'?'sales_page':'approval'
    result={ref:'test:'+step+' HTML presence PASS sha256='+digest,repo,next,
      ...(next==='approval'?{wait:'approval'}:{})}
    action='pass'
  } catch(error) {
    result={log:error.message.slice(0,160),step}
  }
  const end=await rpc(action,version,result)
  console.log(id,step,action,end.status)
  if(end.status==='STALE') throw Error('stale lease')
  return end.status
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key,GITHUB_SHA:sha,GITHUB_REF_NAME:branch}=process.env
  if(!key || new URL(url).origin!=='https://yzlxcfncdtojajlhihap.supabase.co' || !sha) throw Error('configuration')
  async function request(path,body){
    const res=await fetch(new URL('/rest/v1/'+path,url),{
      method:body?'POST':'GET',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(20000),redirect:'error'})
    if(!res.ok) throw Error('ledger HTTP '+res.status)
    return res.json()
  }
  const rows=await request('orxelia_proposals?select=id&status=eq.development_ready&consecutive_error_count=lt.2')
  for(const row of rows) await processCase(row.id,request,branch+'@'+sha)
}
