const host='https://phenomenal-basbousa-1200eb.netlify.app'
const lp=host+'/products/room-ready/'
const proposal='151dd7e9-c84e-4e36-9b15-4c5e8a4bf0b0'
const base=Deno.env.get('SUPABASE_URL')
const headers={'Access-Control-Allow-Origin':host,'Access-Control-Allow-Headers':'apikey,authorization,content-type','Cache-Control':'no-store'}
const reject=(status:number)=>new Response(null,{status,headers})
async function stripe(path:string,body?:URLSearchParams,id?:string){
  const key=Deno.env.get('RR_STRIPE_SECRET_KEY')
  if(!key?.startsWith('sk_live_')&&!key?.startsWith('rk_live_'))throw Error('closed')
  const response=await fetch('https://api.stripe.com/v1/'+path,{
    headers:{Authorization:'Bearer '+key,'Stripe-Version':'2026-11-18.endive',...(id?{'Idempotency-Key':id}:{})},
    method:body?'POST':'GET',body,redirect:'error',signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('stripe')
  return response.json()
}
Deno.serve(async req=>{
  if(req.method==='OPTIONS')return reject(204)
  if(req.method!=='POST')return reject(405)
  const auth=req.headers.get('Authorization')
  if(!auth?.startsWith('Bearer '))return reject(401)
  try{
    if(base!=='https://yzlxcfncdtojajlhihap.supabase.co')return reject(503)
    const caller={Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')!}
    const member=await fetch(base+'/rest/v1/rr_members?select=facility_id,user_id&limit=2',{headers:caller})
    if(!member.ok)return reject(401)
    const rows=await member.json()
    if(rows.length!==1)return reject(409)
    const {facility_id:f,user_id:u}=rows[0]
    const key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const admin={apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'}
    const read=async(path:string)=>{
      const res=await fetch(base+'/rest/v1/'+path,{headers:admin})
      if(!res.ok)throw Error('db')
      return (await res.json())[0]
    }
    const account=await read('rr_billing_accounts?select=stripe_customer_id,attempt_id&facility_id=eq.'+f+'&manager_id=eq.'+u)
    if(!account)return reject(409)
    const input=await req.json()
    if(input.action!=='checkout')return reject(409)
    const p=await read('orxelia_proposals?select=prototype_html,brief,sales_review&id=eq.'+proposal+'&status=eq.final_approved')
    const offer=p?.sales_review?.launch_offer
    if(!offer || offer.price_yen!==4980 || offer.currency!=='JPY'||offer.interval!=='month'||offer.public_url!==lp ||
       !offer.terms_version || input.termsVersion!==offer.terms_version || !/^price_[a-zA-Z0-9]+$/.test(offer.stripe_price_id) ||
       !/^prod_[a-zA-Z0-9]+$/.test(offer.stripe_product_id) || Deno.env.get('RR_CHECKOUT_ENABLED')!=='true')return reject(409)
    const gate=await fetch(base+'/rest/v1/rpc/orxelia_assert_approved_launch',{method:'POST',headers:admin,
      body:JSON.stringify({p_id:proposal,p_page_html:p.brief.product_page_html,p_prototype_html:p.prototype_html,p_offer:offer,p_public_url:lp})})
    if(!gate.ok)return reject(409)
    const price=await stripe('prices/'+offer.stripe_price_id+'?expand[]=product')
    if(!price.livemode||!price.active||price.product?.id!==offer.stripe_product_id||!price.product.active||
       price.product.metadata?.proposal_id!==proposal||price.currency!=='jpy'||price.unit_amount!==4980||
       price.tax_behavior!=='inclusive'||price.recurring?.interval!=='month'||price.recurring.interval_count!==1)return reject(409)
    const customer=account.stripe_customer_id
    const subs=await stripe('subscriptions?status=all&limit=100&customer='+encodeURIComponent(customer))
    if(subs.has_more||subs.data.some((s:{status:string})=>!['canceled','incomplete_expired'].includes(s.status)))return reject(409)
    const params=new URLSearchParams({mode:'subscription',customer,'line_items[0][price]':price.id,'line_items[0][quantity]':'1',
      'consent_collection[terms_of_service]':'required',success_url:lp+'app/?checkout=complete',cancel_url:lp+'app/?checkout=cancelled'})
    for(const prefix of ['metadata','subscription_data[metadata]']){
      params.set(prefix+'[facility_id]',f)
      params.set(prefix+'[app_id]','room-ready')
      params.set(prefix+'[terms_version]',offer.terms_version)
    }
    const session=await stripe('checkout/sessions',params,'rr-'+account.attempt_id)
    if(!session.livemode||session.status!=='open'||new URL(session.url).origin!=='https://checkout.stripe.com')return reject(409)
    return Response.json({url:session.url},{headers})
  }catch{return reject(503)}
})
