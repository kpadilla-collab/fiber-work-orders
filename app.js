// Page code only. Every rule is in logic.js.
(function () {
  'use strict';
  const L = window.Logic;
  const KEY = 'fiber-work-orders-v1';
  const $ = (id) => document.getElementById(id);
  const LABELS = {
    team: 'Team', account: 'Account type', service: 'Service', homes_affected: 'Homes affected', businesses_affected: 'Businesses affected',     arrive_by: 'Arrive by', est_hours: 'Hours allowed', calls: 'Customer calls', technician_out: 'Technician time off', note: 'Note', delay_reason: 'Delay', follow_up: 'Follow-up opened', follow_up_of: 'Follow-up of',
    new_order: 'New work order', imported: 'Imported', status: 'Status', customer: 'Customer', town: 'Town', issue: 'Issue', priority: 'Priority', assigned_to: 'Technician', created: 'Created', due: 'Due' };

  let state = L.emptyState();
  let report = null;
  let user = { role: 'dispatcher', name: '' };
  let techTeam = ''; // team filter in the technician view
  let openId = null; // work order in the dialog; null means a new one

  // Text always goes in as text, never as HTML, so imported data cannot run code.
  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children.filter((c) => c != null && c !== ''));
    return node;
  }
  function fillSelect(select, options, value) {
    select.replaceChildren(...options.map(([v, text]) => el('option', { value: v, textContent: text })));
    select.value = options.some(([v]) => v === value) ? value : options[0][0];
  }
  const showDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const lateBy = (o, today) => { const n = L.daysBetween(o.due, today); return `${n} day${n === 1 ? '' : 's'} late`; };
  const teamTag = (team) => el('span', { className: 'team ' + team.toLowerCase(), textContent: team });
  const slaTag = (o) => (!L.isOpen(o) ? null : L.isCritical(o, L.localDate()) ? el('span', { className: 'impact', textContent: `Critical: ${o.account}` }) : o.account !== L.ACCOUNTS[0] ? el('span', { className: 'sla', textContent: o.account }) : o.team === 'Business' ? el('span', { className: 'sla', textContent: 'SLA: expedite' }) : null);
  const weekendTag = (o) => (L.respondToday(o, L.localDate()) ? el('span', { className: 'impact', textContent: 'Respond today' }) : null);
  const affected = (o) => o.homes_affected + o.businesses_affected;
  const impactTag = (o) => (L.isOpen(o) && affected(o) > 1 ? el('span', { className: 'impact', textContent: `${affected(o)} customers ${o.service === 'Service down' ? 'down' : 'affected'}` }) : null);
  const why = (s) => s.reasons.map((x) => `${x.text} +${x.points}`).join(', ');
  const repeatTag = (o) => { if (!L.isRepeat(state, o)) return null; const n = (o.calls || 1) + L.earlierOrders(state, o).length; return el('span', { className: 'impact', textContent: `Repeat problem: ${n} contacts` }); };
  const hoursText = (n) => `${Math.round(n * 10) / 10} hour${n === 1 ? '' : 's'}`;
  const movedTag = (o) => { const n = L.isOpen(o) ? L.timesMoved(state, o.id) : 0; return n ? el('span', { className: 'moved', textContent: n === 1 ? 'Rescheduled once' : `Rescheduled ${n} times` }) : null; };
  const pill = (status) => el('span', { className: 'pill ' + status.toLowerCase().replace(' ', '-'), textContent: status });
  function say(text) { $('message').textContent = text; $('message').hidden = !text; }

  // ---------- storage ----------
  function save(next) {
    state = next;
    try { localStorage.setItem(KEY, JSON.stringify({ state, report })); return true; }
    catch { say('This browser is blocking storage, so changes will be lost when the page closes.'); return false; }
  }
  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (!saved || !Array.isArray(saved.state.orders)) return false;
      ({ state, report } = saved);
      state.techInfo = state.techInfo || {}; // saved by an earlier version
      for (const o of state.orders) { o.team = o.team || L.guessTeam(o.customer); if (o.service) continue; o.account = L.ACCOUNTS[0]; o.service = L.guessService(o.issue); Object.assign(o, L.guessCounts(o.team, o.issue)); }
      return true;
    } catch { return false; }
  }
  async function loadSample() {
    try {
      const res = await fetch('data/work-orders.csv', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const result = L.importCsv(L.emptyState(), await res.text(), 'Sample data');
      report = result.report;
      if (save(result.state)) say(reportLine());
    } catch (e) {
      say('Could not load the sample data (' + e.message + '). Open the app through a web server, not as a file.');
    }
    render();
  }
  const reportLine = () => `${report.added.length} work orders loaded, ${report.skipped.length} skipped, ${report.rejected.length} rejected. Open Import report for details.`;

  // ---------- list ----------
  const filters = () => ({
    search: $('search').value, status: $('f-status').value, team: $('f-team').value, town: $('f-town').value,
    priority: $('f-priority').value, show: $('f-show').value, sort: $('sort').value,
  });

  function render() {
    const today = L.localDate();
    const visible = state.orders.filter((o) => L.canSee(user, o));
    const dispatcher = user.role === 'dispatcher';
    for (const role of ['technician', 'dispatcher', 'admin']) $('view-' + role).setAttribute('aria-pressed', String(user.role === role));
    document.querySelectorAll('[data-roles]').forEach((n) => { n.hidden = !n.dataset.roles.split(' ').includes(user.role); });
    if (user.role === 'technician') return renderTechnician(today);
    if (user.role === 'admin') return renderAdmin(today);
    fillSelect($('f-team'), [['', 'All'], ...L.TEAMS.map((t) => [t, t])], $('f-team').value);
    fillSelect($('f-show'), [['', 'Everything'], ['late', 'Past due'], ['reschedule', 'May need rescheduling'], ['repeat', 'Repeat problems'], ['data', 'Data to fix']], $('f-show').value);
    fillSelect($('sort'), [['urgent', 'Most urgent first'], ['asc', 'Due date, earliest first'], ['desc', 'Due date, latest first']], $('sort').value);
    fillSelect($('f-status'), [['', 'All'], ...L.STATUSES.map((s) => [s, s])], $('f-status').value);
    fillSelect($('f-priority'), [['', 'All'], ...[...L.PRIORITIES, 'Not set'].map((p) => [p, p])], $('f-priority').value);
    const towns = [...new Set(visible.map((o) => o.town))].sort();
    fillSelect($('f-town'), [['', 'All'], ...towns.map((t) => [t, t])], $('f-town').value);

    const s = L.summary(visible, today, state);
    // Each count is a button that turns the matching filter on or off.
    const tile = (value, label, active, toggle) => {
      const b = el('button', { type: 'button', onclick: () => { toggle(); render(); } }, el('b', { textContent: value }), label);
      b.setAttribute('aria-pressed', String(active));
      b.dataset.kind = label;
      return b;
    };
    const f = filters();
    const showTile = (value, label, name) => tile(value, label, f.show === name, () => { $('f-show').value = f.show === name ? '' : name; });
    const focused = document.activeElement && document.activeElement.closest('#summary button');
    const focusKind = focused && focused.dataset.kind;
    $('summary').replaceChildren(
      showTile(s.pastDue, 'Past due', 'late'),
      showTile(s.reschedule, 'May need rescheduling', 'reschedule'),
      ...L.STATUSES.map((name) => tile(s.byStatus[name], name, f.status === name, () => { $('f-status').value = f.status === name ? '' : name; })),
      showTile(s.repeat, 'Repeat problems', 'repeat'),
      showTile(s.flagged, 'Data to fix', 'data'),
    );
    if (focusKind) $('summary').querySelector(`[data-kind="${focusKind}"]`).focus();
    const notes = [s.estimated && `${s.estimated} estimated from the due date`, s.excluded && `${s.excluded} left out because of bad dates`].filter(Boolean).join(', ');
    $('average').replaceChildren('Average days open for Completed orders: ', el('strong', { textContent: s.avgDaysOpen == null ? 'n/a' : s.avgDaysOpen.toFixed(1) }), notes ? ` (${notes})` : '');

    $('next').replaceChildren(weekendBanner(today) || '', nextUp(today) || '');
    const list = L.filterOrders(state, filters(), user, today);
    $('count').textContent = `${list.length} of ${visible.length} shown`;
    $('rows').replaceChildren(...list.map((o) => {
      const late = L.isPastDue(o, today);
      const cell = (label, ...content) => { const td = el('td', {}, ...content); td.dataset.label = label; return td; };
      const flags = L.rescheduleReasons(o, state, today);
      const best = dispatcher && L.isOpen(o) && (!o.assigned_to || flags.length) ? L.recommend(state, o, today)[0] : null;
      return el('tr', { className: late ? 'late' : flags.length ? 'risk' : 'row', onclick: () => openOrder(o.id) }, // the ID button's click reaches this too
        cell('ID', el('button', { type: 'button', textContent: o.id })), cell('Status', pill(o.status)),
        cell('Customer', el('div', {}, o.customer, el('div', {}, teamTag(o.team), slaTag(o), weekendTag(o), repeatTag(o), movedTag(o)))), cell('Town', o.town),
        cell('Issue', el('div', {}, impactTag(o), impactTag(o) ? el('br') : null, o.issue, ...flags.map((w) => el('div', { className: 'resched', textContent: 'May need rescheduling: ' + w })),
          ...L.warnings(o).map((w) => el('div', { className: 'warn', textContent: 'Data to fix: ' + w })))),
        cell('Priority', el('div', {}, el('span', { className: o.priority === 'High' ? 'high' : '', textContent: o.priority || 'Not set' }), L.isOpen(o) ? el('div', { className: 'score', title: why(L.score(o, state, today)), textContent: `Score ${L.score(o, state, today).total}` }) : null)),
        cell('Technician', el('div', {}, o.assigned_to || 'Unassigned', best ? el('div', { className: 'muted', textContent: `Suggested: ${best.name}${best.busy ? ' (busy)' : ''}` }) : null)), cell('Created', showDate(o.created)),
        cell('Due', el('div', {}, showDate(o.due), late ? el('span', { className: 'late-tag', textContent: lateBy(o, today) }) : null)));
    }));
    if (!list.length) $('rows').append(el('tr', {}, el('td', { colSpan: 9, textContent: 'No work orders match.' })));
  }

  function weekendBanner(today) {
    const due = L.filterOrders(state, { sort: 'urgent' }, user, today).filter((o) => L.respondToday(o, today));
    if (!due.length) return null;
    return el('section', { className: 'weekend' }, el('strong', { textContent: `Weekend coverage: ${due.length} business order${due.length === 1 ? '' : 's'} cannot wait until Monday.` }),
      el('div', { className: 'actions' }, ...due.map((o) => el('button', { type: 'button', textContent: `${o.id}: ${o.assigned_to || 'no technician yet'}`, onclick: () => openOrder(o.id) }))));
  }
  // The one job to work next, with the reason. The dispatcher sees everyone's; a technician sees their own.
  function nextUp(today) {
    const o = L.filterOrders(state, { sort: 'urgent', team: user.role === 'technician' ? techTeam : '' }, user, today).find((x) => L.isOpen(x) && !(user.role === 'technician' && x.delay_reason === L.SENT_BACK));
    if (!o) return null;
    const s = L.score(o, state, today);
    return el('section', { className: 'next' }, el('div', {}, el('h2', { textContent: `Work next: ${o.id}, ${o.issue}` }),
      el('p', {}, `${o.customer}, ${o.town}. ${o.assigned_to || 'Unassigned'}. `, L.isCritical(o, today) ? el('strong', { textContent: 'Critical account, always first. ' }) : '', el('strong', { textContent: `Score ${s.total}` }), `: ${why(s)}`)),
      el('button', { type: 'button', className: 'primary', textContent: 'Open', onclick: () => openOrder(o.id) }));
  }

  // ---------- technician: phone-first cards, one tap for the usual actions ----------
  function renderTechnician(today) {
    if (!state.technicians.includes(user.name)) user.name = state.technicians[0] || '';
    fillSelect($('viewer'), state.technicians.length ? state.technicians.map((t) => [t, t]) : [['', 'None yet']], user.name);
    $('tech-team').replaceChildren(...[['', 'All'], ...L.TEAMS.map((t) => [t, t])].map(([v, text]) => {
      const b = el('button', { type: 'button', textContent: text, onclick: () => { techTeam = v; render(); } });
      b.setAttribute('aria-pressed', String(techTeam === v));
      return b;
    }));
    const mine = L.filterOrders(state, { sort: 'urgent', team: techTeam }, user, today);
    const group = (title, list, empty) => el('section', {}, el('h2', {}, `${title} `, el('span', { className: 'muted', textContent: list.length })),
      list.length ? el('div', { className: 'cards' }, ...list.map((o) => card(o, today))) : el('p', { className: 'muted', textContent: empty }));
    const done = mine.filter((o) => !L.isOpen(o));
    const sentBack = (o) => L.isOpen(o) && o.delay_reason === L.SENT_BACK;
    const back = mine.filter(sentBack);
    const waiting = mine.filter((o) => L.isOpen(o) && o.status !== 'In Progress' && !sentBack(o));
    const needsDate = (o) => L.rescheduleReasons(o, state, today).length > 0;
    const moves = waiting.filter(needsDate);
    $('cards').replaceChildren(
      user.name ? callInCard(today) : '', nextUp(today) || '',
      group('Working on now', mine.filter((o) => o.status === 'In Progress' && !sentBack(o)), 'No job started.'),
      moves.length ? group('May need rescheduling, most urgent first', moves) : '',
      group('Up next, most urgent first', waiting.filter((o) => !needsDate(o)), 'Nothing else waiting.'),
      back.length ? group('Sent back, waiting for a new date', back) : '',
      done.length ? el('details', {}, el('summary', { textContent: `Finished (${done.length})` }), el('div', { className: 'cards' }, ...done.map((o) => card(o, today)))) : '');
  }
  function callInCard(today) {
    const name = user.name, out = L.isOut(state, name, today), info = L.techInfo(state, name), calledIn = info.out_until >= today;
    const set = (date, text) => quick(() => L.setTechnician(state, name, { out_until: date }, user, today), text);
    const until = el('input', { type: 'date', min: today, value: calledIn ? info.out_until : '', onchange: () => until.value && set(until.value, `You are marked out through ${showDate(until.value)}. Dispatch can see it.`) });
    const count = L.jobsToCover(state, name, today).length;
    return el('section', { className: 'call-in' + (out ? ' out' : '') },
      el('div', {}, el('strong', { textContent: out ? `You are out through ${showDate(L.awayUntil(state, name, today))}` : 'Cannot make it in?' }),
        el('div', { className: 'muted', textContent: out ? `Dispatch has ${count} of your job${count === 1 ? '' : 's'} to cover.` : 'Dispatch will see it right away and cover your jobs.' })),
      el('div', { className: 'bar' }, el('label', {}, 'Out through', until),
        calledIn ? el('button', { type: 'button', textContent: 'Back to work', onclick: () => set('', 'Welcome back. Dispatch can see you are available.') })
          : el('button', { type: 'button', textContent: 'Call in today', onclick: () => set(today, 'You are marked out today. Dispatch can see it.') })));
  }
  function card(o, today) {
    const late = L.isPastDue(o, today), flags = L.rescheduleReasons(o, state, today);
    const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
    const step = L.allowedStatuses(o, user)[0];
    const buttons = [];
    if (step === 'Completed') buttons.push(button('Mark complete', () => confirmStatus(o.id, step), 'primary'));
    else if (step) buttons.push(button(step === 'In Progress' ? 'Arrived, start job' : 'Schedule', () => quick(() => L.changeStatus(state, o.id, step, user), `${o.id} is now ${step}.`), 'primary'));
    if (o.status === 'In Progress' || o.status === 'Scheduled') {
      if (o.delay_reason !== L.SENT_BACK) buttons.push(button('Send back to dispatch', () => askSendBack(o.id)));
      buttons.push(o.delay_reason
        ? button(o.delay_reason === L.SENT_BACK ? 'Take it back' : 'Back on track', () => quick(() => L.setDelay(state, o.id, '', user), `${o.id} is back on track.`))
        : button('Running behind', () => quick(() => L.setDelay(state, o.id, 'Running behind', user), `Dispatch can see ${o.id} is running behind.`)));
    }
    buttons.push(button(o.status === 'In Progress' || o.status === 'Completed' ? 'Notes or more work' : 'Notes', () => { openOrder(o.id); $('note').focus(); }));
    return el('article', { className: `card ${o.team.toLowerCase()}${late ? ' late' : ''}` },
      el('div', { className: 'card-top' }, teamTag(o.team), slaTag(o), weekendTag(o), repeatTag(o), movedTag(o), pill(o.status), late ? el('span', { className: 'late-tag', textContent: lateBy(o, today) }) : null),
      impactTag(o), el('h3', { textContent: o.issue }), el('p', {}, el('strong', { textContent: o.customer }), `, ${o.town}`),
      el('p', { className: 'muted', textContent: `${o.id} · Due ${showDate(o.due)} · Priority: ${o.priority || 'Not set'}${L.isOpen(o) ? ` · Score ${L.score(o, state, today).total}` : ''}` }),
      L.isOpen(o) ? el('p', { textContent: `${o.arrive_by ? `Arrive by ${o.arrive_by}. ` : ''}Allow ${hoursText(L.estimateHours(o))}.` }) : null,
      ...flags.map((x) => el('p', { className: 'resched', textContent: x })), el('div', { className: 'actions' }, ...buttons));
  }
  function quick(change, text) {
    try { if (save(change().state)) say(text); } catch (e) { say(e.message); }
    render();
  }

  // ---------- admin: teams and people ----------
  function renderAdmin(today) {
    const teamCard = (team) => {
      const orders = state.orders.filter((o) => o.team === team), sum = L.summary(orders, today, state);
      const stat = (n, label) => el('div', {}, el('b', { textContent: n }), label);
      return el('article', { className: 'card ' + team.toLowerCase() }, el('div', { className: 'card-top' }, teamTag(team)),
        el('div', { className: 'stats' }, stat(orders.filter(L.isOpen).length, 'Open'), stat(sum.pastDue, 'Past due'), stat(sum.reschedule, 'May need rescheduling'), stat(sum.byStatus.Completed, 'Completed')));
    };
    const input = el('input', { type: 'text', maxLength: 100 });
    const form = el('form', { className: 'bar' }, el('label', {}, 'New technician', input), el('button', { type: 'submit', className: 'primary', textContent: 'Add technician' }));
    form.addEventListener('submit', (event) => { event.preventDefault(); quick(() => L.addTechnician(state, input.value, user), `${input.value.trim()} added.`); });
    const p = L.pointsFor(state);
    const weights = [['home', 'Each home'], ['business', 'Each business'], ['mdu', 'MDU bulk agreement, extra'], ['revenue', 'Top revenue account, extra'], ['enterprise', 'Enterprise SLA, extra'], ['weekend', 'Business trouble on a weekend, extra'], ['repeat', 'Each repeat contact']];
    const rules = el('article', { className: 'card rules' }, el('p', {}, el('strong', { textContent: `Breaking point: ${L.breakingPoint(state) ?? 'none'} homes down equal one enterprise SLA customer down.` })),
      el('p', { className: 'muted', textContent: 'These are starting values to agree with operations. Hospitals with trouble always come first, and so do school districts during the school year. After them, the highest score is worked first. Priority, days late and rescheduling add a few points.' }),
      el('div', { className: 'bar' }, ...weights.map(([k, label]) => { const input = el('input', { type: 'number', min: 0, max: 1000, value: p[k], onchange: () => quick(() => L.setPoints(state, { [k]: input.value }, user), 'Points updated. The work order list is re-sorted.') }); return el('label', {}, label, input); })));
    const rate = (x) => (x.of ? `${Math.round((x.good / x.of) * 100)}% (${x.good} of ${x.of})` : 'No data yet');
    const cols = ['Technician', 'Arrived on time', 'Done in one visit', 'Within time allowed', 'Open jobs', 'Hours of open work', 'Workload'];
    const dash = el('div', { className: 'table' }, el('table', {}, el('thead', {}, el('tr', {}, ...cols.map((c) => el('th', { textContent: c })))),
      el('tbody', { className: 'cardrows' }, ...state.technicians.map((t) => {
        const f = L.performance(state, t);
        const values = [el('strong', { textContent: t }), rate(f.onTime), rate(f.firstVisit), rate(f.inTime), String(f.openJobs), hoursText(f.openHours), el('span', { className: f.balance === 'Heavy' ? 'moved' : '', textContent: f.balance === 'Heavy' ? 'Heavy, share some' : f.balance })];
        return el('tr', {}, ...values.map((v, i) => { const td = el('td', {}, v); td.dataset.label = cols[i]; return td; }));
      }))));
    const about = el('p', { className: 'muted', textContent: 'Arrival is when the technician taps Arrived, and the finish is when they mark the job complete. Jobs finished before this app have no times. Use these numbers to start a conversation, since parts, access and weather also affect them.' });
    $('admin-page').replaceChildren(el('h2', { textContent: 'Technician performance and workload' }), dash, about,el('h2', { textContent: 'Teams' }), el('div', { className: 'cards' }, ...L.TEAMS.map(teamCard)), el('h2', { textContent: 'What gets worked first' }), rules,
      el('h2', { textContent: 'Technicians' }), el('p', { className: 'muted', textContent: 'Time off and hours are entered by hand for now. A payroll system such as Paylocity could keep them current later.' }), el('div', { className: 'cards' }, ...state.technicians.map((t) => techCard(t, today, quick))), form);
  }
  // Used by the admin page (everything) and the dispatcher's Call-ins box (availability only).
  function techCard(t, today, run) {
    const info = L.techInfo(state, t), out = L.isOut(state, t, today), calledIn = info.out_until >= today, ot = L.overtime(state, t, today);
    const vacation = info.vacation_until >= today && info.vacation_from;
    const from = el('input', { type: 'date', value: vacation ? info.vacation_from : '' }), to = el('input', { type: 'date', value: vacation ? info.vacation_until : '' });
    const hours = el('input', { type: 'number', min: 0, max: 168, step: 0.5, value: ot.hours == null ? '' : ot.hours, onchange: () => store({ hours: hours.value }) });
    const open = state.orders.filter((o) => o.assigned_to === t && L.isOpen(o));
    const store = (change) => run(() => L.setTechnician(state, t, change, user, today), `${t} updated.`);
    const pick = (label, field, options) => {
      const select = el('select', { onchange: () => store({ [field]: select.value }) });
      fillSelect(select, options, info[field] || '');
      return el('label', {}, label, select);
    };
    const until = el('input', { type: 'date', min: today, value: calledIn ? info.out_until : '', onchange: () => until.value && store({ out_until: until.value }) });
    const count = (team) => open.filter((o) => o.team === team).length;
    // While someone is out, the dispatcher can hand over each job here, most urgent first.
    const cover = user.role === 'dispatcher' ? L.jobsToCover(state, t, today) : [];
    const coverList = !cover.length ? null : el('div', {}, el('h3', { textContent: `Jobs to cover, most urgent first (${cover.length})` }), el('ul', { className: 'suggest' }, ...cover.map((o) => {
      const best = L.recommend(state, o, today)[0];
      return el('li', {}, el('div', {}, el('strong', { textContent: o.id }), ` ${o.issue}, ${o.town}. `, teamTag(o.team), ' ', impactTag(o), L.isPastDue(o, today) ? el('div', { className: 'late-tag', textContent: lateBy(o, today) }) : null),
        best ? el('button', { type: 'button', textContent: `Assign ${best.name}${best.busy ? ' (busy)' : ''}`, onclick: () => run(() => L.assign(state, o.id, best.name, user), `${o.id} assigned to ${best.name}.`) }) : el('span', { className: 'muted', textContent: 'No one else is available' }));
    })));
    return el('article', { className: 'card' },
      el('div', { className: 'card-top' }, el('strong', { textContent: t }), el('span', { className: out ? 'late-tag' : 'ok', textContent: out ? 'Out through ' + showDate(L.awayUntil(state, t, today)) : 'Available' })),
      el('p', { textContent: `${open.length} open: ${count('Residential')} residential, ${count('Business')} business. ${open.filter((o) => L.isPastDue(o, today)).length} past due.` }),
      ot.hours != null ? el('p', {}, `${ot.hours} hours this week. `, ot.status ? el('span', { className: 'moved', textContent: ot.status }) : '') : null,
      vacation && user.role !== 'admin' ? el('p', { textContent: `Vacation ${showDate(info.vacation_from)} to ${showDate(info.vacation_until)}` }) : null,
      el('div', { className: 'bar' },
        user.role === 'admin' ? pick('Team', 'team', [['', 'Both teams'], ...L.TEAMS.map((x) => [x, x])]) : null,
        user.role === 'admin' ? pick('Home town', 'town', [['', 'Not set'], ...Object.keys(L.TOWNS).map((n) => [n, n])]) : null,
        el('label', {}, 'Out through', until),
        el('button', { type: 'button', textContent: calledIn ? 'Back to work' : 'Called in today', onclick: () => store({ out_until: calledIn ? '' : today }) })),
      user.role === 'admin' ? el('div', { className: 'bar' }, el('label', {}, 'Vacation from', from), el('label', {}, 'Vacation to', to),
        el('button', { type: 'button', textContent: 'Save vacation', onclick: () => store({ vacation_from: from.value, vacation_until: to.value }) }), el('label', {}, 'Hours this week', hours)) : null, coverList);
  }

  // ---------- one work order ----------
  function field(name, value) {
    let input;
    if (name === 'priority' || name === 'assigned_to' || name === 'team' || name === 'account' || name === 'service') {
      input = el('select', { name });
      const opts = name === 'account' ? L.ACCOUNTS.map((x) => [x, x]) : name === 'service' ? L.SERVICES.map((x) => [x, x]) : name === 'team' ? [['', 'Choose'], ...L.TEAMS.map((t) => [t, t])] : name === 'priority' ? [['', 'Choose'], ...L.PRIORITIES.map((p) => [p, p])] : [['', 'Unassigned'], ...state.technicians.map((t) => [t, t])];
      fillSelect(input, opts, value);
    } else {
      input = el('input', { name, value, type: name === 'created' || name === 'due' ? 'date' : name.endsWith('_affected') || name === 'est_hours' ? 'number' : name === 'arrive_by' ? 'time' : 'text', maxLength: 200 });
      if (input.type === 'number') input.min = 0;
      if (name === 'est_hours') { input.step = 0.5; input.placeholder = 'Standard'; }
    }
    input.disabled = user.role !== 'dispatcher';
    return el('label', {}, LABELS[name], input, el('span', { className: 'error', id: 'err-' + name }));
  }

  function openOrder(id) {
    openId = id;
    const o = id ? state.orders.find((x) => x.id === id) : { created: L.localDate() };
    if (id && (!o || !L.canSee(user, o))) { say('Work order not found.'); return; }
    $('order-title').textContent = id ? `${id}: ${o.customer}` : 'New work order';
    $('order-warnings').replaceChildren(...(id ? L.warnings(o) : []).map((w) => el('p', { className: 'warn', textContent: 'Data to fix: ' + w })));
    $('fields').replaceChildren(...L.FIELDS.map((f) => field(f, o[f] ?? '')));
    $('form-error').textContent = '';
    $('order-form').hidden = user.role !== 'dispatcher'; // a technician gets the facts as text instead
    if (id && user.role !== 'dispatcher') $('order-warnings').prepend(el('p', {}, teamTag(o.team), ' ', impactTag(o), ` ${o.issue}, ${o.town}. Due ${showDate(o.due)}.`));
    $('status-area').replaceChildren();
    for (const area of ['audit-area', 'notes-area', 'suggest-area']) $(area).replaceChildren();
    $('action-error').textContent = '';
    if (id) {
      const buttons = L.allowedStatuses(o, user).map((s) => el('button', {
        type: 'button', className: s === 'Cancelled' ? '' : 'primary', onclick: () => (s === 'Completed' || s === 'Cancelled' ? confirmStatus(id, s) : act(() => L.changeStatus(state, id, s, user))),
        textContent: s === 'Cancelled' ? 'Cancel this work order' : s === 'Completed' ? 'Mark complete' : 'Move to ' + s,
      }));
      $('status-area').append(el('div', { className: 'status-row' }, pill(o.status), ...buttons));
      const today = L.localDate();
      for (const w of L.rescheduleReasons(o, state, today)) $('order-warnings').append(el('p', { className: 'resched', textContent: 'May need rescheduling: ' + w }));
      if (o.follow_up_of) $('order-warnings').append(el('p', { className: 'muted', textContent: 'Follow-up of ' + o.follow_up_of }));
      if (L.isOpen(o)) { const sc = L.score(o, state, today); $('order-warnings').append(el('p', {}, el('strong', { textContent: `Score ${sc.total}` }), `: ${why(sc)}`)); }
      if (L.isOpen(o)) showDelay(o);
      if (L.isOpen(o) && user.role === 'dispatcher') showSuggestions(o, today);
      if (L.isOpen(o)) {
        $('order-warnings').append(el('p', { textContent: `Time allowed: ${hoursText(L.estimateHours(o))}${o.est_hours ? '' : ' (standard for this kind of job)'}.` }));
        const earlier = L.earlierOrders(state, o);
        if (L.isRepeat(state, o)) $('order-warnings').append(el('p', {}, repeatTag(o), earlier.length ? ` Earlier: ${earlier.join(', ')}` : ''));
        if (user.role === 'dispatcher') $('status-area').append(el('div', { className: 'status-row' }, el('button', { type: 'button', textContent: 'Customer called again', onclick: () => act(() => L.logCall(state, id, user)) }), el('span', { className: 'muted', textContent: `${o.calls || 1} call${(o.calls || 1) === 1 ? '' : 's'} so far` })));
      }
      showNotes(o);
      const entries = state.audit.filter((a) => a.work_order_id === id).reverse();
      const table = el('table', {},
        el('thead', {}, el('tr', {}, ...['When', 'Who', 'What changed', 'Old value', 'New value'].map((h) => el('th', { textContent: h })))),
        el('tbody', {}, ...entries.map((a) => el('tr', {},
          el('td', {}, new Date(a.changed_at).toLocaleString()), el('td', {}, a.actor), el('td', {}, LABELS[a.field] || a.field),
          el('td', {}, a.old_value || '(blank)'), el('td', {}, a.new_value || '(blank)')))));
      $('audit-area').append(el('h3', { textContent: 'Audit log' }), el('div', { className: 'table' }, table));
    }
    if (!$('order-dialog').open) $('order-dialog').showModal();
  }

  // Runs a button action: refuses if the form has unsaved edits, saves, and redraws.
  function unsaved() {
    const o = state.orders.find((x) => x.id === openId);
    const dirty = $('order-dialog').open && user.role === 'dispatcher' && L.FIELDS.some((f) => $('order-form').elements[f].value !== String(o[f] ?? ''));
    if (dirty) $('action-error').textContent = 'Save your edits below first.';
    return dirty;
  }
  // Completed and Cancelled cannot be undone, so these two ask once, with room for a closing note.
  function confirmStatus(id, status) {
    if (unsaved()) return;
    const o = state.orders.find((x) => x.id === id);
    const done = status === 'Completed';
    const box = el('textarea', { id: 'closing-note', rows: 3, maxLength: 1000 });
    const error = el('p', { className: 'error', role: 'alert' });
    const submit = el('button', { type: 'button', className: 'primary', textContent: done ? 'Submit as complete' : 'Cancel this work order', onclick: () => {
      try {
        let next = L.changeStatus(state, id, status, user).state;
        if (box.value.trim()) next = L.addNote(next, id, box.value, user).state;
        if (save(next)) say(`${id} is ${status}.`);
        $('info-dialog').close();
        render();
        if ($('order-dialog').open) openOrder(id);
      } catch (e) { error.textContent = e.message; }
    } });
    info(done ? `Complete ${id}?` : `Cancel ${id}?`, [el('p', { textContent: `${o.customer}: ${o.issue}. This cannot be undone.` }), el('label', { className: 'stack' }, 'Closing note (optional)', box), error], [submit]);
  }
  function askSendBack(id) {
    const o = state.orders.find((x) => x.id === id);
    const box = el('textarea', { id: 'back-note', rows: 3, maxLength: 1000, required: true });
    const error = el('p', { className: 'error', role: 'alert' });
    const submit = el('button', { type: 'button', className: 'primary', textContent: 'Send back to dispatch', onclick: () => {
      try {
        if (save(L.sendBack(state, id, box.value, user).state)) say(`${id} was sent back. Dispatch will set a new date.`);
        $('info-dialog').close();
        render();
      } catch (e) { error.textContent = e.message; box.focus(); }
    } });
    info(`Send ${id} back?`, [el('p', { textContent: `${o.customer}: ${o.issue}` }), el('label', { className: 'stack' }, 'Why does it need a new date? (required)', box), error], [submit]);
    box.focus();
  }
  function act(change) {
    const o = state.orders.find((x) => x.id === openId);
    if (unsaved()) return;
    try {
      const result = change();
      save(result.state);
      render();
      openOrder(result.id);
    } catch (e) { $('action-error').textContent = e.message; }
  }
  function showDelay(o) {
    const select = el('select', {});
    fillSelect(select, [['', 'On track'], ...L.DELAYS.filter((d) => d !== L.SENT_BACK || d === o.delay_reason).map((d) => [d, d])], o.delay_reason || '');
    select.id = 'delay';
    select.addEventListener('change', () => { act(() => L.setDelay(state, o.id, select.value, user)); if (select.isConnected) select.value = o.delay_reason || ''; });
    $('status-area').append(el('div', { className: 'status-row' }, el('label', {}, 'Progress ', select)));
  }
  function showSuggestions(o, today) {
    const list = L.recommend(state, o, today);
    $('suggest-area').append(el('h3', { textContent: 'Recommended technicians: fair workload first, then nearest available' }));
    if (!list.length) { $('suggest-area').append(el('p', { className: 'muted', textContent: 'No other technician is available today.' })); return; }
    $('suggest-area').append(el('ul', { className: 'suggest' }, ...list.map((r) => {
      const distance = r.miles == null ? 'Distance unknown' : r.miles === 0 ? `In ${o.town}` : `About ${r.miles} miles away`;
      const where = r.town ? `${distance} (${r.town}, ${r.from})` : distance;
      return el('li', {}, el('div', {}, el('strong', { textContent: r.name }), ` ${r.match ? '' : `${r.team} team. `}${r.busy ? 'On a job now' : 'Available'}. ${where}. ${r.open} open order${r.open === 1 ? '' : 's'}.${r.overtime ? ` ${r.overtime} (${r.hours} hours).` : ''} ${hoursText(r.loadHours)} of work${r.balance === 'Heavy' ? ', already more than others' : ''}.`),
        el('button', { type: 'button', textContent: 'Assign', ariaLabel: 'Assign ' + r.name, onclick: () => act(() => L.assign(state, o.id, r.name, user)) }));
    })));
  }
  function showNotes(o) {
    const box = el('textarea', { id: 'note', rows: 3, maxLength: 1000 });
    const buttons = [el('button', { type: 'button', textContent: 'Add note', onclick: () => act(() => L.addNote(state, o.id, box.value, user)) })];
    if (o.status === 'In Progress' || o.status === 'Completed') buttons.push(el('button', { type: 'button', textContent: 'Needs additional work', onclick: () => act(() => L.needsMoreWork(state, o.id, box.value, user)) }));
    const notes = state.audit.filter((a) => a.work_order_id === o.id && a.field === 'note').reverse();
    $('notes-area').append(el('h3', { textContent: 'Notes' }),
      ...notes.map((n) => el('p', { className: 'note' }, n.new_value, el('span', { className: 'muted', textContent: `${n.actor}, ${new Date(n.changed_at).toLocaleString()}` }))),
      el('label', { className: 'stack' }, 'New note', box), el('div', { className: 'actions' }, ...buttons),
      buttons.length > 1 ? el('p', { className: 'muted', textContent: o.status === 'Completed' ? 'Needs additional work opens a linked follow-up order and keeps this one as finished.' : 'Needs additional work keeps this order open and flags it for the dispatcher. Write what is needed in the note.' }) : '');
  }

  $('order-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.target));
    document.querySelectorAll('#fields .error').forEach((n) => { n.textContent = ''; });
    try {
      const result = openId ? L.updateOrder(state, openId, input, user) : L.createOrder(state, input, user);
      if (result.errors) {
        for (const [f, text] of Object.entries(result.errors)) $('err-' + f).textContent = text;
        $('form-error').textContent = 'Nothing was saved. Fix the fields marked above.';
        event.target.elements[Object.keys(result.errors)[0]].focus();
        return;
      }
      if (save(result.state)) say(`${result.id} saved.`);
      render();
      $('order-dialog').close();
    } catch (e) { $('form-error').textContent = e.message; }
  });

  // ---------- smaller dialogs ----------
  function saveFile(name, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function info(title, body, actions = []) {
    $('info-title').textContent = title;
    $('info-body').replaceChildren(...body);
    $('info-actions').replaceChildren(...actions, el('button', { type: 'button', textContent: 'Close', onclick: () => $('info-dialog').close() }));
    if (!$('info-dialog').open) $('info-dialog').showModal();
  }
  function showReport() {
    if (!report) return info('Import report', [el('p', { textContent: 'Nothing has been imported yet.' })]);
    const section = (title, items) => [
      el('h3', { textContent: `${title} (${items.length})` }),
      items.length ? el('ul', {}, ...items.map((i) => el('li', { textContent: `Line ${i.line}, ${i.id}: ${i.reason || i.note}` }))) : el('p', { className: 'muted', textContent: 'None' }),
    ];
    info('Import report', [
      el('p', { textContent: `${report.added.length} work orders added.` }),
      ...section('Rejected rows', report.rejected), ...section('Skipped rows', report.skipped), ...section('Cleaned up or needs attention', report.notes),
    ]);
  }
  function showTechnicians() {
    const today = L.localDate();
    const error = el('p', { className: 'error', role: 'alert' });
    const attempt = (change) => { try { save(change().state); render(); showTechnicians(); } catch (e) { error.textContent = e.message; } };
    info('Call-ins and coverage', [el('p', { className: 'muted', textContent: 'Entered by hand for now. A time-off system such as Paylocity could fill this in later.' }), error, ...state.technicians.map((t) => techCard(t, today, attempt))]);
  }
  function showMbs() {
    const updates = L.mbsUpdates(state);
    const download = el('button', { type: 'button', textContent: 'Download updates', disabled: !updates.length, onclick: () => saveFile('mbs-updates.json', JSON.stringify(updates, null, 2), 'application/json') });
    info('MBS updates', [
      el('p', { textContent: 'This demo is not connected to MBS. These changes are waiting to be sent. In production, a server would send each one to update the master record and mark it as received.' }),
      updates.length ? el('ul', {}, ...updates.slice().reverse().map((u) => el('li', { textContent: `${u.work_order_id}: ${LABELS[u.field] || u.field} ${u.old_value ? `changed from "${u.old_value}" to` : 'set to'} "${u.new_value || 'blank'}" by ${u.actor}` }))) : el('p', { className: 'muted', textContent: 'No changes yet. Update a work order to see it here.' }),
    ], [download]);
  }

  // ---------- events ----------
  function setView(role, name = user.name) {
    user = { role, name };
    try { localStorage.setItem(KEY + '-view', JSON.stringify(user)); } catch { /* the choice just will not be remembered */ }
    say('');
    render();
  }
  $('viewer').addEventListener('change', (e) => setView('technician', e.target.value));
  for (const role of ['technician', 'dispatcher', 'admin']) $('view-' + role).addEventListener('click', () => setView(role));
  $('search').addEventListener('input', render);
  for (const id of ['f-team', 'f-status', 'f-town', 'f-priority', 'f-show', 'sort']) $(id).addEventListener('change', render);
  function clearFilters() {
    for (const id of ['search', 'f-team', 'f-status', 'f-town', 'f-priority', 'f-show']) $(id).value = '';
    say('');
    render();
  }
  $('clear').addEventListener('click', clearFilters);
  $('new').addEventListener('click', () => openOrder(null));
  $('techs').addEventListener('click', showTechnicians);
  $('mbs').addEventListener('click', showMbs);
  $('show-report').addEventListener('click', showReport);
  $('reset').addEventListener('click', () => info('Reset to sample data?',
    [el('p', { textContent: 'This removes every change and audit entry saved in this browser.' })],
    [el('button', { type: 'button', className: 'primary', textContent: 'Reset', onclick: () => { $('info-dialog').close(); loadSample(); } })]));
  $('export').addEventListener('click', () => {
    const list = L.filterOrders(state, filters(), user, L.localDate());
    saveFile(`work-orders-${L.localDate()}.csv`, '\uFEFF' + L.toCsv(list), 'text/csv;charset=utf-8');
    say(`Exported ${list.length} work orders.`);
  });
  $('import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const result = L.importCsv(state, await file.text(), 'Import');
      report = result.report;
      if (save(result.state)) say(reportLine());
      render();
      showReport();
    } catch (err) { say('Nothing was imported. ' + err.message); }
  });
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => $('order-dialog').close()));
  // Another tab saved something: pick it up so this tab does not overwrite it.
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !load()) return;
    if ($('order-dialog').open) { $('order-dialog').close(); say('This data changed in another tab, so the form was closed.'); }
    render();
  });

  // Reopen in the view this person used last. On wide screens the filters start open.
  try {
    const last = JSON.parse(localStorage.getItem(KEY + '-view'));
    if (last && ['technician', 'dispatcher', 'admin'].includes(last.role)) user = last;
  } catch { /* start as dispatcher */ }
  $('filters').open = window.innerWidth > 760;
  if (load()) render(); else loadSample();
})();
