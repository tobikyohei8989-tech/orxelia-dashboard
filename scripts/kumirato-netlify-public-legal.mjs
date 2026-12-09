import {readFileSync,writeFileSync} from 'node:fs';
if(process.env.CONTEXT==='production'){
 const v=JSON.parse(process.env.KUMIRATO_PUBLIC_SELLER_JSON||'{}');
 const fields={NAME:'name',ADDRESS:'address',PHONE:'phone',EMAIL:'email'};
 const escape=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let html=readFileSync('scripts/kumirato-legal-template.html','utf8');
 for(const [token,key] of Object.entries(fields)){
  if(typeof v[key]!=='string'||!v[key].trim())throw Error('Missing seller field: '+key);
  html=html.replaceAll('{{'+token+'}}',escape(v[key]));
 }
 if(/\{\{[A-Z]+\}\}/.test(html))throw Error('Unresolved seller field');
 writeFileSync('products/partner-link/legal.html',html);
 const home=readFileSync('index.html','utf8');
 if(home.includes('所在地は販売条件ページをご確認ください'))writeFileSync('index.html',home.replaceAll('所在地は販売条件ページをご確認ください',escape(v.address)));
}
