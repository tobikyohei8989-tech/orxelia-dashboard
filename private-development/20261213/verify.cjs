const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function scriptOf(name) {
  return fs.readFileSync(path.join(__dirname, name + '.html'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1];
}
class FixedDate extends Date {
  constructor(...args) {
    super(...(args.length ? args : ['2026-12-13T15:00:01Z']));
  }
}

async function roomReport() {
  const script = scriptOf('room-ready');
  const before = script.indexOf('  async function imageData');
  const after = script.indexOf('  function timelineEvents', before);
  const inMemory = new Map();
  const fields = Object.fromEntries(
    ['saveReport','reportRoom','reportType','reportPhase','reportText','reportPhoto','occurredAt','holdRoom','reportStatus']
      .map(id => [id, {}])
  );
  Object.assign(fields.reportRoom, {value: '101'});
  Object.assign(fields.reportType, {value: 'defect'});
  Object.assign(fields.reportPhase, {value: '利用前'});
  Object.assign(fields.reportText, {value: '架空の不良'});
  Object.assign(fields.reportPhoto, {files: [{}]});
  Object.assign(fields.occurredAt, {value: '2026-12-13T11:00'});
  Object.assign(fields.holdRoom, {checked: true});
  let finishPhoto;
  const compressed = new Promise(resolve => { finishPhoto = resolve; });
  const live = script.slice(0, before) + 'const imageData = () => compressed;\n' + script.slice(after);
  const trimmed = live.replace(/\n  draw\(\);\n\}\)\(\);/, '\n globalThis.inspect = {state, roomHolds, markInUse};\n})();');
  const context = vm.createContext({
    compressed, Intl, Date: FixedDate, alert() {},
    crypto: require('node:crypto').webcrypto,
    localStorage: {getItem: key => inMemory.get(key), setItem: (key, value) => inMemory.set(key, value)},
    document: {getElementById: id => fields[id] ??= {}}
  });
  vm.runInContext(trimmed, context);
  context.inspect.state.cycles['101'] = [{id:'cycle-1',number:1,doneAt:'2026-12-13T11:00Z'}];
  const save = fields.saveReport.onclick();
  assert.equal(fields.reportRoom.disabled, true);
  fields.reportRoom.value = '102';
  fields.reportType.value = 'lost';
  context.inspect.state.cycles['101'].push({id:'cycle-2',number:2,doneAt:'2026-12-13T12:00Z'});
  finishPhoto('data:image/jpeg;base64,fixture');
  await save;
  const [entry] = JSON.parse(inMemory.get('room-ready-demo-20261211-v1')).records;
  assert.equal(entry.room, '101');
  assert.equal(entry.cycleId, 'cycle-1');
  assert.equal(entry.type, 'defect');
  assert.equal(context.inspect.roomHolds('101').length, 1);
  context.inspect.markInUse('101');
  assert.equal(context.inspect.state.cycles['101'][1].inUseAt, undefined);
  assert.equal(fields.reportRoom.disabled, false);
}

async function main() {
  for (const name of ['room-ready','estimate-follow-up','equipment-deadlines']) {
    new vm.Script(scriptOf(name));
  }
  await roomReport();
  const quote = scriptOf('estimate-follow-up');
  const quoteLogic = quote.slice(quote.indexOf('  function dayNumber'), quote.indexOf('  let records'));
  vm.runInNewContext(quoteLogic + `
    const records=[
      {submittedOn:'2026-12-11'},{submittedOn:'2026-12-10'},{submittedOn:'2026-12-09'},
      {submittedOn:'2026-12-05',followUpOn:'2026-12-15'},{followUpOn:'2026-12-14'},
      {},{days:4}
    ];
    refreshAges();
    assert.equal(records.map(followUpStatus).join(','),'warning,urgent,urgent,normal,urgent,unknown,urgent');
    assert.equal(dayNumber(new Date('2026-12-13T14:59:59Z'))+1,dayNumber());
  `, {assert, Date: FixedDate, Intl});
  const equipment = scriptOf('equipment-deadlines');
  const dateLogic = equipment.slice(equipment.indexOf('    function getRelativeDate'),equipment.indexOf('    // Safe HTML Escape'));
  vm.runInNewContext(dateLogic + `
    assert.equal(getRelativeDate(-1),'2026-12-13');
    assert.equal(getRelativeDate(0),'2026-12-14');
    assert.equal(getRelativeDate(30),'2027-01-13');
    assert.equal(getRelativeDate(31),'2027-01-14');
  `, {assert, Date: FixedDate, Intl});
  console.log('PASS: 3 HTML scripts compile; report photo context and room hold; follow-up priorities; JST deadline boundaries.');
}
main().catch(error => { console.error(error); process.exitCode=1; });
