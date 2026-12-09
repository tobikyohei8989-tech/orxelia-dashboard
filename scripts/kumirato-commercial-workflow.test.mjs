import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {renderCommercialWorkflow} from './kumirato-commercial-workflow.mjs';
const source=readFileSync(new URL('../experiments/tobita-partner-schedule/app.html',import.meta.url),'utf8');
const cfg={endpoint:'https://qaonlyfixture.supabase.co',publishable:'sb_publishable_onlyTestFixture',origin:'https://example.invalid'};
test('separate commercial app requires explicit HTTPS config and managed-only gate',()=>{
 const html=renderCommercialWorkflow(source,cfg);
 assert.match(html,/orxelia_kumirato_workflow_allowed/);
 assert.match(html,/orxelia_kumirato_save_brand/);
 assert.match(html,/orxelia_kumirato_brand/);
 assert.ok(!html.includes("orxelia_save_partner_link_brand"));
 assert.match(html,/member.user_id!==brandUser/);
 assert.ok(!html.includes('yzlxcfncdtojajlhihap'));
 assert.ok(!html.includes('reviewUsers'));
 assert.ok(!html.includes('tobita_match_activate_admin'));
 const code=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
 assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:code}).status,0);
});
test('rejects legacy or invalid endpoints and unapproved local origins',()=>{
 for(const patch of [{endpoint:'https://yzlxcfncdtojajlhihap.supabase.co'},{endpoint:'https://example.invalid'},{origin:'http://127.0.0.1:8765'},{publishable:'sk_live_fake'}])assert.throws(()=>renderCommercialWorkflow(source,{...cfg,...patch}));
});

test('explicit shared-target review routes every write to separate commercial RPC names',()=>{const html=renderCommercialWorkflow(source,{...cfg,endpoint:'https://yzlxcfncdtojajlhihap.supabase.co',sharedTargetReview:true});for(const n of ['cancel','claim_invite','create_invite','respond','send_capacity','set_capacity']){assert.ok(html.includes('orxelia_kumirato_'+n));assert.ok(!html.includes('tobita_match_'+n));}assert.ok(html.includes('orxelia_kumirato_workflow_allowed'));});
