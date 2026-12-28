// Run with: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const L = require('../logic.js');

const csv = fs.readFileSync(path.join(__dirname, '../data/work-orders.csv'), 'utf8');
const boss = { role: 'dispatcher', name: '' };
const admin = { role: 'admin', name: '' };
const nguyen = { role: 'technician', name: 'T. Nguyen' };
const TODAY = '2026-12-28';
const sample = () => L.importCsv(L.emptyState(), csv);
const get = (s, id) => s.orders.find((o) => o.id === id);
const good = { account: 'Standard', service: 'Service down', homes_affected: '', businesses_affected: '', team: 'Residential', customer: 'Test', town: 'buhler', issue: 'No light', priority: 'High', assigned_to: '', created: '2026-12-01', due: '2026-12-05' };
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
  assert.deepEqual(ids({ show: 'data' }), ['WO-1008', 'WO-1001', 'WO-1010', 'WO-1005']);
  assert.equal(ids({})[0], 'WO-1004');
  assert.equal(ids({ sort: 'desc' })[0], 'WO-1009');
  assert.equal(L.isPastDue(get(state, 'WO-1001'), '2026-11-04'), false);
  assert.equal(L.isPastDue(get(state, 'WO-1001'), '2026-11-05'), true);
});

test('summary', () => {
  const s = L.summary(sample().state.orders, TODAY);
  assert.deepEqual(s.byStatus, { New: 1, Scheduled: 3, 'In Progress': 2, Completed: 2, Cancelled: 1 });
  assert.equal(s.pastDue, 6);
  assert.equal(s.flagged, 4);
  assert.equal(s.avgDaysOpen, 2);
  assert.equal(s.estimated, 2);
});

test('export can be imported again, and formulas are made safe', () => {
  const { state } = sample();
  const again = L.importCsv(L.emptyState(), '\uFEFF' + L.toCsv(state.orders));
  assert.deepEqual(again.state.orders, state.orders);
  assert.match(L.toCsv([{ id: 'WO-1', customer: '=1+1, x' }]), /"'=1\+1, x"/);
});

test('urgent sort: highest score first, closed last', () => {
  const { state } = sample();
  const ids = L.filterOrders(state, { sort: 'urgent' }, boss, TODAY).map((o) => o.id);
  assert.deepEqual(ids, ['WO-1001', 'WO-1002', 'WO-1005', 'WO-1006', 'WO-1010', 'WO-1003', 'WO-1004', 'WO-1008', 'WO-1009']);
  const early = L.filterOrders(state, { sort: 'urgent' }, boss, '2026-11-05').map((o) => o.id);
  assert.deepEqual(early.slice(0, 2), ['WO-1001', 'WO-1002']); // line damage and late, then a business
});

test('reschedule flags: call-ins, delays and overlapping jobs', () => {
  let { state } = sample();
  const why = (id) => L.rescheduleReasons(get(state, id), state, TODAY).join(' | ');
  assert.match(why('WO-1001'), /also in progress on WO-1006/);
  assert.equal(why('WO-1010'), '');
  state = L.setTechnician(state, 'D. Ortiz', { out_until: '2026-12-29' }, boss, TODAY).state;
  assert.match(why('WO-1010'), /D. Ortiz is out through 2026-12-29/);
  assert.equal(why('WO-1004'), ''); // completed
  assert.equal(why('WO-1003'), '');
  state = L.setDelay(state, 'WO-1001', 'Taking longer than expected', nguyen).state;
  assert.match(why('WO-1003'), /T. Nguyen is delayed on WO-1001/);
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { out_until: '2026-12-01' }, boss, TODAY), /past/);
});

test('recommendations: free before busy, nearest first, never someone who is out', () => {
  let { state } = sample();
  for (const [name, town] of [['A. Near', 'Hutchinson'], ['B. Far', 'McPherson'], ['C. Unknown', '']]) {
    state = L.addTechnician(state, name, admin).state;
    state = L.setTechnician(state, name, { town }, admin, TODAY).state;
  }
  const names = () => L.recommend(state, get(state, 'WO-1002'), TODAY).map((r) => r.name);
  assert.deepEqual(names(), ['A. Near', 'D. Ortiz', 'B. Far', 'C. Unknown', 'T. Nguyen']);
  state = L.setTechnician(state, 'A. Near', { out_until: TODAY }, boss, TODAY).state;
  assert.equal(names()[0], 'D. Ortiz');
  state = L.assign(state, 'WO-1002', 'D. Ortiz', boss).state;
  assert.equal(get(state, 'WO-1002').assigned_to, 'D. Ortiz');
  assert.throws(() => L.assign(state, 'WO-1002', 'T. Nguyen', nguyen), /Only a dispatcher/);
});

test('notes and additional work', () => {
  let { state } = sample();
  assert.throws(() => L.addNote(state, 'WO-1001', '  ', nguyen), /Write a note/);
  assert.throws(() => L.addNote(state, 'WO-1010', 'x', nguyen), /not found/);
  assert.throws(() => L.needsMoreWork(state, 'WO-1001', '', nguyen), /what work/);
  assert.throws(() => L.needsMoreWork(state, 'WO-1003', 'x', nguyen), /Only for/);
  state = L.needsMoreWork(state, 'WO-1001', 'Splice again', nguyen).state;
  assert.equal(get(state, 'WO-1001').status, 'In Progress');
  assert.equal(get(state, 'WO-1001').delay_reason, 'Needs additional work');
  const r = L.needsMoreWork(state, 'WO-1004', 'Signal dropped again', boss);
  assert.equal(get(r.state, 'WO-1004').status, 'Completed');
  assert.deepEqual([r.id, get(r.state, r.id).status, get(r.state, r.id).follow_up_of], ['WO-1011', 'New', 'WO-1004']);
  assert.throws(() => L.needsMoreWork(r.state, 'WO-1004', 'again', boss), /already open/);
});

test('MBS updates: changes only, with keys that stay the same', () => {
  let { state } = sample();
  assert.equal(L.mbsUpdates(state).length, 0);
  state = L.changeStatus(state, 'WO-1001', 'Completed', nguyen).state;
  const first = L.mbsUpdates(state);
  assert.deepEqual(first.map((u) => [u.work_order_id, u.field, u.new_value]), [['WO-1001', 'status', 'Completed']]);
  state = L.addNote(state, 'WO-1001', 'Done', nguyen).state;
  assert.equal(L.mbsUpdates(state)[0].key, first[0].key);
});

test('teams: guessed on import, filterable, and matched in recommendations', () => {
  let { state } = sample();
  const team = (t) => L.filterOrders(state, { team: t }, boss, TODAY).map((o) => o.id).sort();
  assert.deepEqual(team('Business'), ['WO-1002', 'WO-1004', 'WO-1005', 'WO-1009']);
  assert.deepEqual(team('Residential'), ['WO-1001', 'WO-1003', 'WO-1006', 'WO-1008', 'WO-1010']);
  state = L.setTechnician(state, 'D. Ortiz', { team: 'Residential' }, admin, TODAY).state;
  assert.equal(L.recommend(state, get(state, 'WO-1002'), TODAY)[0].name, 'T. Nguyen');
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { team: 'Business' }, boss, TODAY), /Only an admin/);
  assert.throws(() => L.addTechnician(state, 'X', boss), /Only an admin/);
  assert.throws(() => L.createOrder(state, good, admin), /Only a dispatcher/);
  assert.deepEqual(L.allowedStatuses(get(state, 'WO-1002'), admin), []);
});

test('points: the breaking point between homes, business, enterprise and MDU', () => {
  let { state } = sample();
  const add = (over) => { const m = L.createOrder(state, { ...good, customer: 'Customer ' + state.orders.length, created: TODAY, due: '2027-01-05', ...over }, boss); assert.ok(m.id, JSON.stringify(m.errors)); state = m.state; return m.id; };
  const points = (id) => L.score(get(state, id), state, TODAY).total;
  const enterprise = add({ team: 'Business', account: 'Enterprise SLA' });
  const block = add({ homes_affected: 12 });
  const zone = add({ homes_affected: 60, businesses_affected: 1 }); // 60 homes and a church
  const revenue = add({ team: 'Business', account: 'Top revenue account' });
  const mdu = add({ account: 'MDU bulk agreement', homes_affected: 12 });
  assert.deepEqual([zone, enterprise, revenue, mdu, block].map(points), [75, 55, 45, 37, 17]);
  assert.deepEqual(L.filterOrders(state, { sort: 'urgent' }, boss, TODAY).slice(0, 4).map((o) => o.id), [zone, enterprise, revenue, mdu]);
  assert.equal(L.breakingPoint(state), 50);
  const slow = add({ team: 'Business', account: 'Enterprise SLA', service: 'No outage' });
  assert.ok(points(slow) < points(enterprise));
  state = L.setPoints(state, { enterprise: 90 }, admin).state; // operations moves the breaking point to 100 homes
  assert.equal(L.breakingPoint(state), 100);
  assert.ok(points(enterprise) > points(zone));
  assert.throws(() => L.setPoints(state, { home: 5 }, boss), /Only an admin/);
  assert.throws(() => L.setPoints(state, { home: -1 }, admin), /between/);
});

test('line damage uses a placeholder count until a dispatcher confirms it', () => {
  let { state } = sample();
  assert.equal(get(state, 'WO-1001').homes_affected, 10);
  assert.match(L.warnings(get(state, 'WO-1001')).join(), /Confirm how many/);
  state = L.updateOrder(state, 'WO-1001', { ...get(state, 'WO-1001'), homes_affected: '24' }, boss).state;
  assert.deepEqual(L.warnings(get(state, 'WO-1001')), []);
  assert.deepEqual(state.audit.slice(-1).map((a) => [a.field, a.old_value, a.new_value]), [['homes_affected', '10', '24']]);
  assert.deepEqual(Object.keys(L.createOrder(state, { ...good, homes_affected: '2.5' }, boss).errors), ['homes_affected']);
});

test('call-ins: own only, logged on affected orders, jobs to cover in order', () => {
  let { state } = sample();
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { out_until: TODAY }, nguyen, TODAY), /for yourself/);
  assert.throws(() => L.setTechnician(state, 'T. Nguyen', { team: 'Business' }, nguyen, TODAY), /Only an admin/);
  assert.deepEqual(L.jobsToCover(state, 'T. Nguyen', TODAY), []);
  state = L.setTechnician(state, 'T. Nguyen', { out_until: TODAY }, nguyen, TODAY).state;
  assert.deepEqual(L.jobsToCover(state, 'T. Nguyen', TODAY).map((o) => o.id), ['WO-1001', 'WO-1006', 'WO-1003']);
  assert.deepEqual(state.audit.filter((a) => a.field === 'technician_out').map((a) => a.work_order_id), ['WO-1001', 'WO-1003', 'WO-1006']);
  assert.equal(L.mbsUpdates(state).length, 0);
  state = L.assign(state, 'WO-1001', 'D. Ortiz', boss).state;
  assert.equal(L.jobsToCover(state, 'T. Nguyen', TODAY).length, 2);
});

test('a job already rescheduled goes ahead of similar jobs', () => {
  let { state } = sample();
  assert.equal(L.timesMoved(state, 'WO-1006'), 0); // fixing the date format on import is not a reschedule
  state = L.updateOrder(state, 'WO-1003', { ...get(state, 'WO-1003'), due: '2026-11-20' }, boss).state;
  assert.equal(L.timesMoved(state, 'WO-1003'), 1);
  const ids = L.filterOrders(state, { sort: 'urgent' }, boss, TODAY).map((o) => o.id);
  assert.deepEqual(ids, ['WO-1001', 'WO-1002', 'WO-1005', 'WO-1006', 'WO-1003', 'WO-1010', 'WO-1004', 'WO-1008', 'WO-1009']);
});

test('vacation flags jobs due while away and keeps that person off the recommendations', () => {
  let { state } = sample();
  const made = L.createOrder(state, { ...good, due: '2027-01-06' }, boss);
  state = L.assign(made.state, made.id, 'D. Ortiz', boss).state;
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { vacation_from: '2027-01-04', vacation_until: '2027-01-08' }, boss, TODAY), /Only an admin/);
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { vacation_from: '2027-01-04', vacation_until: '' }, admin, TODAY), /both/);
  assert.throws(() => L.setTechnician(state, 'D. Ortiz', { vacation_from: '2027-01-08', vacation_until: '2027-01-04' }, admin, TODAY), /before it starts/);
  state = L.setTechnician(state, 'D. Ortiz', { vacation_from: '2027-01-04', vacation_until: '2027-01-08' }, admin, TODAY).state;
  assert.equal(L.isOut(state, 'D. Ortiz', TODAY), false);
  assert.equal(L.isOut(state, 'D. Ortiz', '2027-01-04'), true);
  assert.deepEqual(L.jobsToCover(state, 'D. Ortiz', TODAY).map((o) => o.id), [made.id]);
  state = L.assign(state, made.id, 'T. Nguyen', boss).state;
  assert.deepEqual(L.recommend(state, get(state, made.id), TODAY), []);
  assert.equal(L.recommend(state, get(state, 'WO-1001'), TODAY)[0].name, 'D. Ortiz'); // still fine for today's work
});

test('overtime: marked at 35 and 40 hours, this week only, recommended after others', () => {
  let { state } = sample();
  const hours = (n, h) => { state = L.setTechnician(state, n, { hours: h }, admin, TODAY).state; };
  state = L.addTechnician(state, 'A. Far', admin).state;
  hours('D. Ortiz', 34.5); assert.equal(L.overtime(state, 'D. Ortiz', TODAY).status, '');
  assert.equal(L.recommend(state, get(state, 'WO-1002'), TODAY)[0].name, 'D. Ortiz');
  hours('D. Ortiz', 35); assert.equal(L.overtime(state, 'D. Ortiz', TODAY).status, 'Near overtime');
  assert.equal(L.recommend(state, get(state, 'WO-1002'), TODAY)[0].name, 'A. Far');
  hours('D. Ortiz', 40); assert.equal(L.overtime(state, 'D. Ortiz', TODAY).status, 'In overtime');
  assert.equal(L.overtime(state, 'D. Ortiz', '2027-01-03').hours, null); // a new week starts blank
  assert.throws(() => hours('D. Ortiz', 200), /between/);
});

test('weekends: business trouble must be answered the same day', () => {
  const { state } = sample();
  const SAT = '2027-01-02', MON = '2027-01-04';
  assert.equal(L.respondToday(get(state, 'WO-1002'), SAT), true);
  assert.equal(L.respondToday(get(state, 'WO-1002'), '2027-01-03'), true);
  assert.equal(L.respondToday(get(state, 'WO-1002'), MON), false);
  assert.equal(L.respondToday(get(state, 'WO-1005'), SAT), false); // a planned router swap, not trouble
  assert.equal(L.respondToday(get(state, 'WO-1006'), SAT), false); // residential
  assert.equal(L.respondToday(get(state, 'WO-1004'), SAT), false); // closed
  assert.equal(L.score(get(state, 'WO-1002'), state, SAT).total - L.score(get(state, 'WO-1002'), state, MON).total, 20);
  assert.equal(L.filterOrders(state, { sort: 'urgent' }, boss, SAT)[0].id, 'WO-1002');
});

test('time allowed: standard by job, longer for business, and a dispatcher can set it', () => {
  const { state } = sample();
  assert.equal(L.estimateHours(get(state, 'WO-1003')), 1.5);
  assert.equal(L.estimateHours(get(state, 'WO-1002')), 2.25);
  assert.equal(L.estimateHours(get(state, 'WO-1009')), 4.5);
  assert.equal(L.estimateHours({ ...get(state, 'WO-1003'), est_hours: 5 }), 5);
  assert.deepEqual(Object.keys(L.createOrder(state, { ...good, est_hours: '-1', arrive_by: '25:00' }, boss).errors).sort(), ['arrive_by', 'est_hours']);
});

test('performance: on time, one visit, within time allowed', () => {
  let { state } = sample();
  const at = (h, m = 0) => new Date(2027, 0, 5, h, m);
  const run = (over, start, end) => {
    const m = L.createOrder(state, { ...good, assigned_to: 'T. Nguyen', due: '2027-01-05', arrive_by: '09:00', est_hours: '2', ...over }, boss);
    state = m.state;
    for (const [to, when] of [['Scheduled', at(7)], ['In Progress', start], ['Completed', end]]) state = L.changeStatus(state, m.id, to, nguyen, when).state;
    return m.id;
  };
  assert.deepEqual(L.performance(state, 'T. Nguyen').onTime, { good: 0, of: 0 }); // fixing capitalization on import is not an arrival
  run({}, at(8, 55), at(10, 30));             // on time, 1.6 hours of 2
  const late = run({}, at(9, 20), at(12, 30)); // late, 3.2 hours of 2
  state = L.needsMoreWork(state, late, 'Return with a splicer', boss).state;
  const p = L.performance(state, 'T. Nguyen');
  assert.deepEqual([p.onTime, p.firstVisit, p.inTime], [{ good: 1, of: 2 }, { good: 1, of: 2 }, { good: 1, of: 2 }]);
});

test('workload: a loaded technician is recommended after others, however quick they are', () => {
  let { state } = sample();
  assert.deepEqual([L.performance(state, 'T. Nguyen').balance, L.performance(state, 'D. Ortiz').balance], ['Heavy', 'Light']);
  state = L.addTechnician(state, 'E. Free', admin).state;
  state = L.changeStatus(state, 'WO-1010', 'In Progress', boss).state; // Ortiz is busy but not overloaded
  assert.deepEqual(L.recommend(state, get(state, 'WO-1002'), TODAY).map((r) => r.name), ['E. Free', 'D. Ortiz', 'T. Nguyen']);
});

test('repeat problems raise the score', () => {
  let { state } = sample();
  const points = (id) => L.score(get(state, id), state, TODAY).total;
  const before = points('WO-1003');
  state = L.logCall(L.logCall(state, 'WO-1003', boss).state, 'WO-1003', boss).state;
  assert.equal(points('WO-1003') - before, 10);
  assert.throws(() => L.logCall(state, 'WO-1001', nguyen), /Only a dispatcher/);
  const again = L.createOrder(state, { ...good, customer: 'a. brandt', town: 'inman', created: '2026-11-20', due: '2026-12-30' }, boss);
  assert.deepEqual(L.earlierOrders(again.state, get(again.state, again.id)), ['WO-1010']);
  assert.deepEqual(L.filterOrders(again.state, { show: 'repeat' }, boss, TODAY).map((o) => o.id), ['WO-1003', again.id]);
});

test('hospitals always go first, schools during the school year', () => {
  let { state } = sample();
  const add = (over) => { const m = L.createOrder(state, { ...good, team: 'Business', created: TODAY, due: '2027-01-05', ...over }, boss); assert.ok(m.id, JSON.stringify(m.errors)); state = m.state; return m.id; };
  const zone = add({ customer: 'Zone', homes_affected: 900 });
  const school = add({ customer: 'Test District', account: 'School district', service: 'Service degraded' });
  const hospital = add({ customer: 'Test Hospital', account: 'Hospital' });
  const planned = add({ customer: 'Other Hospital', account: 'Hospital', service: 'No outage' });
  const order = (day) => L.filterOrders(state, { sort: 'urgent' }, boss, day).map((o) => o.id);
  assert.deepEqual(order(TODAY).slice(0, 3), [hospital, school, zone]);
  assert.deepEqual(order('2027-07-05').slice(0, 2), [hospital, zone]); // summer
  assert.ok(order(TODAY).indexOf(planned) > 2);
  assert.equal(L.guessAccount('Example USD 999'), 'School district');
  assert.equal(L.guessAccount('Maple Dental'), 'Standard');
});

test('sent back to dispatch: flagged until a dispatcher sets a new date', () => {
  let { state } = sample();
  assert.throws(() => L.sendBack(state, 'WO-1006', '   ', nguyen), /Write a note/);
  assert.throws(() => L.setDelay(state, 'WO-1006', L.SENT_BACK, nguyen), /needs a note/);
  state = L.sendBack(state, 'WO-1006', 'Needs a second router', nguyen).state;
  assert.ok(state.audit.some((a) => a.field === 'note' && a.new_value === 'Needs a second router'));
  assert.equal(get(state, 'WO-1006').status, 'In Progress'); // status never moves backwards
  assert.ok(L.rescheduleReasons(get(state, 'WO-1006'), state, TODAY).includes(L.SENT_BACK));
  const same = L.updateOrder(state, 'WO-1006', { ...get(state, 'WO-1006'), priority: 'High' }, boss).state;
  assert.equal(get(same, 'WO-1006').delay_reason, L.SENT_BACK);
  state = L.updateOrder(state, 'WO-1006', { ...get(state, 'WO-1006'), due: '2026-12-29' }, boss).state;
  assert.equal(get(state, 'WO-1006').delay_reason, '');
  assert.equal(state.audit.at(-1).old_value, L.SENT_BACK);
});
