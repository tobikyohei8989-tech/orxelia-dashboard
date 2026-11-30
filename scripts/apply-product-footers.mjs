import {readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {attachProductFooter} from './product-footer.mjs';
const root=process.argv[2];
if(!root)throw Error('Pass a deployment directory.');
const orxeliaLogo='/assets/brand/orxelia-c-navy.png';
const partner={name:'Partner Link',mark:'/products/partner-link/partner-link-mark.svg',orxeliaLogo};
const folder='products/partner-link';
const files=readdirSync(join(root,folder)).filter(name=>name.endsWith('.html')).map(name=>join(folder,name));
files.push('experiments/tobita-partner-schedule/app.html');
for(const file of files){
  const path=join(root,file);
  let html=readFileSync(path,'utf8');
  if(file===folder+'/index.html')html=html.replace(/<span><img src="\.\.\/\.\.\/assets\/brand\/orxelia-c-navy\.png[^>]*>© ORXELIA \/ Partner Link<\/span>/,'');
  html=attachProductFooter(html,partner);
  if((html.match(/data-orxelia-product-footer/g)||[]).length!==1)throw Error(file);
  writeFileSync(path,html);
}
if(existsSync(join(root,'assets/brand/quote-followup-mark.png'))){
 const path=join(root,'quote-followup-demo.html');
 writeFileSync(path,attachProductFooter(readFileSync(path,'utf8'),{name:'見積もり催促・追客管理',mark:'/assets/brand/quote-followup-mark.png',orxeliaLogo}));
}
