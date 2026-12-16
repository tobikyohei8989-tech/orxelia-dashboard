import Stripe from 'npm:stripe@23.0.0';
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
const url='https://yzlxcfncdtojajlhihap.supabase.co';
if (Deno.env.get('SUPABASE_URL')!==url) throw Error('Production project required');
const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
const cryptoProvider=Stripe.createSubtleCryptoProvider();
const product='photo-check-v5';
const reply=(status:number,result:string)=>Response.json({result},{status});
Deno.serve(async req=>{
 if(req.method!=='POST') return reply(405,'method_not_allowed');
 const signature=req.headers.get('stripe-signature');
 if(!signature || !/^t=\d+,v1=[a-f0-9]{64}(?:,|$)/.test(signature)) return reply(400,'invalid_signature');
 const signing=Deno.env.get('PHOTO_CHECK_STRIPE_LIVE_WEBHOOK_SECRET');
 const priceId=Deno.env.get('PHOTO_CHECK_STRIPE_LIVE_PRICE_ID');
 const key=Deno.env.get('PHOTO_CHECK_STRIPE_LIVE_KEY')??'';
 if(!signing || !priceId || !/^(sk|rk)_live_/.test(key)) return reply(503,'production_credentials_unavailable');
 const stripe=new Stripe(key,{httpClient:Stripe.createFetchHttpClient()});
 let event:Stripe.Event;
 try {event=await stripe.webhooks.constructEventAsync(await req.text(),signature,signing,300,cryptoProvider);}
 catch {return reply(400,'invalid_signature');}
 if(!event.livemode) return reply(400,'live_events_only');
 if(!['checkout.session.completed','customer.subscription.updated','customer.subscription.deleted','invoice.paid'].includes(event.type)) return reply(200,'ignored');
 try {
  const object=event.data.object as unknown as {id:string;metadata?:Record<string,string>;parent?:{subscription_details?:{subscription?:string}};subscription?:string};
  const subId=event.type.startsWith('customer.subscription.')?object.id:object.subscription??object.parent?.subscription_details?.subscription;
  if(typeof subId!=='string'||!subId.startsWith('sub_')) return reply(200,'ignored');
  const sub=await stripe.subscriptions.retrieve(subId);
  const user=sub.metadata.qa_user;
  if(!sub.livemode||sub.metadata.qa_product!==product||!user||sub.items.data.length!==1) return reply(200,'ignored');
  const {data:row,error}=await db.from('orxelia_product_subscriptions_qa').select('session_id,subscription_id').eq('slug',product).eq('user_id',user).maybeSingle();
  if(error) return reply(503,'retry');
  if(!row) return reply(503,'retry');
  if(row.subscription_id&&row.subscription_id!==sub.id) return reply(200,'ignored');
  const session=await stripe.checkout.sessions.retrieve(row.session_id);
  const {data:config,error:configError}=await db.from('orxelia_product_billing_qa').select('offer').eq('slug',product).single();
  if(configError) return reply(503,'retry');
  if(!session.livemode||session.subscription!==sub.id||session.client_reference_id!==user||session.metadata?.qa_product!==product||
   session.status!=='complete'||session.payment_status!=='paid'||sub.items.data[0].price.id!==priceId) return reply(200,'ignored');
  if(!['active','canceled'].includes(sub.status)) return reply(200,'ignored');
  if(sub.status==='active'){
   const invoiceId=sub.latest_invoice;
   if(typeof invoiceId!=='string'||(await stripe.invoices.retrieve(invoiceId)).status!=='paid') return reply(200,'awaiting_payment');
  }
  const end=sub.items.data[0].current_period_end;
  if(!Number.isSafeInteger(end)||end<=0) return reply(503,'retry');
  const state=sub.status==='canceled'?'canceled':sub.cancel_at_period_end?'cancels_at_period_end':'active';
  const {error:save}=await db.rpc('photoqa5_sync_subscription',{p_user:user,p_session:session.id,p_subscription:sub.id,
   p_state:state,p_end:new Date(end*1000).toISOString(),p_cancel:sub.cancel_at_period_end});
  return save?reply(503,'retry'):reply(200,'synced');
 } catch {return reply(503,'retry');}
});