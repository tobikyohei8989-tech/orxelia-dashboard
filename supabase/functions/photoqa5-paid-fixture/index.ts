import Stripe from 'npm:stripe@23.0.0';
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
const root='https://soqsewhbmvenemviirow.supabase.co';
const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')??'';
const key=Deno.env.get('PHOTO_CHECK_STRIPE_TEST_KEY')??'';
if(Deno.env.get('SUPABASE_URL')!==root||!service||!/^(sk|rk)_test_/.test(key)) throw Error('Isolated settings required');
const db=createClient(root,service,{auth:{persistSession:false}});
const stripe=new Stripe(key,{httpClient:Stripe.createFetchHttpClient()});
const slug='photo-check-v5';
const reply=(body:unknown,status=200)=>Response.json(body,{status});
Deno.serve(async req=>{
 if(req.method!=='POST'||!req.headers.get('authorization')?.startsWith('Bearer ')) return reply({error:'Isolated service credential required'},401);
 try{
  const {userId,email,action}=await req.json();
  if(typeof email!=='string'||!/^e2e-new-[a-f0-9-]{36}@example\.com$/.test(email)||
     typeof userId!=='string'||!/^[-a-f0-9]{36}$/.test(userId)) return reply({error:'Fixture identity required'},400);
  const callerKey=req.headers.get('authorization')!.slice(7);
  if(callerKey.length<30) return reply({error:'Isolated service credential required'},401);
  const caller=createClient(root,callerKey,{auth:{persistSession:false}});
  const auth=await caller.auth.admin.getUserById(userId);
  if(auth.data.user?.email!==email) return reply({error:'Fixture user required'},403);
  const row=await db.from('orxelia_product_subscriptions_qa').select('*').eq('slug',slug).eq('user_id',userId).maybeSingle();
  if(row.error) throw row.error;
  const fixture='cs_test_qa_fixture_'+userId;
  if(row.data&&row.data.session_id!==fixture) return reply({error:'Refusing non-fixture contract'},409);
  if(action==='cleanup'){
   const customers=await stripe.customers.list({email,limit:20});
   for(const customer of customers.data){
    if(customer.livemode||customer.metadata.photo_fixture!==userId) continue;
    const subs=await stripe.subscriptions.list({customer:customer.id,status:'all',limit:20});
    for(const sub of subs.data) if(!sub.livemode&&sub.status!=='canceled') await stripe.subscriptions.cancel(sub.id);
    await stripe.customers.del(customer.id);
   }
   const sites=await db.from('photoqa5_sites').select('id').eq('owner_id',userId);
   if(sites.error) throw sites.error;
   for(const site of sites.data){
    const items=await db.from('photoqa5_items').select('id').eq('site_id',site.id);
    if(items.error) throw items.error;
    if(items.data.length){
     const drop=await db.storage.from('photoqa5-private').remove(items.data.map(i=>site.id+'/'+i.id+'.jpg'));
     if(drop.error) throw drop.error;
    }
    const itemsDrop=await db.from('photoqa5_items').delete().eq('site_id',site.id);
    if(itemsDrop.error) throw itemsDrop.error;
    const siteDrop=await db.from('photoqa5_sites').delete().eq('id',site.id);
    if(siteDrop.error) throw siteDrop.error;
   }
   const contractDrop=await db.from('orxelia_product_subscriptions_qa').delete().eq('slug',slug).eq('user_id',userId);
   if(contractDrop.error) throw contractDrop.error;
   const deleted=await db.auth.admin.deleteUser(userId);
   if(deleted.error) throw deleted.error;
   return reply({cleanup:true});
  }
  let sub:Stripe.Subscription;
  if(action==='start'){
   if(row.data) return reply({error:'Fixture contract already exists'},409);
   const config=await db.from('orxelia_product_billing_qa').select('offer').eq('slug',slug).single();
   if(config.error) throw config.error;
   const price=await stripe.prices.retrieve(config.data.offer.stripe_price_id);
   if(price.livemode||!price.active||price.unit_amount!==2980||price.currency!=='jpy'||price.recurring?.interval!=='month') throw Error('Unexpected sandbox price');
   const customer=await stripe.customers.create({email,payment_method:'pm_card_visa',invoice_settings:{default_payment_method:'pm_card_visa'},metadata:{photo_fixture:userId}},{idempotencyKey:'photo-fixture-customer-'+userId});
   if(customer.livemode) throw Error('Live customer refused');
   sub=await stripe.subscriptions.create({customer:customer.id,items:[{price:price.id}],payment_behavior:'error_if_incomplete',metadata:{photo_fixture:userId}},{idempotencyKey:'photo-fixture-sub-'+userId});
   const created=await db.from('orxelia_product_subscriptions_qa').insert({slug,user_id:userId,session_id:fixture,state:'pending'});
   if(created.error) throw created.error;
  }else if(action==='cancel'||action==='sync'){
   if(!row.data?.subscription_id) return reply({state:'pending'},409);
   sub=await stripe.subscriptions.retrieve(row.data.subscription_id);
   if(sub.livemode||sub.metadata.photo_fixture!==userId) throw Error('Unexpected fixture contract');
   if(action==='cancel') sub=await stripe.subscriptions.update(sub.id,{cancel_at_period_end:true});
  }else return reply({error:'Unknown fixture action'},400);
  if(sub.livemode||sub.status!=='active'||sub.metadata.photo_fixture!==userId||typeof sub.latest_invoice!=='string') throw Error('Active sandbox fixture required');
  const invoice=await stripe.invoices.retrieve(sub.latest_invoice);
  if(invoice.livemode||invoice.status!=='paid'||invoice.amount_paid!==2980) throw Error('Paid sandbox invoice required');
  const end=sub.items.data[0]?.current_period_end;
  if(!Number.isSafeInteger(end)||end<=0) throw Error('Subscription period required');
  const state=sub.cancel_at_period_end?'cancels_at_period_end':'active';
  const synced=await db.rpc('photoqa5_sync_subscription',{p_user:userId,p_session:fixture,p_subscription:sub.id,p_state:state,p_end:new Date(end*1000).toISOString(),p_cancel:sub.cancel_at_period_end});
  if(synced.error) throw synced.error;
  return reply({state,cancelAtPeriodEnd:sub.cancel_at_period_end,paid:true});
 }catch(error){
  console.error('Photo Sandbox fixture operation failed',error instanceof Stripe.errors.StripeError?[error.type,error.code,error.param].filter(Boolean).join(':'):error?.code??'unexpected');
  return reply({error:'Sandbox fixture operation failed'},502);
 }
});