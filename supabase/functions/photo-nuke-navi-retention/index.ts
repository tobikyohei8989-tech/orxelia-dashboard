import {createClient} from 'npm:@supabase/supabase-js@2.95.0';
const url='https://yzlxcfncdtojajlhihap.supabase.co';
if(Deno.env.get('SUPABASE_URL')!==url) throw Error('Production project required');
const db=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
Deno.serve(async req=>{
 if(req.method!=='POST') return Response.json({error:'method'},{status:405});
 const token=req.headers.get('x-photoqa-retention')??'';
 const {data:allowed,error:authError}=await db.rpc('photoqa5_retention_authorized',{p_token:token});
 if(authError||!allowed) return Response.json({error:'unauthorized'},{status:401});
 const {data:jobs,error}=await db.rpc('photoqa5_retention_claim');
 if(error) return Response.json({error:'claim_failed'},{status:503});
 const result={claimed:jobs.length,deleted:0,retry:0};
 for(const job of jobs){
  let reason:string|null=null;
  try {
   const {error:remove}=await db.storage.from('photoqa5-private').remove([job.object_key]);
   if(remove) reason='storage_remove_failed';
  } catch {reason='storage_request_failed';}
  const args={p_item:job.item_id,p_attempt:job.attempt,p_error:reason};
  const {data:finished,error:save}=await db.rpc('photoqa5_retention_finish',args);
  if(reason||save||!finished){
   if(!reason) await db.rpc('photoqa5_retention_finish',{...args,p_error:'db_finalize_failed'});
   console.warn(JSON.stringify({item:job.item_id,attempt:job.attempt,reason:reason??'db_finalize_failed'}));
   result.retry++;
  }else result.deleted++;
 }
 return Response.json(result,{status:result.retry?503:200});
});