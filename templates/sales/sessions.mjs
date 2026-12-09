import {validateProductConfig,assertStripePrice,assertDedicatedCustomer,stripeHostedUrl} from './product-config.mjs';

// Dependencies must implement confirmed-email authentication and atomic, product-scoped storage.
export function makeSessionHandler({config,stripe,authenticate,loadCustomer,saveCheckout}){
 const c=validateProductConfig(config), account=c.origin+c.productPath+'account.html';
 const fail=(status,error)=>Response.json({error},{status});
 const own=s=>s.metadata?.app_id===c.appId && !s.items?.has_more &&
   s.items?.data?.length===1 && s.items.data[0].price?.id===c.stripePriceId && s.items.data[0].quantity===1;
 return async request=>{
  if(request.method!=='POST')return fail(405,'POST required');
  if(request.headers.get('origin') && request.headers.get('origin')!==c.origin)return fail(403,'Forbidden');
  try{
   const user=await authenticate(request);
   if(!user?.id || !user.email_confirmed_at)return fail(401,'ログインが必要です。');
   const {action,requestId,termsVersion}=await request.json();
   if(!['checkout','portal'].includes(action)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(requestId))return fail(400,'入力が不正です。');
   if(!c.checkoutEnabled || (action==='checkout'&&termsVersion!==c.termsVersion))return fail(503,'販売受付は準備中です。');
   const customer=await loadCustomer(user.id,c.appId);
   assertDedicatedCustomer(customer,c,user.id);
   const stripeId=customer.stripe_customer_id;
   const prior=[];
   for await(const subscription of stripe.subscriptions.list({customer:stripeId,status:'all',limit:100})){
    if(!own(subscription))return fail(409,'個別の契約管理が必要です。');
    prior.push(subscription);
   }
   if(action==='portal'){
    const portal=await stripe.billingPortal.sessions.create({customer:stripeId,configuration:c.stripePortalConfigurationId,return_url:account},{idempotencyKey:c.appId+':portal:'+customer.id+':'+requestId});
    return Response.json({url:stripeHostedUrl(portal.url,'https://billing.stripe.com')});
   }
   if(prior.some(s=>!['canceled','incomplete_expired'].includes(s.status)))return fail(409,'既存契約をご確認ください。');
   assertStripePrice(await stripe.prices.retrieve(c.stripePriceId),c);
   const metadata={app_id:c.appId,customer_id:customer.id,terms_version:c.termsVersion};
   let existing=null;
   for await(const session of stripe.checkout.sessions.list({customer:stripeId,status:'open',limit:100})){
    if(existing || session.metadata?.app_id!==c.appId || session.metadata?.customer_id!==customer.id || session.metadata?.terms_version!==c.termsVersion)return fail(409,'以前の申込をご確認ください。');
    existing=session;
   }
   if(!customer.checkout_attempt_id)return fail(409,'申込準備が必要です。');
   // The adapter rotates the attempt ID only after confirming the prior session expired/completed.
   const subscription_data={metadata};
   if(c.trialDays>0 && !customer.trial_started_at && prior.length===0)subscription_data.trial_period_days=c.trialDays;
   const session=existing||await stripe.checkout.sessions.create({
    mode:'subscription',customer:stripeId,line_items:[{price:c.stripePriceId,quantity:1}],metadata,subscription_data,
    payment_method_collection:'always',automatic_tax:{enabled:false},consent_collection:{terms_of_service:'required'},locale:'ja',
    success_url:account+'?checkout=complete',cancel_url:account+'?checkout=cancelled',
    custom_text:{submit:{message:'月額自動更新。解約は契約期間末、原則日割り返金なし（法令・誤請求等を除く）。販売条件を確認してください。 [販売条件]('+c.origin+c.productPath+'legal.html)'}}
   },{idempotencyKey:c.appId+':checkout:'+customer.id+':'+customer.checkout_attempt_id});
   if(session.consent_collection?.terms_of_service!=='required'||!session.id)return fail(503,'規約設定を確認してください。');
   const url=stripeHostedUrl(session.url,'https://checkout.stripe.com');
   await saveCheckout(c.appId,customer.id,customer.checkout_attempt_id,session.id);
   return Response.json({url});
  }catch{return fail(503,'決済画面を準備できませんでした。');}
 };
}
