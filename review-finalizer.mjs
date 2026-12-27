// Server side only. Inject the trusted Supabase client. Never accept scores from the caller.
export async function finalizeMorningReview(client, reviewId) {
  if (typeof reviewId !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(reviewId)) {
    throw new TypeError('Invalid review ID');
  }
  const {data, error} = await client.rpc('finalize_morning_review', {p_review_id: reviewId});
  if (error) throw error;
  if (data?.review_id !== reviewId.toLowerCase()) throw Error('Review readback mismatch');
  if (data.outcome === 'adopted') {
    if (!data.proposal_id || data.criteria_version !== '2026-12-27.v1' ||
        data.threshold !== 80 || !Number.isInteger(data.score) ||
        data.score < 80 || data.score > 100) throw Error('Invalid adoption result');
  } else if (!['rejected','on_hold','duplicate','incomplete','title_length_invalid','no_adoption'].includes(data.outcome) ||
             data.proposal_id != null) {
    throw Error('Invalid review result');
  }
  return data;
}
