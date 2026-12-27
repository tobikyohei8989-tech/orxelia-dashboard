// Declarative only. Never copy endpoints, credentials or access decisions from the brief.
export const licenseRevision='360039f2566847dfc58fa243c9225f34bf152cad';

export function policy(appId,reviewId,mode,guestBinding){
 if(!['one_time','subscription'].includes(mode)||typeof guestBinding!=='boolean'||
    (mode==='subscription'&&guestBinding))throw Error('Invalid license mode');
 return {appId,reviewId,mode,guestBinding,accessRequired:true,identity:'verified_sub',
   guestProof:guestBinding?'verified_email_and_single_use_token':'disabled',
   access:mode==='one_time'?'license_lab.productHandler':'subscription_entitlement',
   allow:'active_only',partialRefund:'suspend',fullRefund:'revoke',dispute:'block_until_cleared',
   recovery:'evidence_only',revision:licenseRevision};
}

// Compare plain JSON from storage and workers (including other JS realms).
export function samePolicy(actual,expected){
 return !!actual&&!!expected&&typeof actual==='object'&&!Array.isArray(actual)&&
   Object.keys(actual).length===Object.keys(expected).length&&
   Object.entries(expected).every(([k,v])=>Object.hasOwn(actual,k)&&actual[k]===v);
}
export function draftPolicy(p,appId){
 const request=p.brief?.license_request;
 if(request===undefined)return policy(appId,p.adoption_review_id,'subscription',false);
 if(!request||Object.keys(request).some(k=>!['mode','guestBinding'].includes(k)))return null;
 try{return policy(appId,p.adoption_review_id,request.mode,request.guestBinding);}
 catch{return null;}
}
export function checkedLicense(d,a){
 const expected=policy(d.appId,d.review_id,d.license?.mode,d.license?.guestBinding);
 if(!samePolicy(d.license,expected))throw Error('Invalid license policy');
 const bound={...expected,stripeProductId:a.stripeProductId,stripePriceId:a.stripePriceId};
 // The original monthly mapping has no license override. Only the fixed monthly policy is implicit.
 if((expected.mode==='one_time'||a.license!==undefined)&&!samePolicy(a.license,bound))
   throw Error('License approval mismatch');
 return Object.freeze(bound);
}
