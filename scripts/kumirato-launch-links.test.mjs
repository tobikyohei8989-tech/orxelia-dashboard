import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const read=n=>readFileSync(new URL('../products/partner-link/'+n,import.meta.url),'utf8');
test('LP exposes legal terms, privacy and an explicitly closed sales path',()=>{const h=read('index.html');assert.match(h,/href="legal\.html"/);assert.match(h,/href="legal\.html#privacy"/);assert.match(h,/販売開始前のため受付は準備中/);assert.match(h,/href="account\.html"/);assert.match(read('legal.html'),/id="privacy"/);});
