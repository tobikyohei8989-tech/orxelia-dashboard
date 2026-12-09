import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
const origin='https://phenomenal-basbousa-1200eb.netlify.app';
const endpoint=Deno.env.get('SUPABASE_URL')||'';
const serviceKey=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
if(endpoint!=='https://yzlxcfncdtojajlhihap.supabase.co'||!serviceKey)throw Error('Dashboard configuration invalid');
const db=createClient(endpoint,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'GET, OPTIONS','Vary':'Origin','Cache-Control':'no-store'};
const fail=(status,message)=>Response.json({error:message},{status,headers});
Deno.serve(async request=>{
 if(request.headers.get('origin')&&request.headers.get('origin')!==origin)return fail(403,'アクセスできません。');
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(request.method!=='GET')return fail(405,'GET required');
 try{
  const token=request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
  if(!token)return fail(401,'ログインしてください。');
  const {data:auth,error:authError}=await db.auth.getUser(token);
  if(authError||!auth.user?.email_confirmed_at)return fail(401,'ログインしてください。');
  // PostgREST runs with the verified user's JWT. The RPC independently requires auth.uid() in the billing administrator table.
  const scoped=createClient(endpoint,serviceKey,{global:{headers:{Authorization:'Bearer '+token}},auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await scoped.rpc('kumirato_admin_dashboard_summary');
  if(error){console.error('KUMIRATO scoped dashboard RPC',error.code);return fail(error.code==='42501'?403:503,error.code==='42501'?'この画面を表示する管理者権限がありません。':'顧客・契約情報を取得できませんでした。');}
  if(!data?.summary||!Array.isArray(data.customers))return fail(503,'集計結果を確認できませんでした。');
  return Response.json(data,{headers});
 }catch(error){console.error('KUMIRATO dashboard failure',error instanceof Error?error.name:'unknown');return fail(503,'顧客・契約情報を取得できませんでした。');}
});
