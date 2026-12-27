// Run from the repository root. Browser traffic is intercepted before loading any source.
const {chromium}=require('playwright'),fs=require('node:fs'),assert=require('node:assert/strict');
const read=p=>fs.readFileSync(p,'utf8');
async function run(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--disable-background-networking']});
 try{
 const page=await browser.newPage({serviceWorkers:'block'});page.setDefaultTimeout(4000);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.abort());
 await page.route('https://fixture.invalid/',r=>r.fulfill({contentType:'text/html',body:read('dashboard/index.html').replace(/<script src=.*?<\/script>/g,'')}));
 await page.goto('https://fixture.invalid/');
 await page.addScriptTag({content:read('business-economics.js')});
 const app=read('app.js').replace('return {run,view,dailyReportView,','return {setSession,loadProposalRows,run,view,dailyReportView,')
   .replace('sync.run();\nautoImportAiFeed();','');
 await page.addScriptTag({content:app});
 await page.evaluate(async()=>{
  const rows=['rejected','awaiting_first_approval','failed','on_hold','on_hold'].map((status,i)=>({id:String(i),title:'fixture-'+i,status,brief:i===4?{dashboard_deleted_at:'y',dashboard_previous_status:'rejected'}:{}}));
  window.fetch=async(url,opts)=>{
   const u=new URL(url),q=u.searchParams;
   if(u.pathname.endsWith('orxelia_archive_proposal'))return Response.json({...rows[4],status:'rejected',brief:{}});
   if(!u.pathname.endsWith('/orxelia_proposals'))throw Error('External request disabled');
   const list=rows.filter(p=>(q.get('brief->>dashboard_deleted_at')==='is.null')===!p.brief.dashboard_deleted_at)
     .filter(p=>!q.has('status')||(q.get('status')==='eq.rejected')===(p.status==='rejected'));
   return Response.json(list.slice(Number(q.get('offset'))));
  };
  orxeliaSync.setSession({user:{id:'A'},expires_in:3600});
  await orxeliaSync.loadProposalRows('A');proposalSyncState='ready';tab='portfolio';render();
 });
 const view=()=>page.locator('#view').innerText(),pass=id=>console.log(id,'PASS');
 assert(!(await view()).includes('fixture-0'));pass('C01');
 await page.selectOption('#filter','不採択');assert((await view()).includes('fixture-0')&&!(await view()).includes('fixture-1'));pass('C02');
 await page.selectOption('#filter','すべて');assert(!(await view()).includes('fixture-0'));pass('C03');
 for(const i of [1,2,3]){assert((await view()).includes('fixture-'+i));pass('C0'+(i+3))}
 assert(await page.evaluate(()=>!orxeliaTrialProposals.some(x=>x.id==='4')&&orxeliaArchivedProposals.some(x=>x.id==='4')));pass('C07');
 await page.evaluate(async()=>{await orxeliaSync.archiveProposal('4',false);render()});
 await page.selectOption('#filter','不採択');assert((await view()).includes('fixture-4'));pass('C08');
 assert(await page.evaluate(()=>orxeliaTrialProposals.length===3&&rejectedProposals.length===2));pass('C09');
 assert(await page.evaluate(()=>{dashboardUpdates=[{id:'0'}];checkDashboardUpdates();return !dashboardUpdates.length&&!JSON.parse(localStorage.getItem(orxeliaNoticeKey))['0']}));pass('D01');
 assert(await page.evaluate(()=>{dailyIdeas=[{source:'AI事業案 test',name:'test'}];try{reviewIdea(dailyIdeas[0],'決定済み')}catch{return !ideaReviewPanel().includes('ideaAdopt')&&!data.projects.length}return false}));pass('C11');
 assert(await page.evaluate(()=>{orxeliaSync.setSession({user:{id:'B'},expires_in:3600});render();return !rejectedProposals.length&&!orxeliaTrialProposals.length&&!document.querySelector('#view').innerText.includes('fixture-0')}));pass('C10');
 assert.deepEqual(errors,[]);
 }finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1});
