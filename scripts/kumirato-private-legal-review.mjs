// Private review artifact only. No publish or checkout changes.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const placeholder='ORXELIA（個人事業主）。氏名、所在地、公開電話・メールは確認済みの非公開承認用原本から正式公開時に反映。';
const escapeHTML=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function renderPrivateLegalReview(html, info){
 if(html.split(placeholder).length!==2||!html.includes('正式承認前')||!html.includes('noindex'))throw Error('Draft source expected');
 for(const field of ['name','address','phone','email'])if(typeof info?.[field]!=='string'||!info[field].trim()||info[field].length>250||/[\r\n\u0000]/.test(info[field]))throw Error('Missing or invalid seller field: '+field);
 const value='ORXELIA（個人事業主）／販売責任者：'+info.name+'／所在地：'+info.address+'／電話：'+info.phone+'／メール：'+info.email;
 return html.replace(placeholder,()=>escapeHTML(value));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [source,privateJson,out]=process.argv.slice(2);
 if(!source||!privateJson||!out||!resolve(out).startsWith('/tmp/kumirato-private-'))throw Error('Output must be a private /tmp/kumirato-private-* path');
 const result=renderPrivateLegalReview(await readFile(source,'utf8'),JSON.parse(await readFile(privateJson,'utf8')));
 await writeFile(out,result,{flag:'wx',mode:0o600});
}
