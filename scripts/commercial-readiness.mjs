// Pure commercial readiness assessment. Never changes approval or billing state.
export const requiredEvidence = Object.freeze([
 'productFunctions','cloudPersistence','tenantIsolation','authentication',
 'authorization','deviceTests','accessibility','checkoutTest','webhookTest',
 'entitlementTest','cancellationTest','legalReview','productPage',
 'supportAndCosts','backupRecovery','acquisitionPlan'
]);
export function assessCommercialReadiness(evidence = {}) {
 const missing = requiredEvidence.filter(key => {
  const item = evidence[key];
  return !item || item.status !== 'verified' ||
    typeof item.reference !== 'string' || !item.reference.trim() ||
    typeof item.verifiedAt !== 'string' || !Number.isFinite(Date.parse(item.verifiedAt));
 });
 return { readyForSalesReview: missing.length === 0, missing,
   verifiedCount: requiredEvidence.length - missing.length,
   total: requiredEvidence.length };
}
