export function createSubscriptionReader({secret,mode,fetcher=fetch}){
 if(!['test','live'].includes(mode)||typeof secret!=='string'||!new RegExp('^(sk|rk)_'+mode+'_').test(secret))throw Error('Stripe environment mismatch');
 return async function retrieve(id,requestedMode){
  if(requestedMode!==mode||!/^sub_[A-Za-z0-9]+$/.test(id))throw Error('Invalid subscription request');
  async function get(path){
   const r=await fetcher('https://api.stripe.com/v1/'+path,{method:'GET',headers:{Authorization:'Bearer '+secret},signal:AbortSignal.timeout(15000)});
   if(!r.ok)throw Error('Stripe subscription HTTP '+r.status);
   return r.json();
  }
  const s=await get('subscriptions/'+id);
  if(s.id!==id||s.livemode!==(mode==='live'))throw Error('Stripe identity mismatch');
  if(s.items?.has_more){
   const data=[];let cursor;
   do{
    const q=new URLSearchParams({subscription:id,limit:'100',...(cursor?{starting_after:cursor}:{})});
    const page=await get('subscription_items?'+q);
    if(!Array.isArray(page.data))throw Error('Invalid items');
    data.push(...page.data);
    const next=page.has_more?page.data.at(-1)?.id:null;
    if(page.has_more&&(!next||next===cursor))throw Error('Pagination stalled');
    cursor=next;
   }while(cursor);
   s.items={data,has_more:false};
  }
  return s;
 };
}
