import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {kumiratoSandbox} from './kumirato-sandbox-config.mjs';

export const isolated=Object.freeze({
  endpoint:'https://soqsewhbmvenemviirow.supabase.co',
  origin:'http://127.0.0.1:8765',
  slug:'partner-link-billing-session-review',
  terms:'sandbox-2026-12-08-v1',
});
const pathBase='products/partner-link';
const accountUrl=isolated.origin+'/'+pathBase+'/account.html';

function once(source,from,to){
  const count=typeof from==='string'?source.split(from).length-1:[...source.matchAll(new RegExp(from.source,from.flags+'g'))].length;
  if(count!==1)throw new Error('Preview source changed; inspect before rebuilding.');
  return source.replace(from,()=>to);
}

export function renderIsolated({account,index,sessions,publishable}){
  if(typeof publishable!=='string'||!/^sb_publishable_[A-Za-z0-9_-]{10,120}$/.test(publishable))
    throw new Error('Use only the verified staging project’s publishable key.');
  // Only rewrite the exact checked-in connection; do not guess at a newer layout.
  let accountHtml=once(account,/^const db=createClient\('https:\/\/yzlxcfncdtojajlhihap\.supabase\.co','sb_publishable_[A-Za-z0-9_-]+'\);$/m,
    'const db=createClient('+JSON.stringify(isolated.endpoint)+','+JSON.stringify(publishable)+');');
  accountHtml=once(accountHtml,"db.functions.invoke('partner-link-billing-session',","db.functions.invoke('"+isolated.slug+"',");
  accountHtml=once(accountHtml,"'2026-12-07-draft'",JSON.stringify(isolated.terms));
  accountHtml=once(accountHtml,'<h1>契約・支払情報</h1>','<h1>契約・支払情報：テスト専用</h1><p role="note">架空企業・テスト用の情報だけを入力してください。販売・実決済は行いません。</p>');
  accountHtml=once(accountHtml,'<a href="./">KUMIRATO 商品ページ</a>','<p>KUMIRATO 隔離レビュー</p>');
  accountHtml=once(accountHtml,'href="workflow.html"','href="workflow.html"');
  accountHtml=once(accountHtml,"el('signup').onclick=async()=>","el('signup').hidden=true;\nel('signup').onclick=async()=>");
  accountHtml=once(accountHtml,"const db=createClient(","if (location.origin !== "+JSON.stringify(isolated.origin)+") throw new Error('Local test origin only');\nconst db=createClient(");

  const testIndex=once(index,"const mode=Deno.env.get('PARTNER_LINK_BILLING_MODE')||'';",`const mode=Deno.env.get('PARTNER_LINK_BILLING_MODE')||'';
const terms=Deno.env.get('KUMIRATO_APPROVED_TERMS_VERSION')||'';
const testUser=Deno.env.get('KUMIRATO_REVIEW_TEST_USER_ID')||'';
if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(testUser)||
  mode!=='test'||endpoint!==${JSON.stringify(isolated.endpoint)}||origin!==${JSON.stringify(isolated.origin)}||
  priceId!==${JSON.stringify(kumiratoSandbox.priceId)}||terms!==${JSON.stringify(isolated.terms)}||
  !/^([sr]k)_test_/.test(key)) throw new Error('Review deployment requires the dedicated test environment');`);
  const scopedIndex=testIndex
    .replaceAll("PARTNER_LINK_ORIGIN","KUMIRATO_REVIEW_ORIGIN")
    .replaceAll("PARTNER_LINK_PRICE_ID","KUMIRATO_REVIEW_PRICE_ID")
    .replaceAll("PARTNER_LINK_STRIPE_SECRET_KEY","KUMIRATO_REVIEW_STRIPE_SECRET_KEY")
    .replaceAll("PARTNER_LINK_BILLING_MODE","KUMIRATO_REVIEW_MODE")
    .replaceAll("PARTNER_LINK_BILLING_ENABLED","KUMIRATO_REVIEW_ENABLED")
    .replaceAll("KUMIRATO_APPROVED_TERMS_VERSION","KUMIRATO_REVIEW_TERMS_VERSION");
  const testAuth=once(once(scopedIndex,"const expectedAccount=Deno.env.get('KUMIRATO_STRIPE_ACCOUNT_ID')||'';",`const expectedAccount=${JSON.stringify(kumiratoSandbox.accountId)};`),"if(error || !data.user?.email_confirmed_at) return null;","if(error || !data.user?.email_confirmed_at || data.user.id!==testUser) return null;");
  const guardedIndex=once(testAuth,"const db=createClient(endpoint",`const sandboxPrice=await stripe.prices.retrieve(priceId);
if(sandboxPrice.livemode!==false||sandboxPrice.product!==${JSON.stringify(kumiratoSandbox.productId)}||
   !sandboxPrice.active||sandboxPrice.currency!=='jpy'||sandboxPrice.unit_amount!==3980||
   sandboxPrice.tax_behavior!=='inclusive'||sandboxPrice.recurring?.interval!=='month'||sandboxPrice.recurring?.interval_count!==1)
  throw new Error('Dedicated sandbox price could not be verified');
const db=createClient(endpoint`);
  if(!sessions.includes('consent_collection:{terms_of_service:"required"}')||
     !sessions.includes('/draft/i.test(approvedTermsVersion)')||
     !sessions.includes('consentCheckoutUrl(existing)'))
    throw new Error('Required terms guards not found; inspect candidate.');
  const guardedSessions=once(sessions,'      const url=consentCheckoutUrl(session);','      if (session?.livemode!==false) return Response.json({error:"テスト決済を確認できません。"},{status:503});\n      const url=consentCheckoutUrl(session);');
  const checkedSessions=once(guardedSessions,'        const url=consentCheckoutUrl(existing);','        const url=existing.livemode===false ? consentCheckoutUrl(existing) : null;');
  const html=(title,body)=>'<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="robots" content="noindex"><title>'+title+'</title><h1>'+title+'</h1>'+body+'</html>';
  return {
    ['site/'+pathBase+'/account.html']:accountHtml,
    ['site/'+pathBase+'/legal.html']:html('KUMIRATO テスト専用条件','<p>版：'+isolated.terms+'</p><p>動作確認だけを目的とし、実契約・実決済を成立させません。実在する企業・氏名・決済情報は入力しないでください。</p><p>月額3,980円（税込）・対象者30日試用の表示は模擬です。解約はテストの契約管理画面から確認します。</p>'),
    ['site/'+pathBase+'/workflow.html']:html('業務フローの試験は別途必要','<p>ここは契約画面の試験用です。カレンダー・招待・打診・承諾は、専用の隔離版で確認するまで本番アプリへ遷移しません。</p><a href="account.html">契約画面に戻る</a>'),
    ['edge/'+isolated.slug+'/index.ts']:guardedIndex,
    ['edge/'+isolated.slug+'/sessions.mjs']:checkedSessions,
    'preview.json':JSON.stringify({...isolated,accountUrl},null,2)+'\n',
  };
}

async function main(){
 const cwd=resolve(fileURLToPath(new URL('..',import.meta.url)));
 const output=process.argv[2];
 if(!output||!resolve(output).startsWith('/tmp/kumirato-review-'))throw new Error('Provide a fresh /tmp/kumirato-review-* destination, not a deploy directory.');
 const read=p=>readFile(join(cwd,p),'utf8');
 const sources=await Promise.all([read(pathBase+'/account.html'),read('supabase/review/kumirato-billing-session/index.ts'),read('supabase/review/kumirato-billing-session/sessions.mjs')]);
 const files=renderIsolated({account:sources[0],index:sources[1],sessions:sources[2],publishable:process.env.KUMIRATO_STAGING_PUBLISHABLE_KEY});
 await mkdir(output,{recursive:false,mode:0o700});
 for(const [name,content] of Object.entries(files)){
  const path=join(output,name);
  await mkdir(resolve(path,'..'),{recursive:true,mode:0o700});
  await writeFile(path,content,{flag:'wx',mode:0o600});
 }
 console.log('Staged local files only: '+accountUrl);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) await main();
