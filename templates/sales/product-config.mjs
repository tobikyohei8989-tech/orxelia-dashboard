// Server-only configuration; never accept product or price from the browser.
export function validateProductConfig(input) {
  const c = Object.freeze({...input});
  const https = v => { try { return new URL(v).protocol === 'https:' && new URL(v).origin === v; } catch { return false; } };
  if (!/^[a-z][a-z0-9-]{2,63}$/.test(c.appId) || !https(c.origin) ||
      c.productPath !== '/products/'+c.appId+'/' || !['test','live'].includes(c.stripeMode) ||
      !Number.isSafeInteger(c.monthlyAmountJpy) || c.monthlyAmountJpy < 1 ||
      !Number.isInteger(c.trialDays) || c.trialDays < 0 || c.trialDays > 30 ||
      typeof c.checkoutEnabled !== 'boolean' || typeof c.name !== 'string' || !c.name.trim())
    throw Error('Invalid product configuration');
  if (c.checkoutEnabled && (!/^prod_[A-Za-z0-9]+$/.test(c.stripeProductId) ||
      !/^price_[A-Za-z0-9]+$/.test(c.stripePriceId) ||
      !/^bpc_[A-Za-z0-9]+$/.test(c.stripePortalConfigurationId) ||
      !/^\\d{4}-\\d{2}-\\d{2}-v[1-9]\\d*$/.test(c.termsVersion) ||
      new URL(c.origin).hostname.endsWith('.invalid')))
    throw Error('Incomplete release configuration');
  return c;
}
export function assertStripePrice(price,c) {
  if (price?.id!==c.stripePriceId || price.product!==c.stripeProductId ||
      price.livemode!==(c.stripeMode==='live') || !price.active ||
      price.currency!=='jpy' || price.unit_amount!==c.monthlyAmountJpy ||
      price.tax_behavior!=='inclusive' || price.recurring?.interval!=='month' ||
      price.recurring?.interval_count!==1) throw Error('Stripe price mismatch');
}
export function assertDedicatedCustomer(customer,c,userId) {
  // Adapter must check DB ownership AND a unique product/customer mapping.
  if (!customer || customer.app_id!==c.appId || customer.owner_id!==userId ||
      !customer.id || !/^cus_[A-Za-z0-9]+$/.test(customer.stripe_customer_id))
    throw Error('Customer product/owner mismatch');
}
export function stripeHostedUrl(value,origin) {
  const url=new URL(value);
  if (url.origin!==origin || url.username || url.password) throw Error('Unexpected Stripe URL');
  return url.href;
}
