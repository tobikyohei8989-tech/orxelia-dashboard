import {stripeAPI,webhook,validPrice,customerPortal,type API,type Store} from '../../templates/sales/saas/stripe.ts'
const origin='https://phenomenal-basbousa-1200eb.netlify.app'
const home=origin+'/products/room-ready/'
const proposal='151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0'
const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'apikey,authorization,content-type','Cache-Control':'no-store'}
type Adapter={api:API,secret:string,offer:any,portal:string,users:string[]}

export function endpoint(action:string,qa?:Adapter){
 const base=Deno.env.get('SUPABASE_URL')
 if(base!==(qa?'https://soqsewhbmvenemviirow.supabase.co':'https://yzlxcfncdtojajlhihap.supabase.co'))throw Error('wrong environment')
 const config={origin,home,proposal,app:'room-ready',currency:'jpy',amount:4980,live:!qa}
 const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
 const rawStripe=stripeAPI(Deno.env.get('RR_STRIPE_SECRET_KEY')||'',true)
 const stripe:API=qa?.api|| (async (...args)=>{
   if((await rawStripe('account')).id!=='acct_1Ua8RjIcxIrtGLMu')throw Error('account mismatch')
   return rawStripe(...args)
 })
 const store=(token?:string):Store=>async(path,body,method)=>{
   const response=await fetch(base+'/rest/v1/'+path,{method:method||(body?'POST':'GET'),
    headers:{Authorization:token||'Bearer '+key,apikey:token?Deno.env.get('SUPABASE_ANON_KEY')!:key,
      'Content-Type':'application/json',Prefer:'return=representation'},
    body:body?JSON.stringify(body):undefined})
   if(!response.ok)throw Error('database')
   const text=await response.text()
   return text?JSON.parse(text):null
 }
 const db=store()
 const reject=(status:number)=>new Response(null,{status,headers:cors})
 const reply=(value:unknown)=>Response.json(value,{headers:cors})
 return async(req:Request)=>{
  if(req.method==='OPTIONS')return reject(204)
  if(req.method!=='POST')return reject(405)
  try{
   if(action==='webhook')return await webhook(req,db,stripe,qa?.secret||Deno.env.get('RR_WEBHOOK_SECRET')||'',config,'rr_')
   const auth=req.headers.get('Authorization')
   if(!auth?.startsWith('Bearer '))return reject(401)
   const caller=store(auth)
   let ctx=await caller('rpc/rr_context',{}).catch(()=>null)
   if(!ctx?.user_id||qa&&!qa.users.includes(ctx.user_id))return reject(401)
   const input=await req.json()
   const u=ctx.user_id
   const account=async()=> (await db('rr_billing_accounts?select=stripe_customer_id&facility_id=eq.'+ctx.facility_id+'&manager_id=eq.'+u))[0]
   if(action==='portal'){
     if(!ctx.manager)return reject(403)
     const cust=(await account())?.stripe_customer_id
     if(!cust)return reject(409)
     const session=await customerPortal(stripe,config,cust,qa?.portal||Deno.env.get('RR_PORTAL_CONFIGURATION')||'')
     if(new URL(session.url).origin!=='https://billing.stripe.com')return reject(503)
     return reply({url:session.url})
   }
   if(!qa && Deno.env.get('RR_CHECKOUT_ENABLED')!=='true')return reject(409)
   const p=qa?null:(await db('orxelia_proposals?select=prototype_html,brief,sales_review&id=eq.'+proposal+'&status=eq.final_approved'))[0]
   const offer=qa?.offer||p?.sales_review?.launch_offer
   const [catalog]=await db('rr_catalog?select=*')
   if(!offer||!catalog||offer.price_yen!==4980||offer.currency!=='JPY'||offer.interval!=='month'||
      offer.public_url!==home||!offer.terms_version||offer.terms_version!==input.termsVersion||
      offer.stripe_price_id!==catalog.price_id||offer.stripe_product_id!==catalog.product_id)return reject(409)
   if(!qa)await db('rpc/orxelia_assert_approved_launch',{p_id:proposal,p_page_html:p.brief.product_page_html,
     p_prototype_html:p.prototype_html,p_offer:offer,p_public_url:home})
   const price=await stripe('prices/'+catalog.price_id+'?expand[]=product')
   if(!price.active||!price.product?.active||price.product.metadata?.proposal_id!==proposal||
      !validPrice({...price,product:price.product.id},catalog,config))return reject(409)
   if(!ctx.facility_id){
     if(typeof input.name!=='string'||!input.name.trim()||input.name.length>100)return reject(409)
     await db('rpc/rr_register',{p_user:u,p_name:input.name})
     ctx=await caller('rpc/rr_context',{})
   }
   if(!ctx.manager)return reject(403)
   const f=ctx.facility_id
   let customer=(await account())?.stripe_customer_id
   if(!customer){
     const created=await stripe('customers',new URLSearchParams({'metadata[app_id]':config.app,
      'metadata[facility_id]':f,'metadata[manager_id]':u}),'rr-customer-'+f)
     if(created.livemode!==config.live||!/^cus_[a-zA-Z0-9]+$/.test(created.id))return reject(503)
     await db('rr_billing_accounts?facility_id=eq.'+f+'&manager_id=eq.'+u+'&stripe_customer_id=is.null',
         {stripe_customer_id:created.id},'PATCH')
     customer=(await account())?.stripe_customer_id
     if(customer!==created.id)return reject(409)
   }
   const subs=await stripe('subscriptions?status=all&limit=100&customer='+customer)
   if(subs.has_more||subs.data.some((s:{status:string})=>!['canceled','incomplete_expired'].includes(s.status)))return reject(409)
   const attempt=await db('rpc/rr_attempt',{f})
   if(!attempt)return reject(409)
   const params=new URLSearchParams({mode:'subscription',customer,'line_items[0][price]':price.id,'line_items[0][quantity]':'1',
    'payment_method_types[0]':'card','consent_collection[terms_of_service]':'required',
    success_url:home+'app/?checkout=complete',cancel_url:home+'app/?checkout=cancelled'})
   for(const prefix of ['metadata','subscription_data[metadata]']){
     params.set(prefix+'[facility_id]',f)
     params.set(prefix+'[app_id]',config.app)
     params.set(prefix+'[terms_version]',offer.terms_version)
   }
   const session=await stripe('checkout/sessions',params,'rr-'+attempt)
   if(session.livemode!==config.live||session.status!=='open'||new URL(session.url).origin!=='https://checkout.stripe.com')return reject(409)
   return reply({url:session.url})
  }catch{return reject(503)}
 }
}
