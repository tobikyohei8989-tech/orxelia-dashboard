import Stripe from 'npm:stripe@23.0.0';
import {createClient} from 'npm:@supabase/supabase-js@2.95.0';

const staging = 'https://soqsewhbmvenemviirow.supabase.co';
const functionPath = '/functions/v1/orxelia-product-billing-qa';
const preview = 'https://deploy-preview-22--phenomenal-basbousa-1200eb.netlify.app/';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
if (Deno.env.get('SUPABASE_URL') !== staging || !serviceKey) throw Error('Staging project required');
const db = createClient(staging, serviceKey, {auth:{persistSession:false, autoRefreshToken:false}});
const key = Deno.env.get('PHOTO_CHECK_STRIPE_TEST_KEY') ?? Deno.env.get('PARTNER_LINK_STRIPE_SECRET_KEY') ?? '';
const stripe = /^(sk|rk)_test_/.test(key) ? new Stripe(key,{httpClient:Stripe.createFetchHttpClient()}) : null;

const previewOrigin = new URL(preview).origin;
const cors = {
 'Access-Control-Allow-Origin':previewOrigin,
 'Access-Control-Allow-Headers':'apikey, authorization, content-type',
 'Access-Control-Allow-Methods':'POST, OPTIONS'
};
function json(body: Record<string,unknown>, status=200) {
  return Response.json(body,{status,headers:{'Cache-Control':'no-store',...cors}});
}

Deno.serve(async (request:Request) => {
 if(request.method==='OPTIONS') return new Response(null,{status:204,headers:cors});
 try {
  const url = new URL(request.url);
  const product = url.searchParams.get('product') ?? '';
  if (!/^[a-z0-9-]{1,64}$/.test(product)) return json({error:'Invalid product'},400);
  const {data: config,error: configError} = await db.from('orxelia_product_billing_qa').select('*').eq('slug',product).maybeSingle();
  if (configError || !config?.enabled) return json({error:'Product unavailable'},404);
  if (request.method === 'GET' && url.searchParams.get('view') === 'page') {
    return new Response(config.page_html,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
  }
  if (request.method !== 'POST') return json({error:'Method not allowed'},405);
  const token = request.headers.get('authorization')?.replace(/^Bearer /i,'') ?? '';
  if (!token) return json({error:'Authentication required'},401);
  const {data:{user},error:authError} = await db.auth.getUser(token);
  if (authError || !user?.email_confirmed_at || user.is_anonymous) return json({error:'Authentication required'},401);
  const {data: proposal,error: proposalError} = await db.from('orxelia_proposals')
    .select('id,owner_id,prototype_html,prototype_revision_number').eq('id',config.proposal_id).maybeSingle();
  if (proposalError || !proposal) return json({error:'QA proposal unavailable'},403);
  const input = await request.json();
  if (!['probe','checkout','sync','cancel'].includes(input.action)) return json({error:'Invalid action'},400);
  const offer = config.offer;
  const pageUrl = new URL(staging+functionPath);
  pageUrl.searchParams.set('product',product);
  pageUrl.searchParams.set('view','page');
  if (offer.public_url !== pageUrl.href || config.approved_revision !== proposal.prototype_revision_number ||
    input.termsVersion !== offer.terms_version) return json({error:'Release approval mismatch'},503);

  const page = await fetch(pageUrl,{headers:{Authorization:'Bearer '+serviceKey},redirect:'error',signal:AbortSignal.timeout(6000)});
  if (!page.ok) return json({error:'Approved page unavailable'},503);
  const {error: gateError} = await db.rpc('orxelia_assert_approved_launch',{
    p_id:proposal.id,p_page_html:await page.text(),p_prototype_html:proposal.prototype_html,p_offer:offer,p_public_url:pageUrl.href
  });
  if (gateError) return json({error:'Release approval mismatch'},503);
  if (!stripe) return json({approval:'passed',error:'Isolated Stripe test credential unavailable'},503);
  const price = await stripe.prices.retrieve(offer.stripe_price_id).catch(()=>null);
  if (!price || price.livemode || !price.active || price.currency.toUpperCase() !== offer.currency ||
      price.unit_amount !== offer.price_yen || price.recurring?.interval !== offer.interval) {
    return json({approval:'passed',error:'Sandbox price unavailable or mismatched'},503);
  }
  if (input.action === 'probe') return json({approval:'passed',price:'test_verified'});

  const {data: row,error: rowError} = await db.from('orxelia_product_subscriptions_qa').select('*')
    .eq('slug',product).eq('user_id',user.id).maybeSingle();
  if (rowError) return json({error:'QA subscription lookup failed'},500);
  if (input.action === 'checkout') {
    if (row && row.state !== 'pending') return json({state:row.state},409);
    const session = row ? await stripe.checkout.sessions.retrieve(row.session_id) :
      await stripe.checkout.sessions.create({
        mode:'subscription', line_items:[{price:price.id,quantity:1}],
        success_url:preview+'signup/?checkout=success',cancel_url:preview+'signup/?checkout=canceled',
        client_reference_id:user.id,metadata:{qa_product:product,qa_user:user.id},
        subscription_data:{metadata:{qa_product:product,qa_user:user.id}},
      },{idempotencyKey:'photoqa-v2-'+product+'-'+user.id});
    if (session.livemode || session.status !== 'open' || !session.url ||
        new URL(session.url).origin !== 'https://checkout.stripe.com') return json({error:'Sandbox session unavailable'},409);
    if (!row) {
      const {error} = await db.from('orxelia_product_subscriptions_qa').insert({slug:product,user_id:user.id,session_id:session.id,state:'pending'});
      if (error) return json({error:'QA session could not be recorded'},500);
    }
    return json({url:session.url,sessionId:session.id,state:'pending'});
  }
  if (!row) return json({error:'Sandbox checkout required'},409);
  const session = await stripe.checkout.sessions.retrieve(row.session_id);
  if (session.livemode || session.metadata?.qa_product !== product || session.client_reference_id !== user.id ||
      session.status !== 'complete' || session.payment_status !== 'paid' || typeof session.subscription !== 'string') {
    return json({state:'pending'},409);
  }
  let subscription = await stripe.subscriptions.retrieve(session.subscription);
  if (subscription.livemode || subscription.metadata.qa_product !== product || subscription.metadata.qa_user !== user.id ||
      subscription.items.data.length !== 1 || subscription.items.data[0].price.id !== price.id) return json({error:'Sandbox contract mismatch'},409);
  if (input.action === 'cancel' && subscription.status === 'active') {
    subscription = await stripe.subscriptions.update(subscription.id,{cancel_at_period_end:true});
  }
  if (!['active','canceled'].includes(subscription.status)) return json({state:subscription.status},409);
  const state = subscription.status === 'canceled' ? 'canceled' : subscription.cancel_at_period_end ? 'cancels_at_period_end' : 'active';
  const periodEnd = subscription.items.data[0].current_period_end;
  if (!Number.isSafeInteger(periodEnd) || periodEnd <= 0) return json({error:'Sandbox billing period unavailable'},503);
  const currentPeriodEnd = new Date(periodEnd * 1000).toISOString();
  const {error:saveError} = await db.rpc('photoqa5_sync_subscription',{
    p_user:user.id,p_session:session.id,p_subscription:subscription.id,p_state:state,
    p_end:currentPeriodEnd,p_cancel:subscription.cancel_at_period_end
  });
  return saveError ? json({error:'QA subscription could not be recorded'},500) :
    json({state,currentPeriodEnd,cancelAtPeriodEnd:subscription.cancel_at_period_end});
 } catch (error) {
  if (error instanceof Stripe.errors.StripeError) return json({error:'Sandbox Stripe operation failed',stripeType:error.type,stripeCode:error.code,stripeParam:error.param},502);
  return json({error:'Isolated billing operation failed'},502);
 }
});
