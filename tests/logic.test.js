// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../logic.js');

const csv = fs.readFileSync(path.join(__dirname, '../data/work-orders.csv'), 'utf8');
const boss = { role: 'dispatcher', name: '' };
const nguyen = { role: 'technician', name: 'T. Nguyen' };
const TODAY = '2026-12-28';
const sample = () => L.importCsv(L.emptyState(), csv);
const get = (s, id) => s.orders.find((o) => o.id === id);
const good = { customer: 'Test', town: 'buhler', issue: 'No light', priority: 'High', assigned_to: '', created: '2026-12-01', due: '2026-12-05' };
const HEAD = 'id,customer,town,issue,priority,status,assigned_to,created,due\n';

test('sample data: 9 orders, duplicate WO-1002 skipped, nothing rejected', () => {
  const { state, report } = sample();
  assert.equal(state.orders.length, 9);
  assert.deepEqual(report.skipped.map((r) => [r.line, r.id]), [[8, 'WO-1002']]);
  assert.equal(report.rejected.length, 0);
});

test('sample data: capitalization and date format are cleaned and logged', () => {
  const { state } = sample();
  assert.equal(get(state, 'WO-1002').status, 'New');
  assert.equal(get(state, 'WO-1002').priority, 'Medium');
  assert.equal(get(state, 'WO-1006').status, 'In Progress');
  assert.equal(get(state, 'WO-1006').due, '2026-11-08');
  assert.ok(state.audit.some((a) => a.work_order_id === 'WO-1006' && a.old_value === '11/08/2026' && a.new_value === '2026-11-08'));
});

test('sample data: problems that need a person are flagged, not guessed', () => {
  const { state } = sample();
  assert.deepEqual(L.warnings(get(state, 'WO-1005')), ['Priority is not set']);
  assert.deepEqual(L.warnings(get(state, 'WO-1008')), ['Completed with no technician assigned']);
  assert.deepEqual(L.warnings(get(state, 'WO-1010')), ['Due date is before the created date']);
});

test('importing the same file twice changes nothing', () => {
  const first = sample().state;
  const second = L.importCsv(first, csv);
  assert.deepEqual(second.state, first);
  assert.equal(second.report.added.length, 0);
});

test('bad rows are rejected with a reason and good rows still load', () => {
  const { state, report } = L.importCsv(L.emptyState(), HEAD +
    'WO-1,A,Buhler,x,High,New,,2026-02-30,2026-03-01\nWO-2,B,Buhler,x,High,Paused,,2026-03-01,2026-03-02\n' +
    ',C,Buhler,x,High,New,,2026-03-01,2026-03-02\nWO-4,D,Buhler,x\nWO-5,"Smith, ""Al""",Buhler,x,High,New,,2026-03-01,2026-03-02\n' +
    'WO-5,Other,Buhler,x,High,New,,2026-03-01,2026-03-02\n');
  assert.deepEqual(state.orders.map((o) => o.customer), ['Smith, "Al"']);
  assert.deepEqual(report.rejected.map((r) => r.line), [2, 3, 4, 5, 7]);
  assert.throws(() => L.importCsv(L.emptyState(), 'id,customer\n1,2'), /Missing column/);
});

test('status flow: only the next step or Cancelled', () => {
  let { state } = sample();
  assert.throws(() => L.changeStatus(state, 'WO-1002', 'Completed', boss), /Cannot move/);
  assert.throws(() => L.changeStatus(state, 'WO-1002', 'In Progress', boss), /Cannot move/);
  assert.throws(() => L.changeStatus(state, 'WO-1009', 'New', boss), /Cannot move/);
  for (const o of state.orders.filter((x) => x.status !== 'Cancelled')) {
    assert.equal(get(L.changeStatus(state, o.id, 'Cancelled', boss).state, o.id).status, 'Cancelled');
  }
});

test('cannot complete without a technician, can with one', () => {
  let { state } = sample();
  state = L.changeStatus(state, 'WO-1002', 'Scheduled', boss).state;
  state = L.changeStatus(state, 'WO-1002', 'In Progress', boss).state;
  assert.throws(() => L.changeStatus(state, 'WO-1002', 'Completed', boss), /Assign a technician/);
  state = L.updateOrder(state, 'WO-1002', { ...get(state, 'WO-1002'), assigned_to: 'D. Ortiz' }, boss).state;
  state = L.changeStatus(state, 'WO-1002', 'Completed', boss, new Date(2026, 11, 28, 23, 30)).state;
  assert.equal(get(state, 'WO-1002').completed_on, TODAY);
  assert.ok(L.updateOrder(state, 'WO-1002', { ...get(state, 'WO-1002'), assigned_to: '' }, boss).errors.assigned_to);
});

test('form validation', () => {
  const { state } = sample();
  const errs = (over) => Object.keys(L.createOrder(state, { ...good, ...over }, boss).errors || {});
  assert.deepEqual(errs({ customer: '  ' }), ['customer']);
  assert.deepEqual(errs({ priority: '' }), ['priority']);
  assert.deepEqual(errs({ due: '2026-11-30' }), ['due']);
  assert.deepEqual(errs({ assigned_to: 'Nobody' }), ['assigned_to']);
  const made = L.createOrder(state, good, boss);
  assert.equal(made.id, 'WO-1011');
  assert.equal(get(made.state, 'WO-1011').town, 'Buhler');
  assert.equal(get(made.state, 'WO-1011').status, 'New');
});

test('edits log only what changed, with old and new values', () => {
  const { state } = sample();
  const next = L.updateOrder(state, 'WO-1003', { ...get(state, 'WO-1003'), priority: 'High' }, boss).state;
  const added = next.audit.slice(state.audit.length);
  assert.equal(added.length, 1);
  assert.deepEqual([added[0].field, added[0].old_value, added[0].new_value], ['priority', 'Low', 'High']);
  assert.ok(added[0].changed_at);
});

test('technician sees and moves only their own orders', () => {
  const { state } = sample();
  assert.deepEqual(L.filterOrders(state, {}, nguyen, TODAY).map((o) => o.id), ['WO-1001', 'WO-1006', 'WO-1003']);
  assert.throws(() => L.changeStatus(state, 'WO-1010', 'In Progress', nguyen), /not found/);
  assert.throws(() => L.updateOrder(state, 'WO-1001', good, nguyen), /Only a dispatcher/);
  assert.equal(get(L.changeStatus(state, 'WO-1001', 'Completed', nguyen).state, 'WO-1001').status, 'Completed');
});

test('search, filters, sort and past due', () => {
  const { state } = sample();
  const ids = (f, day = TODAY) => L.filterOrders(state, f, boss, day).map((o) => o.id);
  assert.deepEqual(ids({ search: 'nguyen buhler' }), ['WO-1001', 'WO-1006']);
  assert.deepEqual(ids({ town: 'Inman', status: 'Scheduled' }), ['WO-1010']);
  assert.deepEqual(ids({ priority: 'Not set' }), ['WO-1005']);
  assert.deepEqual(ids({ flagged: true }), ['WO-1008', 'WO-1010', 'WO-1005']);
  assert.equal(ids({})[0], 'WO-1004');
  assert.equal(ids({ sort: 'desc' })[0], 'WO-1009');
  assert.equal(L.isPastDue(get(state, 'WO-1001'), '2026-11-04'), false);
  assert.equal(L.isPastDue(get(state, 'WO-1001'), '2026-11-05'), true);
});

test('summary', () => {
  const s = L.summary(sample().state.orders, TODAY);
  assert.deepEqual(s.byStatus, { New: 1, Scheduled: 3, 'In Progress': 2, Completed: 2, Cancelled: 1 });
  assert.equal(s.pastDue, 6);
  assert.equal(s.flagged, 3);
  assert.equal(s.avgDaysOpen, 2);
  assert.equal(s.estimated, 2);
});

test('export can be imported again, and formulas are made safe', () => {
  const { state } = sample();
  const again = L.importCsv(L.emptyState(), '\uFEFF' + L.toCsv(state.orders));
  assert.deepEqual(again.state.orders, state.orders);
  assert.match(L.toCsv([{ id: 'WO-1', customer: '=1+1, x' }]), /"'=1\+1, x"/);
});
