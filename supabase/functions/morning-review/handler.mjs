import { timingSafeEqual } from 'node:crypto';
import { finalizeMorningReview } from '../_shared/review-finalizer.mjs';

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const scores = ['first_revenue','competitive_advantage','acquisition','recurring_profit','operability'];
const checks = ['paid_competitor_confirmed','usage_evidence_confirmed','free_alternative_compared',
 'switching_reason_verified','customer_acquisition_verified','recurring_profit_verified',
 'initial_cost_within_3000_jpy','fixed_cost_before_revenue_zero','single_operator_feasible',
 'legal_risk_checked','duplicate_checked'];
const fields = ['owner_id','review_date','run_id','candidate_id','title','score','score_breakdown',
 'mandatory_checks','evidence','decision','decision_reason'];
const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const exact = (x,keys) => obj(x) && Object.keys(x).length === keys.length && keys.every(k=>Object.hasOwn(x,k));
const str = x => typeof x === 'string' && x.trim() !== '';
const empty = x => obj(x) && !Object.keys(x).length;
export function normalizeIdeaTitle(s) {
  return s.normalize('NFKC').toLowerCase().replace(/[\s・‐‑–—_()「」【】]+/gu,'');
}
function valid(x) {
  if (!obj(x) || !exact(x, Object.hasOwn(x,'brief') ? [...fields,'brief'] : fields) ||
      !uuid.test(x.run_id) || typeof x.run_id !== 'string' || typeof x.review_date !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(x.review_date) || !str(x.decision_reason) ||
      !obj(x.evidence) || !['adopted','rejected','on_hold'].includes(x.decision)) return false;
  if ('brief' in x && (!obj(x.brief) || !Object.entries(x.brief).every(([k,v]) =>
    ['problem','target','solution','competitive_position'].includes(k) && str(v)))) return false;
  if (x.candidate_id === null) return x.decision === 'rejected' &&
    x.decision_reason === '当日審査対象の候補なし' && x.score === null && x.title === null &&
    empty(x.score_breakdown) && empty(x.mandatory_checks) && empty(x.evidence) && !('brief' in x);
  // Shape here, eligibility in the DB. Persist well-formed failed assessments for audit.
  return typeof x.candidate_id === 'string' && uuid.test(x.candidate_id) && typeof x.title === 'string' &&
    Number.isInteger(x.score) && x.score >= 0 && x.score <= 100 &&
    exact(x.score_breakdown,scores) && scores.every(k=>Number.isInteger(x.score_breakdown[k]) &&
      x.score_breakdown[k]>=0 && x.score_breakdown[k]<=100) &&
    exact(x.mandatory_checks,checks) && checks.every(k=>['pass','fail','unknown'].includes(x.mandatory_checks[k])) &&
    Array.isArray(x.evidence.sources) && x.evidence.sources.every(str);
}
const reply = (status,body) => Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
const bytes = s => new TextEncoder().encode(s);

export function morningHandler({owner,token,client}) {
  return async req => {
    if (req.method !== 'POST') return reply(405,{error:'post_required'});
    if (!uuid.test(owner) || typeof token !== 'string' || token.length < 32) return reply(503,{error:'not_configured'});
    const provided = bytes(req.headers.get('authorization') || ''), expected = bytes('Bearer '+token);
    if (provided.length !== expected.length || !timingSafeEqual(provided,expected)) return reply(401,{error:'unauthorized'});
    if (req.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') return reply(415,{error:'json_required'});
    const raw = await req.text();
    if (bytes(raw).length > 65536) return reply(413,{error:'too_large'});
    let input;
    try { input = JSON.parse(raw); } catch { return reply(400,{error:'invalid_json'}); }
    if (input?.owner_id !== owner) return reply(403,{error:'owner_mismatch'});
    if (!valid(input)) return reply(400,{error:'invalid_review'});
    try {
      const db = client();
      const {data:saved,error} = await db.rpc('record_morning_review',{p_input:input});
      if (error) throw error;
      if (saved.review_date !== input.review_date || !uuid.test(saved.run_id)) throw Error('save mismatch');
      const result = await finalizeMorningReview(db,saved.review_id);
      const read = await db.rpc('read_morning_result',{p_owner_id:owner,p_review_id:saved.review_id});
      if (read.error) throw read.error;
      const r = read.data;
      if (!r || r.review_date !== input.review_date || r.run_id !== saved.run_id ||
          r.candidate_id !== input.candidate_id || r.decision !== input.decision ||
          r.score !== input.score || r.review_id !== saved.review_id || r.outcome !== result.outcome ||
          r.proposal_id !== result.proposal_id) throw Error('readback mismatch');
      // PostgreSQL generated column is authoritative where locale case folding differs.
      return reply(200,{...r, requested_run_id:input.run_id,
        normalized_title:saved.normalized_title,
        normalization_matches:saved.normalized_title === (input.title===null ? null : normalizeIdeaTitle(input.title))});
    } catch (e) {
      if (e?.code==='PT409'||e?.code==='23505') return reply(409,{error:'review_conflict'});
      if (String(e?.code).startsWith('22')) return reply(400,{error:'invalid_review'});
      return reply(503,{error:'retry_same_input'});
    }
  };
}
