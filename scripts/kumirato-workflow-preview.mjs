import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isolated} from './kumirato-isolated-preview.mjs';
const replace=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Unexpected workflow source: '+a.slice(0,70));return s.replace(a,()=>b)};
export function renderWorkflow(source,publishable,users){
 if(!/^sb_publishable_[A-Za-z0-9_-]{10,120}$/.test(publishable))throw Error('Staging publishable key required');
 if(!Array.isArray(users)||users.length<2||users.length>8||new Set(users).size!==users.length||users.some(x=>!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x)))throw Error('Explicit synthetic user IDs required');
 let s=source;
 const conn=s.match(/^const supabase=createClient\('https:\/\/yzlxcfncdtojajlhihap\.supabase\.co','sb_publishable_[A-Za-z0-9_-]+'[^\n]+$/m);
 if(!conn)throw Error('Unknown source endpoint');
 s=replace(s,conn[0],`if(location.origin!==${JSON.stringify(isolated.origin)})throw Error('Local review only');\nconst reviewUsers=new Set(${JSON.stringify(users)});\nconst supabase=createClient(${JSON.stringify(isolated.endpoint)},${JSON.stringify(publishable)},{auth:{persistSession:true,autoRefreshToken:true}});`);
 s=s.replaceAll('トビタ店舗設備','KUMIRATO テスト企業');
 s=replace(s,"const pushEndpoint='https://yzlxcfncdtojajlhihap.supabase.co/functions/v1/tobita-match-push';","const pushEndpoint='';");
 s=replace(s,"async function registerPush({interactive=false}={}){","async function registerPush({interactive=false}={}){return; /* review disables push */");
 s=replace(s,"async function unregisterPush(){","async function unregisterPush(){return;");
 s=replace(s,"if('serviceWorker' in navigator){window.addEventListener('load',()=>navigator.serviceWorker.register('./sw.js').catch(()=>{}))}","/* No service worker in review */");
 // Never activate the legacy single-company administrator or read singleton branding.
 const legacy=s.split('\n').find(x=>x.includes("tobita_match_activate_admin"));
 if(!legacy)throw Error('Legacy activation not found');
 s=replace(s,legacy,'');
 s=replace(s,"async function start(){lastNoticeIds=null;await loadBrand();","async function start(){lastNoticeIds=null;");
 s=replace(s,"if(!user){member=null;channel?.unsubscribe();channel=null;render();return}","if(!user||!reviewUsers.has(user.id)){member=null;channel?.unsubscribe();channel=null;render();note('テスト専用アカウントのみ利用できます。',true);return}");
 s=replace(s,"member=data;render();registerPush().catch(e=>console.warn('通知の自動登録を確認できませんでした',e));await loadBrand();await refresh();channel?.unsubscribe();", "member=data;await refresh();if(!member)return;channel?.unsubscribe();");
 s=replace(s,"}catch(e){note('同期に失敗しました：'+e.message,true)}finally{loading=false}","}catch(e){member=null;workers=[];availability=[];requests=[];events=[];selected.clear();channel?.unsubscribe();channel=null;render();note('同期に失敗しました：'+e.message,true)}finally{loading=false}");
 s=replace(s," const base=member.role==='admin'?", " const current=await supabase.auth.getUser();\n if(current.error||current.data?.user?.id!==member.user_id||!reviewUsers.has(member.user_id))throw Error('テスト認証を確認できません。');\n const access=await supabase.rpc('orxelia_partner_link_allowed',{p_owner:member.owner_id});\n if(access.error||access.data!==true){member=null;workers=[];availability=[];requests=[];events=[];selected.clear();channel?.unsubscribe();channel=null;render();note('利用可能な契約を確認できません。',true);return;}\n const base=member.role==='admin'?");
 s=replace(s,"if(!user){note('アカウントを作成するか、ログインしてください',true);return}","if(!user||!reviewUsers.has(user.id)){note('登録済みテストアカウントでログインしてください',true);return}");
 s=replace(s,"fetchPaged(()=>supabase.from('tobita_match_attendance').select('*').order('request_id',{ascending:true}),'request_id')","Promise.resolve({data:[],error:null})");
 s=replace(s,"+attendanceAction(r)+"," +''+");
 s=replace(s," renderWorkReport();\n}"," /* no attendance reporting in review */\n}");
 s=replace(s,"$('attendanceForm').onsubmit=async e=>{","$('attendanceForm').onsubmit=async e=>{e.preventDefault();return;");
 s=replace(s,"$('inviteSignupBtn').onclick=async()=>{","$('inviteSignupBtn').onclick=async()=>{note('事前登録済みテストアカウントのみ利用可能です。',true);return;");
 s=replace(s,"$('saveCompanyBrand').addEventListener('click',async()=>{","$('saveCompanyBrand').addEventListener('click',async()=>{return;");
 s=replace(s,"</head>","<style>#openWorkReport,#workReport,#attendanceEditor,#toggleBrandSettings,#brandSettings,#enableNotifications,#inviteSignupBtn{display:none!important}</style></head>");
 s=replace(s,"<body>","<body><p role=\"note\" style=\"padding:12px;background:#fff2d0\">KUMIRATO 隔離試験専用・架空データのみ</p>");
 if(s.includes('yzlxcfncdtojajlhihap')||s.includes('tobita_match_activate_admin'))throw Error('Legacy connection remains');
 return s;
}
async function main(){
 const out=resolve(process.argv[2]||'.');
 if(!out.startsWith('/tmp/kumirato-workflow-'))throw Error('Use fresh /tmp/kumirato-workflow-*');
 const root=fileURLToPath(new URL('..',import.meta.url));
 const dir='experiments/tobita-partner-schedule';
 const read=p=>readFile(join(root,p),'utf8');
 const html=renderWorkflow(await read(dir+'/app.html'),process.env.KUMIRATO_STAGING_PUBLISHABLE_KEY,JSON.parse(process.env.KUMIRATO_REVIEW_USER_IDS||'[]'));
 await mkdir(out,{recursive:false,mode:0o700});
 for(const [p,data] of [['products/partner-link/workflow.html',html],['products/partner-link/practical-core.js',await read(dir+'/practical-core.js')],['products/partner-link/icon.svg',await read(dir+'/icon.svg')]]){
  const f=join(out,p);await mkdir(resolve(f,'..'),{recursive:true});await writeFile(f,data,{flag:'wx',mode:0o600});
 }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))await main();
