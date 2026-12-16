export type API=(path:string, body?:URLSearchParams, id?:string)=>Promise<any>
export type Store=(path:string, body?:unknown, method?:string)=>Promise<any>
export type Config={live:boolean,app:string,origin:string,home:string,amount:number,currency:string,proposal:string}

export function stripeAPI(key:string,live:boolean):API {
 return async(path,body,id)=>{
  if(!key || !key.match(live?/^(sk|rk)_live_/:/^(sk|rk)_test_/))throw Error('Stripe configuration')
  const response=await fetch('https://api.stripe.com/v1/'+path,{
    headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-11-18.endive',...(id?{'Idempotency-Key':id}:{})},
    method:body?'POST':'GET',body,redirect:'error',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('stripe')
  return response.json()
 }
}
export async function signedEvent(raw:string, signature:string, secret:string){
 const tokens=signature.split(',').map(x=>x.trim().split('='))
 const t=tokens.find(([k])=>k==='t')?.[1]
 if(!secret || !t || !/^\d+$/.test(t)||Math.abs(Date.now()/1000-Number(t))>300)throw Error('timestamp')
 const enc=new TextEncoder()
 const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify'])
 for(const [k,v] of tokens){
  if(k!=='v1'||!/^[a-f0-9]{64}$/.test(v))continue
  const bytes=Uint8Array.from(v.match(/../g)!,x=>parseInt(x,16))
  if(await crypto.subtle.verify('HMAC',key,bytes,enc.encode(t+'.'+raw)))return JSON.parse(raw)
 }
 throw Error('signature')
}
export function validPrice(p:any,c:any,config:Config){
 return p?.id===c.price_id && p.product===c.product_id && c.live===config.live && p.livemode===config.live &&
 p.unit_amount===config.amount && p.currency===config.currency && p.tax_behavior==='inclusive' &&
 p.recurring?.interval==='month' && p.recurring.interval_count===1 && p.recurring.usage_type!=='metered'
}
const events=new Set(['checkout.session.completed','customer.subscription.created','customer.subscription.updated',
 'customer.subscription.deleted','invoice.paid','invoice.payment_failed'])
export async function webhook(req:Request,db:Store,stripe:API,secret:string,config:Config,prefix:string){
 const done=(status=204)=>new Response(null,{status})
 let event
 try{event=await signedEvent(await req.text(),req.headers.get('stripe-signature')||'',secret)}catch{return done(400)}
 if(event?.livemode!==config.live||!/^evt_[A-Za-z0-9_]+$/.test(event.id))return done(400)
 if(!events.has(event.type))return done()
 const o=event.data?.object
 const id=event.type.startsWith('customer.subscription.')?o?.id:o?.parent?.subscription_details?.subscription||o?.subscription
 if(!/^sub_[a-zA-Z0-9]+$/.test(id)||!/^cus_[a-zA-Z0-9]+$/.test(o?.customer))return done()
 const [account]=await db(prefix+'billing_accounts?select=facility_id&stripe_customer_id=eq.'+o.customer)
 if(!account)return done()
 const f=account.facility_id,e=event.id
 const v=await db('rpc/'+prefix+'claim',{f,e,t:event.type})
 if(!v)return done()
 try{
  const s=await stripe('subscriptions/'+id+'?expand[]=latest_invoice')
  if(s.id!==id||s.customer!==o.customer||s.livemode!==config.live||
     s.metadata?.app_id!==config.app||s.metadata.facility_id!==f)throw Error('unbound')
  const [catalog]=await db(prefix+'catalog?select=*')
  if(!catalog)throw Error('catalog')
  const item=s.items?.data?.[0],price=item?.price
  const verified=!!(s.items?.data?.length===1 && s.items.has_more===false && item.quantity===1 && validPrice(price,catalog,config))
  const invoice=s.latest_invoice
  const unpaid=s.status==='active' && (invoice?.status!=='paid' || invoice?.amount_remaining>0)
  const d={customer:s.customer,id,created:s.created,live:s.livemode,price:price?.id||'',product:price?.product||'',
    verified,status:unpaid?'past_due':s.status,end:item?.current_period_end??s.current_period_end??0,cancel:!!s.cancel_at_period_end}
  if(!await db('rpc/'+prefix+'finish',{f,e,v,d}))return done(503)
  return done()
 }catch{
  await db('rpc/'+prefix+'finish',{f,e,v,d:null})
  return done(503)
 }
}
export function customerPortal(stripe:API,config:Config,customer:string,portal:string){
 if(!/^bpc_[a-zA-Z0-9]+$/.test(portal))throw Error('portal configuration')
 return stripe('billing_portal/sessions',new URLSearchParams({customer,configuration:portal,return_url:config.home+'app/'}))
}
