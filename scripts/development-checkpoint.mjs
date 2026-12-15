import { createHash } from 'node:crypto';

const version = 1;
const digest = x => createHash('sha256').update(x).digest('hex');

// Invalidate saved work if the approved brief, design, or requested change changes.
// Exclude outputs and dashboard-only priority from the source fingerprint.
export function developmentFingerprint(proposal, legacyStatus) {
 const brief = proposal.brief || {};
 return digest(JSON.stringify([
  // Status changes while a job is claimed; it is not part of the approved product input.
  proposal.id, ...(legacyStatus ? [legacyStatus] : []), proposal.title, brief.problem, brief.solution,
  brief.target, brief.references, brief.competitive_position, proposal.design_html,
  proposal.design_review, proposal.revision_number, proposal.prototype_revision_number,
  proposal.prototype_revision_request,
  ...(brief.approved_product_name ? [brief.approved_product_name] : [])
 ]));
}

export function reusablePrototype(proposal) {
 const html = proposal.prototype_html;
 const checkpoint = proposal.test_report?.development_checkpoint;
 const sourceStatus = {developing:'approved_for_development',prototype_revising:'prototype_revision_requested'}[proposal.status] || proposal.status;
 const matchesInput = checkpoint?.input === developmentFingerprint(proposal)
  || checkpoint?.input === developmentFingerprint(proposal, sourceStatus);
 if (typeof html !== 'string' || !html || checkpoint?.version !== version
     || !matchesInput
     || checkpoint.output !== digest(html)
     || checkpoint.browser?.passed !== true || checkpoint.quality?.passed !== true) return null;
 return { html, browser:checkpoint.browser, quality:checkpoint.quality };
}

export async function completeDevelopment({proposal, generate, save, makeProductPage}) {
 let result = reusablePrototype(proposal);
 if (!result) {
  result = await generate();
  if (result.browser?.passed !== true || result.quality?.passed !== true) return result;
  await save({
   prototype_html:result.html,
   test_report:{
    ...proposal.test_report, passed:false,
    development_checkpoint:{
     version, input:developmentFingerprint(proposal), output:digest(result.html),
     browser:result.browser, quality:result.quality
    }
   }
  });
 }
 return {...result, productPage:await makeProductPage(result.html)};
}
