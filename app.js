// Page code only. Every rule is in logic.js.
(function () {
  'use strict';
  const L = window.Logic;
  const KEY = 'fiber-work-orders-v1';
  const $ = (id) => document.getElementById(id);
  const LABELS = { new_order: 'New work order', imported: 'Imported', status: 'Status', customer: 'Customer', town: 'Town', issue: 'Issue', priority: 'Priority', assigned_to: 'Technician', created: 'Created', due: 'Due' };

  let state = L.emptyState();
  let report = null;
  let user = { role: 'dispatcher', name: '' };
  let sort = 'asc';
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
    search: $('search').value, status: $('f-status').value, town: $('f-town').value,
    priority: $('f-priority').value, pastDue: $('f-past').checked, flagged: $('f-flagged').checked, sort,
  });

  function render() {
    const today = L.localDate();
    const visible = state.orders.filter((o) => L.canSee(user, o));
    fillSelect($('viewer'), [['', 'Dispatcher (all orders)'], ...state.technicians.map((t) => [t, 'Technician: ' + t])], user.name);
    fillSelect($('f-status'), [['', 'All'], ...L.STATUSES.map((s) => [s, s])], $('f-status').value);
    fillSelect($('f-priority'), [['', 'All'], ...[...L.PRIORITIES, 'Not set'].map((p) => [p, p])], $('f-priority').value);
    const towns = [...new Set(visible.map((o) => o.town))].sort();
    fillSelect($('f-town'), [['', 'All'], ...towns.map((t) => [t, t])], $('f-town').value);
    document.querySelectorAll('.dispatcher').forEach((n) => { n.hidden = user.role !== 'dispatcher'; });

    const s = L.summary(visible, today);
    // Each count is a button that turns the matching filter on or off.
    const tile = (value, label, active, toggle) => {
      const b = el('button', { type: 'button', onclick: () => { toggle(); render(); } }, el('b', { textContent: value }), label);
      b.setAttribute('aria-pressed', String(active));
      b.dataset.kind = label;
      return b;
    };
    const f = filters();
    const flip = (id) => () => { $(id).checked = !$(id).checked; };
    const focused = document.activeElement && document.activeElement.closest('#summary button');
    const focusKind = focused && focused.dataset.kind;
    $('summary').replaceChildren(
      ...L.STATUSES.map((name) => tile(s.byStatus[name], name, f.status === name, () => { $('f-status').value = f.status === name ? '' : name; })),
      tile(s.pastDue, 'Past due', f.pastDue, flip('f-past')),
      tile(s.flagged, 'Needs a check', f.flagged, flip('f-flagged')),
    );
    if (focusKind) $('summary').querySelector(`[data-kind="${focusKind}"]`).focus();
    const notes = [s.estimated && `${s.estimated} estimated from the due date`, s.excluded && `${s.excluded} left out because of bad dates`].filter(Boolean).join(', ');
    $('average').replaceChildren('Average days open for Completed orders: ', el('strong', { textContent: s.avgDaysOpen == null ? 'n/a' : s.avgDaysOpen.toFixed(1) }), notes ? ` (${notes})` : '');

    const list = L.filterOrders(state, filters(), user, today);
    $('count').textContent = `${list.length} of ${visible.length} shown`;
    $('sort').textContent = sort === 'asc' ? 'Due, earliest first' : 'Due, latest first';
    $('due-head').setAttribute('aria-sort', sort === 'asc' ? 'ascending' : 'descending');
    $('rows').replaceChildren(...list.map((o) => {
      const late = L.isPastDue(o, today);
      const cell = (label, ...content) => { const td = el('td', {}, ...content); td.dataset.label = label; return td; };
      return el('tr', { className: late ? 'late' : '', onclick: () => openOrder(o.id) }, // the ID button's click reaches this too
        cell('ID', el('button', { type: 'button', textContent: o.id })), cell('Status', pill(o.status)),
        cell('Customer', o.customer), cell('Town', o.town),
        cell('Issue', el('div', {}, o.issue, ...L.warnings(o).map((w) => el('div', { className: 'warn', textContent: 'Check: ' + w })))),
        cell('Priority', el('span', { className: o.priority === 'High' ? 'high' : '', textContent: o.priority || 'Not set' })),
        cell('Technician', o.assigned_to || 'Unassigned'), cell('Created', showDate(o.created)),
        cell('Due', el('div', {}, showDate(o.due), late ? el('span', { className: 'late-tag', textContent: 'Past due' }) : null)));
    }));
    if (!list.length) $('rows').append(el('tr', {}, el('td', { colSpan: 9, textContent: 'No work orders match.' })));
  }

  // ---------- one work order ----------
  function field(name, value) {
    let input;
    if (name === 'priority' || name === 'assigned_to') {
      input = el('select', { name });
      const opts = name === 'priority' ? [['', 'Choose'], ...L.PRIORITIES.map((p) => [p, p])] : [['', 'Unassigned'], ...state.technicians.map((t) => [t, t])];
      fillSelect(input, opts, value);
    } else {
      input = el('input', { name, value, type: name === 'created' || name === 'due' ? 'date' : 'text', maxLength: 200 });
    }
    input.disabled = user.role !== 'dispatcher';
    return el('label', {}, LABELS[name], input, el('span', { className: 'error', id: 'err-' + name }));
  }

  function openOrder(id) {
    openId = id;
    const o = id ? state.orders.find((x) => x.id === id) : { created: L.localDate() };
    if (id && (!o || !L.canSee(user, o))) { say('Work order not found.'); return; }
    $('order-title').textContent = id ? `${id}: ${o.customer}` : 'New work order';
    $('order-warnings').replaceChildren(...(id ? L.warnings(o) : []).map((w) => el('p', { className: 'warn', textContent: 'Check: ' + w })));
    $('fields').replaceChildren(...L.FIELDS.map((f) => field(f, o[f] || '')));
    $('form-error').textContent = '';
    $('save').hidden = user.role !== 'dispatcher';
    $('status-area').replaceChildren();
    $('audit-area').replaceChildren();
    if (id) {
      const buttons = L.allowedStatuses(o, user).map((s) => el('button', {
        type: 'button', textContent: s === 'Cancelled' ? 'Cancel this work order' : 'Move to ' + s, onclick: () => moveTo(s),
      }));
      $('status-area').append(el('div', { className: 'status-row' }, pill(o.status), ...buttons));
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

  function moveTo(status) {
    const o = state.orders.find((x) => x.id === openId);
    const dirty = user.role === 'dispatcher' && L.FIELDS.some((f) => $('order-form').elements[f].value !== (o[f] || ''));
    if (dirty) { $('form-error').textContent = 'Save your edits before changing the status.'; return; }
    try {
      save(L.changeStatus(state, openId, status, user).state);
      render();
      openOrder(openId);
    } catch (e) { $('form-error').textContent = e.message; }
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
    const input = el('input', { type: 'text', maxLength: 100 });
    const error = el('p', { className: 'error' });
    const form = el('form', { className: 'bar' }, el('label', {}, 'Name', input), el('button', { type: 'submit', className: 'primary', textContent: 'Add technician' }));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      try { save(L.addTechnician(state, input.value, user).state); render(); showTechnicians(); }
      catch (e) { error.textContent = e.message; }
    });
    info('Technicians', [el('ul', {}, ...state.technicians.map((t) => el('li', { textContent: t }))), form, error]);
  }

  // ---------- events ----------
  $('viewer').addEventListener('change', (e) => {
    user = e.target.value ? { role: 'technician', name: e.target.value } : { role: 'dispatcher', name: '' };
    say('');
    render();
  });
  $('search').addEventListener('input', render);
  for (const id of ['f-status', 'f-town', 'f-priority', 'f-past', 'f-flagged']) $(id).addEventListener('change', render);
  $('clear').addEventListener('click', () => {
    for (const id of ['search', 'f-status', 'f-town', 'f-priority']) $(id).value = '';
    $('f-past').checked = $('f-flagged').checked = false;
    render();
  });
  $('sort').addEventListener('click', () => { sort = sort === 'asc' ? 'desc' : 'asc'; render(); });
  $('new').addEventListener('click', () => openOrder(null));
  $('techs').addEventListener('click', showTechnicians);
  $('show-report').addEventListener('click', showReport);
  $('reset').addEventListener('click', () => info('Reset to sample data?',
    [el('p', { textContent: 'This removes every change and audit entry saved in this browser.' })],
    [el('button', { type: 'button', className: 'primary', textContent: 'Reset', onclick: () => { $('info-dialog').close(); loadSample(); } })]));
  $('export').addEventListener('click', () => {
    const list = L.filterOrders(state, filters(), user, L.localDate());
    const url = URL.createObjectURL(new Blob(['\uFEFF' + L.toCsv(list)], { type: 'text/csv;charset=utf-8' }));
    el('a', { href: url, download: `work-orders-${L.localDate()}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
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

  if (load()) render(); else loadSample();
})();
