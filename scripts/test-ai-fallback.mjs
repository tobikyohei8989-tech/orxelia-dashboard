import test from 'node:test';
import assert from 'node:assert/strict';
import {createFallback} from './ai-fallback.mjs';
const env={GEMINI_API_KEY:'fake',GITHUB_TOKEN:'fake'};
const ok=()=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'ok'}}]}));
test('429 immediately falls back and subsequent calls bypass Gemini',async()=>{
 const calls=[];const infer=createFallback({env,request:async(url)=>{calls.push(url);return url.includes('googleapis')?new Response('',{status:429}):ok()}});
 assert.equal(await infer('test'),'ok');assert.equal(await infer('test'),'ok');assert.equal(calls.length,3);assert.match(calls[2],/github/);
});
test('image review uses fallback image payload',async()=>{
 const infer=createFallback({env:{GITHUB_TOKEN:'fake'},request:async(url,opt)=>{assert.equal(JSON.parse(opt.body).messages[0].content[1].type,'image_url');return ok()}});
 assert.equal(await infer('review',100,[Buffer.from('fake')]),'ok');
});
test('both unavailable never fabricate results',async()=>{
 const infer=createFallback({env,request:async()=>new Response('',{status:503})});await assert.rejects(infer('test'),/AI providers unavailable/);
});
