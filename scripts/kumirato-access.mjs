// Server only. resolveMembership must authenticate the caller and resolve company membership.
import {subscriptionEntitlement} from './stripe-entitlement.mjs';
export function createKumiratoAccess({resolveMembership,resolveBilling,retrieve,productId,priceId,mode}){
 return async function checkAccess(request){
  const member=await resolveMembership(request);
  if(!member?.companyId)return {allowed:false,reason:'not_authenticated'};
  if(member.role==='worker')return {allowed:true,reason:'free_worker'};
  if(member.role!=='admin')return {allowed:false,reason:'unknown_role'};
  const billing=await resolveBilling(member.companyId,mode);
  if(!billing?.customerId||!billing?.subscriptionId)return {allowed:false,reason:'no_subscription'};
  const subscription=await retrieve(billing.subscriptionId,mode);
  return subscriptionEntitlement({subscription,customerId:billing.customerId,productId,priceId,mode});
 };
}
