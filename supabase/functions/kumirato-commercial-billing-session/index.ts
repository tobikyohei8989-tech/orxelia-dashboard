import Stripe from 'npm:stripe@23.0.0';
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
import {makeSessionHandler} from './sessions.mjs';

const origin='https://phenomenal-basbousa-1200eb.netlify.app';
const priceId='price_1Ua8rmIcxIrtGLMuVxe2xxej';
const expectedProductId='prod_VbLYIKYlpL0Ktx'; // This fixed live product is the Stripe account-scope check.
const key=Deno.env.get('PARTNER_LINK_STRIPE_SECRET_KEY')||'';
const endpoint=Deno.env.get('SUPABASE_URL')||'';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
const mode=Deno.env.get('PARTNER_LINK_BILLING_MODE')||'live';
const approvedVersion='2026-12-09-v1';
const releaseEnabled=true; // Production checkout enabled after live account, product and webhook checks.
if(endpoint!=='https://yzlxcfncdtojajlhihap.supabase.co'||mode!=='live'||priceId!=='price_1Ua8rmIcxIrtGLMuVxe2xxej'||origin!=='https://phenomenal-basbousa-1200eb.netlify.app')throw Error('Commercial configuration mismatch');
if (!['test','live'].includes(mode) || !new RegExp('^([sr]k)_'+mode+'_').test(key)) throw new Error('Stripe mode mismatch');
const testLoopback=mode==='test' && /^([sr]k)_test_/.test(key)
  && /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin);
if ((!origin.startsWith('https://') && !testLoopback) || new URL(origin).origin!==origin || !key || !priceId || !endpoint || !serviceKey)
  throw new Error('Billing configuration is incomplete');
const stripe=new Stripe(key,{httpClient:Stripe.createFetchHttpClient()});
const db=createClient(endpoint,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const productUrl=origin+'/products/partner-link/';
async function assertCheckoutRelease(){
 const terms=Deno.env.get('KUMIRATO_APPROVED_OFFER_TERMS');
 if(!terms?.trim())return false;
 try {
  const response=await fetch(productUrl,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(5000)});
  if(!response.ok)return false;
  const proposalId='9322fe5e-74a2-43dc-ae6e-b8615af4f455';
  const {data,error}=await db.from('orxelia_proposals').select('prototype_html').eq('id',proposalId).single();
  if(error||!data?.prototype_html)return false;
  const offer={price_yen:3980,currency:'JPY',interval:'month',terms,public_url:productUrl,stripe_price_id:priceId,terms_version:approvedVersion};
  const result=await db.rpc('orxelia_assert_approved_launch',{
   p_id:proposalId,p_page_html:await response.text(),p_prototype_html:data.prototype_html,p_offer:offer,p_public_url:productUrl
  });
  return !result.error;
 }catch{return false;}
}
const handler=makeSessionHandler({
  origin,priceId,expectedProductId,stripe,checkoutEnabled:releaseEnabled,assertCheckoutRelease,
  approvedTermsVersion:releaseEnabled?approvedVersion:null,
  authenticate:async(request:Request)=>{
    const token=request.headers.get('authorization')?.replace(/^Bearer /i,'');
    if (!token) return null;
    const {data,error}=await db.auth.getUser(token);
    if(error || !data.user?.email_confirmed_at) return null;
    // The live account read is not required for end-user authentication. The
    // fixed live price is validated against its known product before checkout.
    return data.user;
  },
  loadCustomer:async(userId:string)=>{
    const {data:customer,error}=await db.from('orxelia_billing_customers').select('*').eq('registered_by',userId).single();
    if (error || !customer) return null;
    const tenant=await db.from('orxelia_partner_link_tenants').select('owner_id')
      .eq('owner_id',userId).eq('customer_id',customer.id).maybeSingle();
    if (tenant.error) throw tenant.error;
    if (!tenant.data) return null;
    if (!customer.stripe_customer_id) {
      const result=await stripe.customers.create({name:customer.name,metadata:{orxelia_customer_id:customer.id}},
        {idempotencyKey:'orxelia-customer:'+customer.id});
      const {error:saveError}=await db.from('orxelia_billing_customers').update({stripe_customer_id:result.id})
        .eq('id',customer.id).is('stripe_customer_id',null);
      if (saveError) throw saveError;
      customer.stripe_customer_id=result.id;
    }
    if (customer.checkout_session_id) {
      const session=await stripe.checkout.sessions.retrieve(customer.checkout_session_id);
      if (session.status==='expired' || session.status==='complete') {
        const {data,error}=await db.from('orxelia_billing_customers')
          .update({checkout_attempt_id:crypto.randomUUID(),checkout_session_id:null})
          .eq('id',customer.id).eq('checkout_attempt_id',customer.checkout_attempt_id).select('*').maybeSingle();
        if (error) throw error;
        if (data) return data;
        const latest=await db.from('orxelia_billing_customers').select('*').eq('id',customer.id).single();
        if (latest.error) throw latest.error;
        return latest.data;
      }
    }
    return customer;
  },
  saveCheckout:async(customerId:string,attemptId:string,sessionId:string)=>{
    const {data,error}=await db.from('orxelia_billing_customers').update({checkout_session_id:sessionId})
      .eq('id',customerId).eq('checkout_attempt_id',attemptId).select('id').single();
    if (error || !data) throw new Error('Checkout persistence failed');
  }
});
Deno.serve(async request=>{
  const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin'};
  if (request.method==='OPTIONS') return new Response(null,{status:204,headers});
  const response=releaseEnabled?await handler(request):Response.json({error:'販売受付は準備中です。'},{status:503});
  for (const [key,value] of Object.entries(headers)) response.headers.set(key,value);
  response.headers.set('Cache-Control','no-store');
  return response;
});
