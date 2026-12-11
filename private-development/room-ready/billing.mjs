// Server-only candidate. No Stripe credentials or live calls in tests.
export const MONTHLY_YEN=4980;
export function validPrice(price,config){
 return !!(price&&price.id===config.priceId&&price.product===config.productId&&price.livemode===(config.mode==='live')&&price.active===true&&price.currency==='jpy'&&price.unit_amount===MONTHLY_YEN&&price.recurring?.interval==='month'&&price.recurring?.interval_count===1&&price.tax_behavior===config.taxBehavior);
}
export function entitlement(subscription,facility,config,now=Date.now()){
 if(!facility?.stripeCustomerId||!['test','live'].includes(config.mode)||!config.priceId||!config.productId)return false;
 if(subscription?.customer!==facility.stripeCustomerId||subscription.livemode!==(config.mode==='live')||subscription.metadata?.app_id!=='room-ready'||subscription.metadata?.facility_id!==facility.id||subscription.status!=='active')return false;
 const items=subscription.items;if(items?.has_more!==false||items.data?.length!==1)return false;
 const item=items.data[0];return item.quantity===1&&validPrice(item.price,config)&&Number.isFinite(item.current_period_end??subscription.current_period_end)&&(item.current_period_end??subscription.current_period_end)*1000>now;
}
export function makeCheckout({authenticate,loadFacility,stripe,config}){
 return async request=>{
  if(request.method!=='POST')return Response.json({error:'method'},{status:405});
  try{
   const actor=await authenticate(request);if(!actor)return Response.json({error:'login'},{status:401});
   const body=await request.json();const facility=await loadFacility(actor.id,body.facilityId);
   if(!facility||facility.role!=='manager'||facility.id!==body.facilityId||!facility.stripeCustomerId)return Response.json({error:'permission'},{status:403});
   if(config.mode!=='test'||!config.enabled||!config.termsVersion||body.termsVersion!==config.termsVersion)return Response.json({error:'closed'},{status:503});
   const price=await stripe.prices.retrieve(config.priceId);if(!validPrice(price,config))return Response.json({error:'price'},{status:503});
   // Check every subscription with pagination; dedicated Stripe customer is required.
   for await(const s of stripe.subscriptions.list({customer:facility.stripeCustomerId,status:'all',limit:100})){
    if(!['canceled','incomplete_expired'].includes(s.status))return Response.json({error:'existing subscription'},{status:409});
   }
   if(!facility.checkoutAttemptId)return Response.json({error:'attempt required'},{status:409});
   const metadata={app_id:'room-ready',facility_id:facility.id,terms_version:config.termsVersion};
   const session=await stripe.checkout.sessions.create({mode:'subscription',customer:facility.stripeCustomerId,line_items:[{price:config.priceId,quantity:1}],metadata,subscription_data:{metadata},consent_collection:{terms_of_service:'required'},success_url:config.origin+'/room-ready/account?checkout=complete',cancel_url:config.origin+'/room-ready/account?checkout=cancelled'},{idempotencyKey:'room-ready:'+facility.id+':'+facility.checkoutAttemptId});
   const url=new URL(session.url);if(url.origin!=='https://checkout.stripe.com'||url.username||url.password||session.livemode!==false)return Response.json({error:'session'},{status:503});
   return Response.json({url:url.href});
  }catch{return Response.json({error:'unavailable'},{status:503})}
 };
}
