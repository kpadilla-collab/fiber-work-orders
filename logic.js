// All business rules live here, with no page code, so they can be tested with Node.
(function (root) {
  'use strict';

  const STATUSES = ['New', 'Scheduled', 'In Progress', 'Completed', 'Cancelled'];
  const PRIORITIES = ['High', 'Medium', 'Low'];
  const NEXT = { New: 'Scheduled', Scheduled: 'In Progress', 'In Progress': 'Completed' };
  const TEAMS = ['Residential', 'Business'];
  const ACCOUNTS = ['Standard', 'MDU bulk agreement', 'Top revenue account', 'Enterprise SLA', 'Hospital', 'School district'];
  const CRITICAL = ['Hospital', 'School district'];
  const guessAccount = (customer) => (/\bhospital\b|\bmedical center\b/i.test(customer) ? 'Hospital' : /\bUSD\b|\bschools?\b/i.test(customer) ? 'School district' : ACCOUNTS[0]);
  const SERVICES = ['Service down', 'Service degraded', 'No outage'];
  // Starting values, not IdeaTek policy. An admin can change them.
  const POINTS = { home: 1, business: 10, mdu: 20, revenue: 30, enterprise: 40, weekend: 20, repeat: 5 };
  const LINE_DAMAGE = /fiber cut|cut fiber|conduit|pedestal|outage/i;
  const PLACEHOLDER_HOMES = 10; // stands in for line damage until someone counts
  const COUNTS = ['homes_affected', 'businesses_affected'];
  const FIELDS = ['team', 'account', 'service', 'homes_affected', 'businesses_affected', 'customer', 'town', 'issue', 'priority', 'assigned_to', 'created', 'due', 'arrive_by', 'est_hours'];
  const REQUIRED_HEADERS = ['id', 'customer', 'town', 'issue', 'priority', 'status', 'assigned_to', 'created', 'due'];
  const EXPORT_HEADERS = [...REQUIRED_HEADERS, 'completed_on', 'delay_reason', 'team', 'account', 'service', ...COUNTS, 'arrive_by', 'est_hours', 'calls'];
  const MORE_WORK = 'Needs additional work';
  const SENT_BACK = 'Sent back to dispatch to reschedule';
  const DELAYS = ['Taking longer than expected', 'Running behind', 'Waiting on parts or access', MORE_WORK, SENT_BACK];
  // Approximate town centers, used only for straight-line distance.
  const TOWNS = {
    Buhler: [38.134, -97.770], Hutchinson: [38.061, -97.930], Inman: [38.231, -97.774],
    McPherson: [38.371, -97.664], Newton: [38.047, -97.345],
  };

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
  const normalizeTeam = (value) => TEAMS.find((t) => t.toLowerCase() === key(value)) || '';
  // The old export has no team. "J. Alvarez" reads as a person, "Maple Dental" as a business. A dispatcher can correct it.
  const guessTeam = (customer) => (/^[A-Z]\.\s/.test(customer) ? 'Residential' : 'Business');
  const pick = (list, value) => list.find((x) => x.toLowerCase() === key(value)) || '';
  // The old export does not say whether service is out, so it is read from the issue text.
  const guessService = (issue) => (LINE_DAMAGE.test(issue) || /no signal|no service|no internet|down\b/i.test(issue) ? SERVICES[0]
    : /slow|drop|static|intermittent/i.test(issue) ? SERVICES[1] : SERVICES[2]);
  function guessCounts(team, issue) {
    if (LINE_DAMAGE.test(issue)) return { homes_affected: PLACEHOLDER_HOMES, businesses_affected: team === 'Business' ? 1 : 0, counts_confirmed: false };
    return { homes_affected: team === 'Business' ? 0 : 1, businesses_affected: team === 'Business' ? 1 : 0, counts_confirmed: true };
  }
  const parseTime = (v) => (clean(v) === '' ? '' : /^([01]\d|2[0-3]):[0-5]\d$/.test(clean(v)) ? clean(v) : null);
  const parseHours = (v) => (clean(v) === '' ? '' : Number(v) > 0 && Number(v) <= 80 ? Number(v) : null);
  const parseCount = (v) => (clean(v) === '' ? 0 : /^\d{1,6}$/.test(clean(v)) ? Number(clean(v)) : null);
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
    [EXPORT_HEADERS, ...orders.map((o) => EXPORT_HEADERS.map((h) => (COUNTS.includes(h) && !o.counts_confirmed ? '' : o[h])))]
      .map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

  // ---------- audit ----------
  function audit(state, id, field, oldValue, newValue, actor, at) {
    state.audit.push({ work_order_id: id, field, old_value: String(oldValue ?? ''), new_value: String(newValue ?? ''), actor, changed_at: at });
  }

  // ---------- import ----------
  const emptyState = () => ({ orders: [], technicians: [], techInfo: {}, audit: [] });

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
    let guessed = 0, guessedImpact = 0;
    const blank = (v) => !clean(v);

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
      const homes = parseCount(raw.homes_affected), businesses = parseCount(raw.businesses_affected);
      if (homes === null || businesses === null) { reject('The number of customers affected is not a whole number'); continue; }
      const team = normalizeTeam(raw.team), noCounts = homes + businesses === 0;
      const finalTeam = team || guessTeam(raw.customer);
      const impact = !noCounts && !blank(raw.service);
      const counts = noCounts ? guessCounts(finalTeam, raw.issue) : { homes_affected: homes, businesses_affected: businesses, counts_confirmed: true };
      const order = {
        id, team: finalTeam, account: pick(ACCOUNTS, raw.account) || guessAccount(raw.customer), service: pick(SERVICES, raw.service) || guessService(raw.issue), ...counts, customer: raw.customer, issue: raw.issue, status, created, due,
        town: matchKnown(raw.town, next.orders.map((o) => o.town)),
        priority: priority || '',
        assigned_to: matchKnown(raw.assigned_to, next.technicians),
        completed_on: status === 'Completed' ? completed : '',
        delay_reason: DELAYS.find((d) => key(d) === key(raw.delay_reason)) || '',
        arrive_by: parseTime(raw.arrive_by) || '', est_hours: parseHours(raw.est_hours) || '', calls: parseCount(raw.calls) || 1,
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
      if (!impact) { guessedImpact++; for (const f of ['service', ...COUNTS]) if (String(raw[f] ?? '') !== String(order[f])) audit(next, id, f, raw[f], order[f], actor + ' (cleanup)', at); }
      if (!team) { guessed++; audit(next, id, 'team', raw.team, order.team, actor + ' (cleanup)', at); }
      if (!raw.account && order.account !== ACCOUNTS[0]) {
        audit(next, id, 'account', '', order.account, actor + ' (cleanup)', at);
        report.notes.push({ line, id, note: `Account type was guessed as ${order.account} from the customer name` });
      }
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
    if (guessedImpact) report.notes.unshift({ line: 1, id: 'all rows', note: `Outage and customers affected were missing on ${guessedImpact} orders, so they were guessed from the issue. Open line damage uses ${PLACEHOLDER_HOMES} homes until someone enters the real count` });
    if (guessed) report.notes.unshift({ line: 1, id: 'all rows', note: `Team was missing on ${guessed} orders, so Residential or Business was guessed from the customer name` });
    return { state: next, report };
  }

  // ---------- checks ----------
  // Problems we keep visible on the order instead of guessing at a fix.
  function warnings(o) {
    const w = [];
    if (!o.priority) w.push('Priority is not set');
    if (isOpen(o) && o.counts_confirmed === false) w.push(`Confirm how many customers are affected (${PLACEHOLDER_HOMES} homes is a placeholder)`);
    if (o.due < o.created) w.push('Due date is before the created date');
    if (o.status === 'Completed' && !o.assigned_to) w.push('Completed with no technician assigned');
    return w;
  }
  const isPastDue = (o, today) => o.status !== 'Completed' && o.status !== 'Cancelled' && o.due < today;

  function validate(input, state, status) {
    const errors = {};
    const value = {
      team: normalizeTeam(input.team), account: pick(ACCOUNTS, input.account) || ACCOUNTS[0], service: pick(SERVICES, input.service),
      homes_affected: parseCount(input.homes_affected), businesses_affected: parseCount(input.businesses_affected),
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
    if (!value.team) errors.team = 'Choose Residential or Business';
    value.arrive_by = parseTime(input.arrive_by);
    value.est_hours = parseHours(input.est_hours);
    if (value.arrive_by === null) errors.arrive_by = 'Enter a time such as 09:30';
    if (value.est_hours === null) errors.est_hours = 'Enter hours between 0 and 80, or leave blank';
    if (!value.service) errors.service = 'Choose one';
    for (const f of COUNTS) if (value[f] === null) errors[f] = 'Enter a whole number';
    if (value.homes_affected === 0 && value.businesses_affected === 0 && value.team) value[value.team === 'Business' ? 'businesses_affected' : 'homes_affected'] = 1;
    if ((value.account === 'Enterprise SLA' || CRITICAL.includes(value.account)) && value.team !== 'Business') errors.account = `${value.account} is for the Business team`;
    if (!value.priority) errors.priority = 'Choose High, Medium or Low';
    if (!value.created) errors.created = 'Enter a valid date';
    if (!value.due) errors.due = 'Enter a valid date';
    else if (value.created && value.due < value.created) errors.due = 'Due date cannot be before the created date';
    if (value.assigned_to && !state.technicians.includes(value.assigned_to)) errors.assigned_to = 'Choose a technician from the list';
    if (status === 'Completed' && !value.assigned_to) errors.assigned_to = 'A completed order must have a technician';
    return { errors, value, ok: Object.keys(errors).length === 0 };
  }

  // ---------- scheduling ----------
  const isOpen = (o) => o.status !== 'Completed' && o.status !== 'Cancelled';
  const addDays = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
  const techInfo = (state, name) => (state.techInfo && state.techInfo[name]) || { out_until: '', town: '', team: '' };
  // Two kinds of time off: a call-in (from now through out_until) and a planned vacation (a date range).
  const onVacation = (i, date) => !!i.vacation_from && i.vacation_from <= date && date <= i.vacation_until;
  const awayUntil = (state, name, date) => {
    const i = techInfo(state, name);
    return [i.out_until >= date ? i.out_until : '', onVacation(i, date) ? i.vacation_until : ''].sort().pop() || '';
  };
  const isOut = (state, name, today) => !!name && awayUntil(state, name, today) !== '';
  // Will time off keep this technician from this job? Returns the reason, or ''.
  function awayFor(state, name, due, today) {
    const until = awayUntil(state, name, today), i = techInfo(state, name);
    if (until && due <= until) return `${name} is out through ${until}`;
    return due >= today && onVacation(i, due) ? `${name} is on vacation ${i.vacation_from} to ${i.vacation_until}` : '';
  }
  // Hours count only for the week they were entered (weeks start Sunday), so old numbers never linger.
  const weekStart = (d) => addDays(d, -new Date(d + 'T00:00:00Z').getUTCDay());
  function overtime(state, name, today) {
    const i = techInfo(state, name);
    if (i.hours == null || i.hours === '' || i.hours_week !== weekStart(today)) return { hours: null, status: '' };
    return { hours: i.hours, status: i.hours >= 40 ? 'In overtime' : i.hours >= 35 ? 'Near overtime' : '' };
  }

  // Standard job times in hours. A dispatcher can type over them. Business jobs are allowed half again as long.
  // Discovery notes in MBS could supply better numbers later.
  const JOB_HOURS = [[/fiber cut|conduit|pedestal/i, 4], [/install/i, 3], [/replac/i, 1.5], [/swap/i, 1], [/slow|drop|static|signal|intermittent/i, 1.5]];
  function estimateHours(o) {
    if (o.est_hours) return o.est_hours;
    const hit = JOB_HOURS.find(([words]) => words.test(o.issue));
    return (hit ? hit[1] : 2) * (o.team === 'Business' ? 1.5 : 1);
  }
  // Arrival and finish times come from the status changes the technician already makes.
  function jobTimes(state, o) {
    const at = (to) => { const a = state.audit.find((x) => x.work_order_id === o.id && x.field === 'status' && x.new_value === to && !x.actor.endsWith('(cleanup)')); return a ? new Date(a.changed_at) : null; };
    const start = at('In Progress'), end = at('Completed');
    return { start, end, hours: start && end ? (end - start) / 3600000 : null };
  }
  function arrivedOnTime(state, o) {
    const { start } = jobTimes(state, o);
    if (!start) return null;
    const day = localDate(start), time = `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`;
    return day < o.due || (day === o.due && (!o.arrive_by || time <= o.arrive_by));
  }
  const cameBack = (state, id) => state.orders.some((o) => o.follow_up_of === id)
    || state.audit.some((a) => a.work_order_id === id && a.field === 'delay_reason' && a.new_value === MORE_WORK);

  // Work is shared by estimated hours. Heavy means at least 25% and 2 hours over the team average.
  // Speed is left out on purpose, so finishing on time does not earn someone more jobs.
  function workload(state) {
    const hours = new Map(state.technicians.map((t) => [t, state.orders.filter((o) => o.assigned_to === t && isOpen(o)).reduce((n, o) => n + estimateHours(o), 0)]));
    const average = hours.size ? [...hours.values()].reduce((a, b) => a + b, 0) / hours.size : 0;
    const balance = (t) => { const h = hours.get(t) || 0; return h >= average * 1.25 && h - average >= 2 ? 'Heavy' : average - h >= 2 && h <= average * 0.75 ? 'Light' : 'Balanced'; };
    return { hours, average, balance };
  }
  function performance(state, name) {
    const mine = state.orders.filter((o) => o.assigned_to === name), done = mine.filter((o) => o.status === 'Completed');
    const rate = (list, good) => ({ good: list.filter(good).length, of: list.length });
    const load = workload(state);
    return {
      name, completed: done.length,
      onTime: rate(mine.filter((o) => arrivedOnTime(state, o) !== null), (o) => arrivedOnTime(state, o)),
      firstVisit: rate(done, (o) => !cameBack(state, o.id)),
      inTime: rate(done.filter((o) => jobTimes(state, o).hours !== null), (o) => jobTimes(state, o).hours <= estimateHours(o)),
      openJobs: mine.filter(isOpen).length, openHours: load.hours.get(name) || 0, balance: load.balance(name),
    };
  }

  // The same customer in the same town with another order in the 30 days before this one.
  const earlierOrders = (state, o) => state.orders.filter((x) => x.id !== o.id && x.status !== 'Cancelled' && key(x.customer) === key(o.customer) && key(x.town) === key(o.town)
    && (x.created < o.created || (x.created === o.created && x.id < o.id)) && daysBetween(x.created, o.created) <= 30).map((x) => x.id);
  const isRepeat = (state, o) => isOpen(o) && ((o.calls || 1) > 1 || earlierOrders(state, o).length > 0);

  // Why an open order may need a new date or a different technician.
  function rescheduleReasons(o, state, today, now = new Date()) {
    if (!isOpen(o)) return [];
    const why = [], tech = o.assigned_to;
    const started = o.status === 'In Progress' ? jobTimes(state, o).start : null;
    if (started && localDate(started) === localDate(now) && (now - started) / 3600000 > estimateHours(o)) why.push(`Over the ${estimateHours(o)} hours allowed`);
    if (o.delay_reason) why.push(o.delay_reason);
    if (o.status === 'In Progress' && o.due < today && !o.delay_reason) why.push('Still in progress after its due date');
    if (!tech) return why;
    const away = awayFor(state, tech, o.due, today);
    if (away) why.push(away);
    const others = state.orders.filter((x) => x.id !== o.id && x.assigned_to === tech && isOpen(x));
    const active = others.filter((x) => x.status === 'In Progress' && x.delay_reason !== SENT_BACK).map((x) => x.id);
    if (o.status === 'In Progress' && active.length) why.push(`${tech} is also in progress on ${active.join(', ')}`);
    const behind = others.filter((x) => x.delay_reason).map((x) => x.id);
    if (o.status !== 'In Progress' && behind.length && o.due <= addDays(today, 3)) why.push(`${tech} is delayed on ${behind.join(', ')}`);
    return why;
  }

  function milesBetween(a, b) {
    if (key(a) === key(b)) return 0;
    const p = TOWNS[a], q = TOWNS[b], rad = Math.PI / 180;
    if (!p || !q) return null;
    const h = Math.sin((q[0] - p[0]) * rad / 2) ** 2 + Math.cos(p[0] * rad) * Math.cos(q[0] * rad) * Math.sin((q[1] - p[1]) * rad / 2) ** 2;
    return Math.round(7918 * Math.asin(Math.sqrt(h)));
  }
  // Open jobs a technician cannot get to while out, most urgent first.
  const jobsToCover = (state, name, today) => filterOrders(state, { sort: 'urgent' }, { role: 'dispatcher' }, today)
    .filter((o) => o.assigned_to === name && isOpen(o) && awayFor(state, name, o.due, today));
  // How many times the due date has been moved in this app. A customer moved once should not be moved again.
  const timesMoved = (state, id) => state.audit.filter((a) => a.work_order_id === id && a.field === 'due' && a.old_value && !a.actor.endsWith('(cleanup)')).length;

  // Best guess at where a technician is: job in progress, then next job, then home town.
  function techLocation(state, name, exceptId) {
    const mine = state.orders.filter((o) => o.assigned_to === name && isOpen(o) && o.id !== exceptId).sort((a, b) => a.due.localeCompare(b.due));
    const now = mine.find((o) => o.status === 'In Progress');
    if (now) return { town: now.town, from: 'working on ' + now.id };
    if (mine[0]) return { town: mine[0].town, from: 'next job ' + mine[0].id };
    return { town: techInfo(state, name).town, from: 'home town' };
  }
  // Right team first, then anyone without a heavy workload, then free before busy, then away from overtime, then nearest. Anyone out is left off.
  function recommend(state, o, today) {
    const load = workload(state);
    return state.technicians.filter((t) => t !== o.assigned_to && !isOut(state, t, today) && !awayFor(state, t, o.due, today)).map((name) => {
      const others = state.orders.filter((x) => x.assigned_to === name && isOpen(x) && x.id !== o.id);
      const place = techLocation(state, name, o.id);
      const team = techInfo(state, name).team || '';
      const ot = overtime(state, name, today);
      return { name, team, hours: ot.hours, overtime: ot.status, balance: load.balance(name), loadHours: load.hours.get(name), match: !team || team === o.team, busy: others.some((x) => x.status === 'In Progress'), open: others.length, ...place, miles: place.town ? milesBetween(place.town, o.town) : null };
    }).sort((a, b) => b.match - a.match || (a.balance === 'Heavy') - (b.balance === 'Heavy') || a.busy - b.busy || !!a.overtime - !!b.overtime || (a.miles ?? 1e9) - (b.miles ?? 1e9) || a.open - b.open || a.name.localeCompare(b.name));
  }

  // ---------- who can do what ----------
  const isDispatcher = (user) => user.role === 'dispatcher';
  const isAdmin = (user) => user.role === 'admin';
  const canSee = (user, o) => isDispatcher(user) || isAdmin(user) || (user.role === 'technician' && !!user.name && o.assigned_to === user.name);
  const actorName = (user) => (isDispatcher(user) ? 'Dispatcher' : isAdmin(user) ? 'Admin' : user.name);
  function find(state, id, user) {
    const o = state.orders.find((x) => x.id === id);
    if (!o || !canSee(user, o)) throw new Error('Work order not found');
    return o;
  }
  function allowedStatuses(o, user) {
    const list = [];
    if (NEXT[o.status] && !isAdmin(user)) list.push(NEXT[o.status]);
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
    const order = { id: nextId(next), ...check.value, status: 'New', completed_on: '', delay_reason: '', counts_confirmed: true, calls: 1 };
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
    order.counts_confirmed = true; // a dispatcher has reviewed the form
    // A new due date answers a job that was sent back.
    if (order.delay_reason === SENT_BACK && order.due !== find(state, id, user).due) {
      audit(next, id, 'delay_reason', SENT_BACK, '', actorName(user), now.toISOString());
      order.delay_reason = '';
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
  // One place for the small single-field changes, so each one is always logged.
  function setField(state, id, field, value, user, now) {
    const next = structuredClone(state);
    const order = find(next, id, user);
    if (!isOpen(order)) throw new Error(`${id} is ${order.status}, so this cannot be changed`);
    if ((order[field] || '') === value) return { state, id };
    audit(next, id, field, order[field], value, actorName(user), now.toISOString());
    order[field] = value;
    return { state: next, id };
  }
  function setDelay(state, id, reason, user, now = new Date()) {
    if (reason && !DELAYS.includes(reason)) throw new Error('Choose a reason from the list');
    if (reason === SENT_BACK) throw new Error('Use Send back to dispatch, which needs a note');
    return setField(state, id, 'delay_reason', reason, user, now);
  }
  function sendBack(state, id, note, user, now = new Date()) {
    if (!String(note || '').trim()) throw new Error('Write a note so dispatch knows why');
    if (!isOpen(find(state, id, user))) throw new Error('This order is already closed');
    return setField(addNote(state, id, note, user, now).state, id, 'delay_reason', SENT_BACK, user, now);
  }
  function logCall(state, id, user, now = new Date()) {
    if (!isDispatcher(user)) throw new Error('Only a dispatcher can log a call');
    return setField(state, id, 'calls', (find(state, id, user).calls || 1) + 1, user, now);
  }
  function assign(state, id, name, user, now = new Date()) {
    if (!isDispatcher(user)) throw new Error('Only a dispatcher can assign technicians');
    if (!state.technicians.includes(name)) throw new Error('Choose a technician from the list');
    return setField(state, id, 'assigned_to', name, user, now);
  }
  function addNote(state, id, text, user, now = new Date()) {
    const note = String(text || '').trim();
    if (!note) throw new Error('Write a note first');
    if (note.length > 1000) throw new Error('Keep notes under 1,000 characters');
    const next = structuredClone(state);
    find(next, id, user);
    audit(next, id, 'note', '', note, actorName(user), now.toISOString());
    return { state: next, id };
  }
  // In progress: the order stays open and is marked. Completed: a linked follow-up is opened,
  // so the finished order keeps its history and the status flow never runs backwards.
  function needsMoreWork(state, id, text, user, now = new Date()) {
    const order = find(state, id, user);
    if (!['In Progress', 'Completed'].includes(order.status)) throw new Error('Only for orders that are In Progress or Completed');
    if (!String(text || '').trim()) throw new Error('Write a note saying what work is still needed');
    let next = addNote(state, id, text, user, now).state;
    if (order.status === 'In Progress') return setDelay(next, id, MORE_WORK, user, now);
    if (next.orders.some((o) => o.follow_up_of === id && isOpen(o))) throw new Error('A follow-up for this order is already open');
    next = structuredClone(next);
    const at = now.toISOString(), today = localDate(now), who = actorName(user);
    const follow = {
      ...order, id: nextId(next), issue: ('Follow-up: ' + order.issue).slice(0, 200), status: 'New', created: today, due: addDays(today, 7),
      completed_on: '', delay_reason: '', follow_up_of: id, arrive_by: '', est_hours: '', calls: 1,
    };
    next.orders.push(follow);
    audit(next, id, 'follow_up', '', follow.id, who, at);
    audit(next, follow.id, 'new_order', '', follow.id, who, at);
    audit(next, follow.id, 'follow_up_of', '', id, who, at);
    for (const f of FIELDS) if (follow[f]) audit(next, follow.id, f, '', follow[f], who, at);
    audit(next, follow.id, 'note', '', String(text).trim(), who, at);
    return { state: next, id: follow.id };
  }

  // ---------- hand-off to MBS ----------
  // Every change made in the app, in order, ready for a server to send. Not connected to MBS.
  // The key never changes, so sending the same update twice can be recognized and ignored.
  const mbsUpdates = (state) => state.audit
    .map((a, i) => ({ key: `${a.work_order_id}-${i + 1}`, ...a }))
    .filter((a) => a.field !== 'imported' && a.field !== 'technician_out' && !a.actor.endsWith('(cleanup)'));

  // Technicians call in for themselves; dispatchers and admins can do it for anyone.
  // Only an admin changes a team, home town, vacation or hours. This is the one place time off is set, so a
  // time-off system such as Paylocity could feed it later. It stores dates only, never a reason.
  function setTechnician(state, name, change, user, today, now = new Date()) {
    if (!isDispatcher(user) && !isAdmin(user) && user.name !== name) throw new Error('You can only call in for yourself');
    if (!isAdmin(user) && Object.keys(change).some((k) => k !== 'out_until')) throw new Error('Only an admin can change a team, home town, vacation or hours');
    if (!state.technicians.includes(name)) throw new Error('Technician not found');
    const info = { ...techInfo(state, name), ...change };
    if (change.out_until) {
      info.out_until = parseDate(change.out_until);
      if (!info.out_until) throw new Error('Enter a valid date');
      if (info.out_until < today) throw new Error('The out-through date is in the past');
    }
    if ('vacation_from' in change || 'vacation_until' in change) {
      for (const f of ['vacation_from', 'vacation_until']) {
        info[f] = info[f] ? parseDate(info[f]) : '';
        if (info[f] === null) throw new Error('Enter a valid date');
      }
      if (!info.vacation_from !== !info.vacation_until) throw new Error('Enter both the first and last day of the vacation');
      if (info.vacation_until < info.vacation_from) throw new Error('The vacation ends before it starts');
    }
    if ('hours' in change) {
      const h = change.hours === '' ? '' : Number(change.hours);
      if (h !== '' && !(h >= 0 && h <= 168)) throw new Error('Enter hours between 0 and 168');
      info.hours = h;
      info.hours_week = weekStart(today);
    }
    info.team = normalizeTeam(info.team);
    info.town = clean(info.town);
    const next = structuredClone(state);
    next.techInfo = { ...next.techInfo, [name]: info };
    // Log it on every open order whose coverage changed.
    for (const o of next.orders) {
      if (o.assigned_to !== name || !isOpen(o)) continue;
      const before = awayFor(state, name, o.due, today), after = awayFor(next, name, o.due, today);
      if (before !== after) audit(next, o.id, 'technician_out', before, after || `${name} is available`, actorName(user), now.toISOString());
    }
    return { state: next };
  }
  function addTechnician(state, name, user) {
    if (!isAdmin(user)) throw new Error('Only an admin can add technicians');
    const n = clean(name);
    if (!n) throw new Error('Enter a name');
    if (state.technicians.some((t) => key(t) === key(n))) throw new Error(`${n} is already on the list`);
    const next = structuredClone(state);
    next.technicians.push(n);
    return { state: next };
  }

  // ---------- list and summary ----------
  // ---------- what to work next ----------
  const pointsFor = (state) => ({ ...POINTS, ...state.points });
  // Business trouble is covered seven days a week, so on Saturday and Sunday it cannot wait for Monday.
  const isWeekend = (today) => [0, 6].includes(new Date(today + 'T00:00:00Z').getUTCDay());
  const respondToday = (o, today) => isWeekend(today) && isOpen(o) && (o.team === 'Business' || o.businesses_affected > 0) && o.service !== 'No outage';
  // Hospitals with trouble always go first, whatever the points say. So do schools while school is in
  // session (August 10 to May 31 here; each district sets its own dates). In summer they count as enterprise.
  const inSchoolYear = (today) => today.slice(5) >= '08-10' || today.slice(5) <= '05-31';
  const isCritical = (o, today) => isOpen(o) && o.service !== 'No outage' && (o.account === 'Hospital' || (o.account === 'School district' && inSchoolYear(today)));
  // One number per open order, with the reasons, so the order of work is a rule and not a guess.
  function score(o, state, today) {
    if (!isOpen(o)) return { total: 0, reasons: [] };
    const p = pointsFor(state), reasons = [];
    const add = (points, text) => { if (points) reasons.push({ points: Math.round(points * 10) / 10, text }); };
    // Customer impact counts in full when service is down, less when it still works.
    const weight = { 'Service down': 1, 'Service degraded': 0.7 }[o.service] || 0.5;
    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
    add(o.homes_affected * p.home * weight, plural(o.homes_affected, 'home', 'homes') + ' affected');
    add(o.businesses_affected * p.business * weight, plural(o.businesses_affected, 'business', 'businesses') + ' affected');
    if (o.account === 'MDU bulk agreement') add(p.mdu * weight, 'MDU bulk agreement');
    if (o.account === 'Top revenue account') add(p.revenue * weight, 'Top revenue account');
    if (o.account === 'Enterprise SLA' || CRITICAL.includes(o.account)) add(p.enterprise * weight, o.account);
    if (respondToday(o, today)) add(p.weekend, 'Weekend business coverage, respond today');
    add({ High: 5, Medium: 2 }[o.priority] || 0, `${o.priority} priority`);
    if (isPastDue(o, today)) { const d = daysBetween(o.due, today); add(Math.min(d, 10), `${plural(d, 'day', 'days')} late`); }
    const extra = Math.max((o.calls || 1) - 1, 0) + earlierOrders(state, o).length;
    if (extra) add(Math.min(extra, 4) * p.repeat, `Repeat problem, ${extra + 1} contacts`);
    if (timesMoved(state, o.id)) add(3, 'Already rescheduled');
    if (rescheduleReasons(o, state, today).length) add(2, 'May need rescheduling');
    return { total: Math.round(reasons.reduce((n, x) => n + x.points, 0) * 10) / 10, reasons };
  }
  // How many homes out equal one enterprise SLA customer out.
  const breakingPoint = (state) => { const p = pointsFor(state); return p.home > 0 ? Math.ceil((p.business + p.enterprise) / p.home) : null; };
  function setPoints(state, change, user) {
    if (!isAdmin(user)) throw new Error('Only an admin can change the points');
    const next = structuredClone(state);
    next.points = pointsFor(state);
    for (const [k, v] of Object.entries(change)) {
      const n = Number(v);
      if (!(k in POINTS) || String(v).trim() === '' || !(n >= 0 && n <= 1000)) throw new Error('Points must be between 0 and 1000');
      next.points[k] = n;
    }
    return { state: next };
  }
  function filterOrders(state, f, user, today) {
    const scores = f.sort === 'urgent' ? new Map(state.orders.map((o) => [o.id, score(o, state, today).total])) : null;
    const words = key(f.search).split(' ').filter(Boolean);
    return state.orders
      .filter((o) => canSee(user, o))
      .filter((o) => !f.status || o.status === f.status)
      .filter((o) => !f.team || o.team === f.team)
      .filter((o) => !f.town || o.town === f.town)
      .filter((o) => !f.priority || (f.priority === 'Not set' ? !o.priority : o.priority === f.priority))
      .filter((o) => f.show !== 'late' || isPastDue(o, today))
      .filter((o) => f.show !== 'reschedule' || rescheduleReasons(o, state, today).length > 0)
      .filter((o) => f.show !== 'repeat' || isRepeat(state, o))
      .filter((o) => f.show !== 'data' || warnings(o).length > 0)
      .filter((o) => {
        const hay = key([o.id, o.customer, o.town, o.issue, o.assigned_to].join(' '));
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => {
        const byDue = a.due.localeCompare(b.due);
        if (f.sort !== 'urgent') return (byDue || a.id.localeCompare(b.id)) * (f.sort === 'desc' ? -1 : 1);
        return isOpen(b) - isOpen(a) || isCritical(b, today) - isCritical(a, today) || scores.get(b.id) - scores.get(a.id) || byDue || a.id.localeCompare(b.id);
      });
  }
  function summary(orders, today, state = { orders, audit: [] }) {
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
      reschedule: orders.filter((o) => rescheduleReasons(o, state, today).length > 0).length,
      repeat: orders.filter((o) => isRepeat(state, o)).length,
      flagged: orders.filter((o) => warnings(o).length > 0).length,
      avgDaysOpen: spans.length ? spans.reduce((a, b) => a + b, 0) / spans.length : null,
    };
  }

  const api = {
    STATUSES, PRIORITIES, FIELDS, emptyState, parseDate, localDate, normalizeStatus, normalizePriority, parseCsv, toCsv,
    importCsv, warnings, isPastDue, validate, canSee, allowedStatuses, createOrder, updateOrder, changeStatus,
    addTechnician, filterOrders, summary, DELAYS, TOWNS, isOpen, daysBetween, techInfo, isOut, rescheduleReasons, recommend,
    TEAMS, sendBack, SENT_BACK, ACCOUNTS, SERVICES, POINTS, pointsFor, score, isCritical, guessAccount, respondToday, breakingPoint, setPoints, guessTeam, guessService, guessCounts, estimateHours, jobTimes, arrivedOnTime, workload, performance, earlierOrders, isRepeat, logCall, jobsToCover, timesMoved, awayUntil, overtime, setDelay, assign, addNote, needsMoreWork, mbsUpdates, setTechnician,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Logic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
