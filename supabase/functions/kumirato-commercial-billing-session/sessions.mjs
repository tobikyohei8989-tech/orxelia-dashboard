// All dependencies run server-side. Client input never selects Stripe credentials or price.
function consentCheckoutUrl(session) {
  if (session?.consent_collection?.terms_of_service !== "required" || typeof session.url !== "string") return null;
  try {
    const url=new URL(session.url);
    return url.origin==="https://checkout.stripe.com" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}
export function makeSessionHandler({authenticate,loadCustomer,saveCheckout,stripe,priceId,expectedProductId,origin,checkoutEnabled=false,approvedTermsVersion=null,assertCheckoutRelease=null}) {
  const accountPage=origin+"/products/partner-link/account.html";
  const legalPage=origin+"/products/partner-link/legal.html";
  return async request => {
    if (request.method!=="POST") return new Response(null,{status:405});
    try {
      const user=await authenticate(request);
      if (!user) return Response.json({error:"ログインが必要です。"},{status:401});
      const {action,requestId,termsVersion}=await request.json();
      if (!["checkout","portal"].includes(action) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))
        return Response.json({error:"入力が不正です。"},{status:400});
      if (action==="checkout" && (!checkoutEnabled || !approvedTermsVersion || /draft/i.test(approvedTermsVersion) || termsVersion!==approvedTermsVersion))
        return Response.json({error:"申込受付は準備中です。"},{status:503});
      if (action==="checkout" && assertCheckoutRelease && !await assertCheckoutRelease())
        return Response.json({error:"販売受付の公開版を確認中です。"}, {status:503});
      const customer=await loadCustomer(user.id);
      if (!customer?.stripe_customer_id) return Response.json({error:"会社の登録処理が必要です。"},{status:409});
      const options={idempotencyKey:action+":"+customer.id+":"+requestId};
      if (action==="portal") {
        // Shared Stripe customers must not expose other products through this portal.
        for await (const sub of stripe.subscriptions.list({customer:customer.stripe_customer_id,status:"all",limit:100})) {
          if(sub.items?.has_more || !sub.items?.data?.length || sub.items.data.some(item=>item.price?.id!==priceId)) return Response.json({error:"個別の契約管理が必要です。お問い合わせください。"},{status:409});
        }
        const session=await stripe.billingPortal.sessions.create({
          customer:customer.stripe_customer_id,return_url:accountPage,configuration:"bpc_1UkfMdIcxIrtGLMu0wxPu1IO"
        },options);
        return Response.json({url:session.url});
      }
      const subscriptions={data:[],has_more:false};
      for await (const sub of stripe.subscriptions.list({customer:customer.stripe_customer_id,status:"all",limit:100})) {
        if (sub.metadata?.app_id==="partner-link" || sub.items?.data?.some(item=>item.price?.id===priceId)) subscriptions.data.push(sub);
        else if (sub.items?.has_more) throw new Error("Subscription items incomplete");
      }
      if (subscriptions.data.some(subscription=>!["canceled","incomplete_expired"].includes(subscription.status)))
        return Response.json({error:"既存の契約を確認してください。"},{status:409});
      if (!customer.checkout_attempt_id) return Response.json({error:"申込の準備が必要です。"},{status:409});
      const sessions=await stripe.checkout.sessions.list({customer:customer.stripe_customer_id,status:"open",limit:100});
      const existing=sessions.data.find(session=>session.metadata?.app_id==="partner-link");
      if (existing) {
        if (existing.metadata?.terms_version!==termsVersion) return Response.json({error:"以前の申込みセッションの有効期限後に再申込みしてください。"}, {status:409});
        const url=consentCheckoutUrl(existing);
        if (!url) return Response.json({error:"以前の申込みセッションの有効期限後に再申込みしてください。"}, {status:409});
        return Response.json({url});
      }
      const price=await stripe.prices.retrieve(priceId);
      if (price.livemode!==true || price.product!==expectedProductId || price.currency!=="jpy" || price.unit_amount!==3980 || price.recurring?.interval!=="month" ||
        price.recurring?.interval_count!==1 || price.tax_behavior!=="inclusive" || !price.active)
        return Response.json({error:"料金設定の確認が必要です。"},{status:503});
      const metadata={app_id:"partner-link",customer_id:customer.id,terms_version:termsVersion};
      const subscription_data={metadata};
      // Once a subscription has existed, a new subscription does not restart the trial.
      if (!customer.trial_started_at && !subscriptions.data.length && !subscriptions.has_more)
        subscription_data.trial_period_days=30;
      const session=await stripe.checkout.sessions.create({
        mode:"subscription",customer:customer.stripe_customer_id,
        line_items:[{price:priceId,quantity:1}],payment_method_collection:"always",
        automatic_tax:{enabled:false},metadata,subscription_data,
        consent_collection:{terms_of_service:"required"},
        locale:"ja",
        custom_text:{submit:{message:(subscription_data.trial_period_days
          ? "無料期間の終了時刻より前に、KUMIRATOの「契約・支払情報を管理」から解約を完了すると、初回の月額料金は請求されません。"
          : "無料期間の対象外の場合は、お申し込み時に初回の月額料金が発生します。")
          +"有料期間中に解約した場合、支払い済みの期間の終了まで利用できます。お客様都合の途中解約による日割り返金は原則ありません。法令に基づく返金や、重複請求など当社の誤りによる返金はこの限りではありません。"
          +" [販売条件・利用規約・プライバシー]("+legalPage+")"}},
        success_url:accountPage+"?checkout=complete",
        cancel_url:accountPage+"?checkout=cancelled"
      },{idempotencyKey:"checkout:"+customer.id+":"+customer.checkout_attempt_id});
      const url=consentCheckoutUrl(session);
      if (!url || typeof session.id!=="string" || !session.id)
        return Response.json({error:"決済画面の規約設定を確認してください。"},{status:503});
      await saveCheckout(customer.id,customer.checkout_attempt_id,session.id);
      return Response.json({url});
    } catch {
      return Response.json({error:"決済画面を準備できませんでした。再試行してください。"},{status:503});
    }
  };
}
