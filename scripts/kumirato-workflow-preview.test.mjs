import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {renderWorkflow} from './kumirato-workflow-preview.mjs';
const source=readFileSync(new URL('../experiments/tobita-partner-schedule/app.html',import.meta.url),'utf8');
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002'];
const key='sb_publishable_onlyTestFixture';
test('isolated workflow fails closed and has no legacy endpoint',()=>{
 const html=renderWorkflow(source,key,ids);
 assert.ok(!html.includes('yzlxcfncdtojajlhihap'));
 assert.ok(!html.includes('tobita_match_activate_admin'));
 assert.match(html,/reviewUsers.has\(user.id\)/);
 assert.match(html,/access.data!==true/);
 assert.match(html,/No service worker in review/);
 assert.ok(!html.includes("from('tobita_match_attendance')"));
 const code=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 const result=spawnSync(process.execPath,['--input-type=module','--check'],{input:code,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
});
test('missing or invalid config and changed source refuse generation',()=>{
 for(const [k,u] of [['sk_live_fake',ids],[key,[]],[key,[ids[0],ids[0]]]])assert.throws(()=>renderWorkflow(source,k,u));
 assert.throws(()=>renderWorkflow(source.replace("const pushEndpoint=","const different="),key,ids));
});
