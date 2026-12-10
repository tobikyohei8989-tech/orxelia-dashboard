import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
const browser=await chromium.launch({headless:true});
try {
 for(const width of [390,1440]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const owner='00000000-0000-0000-0000-000000000001';
  let created=0,fail=true,syncFail=false;
  const proposal={id:'00000000-0000-0000-0000-000000000003',owner_id:owner,title:'新規案件（AI要件整理待ち）',status:'awaiting_selection',design_status:'pending',brief:{source:'manual_prompt',intake_state:'queued'}};
  const arc={id:'b71af773-c754-4426-a683-9349f05f07f3',title:'GENBA ARC',display_name:'GENBA ARC 改善版',status:'awaiting_first_approval',design_status:'ready',brief:{},prototype_html:'<html><body>QA</body></html>',test_report:{}};
  await page.addInitScript(({owner})=>localStorage.setItem('orxelia-sync-session',JSON.stringify({user:{id:owner},access_token:'mock',expires_at:Date.now()/1000+7200})),{owner});
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.hostname==='orxelia.test'){
    const path=u.pathname==='/'?'dashboard/index.html':u.pathname.slice(1);
    try{const body=await readFile(path);return route.fulfill({body,contentType:path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':path.endsWith('.html')?'text/html; charset=utf-8':'application/octet-stream'});}catch{return route.fulfill({status:404,body:''});}
   }
   if(u.pathname.includes('orxelia_register_prompt_proposal')){
    assert.equal(route.request().method(),'POST');
    assert.ok(route.request().postDataJSON().p_prompt.includes('点検管理'));
    if(fail){fail=false;return route.fulfill({status:503,json:{message:'simulated failure'}});}
    created++;return route.fulfill({json:proposal});
   }
   if(u.pathname.endsWith('/orxelia_proposals')){if(syncFail)return route.fulfill({status:503,json:{message:'simulated sync failure'}});return route.fulfill({json:u.searchParams.get('brief->>dashboard_deleted_at')==='is.null'?[arc,...(created?[proposal]:[])]:[]});}
   return route.fulfill({json:[]});
  });
  await page.goto('https://orxelia.test/');
  await page.getByRole('button',{name:'システム一覧',exact:true}).click();
  await page.getByRole('button',{name:'＋ システムを登録'}).click();
  await page.locator('textarea[name=prompt]').fill('小規模企業向けの点検管理システムを作りたい。期限と通知を管理する。');
  assert.equal(await page.locator('#fields input,#fields select').count(),0);
  await page.getByRole('button',{name:'AIで案件を作成する'}).click();
  await page.locator('#error').getByText(/入力内容は保持されています/).waitFor();
  assert.ok((await page.locator('textarea[name=prompt]').inputValue()).includes('点検管理'));
  await page.getByRole('button',{name:'AIで案件を作成する'}).click();
  await page.locator('.proposal-item-title').getByText('新規案件（AI要件整理待ち）').waitFor();
  assert.equal(created,1);
  assert.equal(await page.locator('#launch-decisions').count(),0);
  assert.equal(await page.locator('.proposal-item-title').getByText('GENBA ARC 改善版',{exact:true}).count(),1);
  const preview=page.locator('details[data-prototype-preview]').first();
  await preview.locator('summary').click();assert(await preview.evaluate(e=>e.open));
  await page.getByRole('button',{name:'ホーム',exact:true}).click();
  await page.getByRole('heading',{name:'全体の状況'}).waitFor();
  await page.locator('[data-overview="developing"]').click();
  await page.locator('#overview-detail').waitFor({state:'visible'});
  assert.equal(await page.locator('[data-overview="developing"]').getAttribute('aria-expanded'),'true');
  assert(await page.locator('#overview-detail').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.top<innerHeight}));
  await page.locator('[data-overview-close]').click();
  await page.locator('#overview-detail').waitFor({state:'hidden'});
  assert.equal(await page.locator('[data-overview="developing"]').getAttribute('aria-expanded'),'false');
  syncFail=true;await page.evaluate(()=>window.orxeliaSync.run());
  await page.locator('#proposal-sync-notice').getByText(/同期に失敗/).waitFor();
  assert.match(await page.locator('[data-overview="selling"]').innerText(),/未確認/);
  await page.getByRole('button',{name:'システム一覧',exact:true}).click();
  await page.getByRole('heading',{name:'GENBA ARC 改善版'}).waitFor();
  syncFail=false;await page.evaluate(()=>window.orxeliaSync.run());
  await page.locator('#proposal-sync-notice').waitFor({state:'hidden'});
  await page.close();
  console.log('PASS prompt intake & unified workflow',width);
 }
}finally{await browser.close();}
