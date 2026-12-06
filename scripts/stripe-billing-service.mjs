import {handleSubscriptionEvent} from './stripe-event-handler.mjs';
import {createStripeEventStore} from './stripe-event-store.mjs';
import {createSubscriptionReader} from './stripe-subscription-reader.mjs';
export function createBillingService({pool,secret,webhookSecret,mode,fetcher=fetch}){
 const store=createStripeEventStore(pool);
 const retrieve=createSubscriptionReader({secret,mode,fetcher});
 return ({raw,signature})=>handleSubscriptionEvent({raw,signature,secret:webhookSecret,mode,store,retrieve});
}
