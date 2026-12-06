// Requires a trusted server-side PostgreSQL pool; never expose credentials to clients.
export function createStripeEventStore(pool){
 return {async applyOnce({mode,eventId,subscriptionId},retrieve){
  const db=await pool.connect();
  try{
   await db.query('BEGIN');
   await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[mode+':'+subscriptionId]);
   const claim=await db.query('INSERT INTO orxelia_billing.processed_events(mode,event_id,subscription_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id',[mode,eventId,subscriptionId]);
   if(!claim.rowCount){await db.query('COMMIT');return {status:'duplicate'};}
   const s=await retrieve();
   if(typeof s.customer!=='string'||typeof s.status!=='string'||s.items?.has_more!==false||!Array.isArray(s.items.data))throw Error('Incomplete subscription');
   await db.query('INSERT INTO orxelia_billing.subscriptions(mode,subscription_id,stripe_customer_id,status) VALUES($1,$2,$3,$4) ON CONFLICT(mode,subscription_id) DO UPDATE SET stripe_customer_id=excluded.stripe_customer_id,status=excluded.status,observed_at=now()',[mode,subscriptionId,s.customer,s.status]);
   await db.query('DELETE FROM orxelia_billing.subscription_items WHERE mode=$1 AND subscription_id=$2',[mode,subscriptionId]);
   for(const item of s.items.data){
    const end=item.current_period_end??s.current_period_end;
    if(!item.id||typeof item.price?.product!=='string'||!item.price?.id||!Number.isFinite(end))throw Error('Incomplete subscription item');
    await db.query('INSERT INTO orxelia_billing.subscription_items(mode,subscription_id,item_id,product_id,price_id,period_end) VALUES($1,$2,$3,$4,$5,to_timestamp($6))',[mode,subscriptionId,item.id,item.price.product,item.price.id,end]);
   }
   await db.query('COMMIT');
   return {status:'processed'};
  }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 }};
}
