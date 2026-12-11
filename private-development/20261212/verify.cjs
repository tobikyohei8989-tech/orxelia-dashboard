const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm'),path=require('path');
const files=fs.readdirSync(__dirname).filter(f=>f.endsWith('.html'));
const src=p=>fs.readFileSync(path.join(__dirname,files.find(x=>x.startsWith(p))),'utf8').match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/)[1];
let n=0;const check=(a,b)=>{assert.deepEqual(a,b);n++};
const ctx=(extras={})=>vm.createContext({console,Date,Intl,alert:()=>{},...extras});
function run(prefix,start,end,code,extras={}){let s=src(prefix);let a=s.indexOf(start),b=s.indexOf(end,a);assert(a>=0&&b>a);return vm.runInContext(s.slice(a,b)+'\n'+code,ctx({check,...extras}))}
for(const f of files){new vm.Script(fs.readFileSync(path.join(__dirname,f),'utf8').match(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/)[1]);n++}
run('07e','function dayNumber','let records = []',`check(dayNumber(new Date('2026-12-11T14:59:59Z'))+1,dayNumber(new Date('2026-12-11T15:00:00Z')));let records=Array.from({length:20},(_,i)=>({days:i%10}));refreshAges();check(records.filter(r=>r.days>=4).length,12);records.forEach(r=>r.ageBaseDay--);refreshAges();check(records.filter(r=>r.days>=4).length,14);`);
let saved='[{"id":"test","title":"架空現場"}]';
run('967','function loadRecords()','function renderRecords()',`check(loadRecords()[0].title,'架空現場');check(saveRecords([{id:'a',title:'架空顧客'}]),true);check(loadRecords()[0].title,'架空顧客');`,{STORAGE_KEY:'x',localStorage:{getItem:()=>saved,setItem:(_,v)=>saved=v}});
run('967','function csvCell','function exportCSV',`check(csvCell('a"b'),'"a""b"');check(csvCell('=1+1'),'"\\'=1+1"');`);
let writes=0;
run('ff5','let readable=true;','// Navigation & Screen switching',`check(getStoredItems().length,0);check(saveStoredItems([{id:'x'}]),false);`,{localStorage:{getItem:()=>'{',setItem:()=>writes++},defaultData:[]});check(writes,0);
run('40a','let readable=true;','// 画面描画の更新',`check(getRecords().length,0);check(saveRecords([{text:'架空'}]),false);`,{STORAGE_KEY:'x',storageError:{},localStorage:{getItem:()=>'{',setItem:()=>writes++}});check(writes,0);
console.log('PASS '+n+' checks (10 syntax checks included; no actual browser/layout claim)');
run('ff5','function getRelativeDate','// Safe HTML Escape',`check(getRelativeDate(0),'2026-12-12');check(getRelativeDate(-1),'2026-12-11');check(getRelativeDate(1),'2026-12-13');`,{Date:class extends Date{constructor(...args){super(...(args.length?args:['2026-12-11T15:01:00Z']))}}});
const shot=src('557');check(shot.includes("video.srcObject.getVideoTracks()"),true);check(shot.includes('施工写真シミュレーション画像'),false);
check(src('b71').includes('records.splice(idx,0,...removed)'),true);
check(src('b71').includes('newRecord.amount<0'),true);
console.log('PASS '+n+' total checks; includes static guards, not real devices');
