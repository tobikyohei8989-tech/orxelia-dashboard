const escapeHtml=value=>String(value).replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));

export function renderProductFooter({name,mark,orxeliaLogo}){
  const safeImage=value=>typeof value==='string'&&(/^(?:\.\.?\/|\/)[a-z0-9_/.-]+\.(?:svg|png|webp)$/i.test(value)||/^data:image\/(?:png|webp);base64,[a-z0-9+/=]+$/i.test(value));
  if(!name||!safeImage(mark)||!safeImage(orxeliaLogo))throw Error('Product footer requires a name and two local image assets.');
  return `<div class="orx-product-footer" data-orxelia-product-footer style="box-sizing:border-box;width:100%;flex:0 0 100%;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 0;text-align:left">
    <span style="display:flex;align-items:center;gap:8px;min-width:0;font-size:15px;font-weight:700;overflow-wrap:anywhere"><img src="${escapeHtml(mark)}" width="34" height="34" alt="" style="object-fit:contain;flex:none">${escapeHtml(name)}</span>
    <span style="display:flex;align-items:center;gap:6px;flex:none;margin-inline-start:auto;font-size:13px;font-weight:400">by <img src="${escapeHtml(orxeliaLogo)}" width="84" alt="ORXELIA MANAGEMENT STUDIO" style="height:auto;display:block"></span>
  </div>`;
}

export function attachProductFooter(html,brand){
  if(html.includes("data-orxelia-product-footer"))return html;
  const footer=renderProductFooter(brand);
  if(/<footer\b[^>]*>/i.test(html)){
    return html.replace(/<footer\b[^>]*>/i,tag=>tag+footer).replace(/<\/footer>/i,()=>'<style>.site-footer:has(>[data-orxelia-product-footer]){flex-wrap:wrap}.site-footer>[data-orxelia-product-footer]{grid-column:1/-1}</style></footer>');
  }
  if(!/<\/body>/i.test(html))throw Error('Product page is missing a body end tag.');
  return html.replace(/<\/body>/i,()=>'<footer style="padding:0 16px;background:#fff;color:#17283c">'+footer+'</footer></body>');
}
