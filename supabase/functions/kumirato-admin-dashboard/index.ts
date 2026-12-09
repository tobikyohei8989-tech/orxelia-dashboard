import {createClient} from 'npm:@supabase/supabase-js@2.95.0';

const origin='https://phenomenal-basbousa-1200eb.netlify.app';
const endpoint=Deno.env.get('SUPABASE_URL')||'';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
if(endpoint!=='https://yzlxcfncdtojajlhihap.supabase.co'||!serviceKey) throw new Error('Admin dashboard configuration is incomplete');
const db=createClient(endpoint,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'GET, OPTIONS','Vary':'Origin','Cache-Control':'no-store'};
const fail=(status,message)=>Response.json({error:message},{status,headers});
const checked=async query=>{const result=await query;if(result.error)throw result.error;return result.data||[];};

Deno.serve(async request=>{
  if(request.headers.get('origin')&&request.headers.get('origin')!==origin) return fail(403,'Origin is not allowed');
  if(request.method==='OPTIONS') return new Response(null,{status:204,headers});
  if(request.method!=='GET') return fail(405,'GET required');
  try{
    const token=request.headers.get('authorization')?.replace(/^Bearer /i,'');
    if(!token) return fail(401,'Login required');
    const {data:auth,error:authError}=await db.auth.getUser(token);
    if(authError||!auth.user?.email_confirmed_at) return fail(401,'Login required');
    const admins=await checked(db.from('orxelia_billing_admins').select('user_id').eq('user_id',auth.user.id).limit(1));
    if(!admins.length) return fail(403,'Dashboard administrator access required');

    const tenants=await checked(db.from('orxelia_partner_link_tenants').select('customer_id,owner_id'));
    const customerIds=tenants.map(row=>row.customer_id);
    const customers=customerIds.length?await checked(db.from('orxelia_billing_customers')
      .select('id,name,contact_name,contact_email,created_at').in('id',customerIds).order('created_at',{ascending:false})):[];
    const contracts=customerIds.length?await checked(db.from('orxelia_billing_contracts')
      .select('id,customer_id,monthly_amount_jpy,status,trial_until,paid_until,cancel_at,review_required,reconciled_at')
      .eq('app_id','partner-link').in('customer_id',customerIds)):[];
    const contractIds=contracts.map(row=>row.id);
    const payments=contractIds.length?await checked(db.from('orxelia_billing_payments')
      .select('stripe_payment_id,contract_id,paid_jpy,paid_at').in('contract_id',contractIds)):[];
    const paymentIds=payments.map(row=>row.stripe_payment_id);
    const refunds=paymentIds.length?await checked(db.from('orxelia_billing_refunds')
      .select('stripe_payment_id,refunded_jpy,refunded_at').in('stripe_payment_id',paymentIds)):[];
    const ownerIds=tenants.map(row=>row.owner_id);
    const members=ownerIds.length?await checked(db.from('tobita_match_members')
      .select('owner_id,user_id,role').in('owner_id',ownerIds)):[];
    const now=Date.now();
    const cutoff=new Date(now-30*86400000).toISOString();
    const requests=ownerIds.length?await checked(db.from('tobita_match_requests')
      .select('owner_id,status,created_at').in('owner_id',ownerIds).gte('created_at',cutoff)):[];
    const todayJst=new Date(now+9*3600000).toISOString().slice(0,10);
    const availability=ownerIds.length?await checked(db.from('tobita_match_availability')
      .select('owner_id,work_date').in('owner_id',ownerIds).gte('work_date',todayJst)):[];
    const month=todayJst.slice(0,7);
    const [year,monthNumber]=month.split('-').map(Number);
    const monthStart=new Date(Date.UTC(year,monthNumber-1,1,-9)).getTime();
    const nextMonthStart=new Date(Date.UTC(year,monthNumber,1,-9)).getTime();
    const paidThisMonth=payments.filter(row=>{const time=Date.parse(row.paid_at);return time>=monthStart&&time<nextMonthStart;})
      .reduce((sum,row)=>sum+Number(row.paid_jpy||0),0);
    const refundedThisMonth=refunds.filter(row=>{const time=Date.parse(row.refunded_at);return time>=monthStart&&time<nextMonthStart;})
      .reduce((sum,row)=>sum+Number(row.refunded_jpy||0),0);
    const contractByCustomer=new Map();
    for(const row of contracts){const list=contractByCustomer.get(row.customer_id)||[];list.push(row);contractByCustomer.set(row.customer_id,list);}
    const tenantByCustomer=new Map(tenants.map(row=>[row.customer_id,row.owner_id]));
    const customerData=customers.map(customer=>{
      const ownerId=tenantByCustomer.get(customer.id);
      const usageRequests=requests.filter(row=>row.owner_id===ownerId);
      const usageMembers=members.filter(row=>row.owner_id===ownerId);
      return {
        id:customer.id,name:customer.name,contact_name:customer.contact_name,contact_email:customer.contact_email,created_at:customer.created_at,
        contracts:(contractByCustomer.get(customer.id)||[]).map(row=>({
          status:row.status,monthly_amount_jpy:row.monthly_amount_jpy,trial_until:row.trial_until,paid_until:row.paid_until,
          cancel_at:row.cancel_at,review_required:row.review_required,reconciled_at:row.reconciled_at
        })),
        usage:{partner_users:usageMembers.filter(row=>row.role==='worker').length,requests_30d:usageRequests.length,
          pending_30d:usageRequests.filter(row=>row.status==='pending').length,
          confirmed_30d:usageRequests.filter(row=>row.status==='confirmed').length,
          future_availability:availability.filter(row=>row.owner_id===ownerId).length}
      };
    });
    const active=contracts.filter(row=>row.status==='active').length;
    const trialing=contracts.filter(row=>row.status==='trialing').length;
    const pastDue=contracts.filter(row=>['past_due','unpaid'].includes(row.status)).length;
    return Response.json({
      as_of:new Date().toISOString(),month:month,summary:{customers:customers.length,active_contracts:active,trialing_contracts:trialing,
        payment_attention:pastDue,net_revenue_jpy:paidThisMonth-refundedThisMonth,paid_jpy:paidThisMonth,refunded_jpy:refundedThisMonth,
        requests_30d:requests.length},customers:customerData
    },{headers});
  }catch(error){
    console.error('KUMIRATO billing summary failed',error instanceof Error?error.name:('code' in (error||{})?String(error.code):'query_error'));
    return fail(503,'顧客・契約情報を取得できませんでした。再読み込みしてください。');
  }
});
