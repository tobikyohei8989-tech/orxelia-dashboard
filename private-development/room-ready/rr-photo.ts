// Staging only. Reauthorize the caller before each fixed-bucket read.
const base = Deno.env.get('SUPABASE_URL')!
const cors = {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'apikey,authorization,content-type','Cache-Control':'private, no-store'}
const fail = (status:number) => new Response(null,{status,headers:cors})
Deno.serve(async req=>{
  if(req.method==='OPTIONS') return fail(204)
  const auth=req.headers.get('Authorization') || ''
  if(!auth.startsWith('Bearer ')) return fail(401)
  const url=new URL(req.url)
  const path=url.searchParams.get('path') || ''
  if(!/^[a-f0-9-]{36}\/[a-f0-9-]{36}\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}\.(jpg|png|webp)$/.test(path)) return fail(400)
  const headers={Authorization:auth,apikey:Deno.env.get('SUPABASE_ANON_KEY')!}
  const allowed=await fetch(base+'/rest/v1/rpc/rr_photo_allowed',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({path})})
  if(!allowed.ok || await allowed.json()!==true) return fail(403)
  // Bind the short-lived URL to the current bearer; never return the underlying Storage capability.
  const bytes=new TextEncoder()
  const key=await crypto.subtle.importKey('raw',bytes.encode(Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
  const exp=req.method==='POST'? Date.now()+15000:Number(url.searchParams.get('exp'))
  const input=bytes.encode(JSON.stringify(['rr-photo',path,exp,auth]))
  if(req.method==='POST'){
    const mac=btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC',key,input))))
    const query=new URLSearchParams({path,exp:String(exp),mac})
    return Response.json({url:'/functions/v1/rr-photo?'+query},{headers:cors})
  }
  if(req.method!=='GET'||!(exp>Date.now())) return fail(403)
  try{
    const mac=Uint8Array.from(atob(url.searchParams.get('mac')||''),c=>c.charCodeAt(0))
    if(!await crypto.subtle.verify('HMAC',key,mac,input)) return fail(403)
  }catch{return fail(403)}
  const secret=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const photo=await fetch(base+'/storage/v1/object/authenticated/room-ready-photos/'+path+'?v='+crypto.randomUUID(),{headers:{apikey:secret,Authorization:'Bearer '+secret}})
  if(!photo.ok) return fail(403)
  return new Response(photo.body,{headers:{...cors,'Content-Type':photo.headers.get('Content-Type')||'application/octet-stream','X-Content-Type-Options':'nosniff'}})
})
