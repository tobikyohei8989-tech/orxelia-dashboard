// Trusted scheduler bridge only. Configure endpoint, token, owner, JST date and UUIDs
// outside the AI-generated fields. Persist this envelope before the first attempt.
export async function submitMorningReview({endpoint,token,ownerId,reviewDate,runId,items},send=fetch,stage=()=>{}) {
  stage('CONFIG');
  const url=new URL(endpoint);
  if (url.protocol!=='https:' || url.username || url.password || url.search || url.hash ||
      !url.pathname.endsWith('/morning-review') || !Array.isArray(items) ||
      !token || token.length<32) throw Error('Invalid scheduler configuration');
  stage('INPUT');
  const requests=items.length ? items.map(({candidateId,assessment})=>{
    if (!candidateId || !assessment || typeof assessment!=='object') throw Error('Missing candidate');
    return {...assessment,candidate_id:candidateId};
  }) : [{candidate_id:null,title:null,score:null,score_breakdown:{},mandatory_checks:{},
          evidence:{},decision:'rejected',decision_reason:'当日審査対象の候補なし'}];
  if (new Set(requests.map(x=>x.candidate_id)).size!==requests.length ||
      requests.filter(x=>x.decision==='adopted').length>1) throw Error('Ambiguous daily decision');
  const results=[];
  for (const item of requests) {
    const input={...item,owner_id:ownerId,review_date:reviewDate,run_id:runId};
    stage('SEND');
    const response=await send(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(input)});
    if(!response.ok) {
      const status=response.status;
      stage(Number.isInteger(status) && status>=100 && status<=599 ? 'HTTP_'+status : 'HTTP_ERROR');
      throw Error('Morning review rejected');
    }
    stage('RECEIPT_JSON');
    const r=await response.json();
    stage('RECEIPT_CHECK');
    if(!r.review_id || !r.run_id || r.requested_run_id!==runId || r.review_date!==reviewDate ||
       r.candidate_id!==item.candidate_id || !r.outcome || r.decision!==item.decision ||
       (r.outcome==='adopted')!==Boolean(r.proposal_id)) throw Error('Invalid review receipt');
    results.push(r);
  }
  return {review_date:reviewDate,run_id:runId,adopted:results.filter(r=>r.outcome==='adopted').length,results};
}
