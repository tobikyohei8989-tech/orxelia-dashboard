import {reviewCatalog} from './phase3.mjs';

// Server-side test adapter. Supply the trusted draft, saved artifact and mapping,
// never an appId or policy from the browser. No Checkout or Stripe client.
export function licenseAdapter({draft,saved,mapping,db,verifySession,service}){
 const view=saved&&reviewCatalog(draft,mapping,saved);
 if(!view || view.product.license.mode!=='one_time') throw Error('License held');
 const {config,license}=view.product;
 const handler=service.productHandler(db,config.appId,verifySession);
 return {
  access(request){
   if(new URL(request.url).pathname==='/bind'&&!license.guestBinding)
    return Response.json({allowed:false},{status:403,headers:{'cache-control':'no-store'}});
   return handler(request);
  },
  async guestClaim(attempt,email){
   if(!license.guestBinding)throw Error('Guest binding disabled');
   // Restrict the lab service's otherwise attempt-only checkout update to this offer.
   const client=await db.connect();
   try{
    await client.query('begin');
    const {rowCount}=await client.query(`select 1 from license_lab.orders
     where attempt=$1 and app=$2 and product=$3 and price=$4 and amount=$5 for update`,
     [attempt,config.appId,config.stripeProductId,config.stripePriceId,config.amountJpy]);
    if(rowCount!==1)throw Error('Unmatched checkout');
    const token=await service.guestClaim(client,attempt,email);
    await client.query('commit');
    return token;
   }catch(error){await client.query('rollback');throw error;}
   finally{client.release();}
  }
 };
}
