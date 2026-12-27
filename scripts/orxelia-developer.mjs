import {salesAssets} from '../templates/sales/phase3.mjs';
import {qualityBrief,checkPrototypeQuality} from './prototype-quality.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const base = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const gh = process.env.GITHUB_TOKEN;
const model = process.env.ORXELIA_MODEL || 'openai/gpt-4.1-mini';
if (!base || !key || !gh) throw new Error('Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY or GITHUB_TOKEN');
const expectedProject = 'yzlxcfncdtojajlhihap';
let actualProject;
try { actualProject = new URL(base).hostname.split('.')[0]; }
catch { throw new Error('SUPABASE_URL is not a valid URL'); }
if (actualProject !== expectedProject) throw new Error('Supabase project mismatch: expected '+expectedProject+', configured '+actualProject+'. Check ORXELIA_SUPABASE_URL in GitHub Actions secrets.');
const keyKind = key.startsWith('sb_secret_') ? 'secret' : key.startsWith('eyJ') ? 'legacy-jwt' : key.startsWith('sb_publishable_') ? 'publishable' : 'unknown';
console.log('Supabase target verified:',actualProject,'key type:',keyKind);
if (keyKind === 'publishable') throw new Error('ORXELIA_SUPABASE_SERVICE_ROLE_KEY is a publishable key, not a server-side secret key');
const headers = {apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'};
const rest = async (resource,options={}) => {
 const r=await fetch(base.replace(/\/$/,'')+'/rest/v1/'+resource,{...options,headers:{...headers,...options.headers}});
 if(!r.ok) throw new Error('Supabase '+r.status+': '+(await r.text()).slice(0,400));
 return r.status===204?null:r.json();
};
const modelCall=async (messages,{geminiOnly=false}={}) => {
 const attempts=[];
 const providers=[];
 if(process.env.GEMINI_API_KEY){
  const token=process.env.GEMINI_API_KEY;
  let names=['gemini-flash-lite-latest','gemini-3.8-flash'];
  try{
   const r=await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',{headers:{'x-goog-api-key':token},signal:AbortSignal.timeout(15000)});
   if(r.ok){
    const j=await r.json();
    const available=(j.models||[]).filter(m=>m.supportedGenerationMethods?.includes('generateContent')).map(m=>m.name.replace(/^models\//,''));
    names=[...new Set([...['gemini-flash-lite-latest','gemini-3.5-flash-lite','gemini-3.8-flash','gemini-3-flash'].filter(n=>available.includes(n)),...available.filter(n=>/flash/i.test(n)&&!/tts|image|live|audio/i.test(n)).slice(0,6)])].slice(0,7);
   }
  }catch(e){console.log('Gemini model discovery unavailable:',e.name)}
  for(const name of names)providers.push({name:'Gemini '+name,url:'https://generativelanguage.googleapis.com/v1beta/models/'+name+':generateContent',token,body:{systemInstruction:{parts:[{text:messages.find(m=>m.role==='system')?.content||'Generate working HTML.'}]},contents:[{role:'user',parts:[{text:messages.filter(m=>m.role!=='system').map(m=>m.role+': '+m.content).join('\\n\\n')}]}],generationConfig:{temperature:0.2,maxOutputTokens:16384}}});
 }
 if(!geminiOnly)providers.push({name:'GitHub Models',url:'https://models.github.ai/inference/chat/completions',token:gh,body:{model,messages,temperature:0.2,max_tokens:8000}});
 for(const p of providers){
  try{
   const headers=p.name.startsWith('Gemini ')?{'x-goog-api-key':p.token,'Content-Type':'application/json'}:{Authorization:'Bearer '+p.token,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'};
   let j;let status;
   for(let attempt=1;attempt<=4;attempt++){
    let r;
    try{r=await fetch(p.url,{method:'POST',headers,body:JSON.stringify(p.body),signal:AbortSignal.timeout(45000)})}
    catch(e){
     if((e.name==='TimeoutError'||e.name==='AbortError'||e instanceof TypeError)&&attempt<4){console.log('Transient '+p.name+' network/timeout; retry '+attempt+'/3');await new Promise(resolve=>setTimeout(resolve,1500*2**(attempt-1)));continue}
     throw e;
    }
    status=r.status;
    const raw=await r.text();
    try{j=JSON.parse(raw)}catch{throw new Error('Non-JSON response (HTTP '+r.status+', type '+(r.headers.get('content-type')||'unknown')+', sample '+JSON.stringify(raw.slice(0,60))+')')}
    if(r.ok)break;
    if([429,500,502,503,504].includes(r.status)&&attempt<4){console.log('Transient '+p.name+' HTTP '+r.status+'; retry '+attempt+'/3');await new Promise(resolve=>setTimeout(resolve,1500*2**(attempt-1)));continue}
    throw new Error('HTTP '+r.status+': '+JSON.stringify(j.error?.message||j).slice(0,200));
   }
   const content=p.name.startsWith('Gemini ')?j.candidates?.[0]?.content?.parts?.map(x=>x.text||'').join(''):j.choices?.[0]?.message?.content;
   if(typeof content!=='string'||!content.trim())throw new Error('No generated text in response');
   if(p.name.startsWith('Gemini ') && j.candidates?.[0]?.finishReason==='MAX_TOKENS')throw new Error('Output truncated by model token limit');
   console.log('AI provider succeeded:',p.name);return content;
  }catch(e){attempts.push(p.name+': '+String(e).slice(0,220));console.error('AI provider failed:',p.name,String(e).slice(0,220))}
 }
 throw new Error('All configured AI providers failed: '+attempts.join(' | '));
};
// Gemini acts as an independent UI reviewer. The implementation model then applies its feedback.
// Review is advisory: never treat a model's opinion as a passing browser test.
const reviewDesign=async (html,brief)=>{
 if(!process.env.GEMINI_API_KEY)return {status:'skipped',reason:'Gemini API key unavailable'};
 const prompt='You are ORXELIA UI/UX design reviewer. Review the following Japanese mobile-first HTML prototype against this project brief. Give concise actionable feedback only; do not rewrite code. Check iPhone layout, hierarchy, legibility, accessible labels, touch targets, status clarity, empty state, and whether all core functions remain discoverable. Do not invent tests or claim features work. Reply in Japanese with at most 6 specific recommendations.\\nBRIEF:\\n'+brief+'\\nHTML:\\n'+html.slice(0,30000);
 try{
  const feedback=(await modelCall([{role:'system',content:'You are a critical, independent UI/UX reviewer. Return plain Japanese review text, not HTML.'},{role:'user',content:prompt}],{geminiOnly:true})).trim().slice(0,2400);
  return feedback?{status:'reviewed',feedback}:{status:'failed',reason:'Empty feedback'};
 }catch(e){console.error('Design review unavailable:',String(e).slice(0,180));return {status:'failed',reason:String(e).slice(0,180)}}
};
const parseHTML=text=>{const match=text.match(/\`\`\`(?:html)?\s*([\s\S]*?)\`\`\`/i);return (match?match[1]:text).trim()};
const safeFile = async (html,dir) => {
 if(!/^<!doctype html>|^<html[\s>]/i.test(html)) throw new Error('AI did not return HTML');
 if(/<script[^>]+src=|<iframe|fetch\s*\(|XMLHttpRequest|<form[^>]+action=|document\.cookie|localStorage\.getItem\s*\(\s*['"](?:token|secret)/i.test(html)) throw new Error('Potential external dependency or unsafe code');
 await fs.mkdir(dir,{recursive:true});await fs.writeFile(path.join(dir,'index.html'),html);
};
const testHTML=async dir=>{
 const browser=await chromium.launch({headless:true});const errors=[];let result;
 try {
 const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',req=>{if(!req.url().startsWith('file:')&&!req.url().startsWith('data:'))errors.push('External request: '+req.url())});
 await page.goto('file://'+path.resolve(dir,'index.html'),{waitUntil:'load'});
 const text=(await page.locator('body').innerText()).trim();
 if(text.length<35)errors.push('Blank or incomplete UI');
 const controls=await page.locator('button,input,textarea,select').count();
 if(!controls)errors.push('No interactive controls');
 const inputs=page.locator('input:not([type=hidden]):not([type=file]),textarea');
 if(await inputs.count()) {const first=inputs.first(); const type=await first.getAttribute('type'); await first.fill(type==='number'?'12':'ORXELIA テスト').catch(e=>errors.push('Input interaction: '+e.message.slice(0,130)));}
 if(await page.locator('button').count()) {await page.locator('button').first().click({timeout:3000}).catch(e=>errors.push('Button interaction: '+e.message.slice(0,130)));}
 await page.waitForTimeout(250);
 if((await page.title()).includes('空調試運転メモ')){
  try{
   await page.locator('#site').fill('テスト現場');
   await page.locator('#unit').fill('室内機A');
   await page.locator('#intake').fill('27');
   await page.locator('#outlet').fill('15');
   await page.locator('#speed').fill('2.5');
   await page.locator('#recordForm button[type=submit]').click();
   if(!(await page.locator('#count').innerText()).includes('1'))errors.push('Save did not increase record count');
   if(!(await page.locator('#result').innerText()).includes('12'))errors.push('Temperature difference calculation failed');
   await page.reload();
   if(!(await page.locator('#count').innerText()).includes('1'))errors.push('Persistence after reload failed');
   const downloadPromise=page.waitForEvent('download',{timeout:5000});
   await page.locator('#csv').click();
   const download=await downloadPromise;
   if(!download.suggestedFilename().endsWith('.csv'))errors.push('CSV filename missing');
   await page.locator('#rows button[data-id]').first().click();
   if(!(await page.locator('#count').innerText()).includes('0'))errors.push('Delete failed');
  }catch(e){errors.push('HVAC functional tests: '+e.message.slice(0,180))}
 }
 result={passed:errors.length===0,errors,controls,bodyLength:text.length,checks:['page load','mobile viewport','basic input','button click','javascript errors','external requests',...(text.includes('空調試運転メモ')?['HVAC save','temperature difference','reload persistence','CSV download','delete']:[])]};
 }finally{await browser.close();}
 return result;
};
// A legacy job must never be matched to a proposal by date or title alone.
class JobHeld extends Error {}
const eq = value => 'eq.' + encodeURIComponent(value);
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function requireProposal(job) {
  let rows;
  try {
    rows = await rest('orxelia_proposals?select=id,owner_id,status,adoption_review_id,approved_at,title,brief&id=' + eq(job.proposal_id)
      + '&owner_id=' + eq(job.owner_id) + '&limit=2');
  } catch {
    throw new JobHeld('Proposal lookup unavailable');
  }
  const row = Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  if (!row || row.id !== job.proposal_id || row.owner_id !== job.owner_id ||
      typeof row.status !== 'string' || !row.status.trim()) {
    throw new JobHeld('Proposal link not verified');
  }
  if (row.status === 'rejected') throw new JobHeld('Proposal rejected');
  if (row.brief?.dashboard_deleted_at != null) throw new JobHeld('Proposal archived');
  return row;
}

async function selectJob() {
  let jobs;
  try {
    jobs = await rest('orxelia_development_jobs?select=owner_id,report_date,project,status,created_at,proposal_id'
      + '&proposal_id=not.is.null&status=in.(queued,running)&order=created_at.asc&limit=100');
  } catch (error) {
    // Older schemas may not have the foreign key column yet.
    if (/42703|PGRST204/.test(error.message) && /proposal_id/.test(error.message)) {
      throw new JobHeld('Job schema lacks proposal_id');
    }
    throw error;
  }
  for (const job of jobs) {
    if (!['queued','running'].includes(job.status) || !uuid.test(job.proposal_id) ||
        !uuid.test(job.owner_id) || !job.report_date || !job.project) continue;
    const match = 'owner_id=' + eq(job.owner_id) + '&report_date=' + eq(job.report_date)
      + '&project=' + eq(job.project);
    const pipelines = await rest('orxelia_pipeline?select=project,summary,phase&' + match + '&limit=2');
    if (pipelines.length !== 1 || pipelines[0].project !== job.project ||
        !['development_requested','development_running'].includes(pipelines[0].phase)) continue;
    try {
      const source = await requireProposal(job);
      return {job, pipeline:pipelines[0], match, source};
    } catch (error) {
      if (!(error instanceof JobHeld)) throw error;
      console.warn('Skipping job:', error.message);
    }
  }
}

async function develop() {
 const selected = await selectJob();
 if (!selected) { console.log('No verified development job; skipping'); return; }
 const {job, pipeline, match} = selected;
 const initialReview = selected.source.adoption_review_id;
 const initialLicense = JSON.stringify(selected.source.brief?.license_request);
 const check = async () => {
   const refreshed = await requireProposal(job);
   // Recheck at every save, including the PATCH after the review lookup.
   if ((refreshed.adoption_review_id ?? null) !== (initialReview ?? null)) {
     throw new JobHeld('review_id_changed');
   }
   if (JSON.stringify(refreshed.brief?.license_request) !== initialLicense) {
     throw new JobHeld('license_policy_changed');
   }
   return refreshed;
 };
 const patch = async (table, data) => {
   const isJob = table === 'orxelia_development_jobs';
   const filter = isJob
     ? match + '&proposal_id=' + eq(job.proposal_id) + '&status=' + eq(job.status)
     : match + '&phase=' + eq(pipeline.phase);
   await check();
   const changed = await rest(table + '?' + filter, {
     method:'PATCH', headers:{Prefer:'return=representation'}, body:JSON.stringify(data)
   });
   if (!Array.isArray(changed) || changed.length !== 1) throw new JobHeld('Work item changed');
   if (isJob) job.status = data.status;
   else pipeline.phase = data.phase;
 };
 await patch('orxelia_development_jobs',{status:'running',updated_at:new Date().toISOString()});
 await patch('orxelia_pipeline',{phase:'development_running',updated_at:new Date().toISOString()});
const dir=path.resolve('build/orxelia-job');let last={passed:false,errors:['Not run']};let html='';let generationMethod='ai_generated';let designReview={status:'not_run'};let designRevision='not_run';let submissionQuality=null;
try {
 const brief='Project: '+job.project+'\\nSummary: '+pipeline.summary;
 const designBrief=qualityBrief+'\nDesign direction: ORXELIA clean Japanese iPhone UI. White/light gray background, clear blue gradient KPI summary, large legible totals, rounded white record cards, status pills, bottom navigation (Home, Records, Add), generous tap targets, high contrast, accessible labels. Prioritize clarity over decoration. Keep all data handling and legal disclaimers functional; never invent approval or payment status. Responsive and dependency-free.';
 console.log('Design guidance enabled: ORXELIA mobile-first reference style.');
 let messages=[
 {role:'system',content:'Create a fully functional Japanese, mobile-first single-file HTML application. Output ONLY HTML. No network calls, external scripts, fonts, libraries, iframe, forms submitting to external URLs, credentials or paid APIs. Use browser localStorage for persistence. Include accessible controls, input validation, meaningful functionality, and on-page explanation that this is a prototype, not production.'},
 {role:'user',content:brief+'\n'+designBrief+'\nImplement a minimal functional prototype with real working interactions. Do not invent external integration.'}
 ];
 for(let attempt=1;attempt<=3;attempt++){
  try { html=parseHTML(await modelCall(messages)); }
  catch(modelError) {
   console.error('AI inference unavailable:',String(modelError).slice(0,450));
   if(attempt!==1 || !/空調試運転メモ/.test(job.project)) throw modelError;
   html=await fs.readFile(path.resolve('scripts/templates/hvac-trial.html'),'utf8');
   generationMethod='verified_template_fallback';
   console.log('Using explicit offline template fallback; this is NOT AI-generated.');
  }
  // Two-agent design loop: generation -> independent Gemini design review -> revised implementation.
  // Limit to one review and one revision per job to control cost and latency.
  if(attempt===1 && generationMethod==='ai_generated'){
   designReview=await reviewDesign(html,brief+'\\n'+designBrief);
   if(designReview.status==='reviewed'){
    const original=html;
    try{
     const revised=parseHTML(await modelCall([
      {role:'system',content:'You are ORXELIA implementation engineer. Output ONLY complete self-contained HTML. Preserve all functional interactions, localStorage, input validation and legal notices. No network calls or dependencies.'},
      {role:'user',content:'Revise this app based on independent UI review. Preserve working features and prioritize readability.\\nPROJECT: '+brief+'\\nREVIEW:\\n'+designReview.feedback+'\\nORIGINAL HTML:\\n'+original}
     ]));
     await check();
     await safeFile(revised,dir);
     const revisedTest=await testHTML(dir);
     if(revisedTest.passed){html=revised;last=revisedTest;designRevision='accepted_browser_test_passed';console.log('Design revision accepted after browser test')}
     else{designRevision='rejected_browser_test_failed';console.log('Design revision rejected:',JSON.stringify(revisedTest.errors));html=original}
    }catch(e){if(e instanceof JobHeld)throw e;designRevision='failed';console.log('Design revision failed:',String(e).slice(0,200));html=original}
   }
  }
  await check();
  await safeFile(html,dir);last=await testHTML(dir);
  if(last.passed){
   await check();
   submissionQuality=await checkPrototypeQuality(html,{artifactDir:'build/prototype-quality/legacy-attempt-'+attempt});
   if(!submissionQuality.passed)last={...last,passed:false,errors:[...last.errors,...submissionQuality.errors]};
  }
  console.log('Attempt '+attempt,JSON.stringify(last));
  if(last.passed)break;
  if(generationMethod==='verified_template_fallback')throw new Error('Offline template failed browser test: '+JSON.stringify(last.errors));
  messages=[...messages,{role:'assistant',content:html},{role:'user',content:'Fix these test failures, return entire corrected HTML: '+JSON.stringify(last.errors)}];
 }
 let draft = null;
 if (last.passed && initialReview) {
   const refreshed = await check();
   draft = await salesAssets(refreshed,html,rest);
 }
 const deliverables=[
 {type:'prototype',title:!last.passed?'品質基準未達（未提出）':generationMethod==='ai_generated'?'AI生成試作品（非公開HTML）':'既存テンプレートによる動作試作（AI生成ではありません）',generationMethod,status:last.passed?'generated_tested':'quality_blocked',...(last.passed?{html}:{}),generatedAt:new Date().toISOString()},
 {type:'submission_quality',title:'提出前の画面・主要操作検証',status:submissionQuality?.passed?'passed':'failed',results:submissionQuality},
 {type:'functional_test',title:'ブラウザ自動スモークテスト',status:last.passed?'passed':'failed',results:last},
 {type:'design_review',title:'Geminiデザインレビュー・修正結果',status:designReview.status,feedback:designReview.feedback||null,revision:designRevision,reviewedAt:new Date().toISOString()},
 {type:'sales_assets',title:'販売ページ・決済・解約・法務',status:draft?.status||'not_started',...(draft?{phase3:draft}:{})}
 ];
 await patch('orxelia_pipeline',{phase:last.passed?'development_ready':'development_running',deliverables,updated_at:new Date().toISOString()});
 console.log('Prototype result:',generationMethod,last.passed?'browser_test_passed':'browser_test_failed');
 await patch('orxelia_development_jobs',{status:last.passed?'completed':'failed',updated_at:new Date().toISOString()});
 if(!last.passed)process.exitCode=1;
}catch(e){
 if (e instanceof JobHeld) throw e;
 console.error(e);
 await patch('orxelia_development_jobs',{status:'failed',updated_at:new Date().toISOString()});
 await patch('orxelia_pipeline',{phase:'development_running',deliverables:[{type:'error',title:'自動開発失敗',status:'failed',description:String(e).slice(0,450)}],updated_at:new Date().toISOString()});
 process.exitCode=1;
}

}

try {
  await develop();
} catch (error) {
  if (!(error instanceof JobHeld)) throw error;
  console.warn('Development held:', error.message);
}
