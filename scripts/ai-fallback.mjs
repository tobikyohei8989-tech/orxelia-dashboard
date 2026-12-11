// Use only the already configured providers. Never enable paid inference here.
export function createFallback({env=process.env,request=fetch}={}) {
 let cooldown=0;
 return async function infer(prompt,max=5500,images=[]) {
  const failures=[];
  const providers=[
   {name:'Gemini',key:env.GEMINI_API_KEY,run:async()=>{
    const r=await request('https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-lite-latest:generateContent',{method:'POST',headers:{'x-goog-api-key':env.GEMINI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({contents:[{parts:[{text:prompt},...images.map(data=>({inlineData:{mimeType:'image/png',data:data.toString('base64')}}))]}],generationConfig:{temperature:0.2,maxOutputTokens:max}}),signal:AbortSignal.timeout(45000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    const j=await r.json(),c=j.candidates?.[0];
    if(c?.finishReason!=='STOP')throw Error('Incomplete response');
    return c.content?.parts?.map(p=>p.text||'').join('');
   }},
   {name:'GitHub Models',key:env.GITHUB_TOKEN,run:async()=>{
    const content=images.length?[{type:'text',text:prompt},...images.map(data=>({type:'image_url',image_url:{url:'data:image/png;base64,'+data.toString('base64')}}))]:prompt;
    const r=await request('https://models.github.ai/inference/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,'Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},body:JSON.stringify({model:env.ORXELIA_MODEL||'openai/gpt-4.1-mini',messages:[{role:'user',content}],temperature:0.2,max_tokens:Math.min(max,8000)}),signal:AbortSignal.timeout(60000)});
    if(!r.ok)throw Error('HTTP '+r.status);
    const c=(await r.json()).choices?.[0];
    if(c?.finish_reason!=='stop')throw Error('Incomplete response');
    return c.message?.content;
   }}
  ];
  for(const p of providers){
   if(!p.key||(p.name==='Gemini'&&Date.now()<cooldown))continue;
   try{const result=await p.run();if(typeof result!=='string'||!result.trim())throw Error('Empty response');console.log('AI provider succeeded:',p.name);return result;}
   catch(e){failures.push(p.name+': '+e.message);if(p.name==='Gemini')cooldown=Date.now()+15*60*1000;}
  }
  throw Error('AI providers unavailable: '+(failures.join('; ')||'no configured provider available'));
 };
}
export const infer=createFallback();
