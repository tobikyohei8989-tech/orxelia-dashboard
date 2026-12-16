import {readFileSync} from 'node:fs'
import {test} from 'node:test'
import assert from 'node:assert/strict'
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8')
test('thumbnail, full photo and deep link require session-bound API',()=>{
 const ui=read('app.js')
 assert.match(ui,/canvas\.toBlob/)
 assert.match(ui,/previewImage\(item,img\)/)
 assert.match(ui,/await loadImage\(item\)/)
 assert.match(ui,/await check\(\)[\s\S]*location\.hash/)
 assert.doesNotMatch(ui,/storage\/v1\/object\/(authenticated|sign|public)/)
 assert.match(read('isolation.sql'),/storage.allow_only_operation\('object.delete_many'\)/)
})
test('photo gateway checks membership on each request before signing or fetching',()=>{
 const code=read('rr-photo.ts')
 assert.match(code,/return fail\(401\)/)
 assert.match(code,/rr_photo_allowed[\s\S]+allowed.json\(\)!==true\) return fail\(403\)[\s\S]+crypto.subtle.sign[\s\S]+crypto.subtle.verify[\s\S]+storage\/v1\/object\/authenticated/)
})
