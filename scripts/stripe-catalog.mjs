// Read-only Stripe catalog adapter. Server-side only; never import in browser.
export async function readStripeCatalog({secret,mode,fetcher=fetch}){
 if(!['test','live'].includes(mode)||typeof secret!=='string'||!new RegExp('^(sk|rk)_'+mode+'_').test(secret))throw Error('Stripe environment mismatch');
 async function list(resource,extra={}){
  const result=[];let cursor;
  do{
   const q=new URLSearchParams({limit:'100',...extra,...(cursor?{starting_after:cursor}:{})});
   const response=await fetcher('https://api.stripe.com/v1/'+resource+'?'+q,{method:'GET',headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw Error('Stripe catalog HTTP '+response.status);
   const page=await response.json();
   if(!Array.isArray(page.data)||page.data.some(x=>x.livemode!==(mode==='live')))throw Error('Stripe catalog environment mismatch');
   result.push(...page.data);
   const next=page.has_more?page.data.at(-1)?.id:null;
   if(page.has_more&&(!next||next===cursor))throw Error('Stripe pagination stalled');
   cursor=next;
  }while(cursor);
  return result;
 }
 const [products,prices]=await Promise.all([list('products'),list('prices')]);
 return {mode,products,prices};
}
export function matchStripeProduct(catalog,proposal){
 const stored=proposal.brief?.stripe_registration;
 const candidates=catalog.products.filter(p=>p.metadata?.orxelia_proposal_id===String(proposal.id)||(stored?.mode===catalog.mode&&stored.product_id===p.id));
 if(candidates.length!==1)return {status:candidates.length?'ambiguous':'unmapped'};
 const p=candidates[0];
 if(p.metadata?.orxelia_proposal_id&&p.metadata.orxelia_proposal_id!==String(proposal.id))return {status:'conflict'};
 const prices=catalog.prices.filter(x=>x.product===p.id&&x.active&&x.recurring);
 const chosen=prices.find(x=>x.id===p.default_price)||(prices.length===1?prices[0]:null);
 if(!p.active||!chosen)return {status:'review_required',product_id:p.id};
 if(chosen.currency!=='jpy'||!Number.isSafeInteger(chosen.unit_amount)||chosen.unit_amount<=0||chosen.recurring.interval!=='month'||chosen.recurring.interval_count!==1)return {status:'review_required',product_id:p.id,reason:'Expected positive JPY monthly subscription'};
 return {status:'matched',mode:catalog.mode,product_id:p.id,price_id:chosen.id,currency:chosen.currency,unit_amount:chosen.unit_amount,interval:chosen.recurring.interval,interval_count:chosen.recurring.interval_count};
}
