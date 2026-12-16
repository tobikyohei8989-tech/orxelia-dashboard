const PHOTO_MONITOR_KEYS = [
  'kumirato:public-entry', 'kumirato:approval-gate',
  'photo-nuke-navi:public-entry', 'photo-nuke-navi:approval-gate',
];
const PHOTO_WORKFLOW_URL = 'https://api.github.com/repos/tobikyohei8989-tech/orxelia-dashboard/actions/workflows/orxelia-sales-health.yml';

function monitorFallbackFetch(url, token, options) {
  const response = UrlFetchApp.fetch(url, Object.assign({
    headers: {Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json'},
    followRedirects: false,
    muteHttpExceptions: true,
  }, options));
  const code = response.getResponseCode();
  if (code < 200 || code >= 300) throw new Error('Monitor request HTTP ' + code);
  const body = response.getContentText();
  return body ? JSON.parse(body) : null;
}

function runSalesMonitorFallback() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const props = PropertiesService.getScriptProperties();
    const statusUrl = props.getProperty('MONITOR_STATUS_URL');
    const statusToken = props.getProperty('MONITOR_STATUS_TOKEN');
    const actionsToken = props.getProperty('GITHUB_ACTIONS_TOKEN');
    if (!statusUrl || !/^https:\/\/yzlxcfncdtojajlhihap\.supabase\.co\/functions\/v1\//.test(statusUrl) ||
        !statusToken || !actionsToken) throw new Error('Monitor fallback configuration missing');
    const state = monitorFallbackFetch(statusUrl,statusToken);
    const now = Date.now();
    const stamps = PHOTO_MONITOR_KEYS.map(key=>Date.parse(state[key]?.observed_at));
    if (stamps.some(time=>!Number.isFinite(time)||time>now+60000)) throw new Error('Invalid observation data');
    if (now-Math.min(...stamps)<20*60000) return;
    if (now-Number(props.getProperty('LAST_DISPATCH_MS')||0)<15*60000) return;
    for (const status of ['queued','in_progress','waiting','requested','pending']) {
      const result=monitorFallbackFetch(PHOTO_WORKFLOW_URL+'/runs?branch=main&status='+status+'&per_page=1',actionsToken);
      if (!Array.isArray(result?.workflow_runs)) throw new Error('Invalid Actions response');
      if (result.workflow_runs.length) return;
    }
    if (props.getProperty('DISPATCH_ENABLED')!=='true') {
      console.info('Stale monitor observations detected in dry run');
      return;
    }
    monitorFallbackFetch(PHOTO_WORKFLOW_URL+'/dispatches',actionsToken,{
      method:'post', contentType:'application/json',
      payload:JSON.stringify({ref:'main',inputs:{smtp_smoke:false}}),
    });
    props.setProperty('LAST_DISPATCH_MS',String(now));
  } finally {
    lock.releaseLock();
  }
}

function installSalesMonitorFallback() {
  const handler='runSalesMonitorFallback';
  if (!ScriptApp.getProjectTriggers().some(trigger=>trigger.getHandlerFunction()===handler)) {
    ScriptApp.newTrigger(handler).timeBased().everyMinutes(5).create();
  }
}
