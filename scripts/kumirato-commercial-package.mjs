// Builds a non-deployed release review bundle. Never enables Checkout or publishes.
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,join} from 'node:path';
import {renderCommercialWorkflow} from './kumirato-commercial-workflow.mjs';
const base='products/partner-link/';
const app='experiments/tobita-partner-schedule/';
export function renderCommercialAccount(source,cfg){
 // Validate the same connection configuration as the workflow generator, separately from credentials.
 const endpoint=new URL(cfg.endpoint),origin=new URL(cfg.origin);
 if(endpoint.origin!==cfg.endpoint||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(cfg.endpoint)||(cfg.endpoint.includes('yzlxcfncdtojajlhihap')&&!cfg.sharedTargetReview)||origin.protocol!=='https:'||origin.origin!==cfg.origin||origin.username||origin.password||!/^sb_publishable_[A-Za-z0-9_-]{10,120}$/.test(cfg.publishable))throw Error('Dedicated HTTPS commercial configuration required');
 const pattern=/^const db=createClient\('https:\/\/yzlxcfncdtojajlhihap\.supabase\.co','sb_publishable_[A-Za-z0-9_-]+'\);$/m;
 if(!pattern.test(source)||!source.includes('href="workflow.html"')||!source.includes('2026-12-07-draft'))throw Error('Unexpected account source or release gate');
 if(source.split("functions.invoke('partner-link-billing-session'").length!==2)throw Error('Unexpected billing route');
 const result=source.replace("functions.invoke('partner-link-billing-session'","functions.invoke('kumirato-commercial-billing-session'").replace(pattern,()=>`if(location.origin!==${JSON.stringify(cfg.origin)})throw Error('Configured commercial origin only');\nconst db=createClient(${JSON.stringify(cfg.endpoint)},${JSON.stringify(cfg.publishable)});`);
 if((!cfg.sharedTargetReview&&result.includes('yzlxcfncdtojajlhihap'))||result.includes('experiments/tobita-partner-schedule'))throw Error('Legacy project remains');
 return result;
}
export async function buildCommercialPackage({root,out,cfg}){
 const destination=resolve(out);
 if(!destination.startsWith('/tmp/kumirato-commercial-'))throw Error('Use a fresh /tmp/kumirato-commercial-* directory');
 const read=p=>readFile(join(root,p),'utf8');
 const account=renderCommercialAccount(await read(base+'account.html'),cfg);
 const workflow=renderCommercialWorkflow(await read(app+'app.html'),cfg);
 const files=new Map([[base+'account.html',account],[base+'workflow.html',workflow]]);
 for(const file of ['index.html','legal.html','demo-admin.html','demo-worker.html','demo-preview.html'])files.set(base+file,await read(base+file));
 for(const file of ['practical-core.js','icon.svg'])files.set(base+file,await read(app+file));
 for(const logo of ['orxelia-c-gold.png','orxelia-c-navy.png'])files.set('assets/brand/'+logo,await readFile(join(root,'assets/brand/'+logo)));
 const manifest=JSON.parse(await read(app+'manifest.webmanifest'));manifest.name='KUMIRATO';manifest.short_name='KUMIRATO';manifest.start_url='./workflow.html';files.set(base+'manifest.webmanifest',JSON.stringify(manifest,null,2)+'\n');
 files.set('REVIEW-ONLY.txt','KUMIRATO release candidate only. Draft terms retained, checkout disabled by server gate. No deployment or approval. Push delivery and actual hosted authentication remain unverified.\n');
 await mkdir(destination,{recursive:false,mode:0o700});
 for(const [path,data] of files){const f=join(destination,path);await mkdir(resolve(f,'..'),{recursive:true});await writeFile(f,data,{flag:'wx',mode:0o600});}
 return [...files.keys()];
}
const root=fileURLToPath(new URL('..',import.meta.url));
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const cfg={endpoint:process.env.KUMIRATO_COMMERCIAL_ENDPOINT,publishable:process.env.KUMIRATO_COMMERCIAL_PUBLISHABLE_KEY,origin:process.env.KUMIRATO_COMMERCIAL_ORIGIN};
 await buildCommercialPackage({root,out:process.argv[2],cfg});
 console.log('Review bundle generated only; not deployed.');
}
