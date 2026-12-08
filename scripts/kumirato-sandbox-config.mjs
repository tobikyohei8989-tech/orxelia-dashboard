export const kumiratoSandbox=Object.freeze({accountId:'acct_1Ua8RvIj0yMjD0WQ',productId:'prod_VbjDjWCerU8xKD',priceId:'price_1UaVl1Ij0yMjD0WQmM8iO79C',livemode:false,amount:3980,currency:'jpy'});
export function assertSandboxCatalog(account,price){
 const c=kumiratoSandbox;
 if(account?.id!==c.accountId||price?.livemode!==false||price.id!==c.priceId||price.product!==c.productId||price.active!==true||price.unit_amount!==c.amount||price.currency!==c.currency||price.tax_behavior!=='inclusive'||price.recurring?.interval!=='month'||price.recurring?.interval_count!==1)throw new Error('KUMIRATO sandbox catalog mismatch');
 return c;
}
