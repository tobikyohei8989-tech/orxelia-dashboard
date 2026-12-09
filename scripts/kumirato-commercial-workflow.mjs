// Build-time candidate only: does not deploy, configure or enable sales.
import {renderWorkflow} from './kumirato-workflow-preview.mjs';
import {isolated} from './kumirato-isolated-preview.mjs';
const fixtures=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
const oldProject='yzlxcfncdtojajlhihap';
const once=(s,a,b)=>{if(s.split(a).length!==2)throw Error('Candidate source mismatch');return s.replace(a,()=>b)};
export function renderCommercialWorkflow(source,{endpoint,publishable,origin}={}){
 const u=new URL(endpoint),o=new URL(origin);
 if(u.protocol!=='https:'||u.origin!==endpoint||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(endpoint)||endpoint.includes(oldProject))throw Error('Dedicated Supabase project required');
 if(o.protocol!=='https:'||o.origin!==origin||o.username||o.password)throw Error('Explicit approved HTTPS origin required');
 let html=renderWorkflow(source,publishable,fixtures);
 html=once(html,'if(location.origin!=='+JSON.stringify(isolated.origin)+")throw Error('Local review only');",'if(location.origin!=='+JSON.stringify(origin)+")throw Error('Configured commercial origin only');");
 html=once(html,'const reviewUsers=new Set('+JSON.stringify(fixtures)+');','');
 html=once(html,JSON.stringify(isolated.endpoint),JSON.stringify(endpoint));
 if(html.split('if(!user||!reviewUsers.has(user.id))').length!==3)throw Error('Candidate user guard mismatch');
 html=html.replaceAll('if(!user||!reviewUsers.has(user.id))','if(!user)');
 html=once(html,'||!reviewUsers.has(member.user_id)','');
 html=once(html,"supabase.rpc('orxelia_partner_link_allowed'","supabase.rpc('orxelia_kumirato_workflow_allowed'");
 html=once(html,"note('テスト専用アカウントのみ利用できます。',true);","note('ログインしてください。',true);");
 html=once(html,"note('登録済みテストアカウントでログインしてください',true);","note('ログインして招待登録を完了してください。',true);");
 html=once(html,'KUMIRATO 隔離試験専用・架空データのみ','KUMIRATO 商用候補・公開承認前');
 html=once(html,"note('事前登録済みテストアカウントのみ利用可能です。',true);return;",'');
 html=once(html,'#enableNotifications,#inviteSignupBtn','#enableNotifications');
 html=html.replaceAll('KUMIRATO テスト企業','企業名未設定');
 if(html.includes(oldProject)||html.includes('reviewUsers')||html.includes('tobita_match_activate_admin'))throw Error('Unsafe legacy route');
 return html;
}
