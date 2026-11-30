import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
const supabase = createClient(
  "https://yzlxcfncdtojajlhihap.supabase.co",
  "sb_publishable_T9287hFW7tudpePLIu9c_w_9xsxTujp"
);
const el = id => document.getElementById(id);
let busy = false;
let companyRegisteredFor = null;
const notice = message => { el("notice").textContent = message; };
function checked(result) {
  if (result.error) throw result.error;
  return result.data;
}
async function refresh() {
  const { session } = checked(await supabase.auth.getSession());
  el("login").hidden = Boolean(session);
  el("account").hidden = !session;
  for (const id of ["companyForm", "contract", "internal", "openApp"]) el(id).hidden = true;
  if (!session) return;
  el("identity").textContent = session.user.email || "";
  const access = checked(await supabase.rpc("orxelia_partner_link_billing_status"));
  const registeredHere = companyRegisteredFor === session.user.id;
  el("companyForm").hidden = Boolean(access.registered || registeredHere);
  el("contract").hidden = !(registeredHere || (access.registered && access.managed && access.admin));
  el("internal").hidden = !(access.registered && !access.managed && access.allowed);
  el("openApp").hidden = !access.allowed;
  el("portal").hidden = !access.has_open_contract;
  el("checkout").hidden = Boolean(access.has_open_contract);
}
async function act(action,button) {
  if (busy) return;
  busy=true;
  if(button)button.disabled=true;
  try { await action(); }
  catch { notice("処理できませんでした。入力内容と通信状態を確認し、再試行してください。"); }
  finally { if(button)button.disabled=false;busy=false; }
}
el("loginForm").addEventListener("submit",event=>{
  event.preventDefault();
  act(async()=>{
    checked(await supabase.auth.signInWithPassword({email:el("email").value.trim(),password:el("password").value}));
    await refresh();
    notice("ログインしました。");
  },event.submitter || el("loginForm").querySelector('button[type="submit"]'));
});
el("signup").addEventListener("click",()=>act(async()=>{
  if(!el("email").reportValidity())return;
  if(el("password").value.length<12){notice("パスワードは12文字以上で設定してください。");return;}
  const data=checked(await supabase.auth.signUp({email:el("email").value.trim(),password:el("password").value,options:{emailRedirectTo:location.origin+"/products/partner-link/account.html"}}));
  await refresh();
  notice(data.session?"登録しました。":"確認メールをご確認ください。");
},el("signup")));
el("companyForm").addEventListener("submit",event=>{
  event.preventDefault();
  act(async()=>{
    const name=el("company").value.trim();
    if(!name){notice("会社名を入力してください。");return;}
    checked(await supabase.rpc("orxelia_register_billing_customer",{p_name:name}));
    const { session } = checked(await supabase.auth.getSession());
    companyRegisteredFor = session?.user.id ?? null;
    notice("会社情報を登録しました。");
    await refresh();
  },event.submitter || el("companyForm").querySelector('button[type="submit"]'));
});
for(const action of ["checkout","portal"]){
  const button=el(action);
  button.addEventListener("click",()=>act(async()=>{
    const data=checked(await supabase.functions.invoke("partner-link-billing-session",{body:{action,requestId:crypto.randomUUID()}}));
    const url=new URL(data.url);
    if(url.protocol!=="https:"||!["checkout.stripe.com","billing.stripe.com"].includes(url.hostname))throw Error("Unexpected destination");
    location.assign(url.href);
  },button));
}
el("refresh").addEventListener("click",()=>act(async()=>{await refresh();notice("利用状態を更新しました。");},el("refresh")));
el("logout").addEventListener("click",()=>act(async()=>{checked(await supabase.auth.signOut());companyRegisteredFor=null;await refresh();notice("ログアウトしました。");},el("logout")));
act(refresh);
