import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {renderPrivateLegalReview} from './kumirato-private-legal-review.mjs';
const src=readFileSync(new URL('../products/partner-link/legal.html',import.meta.url),'utf8');
const info={name:'架空担当者',address:'架空住所',phone:'000-0000-0000',email:'test@example.invalid'};
test('private legal candidate renders seller details but preserves draft gate',()=>{const h=renderPrivateLegalReview(src,info);for(const v of Object.values(info))assert.ok(h.includes(v));assert.ok(h.includes('正式承認前'));assert.ok(h.includes('noindex'));});
test('missing fields and source drift fail closed',()=>{assert.throws(()=>renderPrivateLegalReview(src,{...info,phone:''}));assert.throws(()=>renderPrivateLegalReview(src.replace('正式承認前','承認済み'),info));});
test('seller text is escaped, never executable markup',()=>{assert.ok(renderPrivateLegalReview(src,{...info,name:'<script>'}).includes('&lt;script&gt;'));});
