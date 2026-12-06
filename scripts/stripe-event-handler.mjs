import {verifyStripeEvent} from './stripe-webhook.mjs';
const supported=new Set(['customer.subscription.created','customer.subscription.updated','customer.subscription.deleted']);
// store.applyOnce must atomically deduplicate by mode/event ID and reconcile
// the current subscription under a per-subscription lock, committing only on success.
// retrieve must use authenticated Stripe credentials for the selected environment.
export async function handleSubscriptionEvent({raw,signature,secret,mode,store,retrieve}){
 const event=verifyStripeEvent(raw,signature,secret,{mode});
 if(!supported.has(event.type))return {status:'ignored'};
 const id=event.data?.object?.id;
 if(typeof id!=='string'||!/^sub_[A-Za-z0-9]+$/.test(id))throw Error('Invalid subscription ID');
 return store.applyOnce({mode,eventId:event.id,subscriptionId:id},async()=>{
  const current=await retrieve(id,mode);
  if(current?.id!==id||current.livemode!==(mode==='live'))throw Error('Subscription identity mismatch');
  return current;
 });
}
