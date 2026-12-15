import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';

if(process.env.CONTEXT!=='deploy-preview'||process.env.REVIEW_ID!=='21')
 throw Error('This dashboard build is only for Netlify Deploy Preview #21');

const out='orxelia-isolated-preview';
const endpoint='https://soqsewhbmvenemviirow.supabase.co';
const publicKey="sb_publishable_mg8M08ysU1ooad_O3x7MAQ_hCWxfiOp";
const html=(await readFile('dashboard/index.html','utf8'))
 .replace('<head>','<head><meta name="robots" content="noindex,nofollow">')
 .replace('<body>','<body><p role="status" style="padding:12px;background:#fff4c2;color:#202020">隔離テスト環境。テスト用アカウントでログインしてください。</p>');
let app=await readFile('app.js','utf8');
const productionEndpoint='https://yzlxcfncdtojajlhihap.supabase.co';
if(!app.includes(productionEndpoint)||!app.includes('window.ORXELIA_PUBLISHABLE_KEY ='))throw Error('Unexpected application configuration');
app=app.replaceAll(productionEndpoint,endpoint)
 .replace(/window\.ORXELIA_PUBLISHABLE_KEY\s*=\s*['"][^'"]+['"];?/, 'window.ORXELIA_PUBLISHABLE_KEY = '+JSON.stringify(publicKey)+';')
 .replace('if ("serviceWorker" in navigator && window.isSecureContext) {','if (false) {');
const productionSync='      syncStep = "開発レポートの取得";';
if(!app.includes(productionSync))throw Error('Expected legacy sync boundary missing');
app=app.replace(productionSync,`      status(proposalSyncState==="ready"?"隔離環境の案件を同期しました。":"隔離環境の案件取得に失敗しました。");
      render();
      return;
`+productionSync);
if(app.includes('yzlxcfncdtojajlhihap')||!app.includes(publicKey))throw Error('Isolation check failed');

async function put(path,value){
 const dest=join(out,path);
 await mkdir(dirname(dest),{recursive:true});
 await writeFile(dest,value,'utf8');
}
await put('index.html',html);
await put('dashboard/index.html',html);
await put('app.js',app);
await put('_headers',`/*
  Content-Security-Policy: connect-src 'self' ${endpoint}; worker-src 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'
  X-Robots-Tag: noindex, nofollow
  Cache-Control: no-store
/health.txt
  Content-Type: text/plain; charset=utf-8
`);
await put('health.txt','ORXELIA isolated preview ready\n');
for(const path of ['style.css','business-economics.js','mark.svg','apple.png','assets/brand/orxelia-c-navy.png']){
 const dest=join(out,path);
 await mkdir(dirname(dest),{recursive:true});
 await copyFile(path,dest);
}
console.log('Built staging-only dashboard. Production Supabase calls are blocked by CSP.');
