const fs=require('fs'),vm=require('vm'),assert=require('assert/strict'),{randomUUID}=require('crypto');
const source=fs.readFileSync(__dirname+'/index.html','utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
let stored=new Map(),failure=false,checks=0;
const element=()=>({value:'',textContent:'',children:[],get options(){return this.children},style:{},dataset:{},classList:{toggle(){}},append(...x){this.children.push(...x)},replaceChildren(){this.children=[]},scrollIntoView(){},showModal(){},click(){},setAttribute(){},files:[]});
const nodes=new Map(),$=id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id)};
const ctx=vm.createContext({console,Date,Intl,crypto:{randomUUID},localStorage:{getItem:k=>stored.get(k)||null,setItem(k,v){if(failure)throw Error('quota');stored.set(k,v)}},document:{getElementById:$,createElement:element,createTextNode:s=>s},alert(){},prompt:()=>null,URL,Blob,setTimeout});
const instrument=source.replace(/\s*draw\(\);\s*\}\)\(\);\s*$/, '\n globalThis.test={state,begin,markInUse,markOut,statusOf,latestCycle,timelineEvents,resolveDefect,csvCell,save,draw,deviceId,TASKS};\n})();');
vm.runInContext(instrument,ctx);
const t=ctx.test;function eq(a,b){assert.equal(a,b);checks++}
eq(t.statusOf('101'),'清掃待ち');t.begin('101');eq(t.statusOf('101'),'清掃中');eq(t.latestCycle('101').number,1);eq(t.latestCycle('101').startedDeviceId,t.deviceId);
t.markInUse('101');eq(t.statusOf('101'),'清掃中');
let c=t.latestCycle('101');c.checks.fill(true);$('cleanerName').value='架空担当';failure=true;$('finishCleaning').onclick();eq(c.doneAt,null);eq(c.cleaner,undefined);failure=false;$('finishCleaning').onclick();eq(t.statusOf('101'),'完了・確認待ち');
t.markInUse('101');eq(t.statusOf('101'),'利用中');eq($('inUseCount').textContent,1);eq($('readyCount').textContent,0);
t.markOut('101');eq(t.statusOf('101'),'清掃待ち');t.begin('101');eq(t.latestCycle('101').number,2);
const r={id:'test',room:'101',cycle:2,type:'defect',open:true,at:new Date().toISOString(),detail:'架空不良'};t.state.records.push(r);t.save();
failure=true;eq(t.resolveDefect('test'),false);eq(r.open,true);failure=false;eq(t.resolveDefect('test'),true);eq(r.open,false);eq(t.resolveDefect('test'),false);eq(t.timelineEvents().find(x=>x.id==='test').open,false);
eq(JSON.parse(stored.get('room-ready-demo-20261211-v1')).records.find(x=>x.id==='test').open,false);
eq(t.csvCell('=1+1'),'"\'=1+1"');eq(t.csvCell('a"b'),'"a""b"');eq(t.timelineEvents().filter(x=>x.room==='101'&&x.group==='usage').length,2);
console.log('PASS '+checks+' lifecycle/storage/export assertions (mock DOM; no real browser claim)');
