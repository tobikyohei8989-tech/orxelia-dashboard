import {readFileSync,writeFileSync} from "node:fs";
const [source,target]=process.argv.slice(2);
if(!source||!target||source===target)throw Error("Pass separate input and output paths.");
let app=readFileSync(source,"utf8").replaceAll("\r\n","\n");
function replaceOnce(oldText,newText){
  if(app.split(oldText).length!==2)throw Error("Unexpected dashboard source: "+oldText);
  app=app.replace(oldText,()=>newText);
}
replaceOnce('function renderExternalProposal(){','let externalProposalDraft=null;\nfunction renderExternalProposal(){');
replaceOnce('  const activities = latestProjectActivities();\n  document.body.classList.toggle',[
'  const proposalForm=$("view").querySelector("form[data-external-proposal]");',
'  if(proposalForm?.contains(document.activeElement)&&tab==="verification")return;',
'  if(proposalForm?.querySelector("button[type=submit]:disabled"))return;',
'  if(proposalForm){',
'    externalProposalDraft={open:proposalForm.closest("details").open,fields:[...new FormData(proposalForm)]};',
'  }',
'  const activities = latestProjectActivities();',
'  document.body.classList.toggle'].join('\n'));
replaceOnce('  restoreDetailPaths($("view"),expandedPaths);',[
'  restoreDetailPaths($("view"),expandedPaths);',
'  const restoredForm=$("view").querySelector("form[data-external-proposal]");',
'  if(restoredForm&&externalProposalDraft){',
'    restoredForm.closest("details").open=externalProposalDraft.open;',
'    for(const [name,value] of externalProposalDraft.fields){',
'      const field=restoredForm.elements.namedItem(name);',
'      if(field)field.value=value;',
'    }',
'  }'].join('\n'));
replaceOnce('        orxeliaTrialProposals.unshift(row);\n        render();',[
'        orxeliaTrialProposals.unshift(row);',
'        form.reset();',
'        fields.disabled=false;',
'        button.disabled=false;',
'        button.blur();',
'        render();'].join('\n'));
new Function(app);
writeFileSync(target,app);
