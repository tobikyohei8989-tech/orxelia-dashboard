import {readFileSync,writeFileSync} from 'node:fs';
const [source,destination]=process.argv.slice(2);
if(!source||!destination||source===destination)throw Error('Pass distinct source and destination files.');
let app=readFileSync(source,'utf8').replaceAll('\r\n','\n');
function replaceOnce(before,after){
  if(app.split(before).length!==2)throw Error('Unexpected dashboard structure: '+before);
  app=app.replace(before,()=>after);
}
replaceOnce(' if(!orxeliaTrialProposals.length)return "";\n const names=', ' if(!orxeliaTrialProposals.length)return renderExternalProposal();\n const names=');
const productRenderer=`function renderProductDetails(p){
  const details=p.brief?.product_details||{};
  const partner=isPartnerLinkImplemented(p);
  const preview=details.preview_url||(partner?"/products/partner-link/":"");
  const scope=details.planned_scope||"internal";
  const held=salesPanelReadiness(p).held;
  const safePreview=/^https:\\/\\//.test(preview)||preview==="/products/partner-link/";
  return \`<details><summary>商品プレビュー・価格・販売条件</summary>
    \${safePreview?\`<p><a href="\${esc(preview)}" target="_blank" rel="noopener noreferrer">商品プレビューを開く</a></p>\`:""}
    <form data-product-details="\${esc(p.id)}"><fieldset \${held?"disabled":""}>
      <label>プレビューURL<input type="url" name="preview" maxlength="2000" value="\${esc(details.preview_url||"")}"></label>
      <label>販売予定価格（円）<input type="number" name="price" min="0" max="2147483647" step="1" value="\${esc(details.price_yen??(partner?3980:""))}"></label>
      <label>契約・販売条件<textarea name="terms" maxlength="3000">\${esc(details.terms||"")}</textarea></label>
      <label>公開予定範囲<select name="scope">\${[["internal","社内"],["limited","限定公開"],["public","一般公開"]].map(([value,label])=>\`<option value="\${value}" \${value===scope?"selected":""}>\${label}</option>\`).join("")}</select></label>
    </fieldset>\${held?"":'<button type="submit">商品情報を保存</button>'}<p role="status"></p></form>
  </details>\`;
}
function renderExternalProposal(){
  return \`<details><summary>外部AIの事業案を登録</summary>
    <form data-external-proposal><fieldset>
      <label>事業名<input name="title" required maxlength="120"></label>
      <label>想定顧客<input name="target" required maxlength="200"></label>
      <label>解決する課題<textarea name="problem" required maxlength="1000"></textarea></label>
      <label>事業案・プロンプト<textarea name="solution" required maxlength="6000" rows="5"></textarea></label>
    </fieldset><button type="submit">事業案を登録</button><p role="status"></p></form>
  </details>\`;
}
`;
replaceOnce('function renderSalesReadiness(p){',productRenderer+'function renderSalesReadiness(p){');
replaceOnce('    </form></details></section>`;\n}\nfunction partnerLinkProductPanel','    </form></details>${renderProductDetails(p)}</section>`;\n}\nfunction partnerLinkProductPanel');
replaceOnce('${priorityPicker}</div>${sorted.map','${priorityPicker}${renderExternalProposal()}</div>${sorted.map');
replaceOnce(' </div></details>`).join("")}</section>`;', ' ${renderSalesReadiness(p)}</div></details>`).join("")}</section>`;');
const listener=`  document.addEventListener("submit",async event=>{
    const form=event.target.closest("form[data-product-details],form[data-external-proposal]");
    if(!form)return;
    event.preventDefault();
    const message=form.querySelector('[role="status"]');
    const button=form.querySelector('button[type="submit"]');
    const fields=form.querySelector("fieldset");
    if(button.disabled)return;
    if(!session?.user?.id){message.textContent="ログインして同期してください。";return}
    const data=new FormData(form);
    const value=name=>String(data.get(name)||"").trim();
    button.disabled=true;
    fields.disabled=true;
    try{
      if(form.hasAttribute("data-external-proposal")){
        const row=await request("/rest/v1/rpc/orxelia_register_external_proposal",{method:"POST",body:JSON.stringify({p_title:value("title"),p_target:value("target"),p_problem:value("problem"),p_solution:value("solution")})});
        orxeliaTrialProposals.unshift(row);
        render();
        status("事業案を登録しました。");
      }else{
        const item=orxeliaTrialProposals.find(p=>p.id===form.dataset.productDetails);
        if(!item)return;
        const details=await request("/rest/v1/rpc/orxelia_save_product_details",{method:"POST",body:JSON.stringify({p_id:item.id,p_previous:item.brief?.product_details??null,p_preview:value("preview"),p_price:value("price")===""?null:Number(value("price")),p_terms:value("terms"),p_scope:value("scope")})});
        item.brief={...item.brief,product_details:details};
        message.textContent="商品情報を保存しました。";
      }
    }catch(error){
      const errors=["同名の案件が登録されています。","別の端末で更新されました。再読み込みしてください。","事業名、想定顧客、課題、事業案を確認してください。","商品プレビューURL、料金、公開範囲を確認してください。"];
      message.textContent=errors.includes(error.apiError?.message)?error.apiError.message:"保存できませんでした。";
    }finally{
      button.disabled=false;
      fields.disabled=false;
    }
  });
`;
const anchor='  document.addEventListener("submit",async event=>{\n    const form=event.target.closest("form[data-sales-evidence]");';
replaceOnce(anchor,listener+anchor);
new Function(app);
writeFileSync(destination,app);
