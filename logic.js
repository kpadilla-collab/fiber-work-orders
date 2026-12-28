// All business rules live here, with no page code, so they can be tested with Node.
(function (root) {
  'use strict';

  const STATUSES = ['New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'];
  const PRIORITIES = ['High', 'Medium', 'Low'];
  const NEXT = { New: 'Scheduled', Scheduled: 'In Progress', 'In Progress': 'Completed' };
  const FIELDS = ['customer', 'town', 'issue', 'priority', 'assigned_to', 'created', 'due'];
  const REQUIRED_HEADERS = ['id', 'customer', 'town', 'issue', 'priority', 'status', 'assigned_to', 'created', 'due'];
  const EXPORT_HEADERS = [...REQUIRED_HEADERS, 'completed_on'];

  const clean = (v) => String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
  const key = (v) => clean(v).toLowerCase();

  // ---------- dates (plain YYYY-MM-DD strings, so time zones cannot shift a day) ----------
  function isRealDate(y, m, d) {
    const t = new Date(Date.UTC(y, m - 1, d));
    return y >= 2000 && y <= 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  function parseDate(value) {
    const v = clean(value);
    let y, m, d, match;
    if ((match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v))) [y, m, d] = match.slice(1).map(Number);
    else if ((match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(v))) [m, d, y] = match.slice(1).map(Number); // US order
    else return null;
    if (!isRealDate(y, m, d)) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  function localDate(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  // ---------- capitalization ----------
  function normalizeStatus(value) {
    const k = key(value).replace(/[_-]+/g, ' ');
    if (k === 'canceled') return 'Cancelled';
    return STATUSES.find((s) => s.toLowerCase() === k) || null;
  }
  const normalizePriority = (value) => PRIORITIES.find((p) => p.toLowerCase() === key(value)) || null;
  // Reuse a spelling already in the system, so "buhler" and "Buhler" stay one town.
  const matchKnown = (value, known) => known.find((k) => key(k) === key(value)) || clean(value);

  // ---------- CSV ----------
  function parseCsv(text) {
    const rows = [];
    let row = [], cell = '', quoted = false, line = 1, start = 1;
    const src = String(text).replace(/^\uFEFF/, '');
    const endRow = () => {
      row.push(cell);
      if (row.some((c) => c.trim() !== '')) rows.push({ line: start, cells: row });
      row = []; cell = '';
    };
    for (let i = 0; i < src.length; i++) {
      const c = src[i];
      if (quoted) {
        if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else { if (c === '\n') line++; cell += c; }
      } else if (c === '"' && cell === '') quoted = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && src[i + 1] === '\n') i++;
        endRow(); line++; start = line;
      } else cell += c;
    }
    if (quoted) throw new Error('The file has an opening quote that is never closed.');
    endRow();
    return rows;
  }
  function csvCell(value) {
    let v = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; // stop spreadsheets running a cell as a formula
    return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
  }
  const toCsv = (orders) =>
    [EXPORT_HEADERS, ...orders.map((o) => EXPORT_HEADERS.map((h) => o[h]))]
      .map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  // ---------- audit ----------
  function audit(state, id, field, oldValue, newValue, actor, at) {
    state.audit.push({ work_order_id: id, field, old_value: oldValue || '', new_value: newValue || '', actor, changed_at: at });
  }

  // ---------- import ----------
  const emptyState = () => ({ orders: [], technicians: [], audit: [] });

  function importCsv(state, text, actor = 'Import', now = new Date()) {
    const next = structuredClone(state); // nothing is saved unless the whole import finishes
    const report = { added: [], skipped: [], rejected: [], notes: [] };
    const rows = parseCsv(text);
    if (!rows.length) throw new Error('The file is empty.');
    const headers = rows[0].cells.map((h) => key(h).replace(/ /g, '_'));
    const missing = REQUIRED_HEADERS.filter((h) => !headers.includes(h));
    if (missing.length) throw new Error('Missing column(s): ' + missing.join(', '));
    const at = now.toISOString();
    const inFile = new Set();

    for (const { line, cells } of rows.slice(1)) {
      const raw = Object.fromEntries(headers.map((h, i) => [h, clean(cells[i])]));
      const id = raw.id.toUpperCase();
      const reject = (reason) => report.rejected.push({ line, id: id || '(no id)', reason });
      const changes = [];

      if (cells.length !== headers.length) { reject(`Expected ${headers.length} columns, found ${cells.length}`); continue; }
      const problems = [];
      for (const f of ['id', 'customer', 'town', 'issue']) if (!raw[f]) problems.push(`${f} is blank`);
      const status = normalizeStatus(raw.status);
      if (!status) problems.push(`status "${raw.status}" is not recognized`);
      const created = parseDate(raw.created), due = parseDate(raw.due);
      if (!created) problems.push(`created date "${raw.created}" is not a valid date`);
      if (!due) problems.push(`due date "${raw.due}" is not a valid date`);
      const completed = raw.completed_on ? parseDate(raw.completed_on) : '';
      if (completed === null) problems.push(`completed_on "${raw.completed_on}" is not a valid date`);
      if (problems.length) { reject(problems.join('; ')); continue; }

      const priority = raw.priority ? normalizePriority(raw.priority) : '';
      const order = {
        id, customer: raw.customer, issue: raw.issue, status, created, due,
        town: matchKnown(raw.town, next.orders.map((o) => o.town)),
        priority: priority || '',
        assigned_to: matchKnown(raw.assigned_to, next.technicians),
        completed_on: status === 'Completed' ? completed : '',
      };

      const existing = next.orders.find((o) => o.id === id);
      if (existing) {
        const differs = [...FIELDS, 'status'].filter((f) => existing[f] !== order[f]);
        if (!differs.length) report.skipped.push({ line, id, reason: 'Duplicate of a row already loaded (same after fixing capitalization)' });
        else if (inFile.has(id)) reject(`Same id as an earlier row but different ${differs.join(', ')}; the first row was kept`);
        else report.skipped.push({ line, id, reason: `Already in the system with different ${differs.join(', ')}; the existing order was not overwritten` });
        continue;
      }

      for (const f of ['status', 'priority', 'town', 'assigned_to', 'created', 'due']) {
        if (raw[f] && raw[f] !== order[f]) changes.push([f, raw[f], order[f]]);
      }
      if (raw.priority && !priority) report.notes.push({ line, id, note: `Priority "${raw.priority}" is not recognized, so it was left as Not set` });
      audit(next, id, 'imported', '', `CSV line ${line}`, actor, at);
      for (const [f, from, to] of changes) {
        audit(next, id, f, from, to, actor + ' (cleanup)', at);
        report.notes.push({ line, id, note: `${f}: "${from}" became "${to || 'Not set'}"` });
      }
      if (order.assigned_to && !next.technicians.includes(order.assigned_to)) next.technicians.push(order.assigned_to);
      for (const w of warnings(order)) report.notes.push({ line, id, note: 'Needs attention: ' + w });
      next.orders.push(order);
      inFile.add(id);
      report.added.push(id);
    }
    return { state: next, report };
  }

  // ---------- checks ----------
  // Problems we keep visible on the order instead of guessing at a fix.
  function warnings(o) {
    const w = [];
    if (!o.priority) w.push('Priority is not set');
    if (o.due < o.created) w.push('Due date is before the created date');
    if (o.status === 'Completed' && !o.assigned_to) w.push('Completed with no technician assigned');
    return w;
  }
  const isPastDue = (o, today) => o.status !== 'Completed' && o.status !== 'Cancelled' && o.due < today;

  function validate(input, state, status) {
    const errors = {};
    const value = {
      customer: clean(input.customer), issue: clean(input.issue),
      town: matchKnown(input.town, state.orders.map((o) => o.town)),
      priority: normalizePriority(input.priority) || '',
      assigned_to: clean(input.assigned_to),
      created: parseDate(input.created) || '', due: parseDate(input.due) || '',
    };
    for (const f of ['customer', 'town', 'issue']) {
      if (!value[f]) errors[f] = 'Required';
      else if (value[f].length > 200) errors[f] = 'Keep this under 200 characters';
    }
    if (!value.priority) errors.priority = 'Choose High, Medium or Low';
    if (!value.created) errors.created = 'Enter a valid date';
    if (!value.due) errors.due = 'Enter a valid date';
    else if (value.created && value.due < value.created) errors.due = 'Due date cannot be before the created date';
    if (value.assigned_to && !state.technicians.includes(value.assigned_to)) errors.assigned_to = 'Choose a technician from the list';
    if (status === 'Completed' && !value.assigned_to) errors.assigned_to = 'A completed order must have a technician';
    return { errors, value, ok: Object.keys(errors).length === 0 };
  }

  // ---------- who can do what ----------
  const isDispatcher = (user) => user.role === 'dispatcher';
  const canSee = (user, o) => isDispatcher(user) || (user.role === 'technician' && !!user.name && o.assigned_to === user.name);
  const actorName = (user) => (isDispatcher(user) ? 'Dispatcher' : user.name);
  function find(state, id, user) {
    const o = state.orders.find((x) => x.id === id);
    if (!o || !canSee(user, o)) throw new Error('Work order not found');
    return o;
  }
  function allowedStatuses(o, user) {
    const list = [];
    if (NEXT[o.status]) list.push(NEXT[o.status]);
    if (o.status !== 'Cancelled' && isDispatcher(user)) list.push('Cancelled');
    return list;
  }

  // ---------- changes ----------
  function nextId(state) {
    const max = state.orders.reduce((n, o) => Math.max(n, Number((/^WO-(\d+)$/.exec(o.id) || [])[1]) || 0), 1000);
    return 'WO-' + (max + 1);
  }
  function createOrder(state, input, user, now = new Date()) {
    if (!isDispatcher(user)) throw new Error('Only a dispatcher can create work orders');
    const check = validate(input, state, 'New');
    if (!check.ok) return { errors: check.errors };
    const next = structuredClone(state);
    const order = { id: nextId(next), ...check.value, status: 'New', completed_on: '' };
    next.orders.push(order);
    const at = now.toISOString();
    audit(next, order.id, 'new_order', '', order.id, actorName(user), at);
    for (const f of FIELDS) if (order[f]) audit(next, order.id, f, '', order[f], actorName(user), at);
    return { state: next, id: order.id };
  }
  function updateOrder(state, id, input, user, now = new Date()) {
    if (!isDispatcher(user)) throw new Error('Only a dispatcher can edit work orders');
    const check = validate(input, state, find(state, id, user).status);
    if (!check.ok) return { errors: check.errors };
    const next = structuredClone(state);
    const order = find(next, id, user);
    for (const f of FIELDS) {
      if (order[f] === check.value[f]) continue;
      audit(next, id, f, order[f], check.value[f], actorName(user), now.toISOString());
      order[f] = check.value[f];
    }
    return { state: next, id };
  }
  function changeStatus(state, id, to, user, now = new Date()) {
    const next = structuredClone(state);
    const order = find(next, id, user);
    if (!allowedStatuses(order, user).includes(to)) throw new Error(`Cannot move from ${order.status} to ${to}`);
    if (to === 'Completed' && !order.assigned_to) throw new Error('Assign a technician before marking this Completed');
    audit(next, id, 'status', order.status, to, actorName(user), now.toISOString());
    order.status = to;
    if (to === 'Completed') order.completed_on = localDate(now);
    return { state: next, id };
  }
  function addTechnician(state, name, user) {
    if (!isDispatcher(user)) throw new Error('Only a dispatcher can add technicians');
    const n = clean(name);
    if (!n) throw new Error('Enter a name');
    if (state.technicians.some((t) => key(t) === key(n))) throw new Error(`${n} is already on the list`);
    const next = structuredClone(state);
    next.technicians.push(n);
    return { state: next };
  }

  // ---------- list and summary ----------
  function filterOrders(state, f, user, today) {
    const words = key(f.search).split(' ').filter(Boolean);
    return state.orders
      .filter((o) => canSee(user, o))
      .filter((o) => !f.status || o.status === f.status)
      .filter((o) => !f.town || o.town === f.town)
      .filter((o) => !f.priority || (f.priority === 'Not set' ? !o.priority : o.priority === f.priority))
      .filter((o) => !f.pastDue || isPastDue(o, today))
      .filter((o) => !f.flagged || warnings(o).length > 0)
      .filter((o) => {
        const hay = key([o.id, o.customer, o.town, o.issue, o.assigned_to].join(' '));
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => (a.due.localeCompare(b.due) || a.id.localeCompare(b.id)) * (f.sort === 'desc' ? -1 : 1));
  }
  function summary(orders, today) {
    const byStatus = Object.fromEntries(STATUSES.map((s) => [s, orders.filter((o) => o.status === s).length]));
    const spans = [];
    let estimated = 0, excluded = 0;
    for (const o of orders.filter((x) => x.status === 'Completed')) {
      const days = daysBetween(o.created, o.completed_on || o.due); // no completion date in the old export
      if (days < 0) { excluded++; continue; }
      if (!o.completed_on) estimated++;
      spans.push(days);
    }
    return {
      total: orders.length, byStatus, estimated, excluded,
      pastDue: orders.filter((o) => isPastDue(o, today)).length,
      flagged: orders.filter((o) => warnings(o).length > 0).length,
      avgDaysOpen: spans.length ? spans.reduce((a, b) => a + b, 0) / spans.length : null,
    };
  }

  const api = {
    STATUSES, PRIORITIES, FIELDS, emptyState, parseDate, localDate, normalizeStatus, normalizePriority, parseCsv, toCsv,
    importCsv, warnings, isPastDue, validate, canSee, allowedStatuses, createOrder, updateOrder, changeStatus,
    addTechnician, filterOrders, summary,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
