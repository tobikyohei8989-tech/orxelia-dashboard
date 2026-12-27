import webpush from "npm:web-push@3.6.7";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization,apikey,content-type","Content-Type":"application/json"};

// Only explicitly operational types may have no proposal. Never bypass a supplied link.
const operationalTypes = new Set(["system_maintenance", "service_incident"]);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

Deno.serve(async req=>{
 if(req.method==="OPTIONS")return new Response("",{headers:cors});
 const url=new URL(req.url);
 const publicKey=Deno.env.get("ORXELIA_VAPID_PUBLIC_KEY");
 const privateKey=Deno.env.get("ORXELIA_VAPID_PRIVATE_KEY");
 if(url.searchParams.get("action")==="public-key")return new Response(JSON.stringify(publicKey?{publicKey}:{error:"VAPID key not configured"}),{status:publicKey?200:503,headers:cors});
 if(req.method!=="POST")return new Response(JSON.stringify({error:"Method not allowed"}),{status:405,headers:cors});
 const secret=Deno.env.get("ORXELIA_PUSH_DISPATCH_SECRET");
 if(!secret||req.headers.get("x-dispatch-secret")!==secret)return new Response(JSON.stringify({error:"Unauthorized"}),{status:401,headers:cors});
 const supabaseUrl=Deno.env.get("SUPABASE_URL");
 const serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!publicKey||!privateKey||!supabaseUrl||!serviceKey)return new Response(JSON.stringify({error:"Push not configured"}),{status:503,headers:cors});
 webpush.setVapidDetails("https://tobikyohei8989-tech.github.io",publicKey,privateKey);
 const apiHeaders={apikey:serviceKey,Authorization:"Bearer "+serviceKey};
 const eventsRes=await fetch(supabaseUrl+"/rest/v1/orxelia_important_events?select=id,owner_id,proposal_id,event_type,event_key,title,created_at&event_type=not.eq.test_delivery&order=id.desc&limit=100",{headers:apiHeaders});
 if(!eventsRes.ok)return new Response(JSON.stringify({error:"Event query failed"}),{status:502,headers:cors});
 let sent=0,failed=0,held=0,suppressed=0;
 for(const event of await eventsRes.json()){
  const operational = operationalTypes.has(event.event_type) && event.proposal_id == null;
  if (!uuid.test(event.owner_id) || (!operational && !uuid.test(event.proposal_id))) {
    held++;
    continue;
  }
  const subscriptionsRes=await fetch(supabaseUrl+"/rest/v1/orxelia_push_subscriptions?select=id,endpoint,p256dh,auth_secret,created_at&owner_id=eq."+encodeURIComponent(event.owner_id),{headers:apiHeaders});
  if(!subscriptionsRes.ok){failed++;continue}
  for(const sub of await subscriptionsRes.json()){
   if(new Date(event.created_at).getTime()<new Date(sub.created_at).getTime())continue;
   const done=await fetch(supabaseUrl+"/rest/v1/orxelia_push_delivery?select=event_id&event_id=eq."+event.id+"&subscription_id=eq."+sub.id,{headers:apiHeaders});
   if(!done.ok){failed++;continue}
   if((await done.json()).length)continue;
   try{
    // Read again per subscription, after the delivery check, not when the event was created.
    let proposalFields = {};
    if (!operational) {
      const params = new URLSearchParams({
        select:"id,owner_id,status,brief", id:"eq."+event.proposal_id,
        owner_id:"eq."+event.owner_id, limit:"2"
      });
      try {
        const response = await fetch(supabaseUrl+"/rest/v1/orxelia_proposals?"+params,
          {headers:apiHeaders, cache:"no-store"});
        if (!response.ok) { held++; continue; }
        const rows = await response.json();
        const p = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
        if (!p || p.id !== event.proposal_id || p.owner_id !== event.owner_id ||
            typeof p.status !== "string" || !p.status.trim() ||
            !p.brief || typeof p.brief !== "object" || Array.isArray(p.brief)) {
          held++;
          continue;
        }
        if (p.status === "rejected" || p.brief.dashboard_deleted_at != null) {
          suppressed++;
          continue;
        }
        proposalFields = {proposal_id:p.id, status:p.status};
      } catch {
        held++;
        continue;
      }
    }
    await webpush.sendNotification({endpoint:sub.endpoint,keys:{p256dh:sub.p256dh,auth:sub.auth_secret}},JSON.stringify({title:"ORXELIA 重要更新",body:event.title+"："+event.event_type,event_key:event.event_key,...proposalFields}));
    const stored=await fetch(supabaseUrl+"/rest/v1/orxelia_push_delivery",{method:"POST",headers:{...apiHeaders,"Content-Type":"application/json",Prefer:"resolution=ignore-duplicates"},body:JSON.stringify({event_id:event.id,subscription_id:sub.id})});
    if(!stored.ok)throw Error("Delivery log failed");
    sent++;
   }catch{failed++;console.error("Push failed",event.id,sub.id)}
  }
 }
 return new Response(JSON.stringify({sent,failed,held,suppressed}),{headers:cors});
});
