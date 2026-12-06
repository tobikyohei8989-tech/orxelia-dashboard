// Pure server-side evaluator. Input must be retrieved from authenticated Stripe API.
export function subscriptionEntitlement({subscription,customerId,productId,priceId,mode,now=Date.now()}){
 if(!['test','live'].includes(mode)||!customerId||!productId||!priceId)return {allowed:false,reason:'invalid_mapping'};
 if(subscription?.livemode!==(mode==='live')||subscription.customer!==customerId)return {allowed:false,reason:'identity_mismatch'};
 if(!['active','trialing'].includes(subscription.status))return {allowed:false,reason:'subscription_inactive'};
 const items=subscription.items;
 if(items?.has_more!==false||!Array.isArray(items.data))return {allowed:false,reason:'incomplete_items'};
 const item=items.data.find(i=>i.price?.id===priceId&&i.price?.product===productId);
 if(!item)return {allowed:false,reason:'product_not_subscribed'};
 const end=item.current_period_end??subscription.current_period_end;
 if(!Number.isFinite(end)||end*1000<=now)return {allowed:false,reason:'period_expired'};
 return {allowed:true,reason:'valid_subscription',expiresAt:end*1000};
}
