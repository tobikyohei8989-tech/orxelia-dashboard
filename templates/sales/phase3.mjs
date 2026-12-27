import {draftPolicy,checkedLicense,samePolicy} from './license.mjs';
import {createHash} from 'node:crypto';
import {validateProductConfig, assertStripePrice} from './product-config.mjs';

const uuid = x => typeof x === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(x);
const digest = value => createHash('sha256').update(value).digest('hex');
const eligible = new Set(['developing','prototype_revising','approved_for_development','development_ready',
  'sales_review_requested','awaiting_final_approval']);

// This artifact contains no credentials, binding, or permission to sell.
export async function salesDraft(p, html, api) {
 const review = p.adoption_review_id;
 if (!review) return null;
 if (![p.id,p.owner_id,review].every(uuid) || !eligible.has(p.status) ||
     !p.approved_at || !Number.isFinite(Date.parse(p.approved_at)) ||
     p.brief?.classification==='internal_validation_not_commercial_proposal' ||
     p.brief?.dashboard_deleted_at != null || !html?.trim()) return null;
 const rows = await api('orxelia_idea_reviews?select=id,owner_id,outcome,finalized_at&id=eq.'+
   review+'&owner_id=eq.'+p.owner_id+'&limit=2');
 const r = rows?.[0];
 if (!Array.isArray(rows) || rows.length!==1 || r?.id!==review || r.owner_id!==p.owner_id ||
     r.outcome!=='adopted' || !r.finalized_at) return null;
 const name=String(p.brief?.approved_product_name || p.title || "").trim();
 if (!name || [...name].length>180) return null;
 const appId='app-'+p.id;
 const license=draftPolicy(p,appId);
 if(!license)return null;
 const pricing=license.mode==='one_time'?['amountJpy','licenseScope','license']:['monthlyAmountJpy','monthlyLimit'];
 return {version:1,license,proposal_id:p.id,review_id:review,appId,name,productPath:'/products/'+appId+'/',
   prototype_sha256:digest(html),stripeMode:'test',checkoutEnabled:false,status:'draft',
   required:[...pricing,'stripeProductId','stripePriceId','termsVersion','usageUnit']};
}

// Server-side preview only. Use an independently reviewed mapping and test Price snapshot.
export function compileCatalog(entries) {
 const products = {}, catalog = {}, seen = new Set();
 for (const {draft:d,approval:a,price} of entries) {
   if (!d || !a || d.version!==1 || d.status!=='draft' || d.checkoutEnabled!==false ||
       d.stripeMode!=='test' || !uuid(d.proposal_id) || !uuid(d.review_id) ||
       d.appId!=='app-'+d.proposal_id || a.proposal_id!==d.proposal_id ||
       a.review_id!==d.review_id || !/^[a-f0-9]{64}$/.test(d.prototype_sha256) ||
       a.prototype_sha256!==d.prototype_sha256 || a.name!==d.name ||
       d.productPath!=='/products/'+d.appId+'/' || typeof d.name!=='string'||!d.name.trim()||
       (a.appId!==undefined&&a.appId!==d.appId) ||
       (a.checkoutEnabled!==undefined&&a.checkoutEnabled!==false) ||
       (a.stripeMode!==undefined&&a.stripeMode!=='test') ||
       typeof a.stripeProductId!=='string'||typeof a.stripePriceId!=='string'||
       price?.id!==a.stripePriceId || price.product!==a.stripeProductId ||
       price.livemode!==false || price.active!==true || price.currency!=='jpy' ||
       price.tax_behavior!=='inclusive'||price.billing_scheme!=='per_unit'||
       price.custom_unit_amount!=null||price.transform_quantity!=null||a.images!==undefined||
       !/^prod_[a-zA-Z0-9]+$/.test(a.stripeProductId) || !/^price_[a-zA-Z0-9]+$/.test(a.stripePriceId) ||
       !/^\d{4}-\d{2}-\d{2}-v[1-9]\d*$/.test(a.termsVersion) ||
       typeof a.usageUnit!=='string' || !a.usageUnit.trim()) throw Error('Invalid Phase 3 mapping');
   for (const key of [d.appId,d.review_id,a.stripeProductId,a.stripePriceId]) {
     if (seen.has(key)) throw Error('Duplicate Phase 3 mapping');
     seen.add(key);
   }
   const license=checkedLicense(d,a);
   if(license.mode==='one_time'){
     if(a.monthlyAmountJpy!==undefined||a.monthlyLimit!==undefined||
        !Number.isSafeInteger(a.amountJpy)||a.amountJpy<1||a.amountJpy>99999999||
        typeof a.licenseScope!=='string'||!a.licenseScope.trim()||
        price.type!=='one_time'||price.recurring!==null||price.unit_amount!==a.amountJpy)
       throw Error('Invalid one-time price');
     const config={appId:d.appId,name:d.name,productPath:d.productPath,stripeMode:'test',
       checkoutEnabled:false,stripeProductId:a.stripeProductId,stripePriceId:a.stripePriceId,
       amountJpy:a.amountJpy,termsVersion:a.termsVersion};
     products[d.appId]={config,license,proposal_id:d.proposal_id,scope:a.licenseScope,usageUnit:a.usageUnit};
     // Isolated webhook metadata only. No approved_offer for Checkout.
     catalog[price.id]={kind:'one_time',product:a.stripeProductId,amount:a.amountJpy};
     continue;
   }
   if(a.amountJpy!==undefined||a.licenseScope!==undefined||
      (price.type!==undefined&&price.type!=='recurring')||
      !Number.isSafeInteger(a.monthlyLimit)||a.monthlyLimit<1||a.monthlyLimit>2147483647||
      !Number.isSafeInteger(a.monthlyAmountJpy)||a.monthlyAmountJpy>2147483647)
     throw Error('Invalid monthly price');
   const config=validateProductConfig({appId:d.appId,name:d.name,origin:'https://example.invalid',
     productPath:d.productPath,stripeMode:'test',checkoutEnabled:false,trialDays:0,
     monthlyAmountJpy:a.monthlyAmountJpy,stripeProductId:a.stripeProductId,
     stripePriceId:a.stripePriceId,termsVersion:a.termsVersion});
   assertStripePrice(price,config);
   if (price.active!==true || price.billing_scheme!=='per_unit' || price.recurring.usage_type!=='licensed')
     throw Error('Unsupported price');
   const spec={kind:'subscription',product:config.stripeProductId,amount:config.monthlyAmountJpy,limit:a.monthlyLimit};
   catalog[price.id]=spec;
   products[d.appId]={config,license,proposal_id:d.proposal_id,usageUnit:a.usageUnit,
     approved_offer:{prices:{[price.id]:{...spec,currency:'jpy',tax_inclusive:true,livemode:false}}}};
 }
 return {products,catalog};
}

// A missing review or mapping never enables a checkout. Preserve the prototype on lookup failure.
export async function salesAssets(p,html,api) {
 if (!p.adoption_review_id) return null;
 let draft;
 try { draft=await salesDraft(p,html,api); }
 catch { return {status:'held',reason:'review_unavailable',checkoutEnabled:false}; }
 if (!draft) return {status:'held',reason:'approval_unverified',checkoutEnabled:false};
 return draft;
}

// Only the server supplies the reviewed list. Never take it from brief or an AI response.
export function reviewCatalog(draft, reviewedJson, saved=draft) {
 if (!draft || draft.status!=='draft' || !reviewedJson ||
     [draft,saved].some(d=>!d||d.status!=='draft'||d.stripeMode!=='test'||d.checkoutEnabled!==false||
       d.appId!==draft.appId||d.proposal_id!==draft.proposal_id||d.review_id!==draft.review_id||
       d.prototype_sha256!==draft.prototype_sha256||d.name!==draft.name||d.productPath!==draft.productPath||
       !samePolicy(d.license,draft.license)))return null;
 try {
   const entries=JSON.parse(reviewedJson);
   const {products,catalog}=compileCatalog(entries);
   const row=entries.find(e=>e.draft.appId===draft.appId);
   if (!row || !samePolicy(draft.license,row.draft.license)||row.draft.review_id!==draft.review_id || row.draft.name!==draft.name ||
       row.draft.prototype_sha256!==draft.prototype_sha256) return null;
   const product=products[draft.appId];
   const key=product.config.stripePriceId;
   return {product,catalog:{[key]:catalog[key]}};
 } catch { return null; }
}
