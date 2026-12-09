import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderCommercialAccount} from './kumirato-commercial-package.mjs';
const source=readFileSync(new URL('../products/partner-link/account.html',import.meta.url),'utf8');
const cfg={endpoint:'https://qaonlyfixture.supabase.co',publishable:'sb_publishable_onlyTestFixture',origin:'https://example.invalid'};
test('account shares explicit commercial endpoint, keeps draft gate and safe local workflow link',()=>{
 const h=renderCommercialAccount(source,cfg);
 assert.ok(h.includes(cfg.endpoint));assert.ok(h.includes(cfg.origin));assert.ok(h.includes('2026-12-07-draft'));
 assert.match(h,/href="workflow\.html"/);assert.ok(h.includes("functions.invoke('kumirato-commercial-billing-session'"));assert.ok(!h.includes("functions.invoke('partner-link-billing-session'"));assert.ok(!h.includes('yzlxcfncdtojajlhihap'));
});
test('package account refuses old projects, invalid keys and source drift',()=>{
 for(const patch of [{endpoint:'https://yzlxcfncdtojajlhihap.supabase.co'},{publishable:'sk_test_fake'},{origin:'http://localhost'}])assert.throws(()=>renderCommercialAccount(source,{...cfg,...patch}));
 assert.throws(()=>renderCommercialAccount(source.replace('2026-12-07-draft','approved'),cfg));
});
test('isolated bundle generates all commercial pages and manifest with no old project',async()=>{
 const {buildCommercialPackage}=await import('./kumirato-commercial-package.mjs');
 const {mkdtemp,readFile,rm}=await import('node:fs/promises');
 const {fileURLToPath}=await import('node:url');
 const {join}=await import('node:path');
 const parent=await mkdtemp('/tmp/kumirato-commercial-test-');const out=join(parent,'bundle');
 try{
  const files=await buildCommercialPackage({root:fileURLToPath(new URL('..',import.meta.url)),out,cfg});
  assert.equal(files.length,13);
  for(const name of ['account.html','workflow.html'])assert.ok(!(await readFile(join(out,'products/partner-link',name),'utf8')).includes('yzlxcfncdtojajlhihap'));
  const manifest=JSON.parse(await readFile(join(out,'products/partner-link/manifest.webmanifest'),'utf8'));
  assert.equal(manifest.name,'KUMIRATO');assert.equal(manifest.start_url,'./workflow.html');
  await assert.rejects(buildCommercialPackage({root:fileURLToPath(new URL('..',import.meta.url)),out,cfg}));
 }finally{await rm(parent,{recursive:true,force:true})}
});
