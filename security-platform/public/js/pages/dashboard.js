// The dashboard: a set of cards each person chooses and orders (Customize), starting from the
// layout an owner or administrator set for their role. "Needs attention" is always first.
import { html, mount, $, $$, money, money0, fmtDate, fmtTime, fmtDateTime, badge, typeBadge, relDays, dataTable, loading, openModal, toast, todayStr } from '../ui.js';
import { GET, PUT } from '../api.js';
import { state, can } from '../app.js';
import { CARD, DASHBOARD_TEMPLATES } from '../dashboard-cards.js';

export async function render(view) {
  loading(view);
  const [layout, d] = await Promise.all([GET('/api/dashboard/layout'), GET('/api/dashboard')]);
  const cards = layout.cards;
  const has = id => cards.includes(id);
  const today = todayStr();
  const [onTest, alerts, outToday] = await Promise.all([
    has('ontest') ? GET('/api/monitoring-on-test').catch(() => []) : [],
    has('alerts') && can.staff() ? GET('/api/alerts').catch(() => []) : [],
    has('out') && can.staff() ? GET('/api/time-off/out', { from: today, to: today }).catch(() => []) : [],
  ]);
  const { alertRow, wireAlerts } = alerts.length ? await import('./truckstock.js') : {};
  const ctx = { d, onTest, alerts, alertRow, outToday, office: can.billing() };
  const hour = new Date().getHours();

  mount(view, html`
    <div class="page-head"><div>
      <h1>Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${state.user.name.split(' ')[0]}</h1>
      <div class="sub">${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div></div>
      <div class="actions">
        ${d.no_customers ? html`<a class="btn" href="#/time-off">Time off</a><a class="btn" href="#/team">Our team</a>` : can.createCalls() ? html`<a class="btn" href="#/calls?new=1">+ Service call</a>` : ''}
        ${can.customers() ? html`<a class="btn" href="#/customers?new=1">+ Customer</a>` : ''}
        ${ctx.office && !d.no_customers && !d.monthlyBilled ? html`<a class="btn primary" href="#/invoices?billing=1">Run monthly billing</a>` : ''}
        <button class="btn ghost" data-customize title="Choose which cards you see">⚙ Customize</button>
      </div></div>
    <div class="dash">${cards.map(id => renderCard(id, ctx))}</div>`);

  // Cards that fill themselves in.
  if (has('clock')) import('./timeclock.js').then(m => m.clockWidget($('[data-clock]', view)));
  if (has('tasks')) import('./tasks.js').then(m => m.myTasksCard($('[data-mytasks]', view)));
  if (has('budget')) import('./budget.js').then(m => m.budgetCard($('[data-budgetcard]', view)));
  if (has('goals')) import('./commissions.js').then(m => m.goalsCard($('[data-goalscard]', view)));
  if (has('map') && !d.no_customers) import('./jobsmap.js').then(m => m.jobsMapCard($('[data-jobsmap]', view)));
  if (alerts.length && has('alerts')) wireAlerts(view, () => render(view));
  GET('/api/org/me').then(o => {
    const b = $('[data-approvals]', view);
    if (b && o.pending_time_off) {
      b.innerHTML = `🌴 ${o.pending_time_off} time-off request${o.pending_time_off > 1 ? 's' : ''} waiting for your approval. <a href="#/time-off">Review</a>`;
      b.classList.remove('hidden');
      $('[data-attention]', view)?.classList.remove('hidden');
    }
  }).catch(() => {});

  $('[data-customize]', view).addEventListener('click', () => openLayoutEditor({
    title: 'Customize your dashboard',
    intro: 'Choose the cards you want and put them in the order you like. Only you see this layout; it follows you to your phone and any computer.',
    available: layout.available, cards, roleDefault: layout.role_default, personal: layout.personal,
    resetLabel: 'Use my role’s default',
    onSave: async list => { await PUT('/api/dashboard/layout', { cards: list }); toast('Dashboard saved'); render(view); },
    onReset: async () => { await PUT('/api/dashboard/layout', { reset: true }); toast('Back to your role’s default'); render(view); },
  }));
}

const card = (id, body, { cls = '' } = {}) => html`<section class="dash-card ${CARD[id]?.wide ? 'wide' : ''} ${cls}" data-card="${id}">${body}</section>`;

function renderCard(id, { d, onTest, alerts, alertRow, outToday, office }) {
  const noCust = d.no_customers;
  switch (id) {
    case 'attention':
      return html`<section class="dash-card wide dash-attention ${d.emergencies || d.estimatesToApprove?.length ? '' : 'hidden'}" data-card="attention" data-attention>
        ${d.emergencies ? html`<div class="err-box">🚨 ${d.emergencies} open emergency call${d.emergencies > 1 ? 's' : ''}. <a href="#/calls?priority=emergency">View</a></div>` : ''}
        ${d.estimatesToApprove?.length ? html`<div class="banner warn">📝 ${d.estimatesToApprove.length} estimate${d.estimatesToApprove.length > 1 ? 's' : ''} waiting for your approval: ${d.estimatesToApprove.slice(0, 4).map((x, i) => html`${i ? ', ' : ''}<a href="#/proposals/${x.id}">P-${x.number} ${x.title}</a>${x.sales_user ? html` <span class="muted">(${x.sales_user})</span>` : ''}`)}${d.estimatesToApprove.length > 4 ? '…' : ''}</div>` : ''}
        <div class="banner warn hidden" data-approvals></div></section>`;
    case 'clock': return card(id, html`<div class="card"><div class="card-body" data-clock></div></div>`);
    case 'tasks': return card(id, html`<div class="card hidden" data-mytasks></div>`);
    case 'alerts':
      if (!alerts.length) return '';
      return card(id, html`<div class="card"><div class="card-head"><h2>Alerts (${alerts.length})</h2></div><div class="card-body stack" style="gap:8px">${alerts.slice(0, 6).map(a => alertRow(a))}${alerts.length > 6 ? html`<div class="small muted">…and ${alerts.length - 6} more</div>` : ''}</div></div>`);
    case 'out':
      if (!outToday.length) return '';
      return card(id, html`<div class="banner">🌴 Out today: ${outToday.map((x, i) => html`${i ? ', ' : ''}<b>${x.user_name}</b>${x.all_day ? '' : ` (${x.when.split(' ').slice(-1)[0]})`}`)} · <a href="#/time-off">Time off</a></div>`);
  }
  if (noCust) return '';
  const res = d.customers.find(c => c.type === 'residential')?.n || 0;
  const com = d.customers.find(c => c.type === 'commercial')?.n || 0;
  const overdueMaint = d.maintenance.filter(m => m.overdue);
  switch (id) {
    case 'numbers':
      return card(id, html`<div class="kpis">
        ${office ? html`
          <a class="kpi" href="#/reports"><div class="label">Monthly recurring revenue</div><div class="value">${money0(d.mrr)}</div><div class="hint">${money0(d.mrr * 12)} / year</div></a>
          <a class="kpi" href="#/reports?tab=pnl"><div class="label">Billed this month</div><div class="value">${money0(d.monthRevenue)}</div><div class="hint">${money0(d.monthCollected)} collected · ${money0(d.monthExpenses)} expenses</div></a>
          <a class="kpi ${d.overdueTotal > 0 ? 'alert' : ''}" href="#/invoices?status=overdue"><div class="label">Outstanding / overdue</div><div class="value">${money0(d.arTotal)}</div><div class="hint">${money0(d.overdueTotal)} past due</div></a>` : ''}
        <a class="kpi" href="#/customers"><div class="label">Active customers</div><div class="value">${res + com}</div><div class="hint">${res} residential · ${com} commercial</div></a>
        <a class="kpi" href="#/calls"><div class="label">Open service calls</div><div class="value">${d.openCalls}</div><div class="hint">${d.unassignedCalls} unassigned</div></a>
        <a class="kpi ${overdueMaint.length ? 'alert' : ''}" href="#/maintenance"><div class="label">Maintenance overdue</div><div class="value">${overdueMaint.length}</div><div class="hint">${d.maintenance.length - overdueMaint.length} more due in 30 days</div></a>
      </div>`);
    case 'billing':
      if (!office) return '';
      return card(id, d.drafts || d.uninvoicedCalls || d.receivingReview ? html`<div class="note">
        ${d.receivingReview ? html`📥 ${d.receivingReview} supplier invoice${d.receivingReview > 1 ? 's need' : ' needs'} a quick check before stock is added. <a href="#/receiving">Review</a>. ` : ''}
        ${d.drafts ? html`📝 ${d.drafts} draft invoice${d.drafts > 1 ? 's' : ''} waiting to be sent. <a href="#/invoices?status=draft">Review</a>. ` : ''}
        ${d.uninvoicedCalls ? html`🔧 ${d.uninvoicedCalls} completed billable call${d.uninvoicedCalls > 1 ? 's' : ''} not invoiced yet. <a href="#/calls?status=completed&uninvoiced=1">Invoice them</a>.` : ''}
      </div>` : html`<div class="note small">✓ Billing is caught up: no drafts, uninvoiced jobs or supplier invoices waiting.</div>`);
    case 'schedule':
      return card(id, html`<div class="card"><div class="card-head"><h2>Today's schedule</h2><a href="#/schedule" class="small">Full schedule →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.todayCalls, href: c => `#/calls/${c.id}`, empty: 'No calls scheduled today.',
          columns: [
            { label: 'Time', render: c => html`<b>${fmtTime(c.scheduled_start)}</b>`, cls: 'nowrap' },
            { label: 'Customer', render: c => html`${c.customer_id_label}<div class="small muted">${c.title}</div>` },
            { label: 'Tech', render: c => c.technician_id_label ? html`<span class="dot" style="background:${c.technician_color || '#64748b'}"></span> ${c.technician_id_label}` : html`<span class="muted">Unassigned</span>` },
            { label: 'Status', render: c => html`${badge(c.status)} ${c.priority === 'emergency' || c.priority === 'high' ? badge(c.priority) : ''}` },
          ] })}</div></div>`);
    case 'inspections': {
      const all = d.inspections || [];
      const od = all.filter(m => m.overdue), soon = all.filter(m => !m.overdue);
      const woCell = m => m.work_order?.service_call_id ? html`<a href="#/calls/${m.work_order.service_call_id}">SC-${m.work_order.number}</a><div class="small muted">${m.work_order.scheduled_start ? `${fmtDate(m.work_order.scheduled_start.slice(0, 10))}${m.work_order.technician ? ` · ${m.work_order.technician}` : ''}` : 'not booked yet'}</div>` : html`<span class="small muted">no job yet</span>`;
      const table = (rows, empty) => dataTable({ rows: rows.slice(0, 8), empty, href: m => `#/customers/${m.customer_id}?tab=systems`,
        columns: [
          { label: 'Due', render: m => html`<b class="nowrap" style="${m.overdue ? 'color:var(--bad)' : ''}">${fmtDate(m.due)}</b><div class="small muted">${relDays(m.due)}</div>` },
          { label: 'Customer', render: m => html`${m.customer}<div class="small muted">${m.label} · ${m.what}</div>` },
          { label: 'Work order', render: woCell },
        ] });
      return card(id, html`<div class="grid g2">
        <div class="card"><div class="card-head"><h2 style="${od.length ? 'color:var(--bad)' : ''}">Overdue (${od.length})</h2><a href="#/maintenance" class="small">All →</a></div><div class="card-body flush">${table(od, 'Nothing overdue. 🎉')}</div></div>
        <div class="card"><div class="card-head"><h2>Next 30 days (${soon.length})</h2><a href="#/maintenance" class="small">All →</a></div><div class="card-body flush">${table(soon, 'Nothing due in the next 30 days.')}</div></div></div>`);
    }
    case 'duplicates':
      return card(id, html`<div class="card"><div class="card-head"><h2>Possible duplicate customers</h2><a href="#/duplicates" class="small">Review →</a></div>
        <div class="card-body">${d.duplicates?.count ? html`<p style="margin-top:0"><b>${d.duplicates.count}</b> group${d.duplicates.count === 1 ? '' : 's'} of customers look like the same person or business.</p>
          <ul class="small" style="margin:0;padding-left:18px">${d.duplicates.top.map(g => html`<li>${g.names.join(' / ')} <span class="muted">(same ${g.reasons.join(', ')})</span></li>`)}</ul>` : html`<span class="small muted">✓ No likely duplicates.</span>`}</div></div>`);
    case 'agreements':
      return card(id, html`<div class="card"><div class="card-head"><h2>Monitored, no agreement</h2><a href="#/reports?report=agreement_audit" class="small">Full list →</a></div>
        <div class="card-body">${d.agreements?.count ? html`<p style="margin-top:0"><b>${d.agreements.count}</b> monitored customer${d.agreements.count === 1 ? '' : 's'} (${money(d.agreements.rmr)}/mo) with no signed agreement on file: ${d.agreements.residential} residential, ${d.agreements.commercial} commercial.</p>
          <ul class="small" style="margin:0;padding-left:18px">${d.agreements.top.map(c => html`<li><a href="#/customers/${c.id}">${c.name}</a> <span class="muted">${money(c.rmr)}/mo</span></li>`)}</ul>` : html`<span class="small muted">✓ Every monitored customer has an agreement on file.</span>`}</div></div>`);
    case 'toschedule':
      return card(id, html`<div class="card"><div class="card-head"><h2>Needs scheduling (${(d.toSchedule || []).length})</h2><a href="#/schedule" class="small">Dispatch board →</a></div>
        <div class="card-body flush">${dataTable({
          rows: (d.toSchedule || []).slice(0, 10), href: c => `#/calls/${c.id}`, empty: 'Every open job has a technician and a time. ✓',
          columns: [
            { label: 'Job', render: c => html`<b>SC-${c.number}</b> ${c.priority === 'emergency' || c.priority === 'high' ? badge(c.priority) : ''}<div class="small muted">${c.call_type}</div>` },
            { label: 'Customer', render: c => html`${c.customer} ${typeBadge(c.customer_type)}<div class="small muted">${c.title}</div>` },
            { label: 'Why', render: c => c.proposal_id ? html`<span class="badge good">Signed P-${c.proposal_number}</span><div class="small muted">${fmtDate(c.signed_at?.slice(0, 10))}${c.po_number ? ` · PO ${c.po_number}` : ''}</div>` : /^Automatic/.test(c.description || '') ? html`<span class="badge info">Inspection due</span>` : html`<span class="small muted">Added ${fmtDate(c.created_at?.slice(0, 10))}</span>` },
            { label: 'Needs', render: c => html`<span class="small">${[!c.technician_id && 'technician', !c.scheduled_start && 'date & time'].filter(Boolean).join(' + ')}</span>` },
          ] })}${(d.toSchedule || []).length > 10 ? html`<div class="card-body small muted">…and ${d.toSchedule.length - 10} more on the <a href="#/calls?status=new">service calls</a> list.</div>` : ''}</div></div>`);
    case 'map': return card(id, html`<div class="card" data-jobsmap><div class="card-head"><h2>Today's jobs on the map</h2></div><div class="dash-map"></div></div>`);
    case 'ontest': return card(id, testsCard(onTest));
    case 'maintenance':
      return card(id, html`<div class="card"><div class="card-head"><h2>Maintenance & inspections due</h2><a href="#/maintenance" class="small">All →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.maintenance.slice(0, 8), empty: 'Nothing due in the next 30 days. 🎉',
          href: m => m.customer_id ? `#/customers/${m.customer_id}?tab=systems` : `#/vehicles/${m.vehicle_id}`,
          columns: [
            { label: 'Due', render: m => html`<b class="nowrap" style="${m.overdue ? 'color:var(--bad)' : ''}">${fmtDate(m.due)}</b><div class="small muted">${relDays(m.due)}</div>` },
            { label: 'What', render: m => html`${m.label}<div class="small muted">${m.what}</div>` },
            { label: 'Customer', render: m => m.customer ? html`${m.customer} ${typeBadge(m.customer_type)}` : html`<span class="muted">Fleet</span>` },
          ] })}</div></div>`);
    case 'budget':
      if (!office) return '';
      return card(id, html`<div class="card" data-budgetcard><div class="card-head"><h2>Budget this month</h2></div><div class="card-body small muted">Loading…</div></div>`);
    case 'goals':
      return card(id, html`<div class="card" data-goalscard><div class="card-head"><h2>Sales goals</h2></div><div class="card-body small muted">Loading…</div></div>`);
    case 'overdue':
      if (!office) return '';
      return card(id, html`<div class="card"><div class="card-head"><h2>Overdue invoices</h2><a href="#/reports?tab=aging" class="small">Aging report →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.overdueInvoices || [], href: i => `#/invoices/${i.id}`, empty: 'No overdue invoices.',
          columns: [
            { label: 'Invoice', render: i => html`#${i.number}` },
            { label: 'Customer', render: i => i.customer_id_label },
            { label: 'Due', render: i => html`${fmtDate(i.due_date)}<div class="small muted">${relDays(i.due_date)}</div>` },
            { label: 'Balance', render: i => money(i.balance), cls: 'num' },
          ] })}</div></div>`);
    case 'lowstock':
      return card(id, html`<div class="card"><div class="card-head"><h2>Low stock</h2><a href="#/inventory" class="small">Inventory →</a></div>
        <div class="card-body flush">${dataTable({
          rows: d.lowStock, href: i => `#/inventory/${i.id}`, empty: 'All items are above their reorder level.',
          columns: [
            { label: 'Item', render: i => html`${i.name}<div class="small muted">${i.sku || ''}</div>` },
            { label: 'On hand', render: i => html`<b style="color:var(--bad)">${i.total_qty}</b>`, cls: 'num' },
            { label: 'Reorder at', key: 'reorder_level', cls: 'num' },
          ] })}</div></div>`);
    default: return '';
  }
}

// Accounts on test: a one-line summary however many there are, plus the next few to come off.
function testsCard(onTest) {
  const today = todayStr();
  const until = a => (String(a.test_until || '').slice(0, 10) === today ? fmtTime(a.test_until) : fmtDateTime(a.test_until));
  const label = a => `${a.customer}${a.account_number ? ` (${a.account_number})` : ''}`;
  return html`<div class="card"><div class="card-head"><h2>🧪 Accounts on test${onTest.length ? ` (${onTest.length})` : ''}</h2>${onTest.length ? html`<a href="#/monitoring?status=on%20test" class="small">View all →</a>` : ''}</div>
    ${onTest.length ? html`<div class="card-body flush">${dataTable({
      rows: onTest.slice(0, 5), href: a => `#/monitoring/${a.id}`,
      columns: [
        { label: 'Account', render: a => html`${label(a)}<div class="small muted">${a.test_reason || a.station || ''}</div>` },
        { label: 'Until', render: a => html`<b class="nowrap">${until(a)}</b>` },
      ] })}${onTest.length > 5 ? html`<div class="card-body small muted"><a href="#/monitoring?status=on%20test">${onTest.length - 5} more on test…</a></div>` : ''}</div>`
      : html`<div class="empty">No accounts on test.</div>`}</div>`;
}

/**
 * The layout editor, used for your own dashboard and (Settings → Dashboard) a role's default.
 * Tick cards, move them up or down, or start from a template.
 */
export function openLayoutEditor({ title, intro, available, cards, roleDefault, personal, resetLabel, onSave, onReset }) {
  let order = [...cards, ...available.filter(id => !cards.includes(id))];
  let on = new Set(cards);
  const list = () => html`${order.map((id, i) => { const c = CARD[id]; const pinned = c.pinned; return html`<li class="lay-row ${on.has(id) ? '' : 'off'}" data-id="${id}">
      <label class="check-row"><input type="checkbox" data-on="${id}" ${on.has(id) ? 'checked' : ''} ${pinned ? 'disabled' : ''}> <span><b>${c.label}</b>${pinned ? html` <span class="small muted">(always shown)</span>` : ''}<span class="small muted lay-desc">${c.desc}</span></span></label>
      ${pinned ? '' : html`<span class="lay-move"><button class="btn sm ghost" data-up="${i}" ${i <= 1 ? 'disabled' : ''} aria-label="Move ${c.label} up">↑</button><button class="btn sm ghost" data-down="${i}" ${i >= order.length - 1 ? 'disabled' : ''} aria-label="Move ${c.label} down">↓</button></span>`}</li>`; })}`;
  const usable = Object.entries(DASHBOARD_TEMPLATES).filter(([, t]) => t.cards.some(id => id !== 'attention' && available.includes(id)));
  const { el, close } = openModal({
    title, size: 'lg',
    body: html`<p class="muted" style="margin-top:0">${intro}</p>
      <div class="row" style="gap:8px;margin-bottom:12px;flex-wrap:wrap"><label for="lay-tpl" class="small">Start from:</label>
        <select id="lay-tpl" data-tpl><option value="">Choose a template…</option>${usable.map(([k, t]) => html`<option value="${k}">${t.label}</option>`)}</select></div>
      <ol class="lay-list" data-list>${list()}</ol>`,
    foot: html`${onReset ? html`<button class="btn ghost" data-reset ${personal === false ? 'disabled' : ''}>${resetLabel}</button>` : ''}<span style="flex:1"></span><button class="btn" data-close>Cancel</button><button class="btn primary" data-save>Save</button>`,
  });
  const redraw = () => mount($('[data-list]', el), list());
  $('[data-list]', el).addEventListener('click', e => {
    const up = e.target.closest('[data-up]'), down = e.target.closest('[data-down]');
    if (!up && !down) return;
    const i = Number((up || down).dataset[up ? 'up' : 'down']);
    const j = up ? i - 1 : i + 1;
    if (j < 1 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    redraw();
  });
  $('[data-list]', el).addEventListener('change', e => {
    const id = e.target.dataset.on;
    if (!id) return;
    if (e.target.checked) on.add(id); else on.delete(id);
    redraw();
  });
  $('[data-tpl]', el).addEventListener('change', e => {
    const t = DASHBOARD_TEMPLATES[e.target.value];
    if (!t) return;
    const pick = t.cards.filter(id => available.includes(id));
    on = new Set(['attention', ...pick]);
    order = ['attention', ...pick.filter(id => id !== 'attention'), ...available.filter(id => !pick.includes(id) && id !== 'attention')];
    redraw();
  });
  $('[data-save]', el).addEventListener('click', async () => {
    try { await onSave(order.filter(id => on.has(id))); close(); } catch (err) { toast(err.message, 'error'); }
  });
  $('[data-reset]', el)?.addEventListener('click', async () => {
    try { await onReset(); close(); } catch (err) { toast(err.message, 'error'); }
  });
  void roleDefault;
}
