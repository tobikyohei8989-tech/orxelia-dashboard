// Dedicated main-only job. Never follow redirects carrying credentials.
const base='https://yzlxcfncdtojajlhihap.supabase.co/'
const key=process.env.RR_SERVICE_ROLE_KEY
const stripeKey=process.env.RR_STRIPE_SECRET_KEY
async function request(url,headers,body,method=body?'POST':'GET'){
 const response=await fetch(url,{method,headers,body:body?JSON.stringify(body):undefined,
   redirect:'error',signal:AbortSignal.timeout(15000)})
 if(!response.ok)throw Error('retention HTTP '+response.status)
 return response.json()
}
const db=(path,body,method)=>request(base+path,{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body,method)
const stripe=path=>request('https://api.stripe.com/v1/'+path,{Authorization:'Bearer '+stripeKey})
if(!key||!/^([rs]k)_live_/.test(stripeKey)||(await stripe('account')).id!=='acct_1Ua8RjIcxIrtGLMu')throw Error('configuration')
const cutoff=new Date(Date.now()-720*3600000).toISOString()
const jobs=await db('rest/v1/rr_retention?completed_at=is.null&confirmed_at=lte.'+cutoff+'&order=confirmed_at.asc')
let completed=0
for(const job of jobs){
 try{
  const f=job.facility_id,sub=job.subscription_id
  if(!/^sub_[a-zA-Z0-9]+$/.test(sub))throw Error()
  const s=await stripe('subscriptions/'+sub)
  const customer=s.customer
  if(s.id!==sub||!s.livemode||s.status!=='canceled'||s.metadata?.facility_id!==f||
     s.metadata.app_id!=='room-ready'||!/^cus_[a-zA-Z0-9]+$/.test(customer))throw Error()
  if(!job.started_at){
   const list=await stripe('subscriptions?status=all&limit=100&customer='+customer)
   if(list.has_more||!list.data.some(x=>x.id===sub)||list.data.some(x=>!['canceled','incomplete_expired'].includes(x.status)))throw Error()
  }
  for(let i=0;i<100;i++){
   const page=await db('rest/v1/rpc/rr_purge_page',{f,sub,customer})
   if(page===null)break
   if(!Array.isArray(page)||page.some(p=>!p.startsWith(f+'/')||p.includes('..')))throw Error()
   if(!page.length){completed++;break}
   await db('storage/v1/object/room-ready-photos',{prefixes:page},'DELETE')
   if(i===99)throw Error()
  }
 }catch{process.exitCode=1;console.error('Retention incomplete, retry next run')}
}
console.log({candidates:jobs.length,completed})
