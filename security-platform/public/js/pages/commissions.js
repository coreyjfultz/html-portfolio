// Commissions and sales goals.
//  * Commissions: one line per signed deal, with the salesperson's rates at the time. The owner or
//    an administrator can adjust (with a reason) or void a line; accounting marks lines paid.
//  * Plans (owners/admins): each salesperson's rates, when commission is earned, and their monthly base.
//  * Goals: this month's sales, new monthly revenue and deals against each person's base.
// Salespeople see only their own commissions and goals.
import { html, mount, $, $$, money, dataTable, promptForm, toast, fmtDate, raw, confirmDialog } from '../ui.js';
import { GET, PUT, POST } from '../api.js';
import { can, refresh, state } from '../app.js';

const EARN = { signed: 'when the agreement is signed', installed: 'when the installation is completed', paid: 'when the customer has paid' };
const STATUS_BADGE = { pending: 'warn', earned: 'ok', paid: '', void: 'bad' };
const thisMonth = () => new Date().toISOString().slice(0, 7);
const planText = p => {
  if (!p) return 'No commission plan set up yet.';
  const parts = [p.pct_sale ? `${p.pct_sale}% of the sale` : '', p.rmr_multiple ? `${p.rmr_multiple}× the monthly fee` : '', p.flat ? `${money(p.flat)} per deal` : ''].filter(Boolean);
  return `${parts.join(' + ') || 'No rates'} — earned ${EARN[p.earn_on] || EARN.signed}.`;
};

export async function render(view, _, query) {
  const tab = query.tab || 'list';
  const manage = can.manage();
  const payroll = can.manage() || can.billing();
  const tabs = [['list', 'Commissions'], ['goals', 'Goals'], ...(payroll ? [['payroll', 'Monthly statements (payroll)']] : []), ...(manage ? [['plans', 'Plans & goals setup']] : [])];
  mount(view, html`
    <div class="page-head"><div><h1>Commissions & goals</h1><div class="sub">${manage ? 'What each salesperson has earned, their plan, and how they are doing against their monthly base' : 'What you have earned and how you are doing this month'}</div></div></div>
    <div class="tabs">${tabs.map(([k, l]) => html`<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`)}</div>
    <div data-pane></div>`);
  $$('[data-tab]', view).forEach(b => b.addEventListener('click', () => { location.hash = `#/commissions?tab=${b.dataset.tab}`; }));
  const pane = $('[data-pane]', view);
  if (tab === 'plans' && manage) return plans(pane);
  if (tab === 'payroll' && payroll) return statements(pane, query);
  if (tab === 'goals') return goals(pane, query);
  return list(pane, query);
}

// ------------------------------------------------------------------ list
async function list(pane, query) {
  const f = { status: query.status || 'unpaid', user_id: query.user || '', from: query.from || '', to: query.to || '' };
  const people = can.manage() ? await GET('/api/commissions/plans').catch(() => []) : [];
  const draw = async () => {
    const q = new URLSearchParams(Object.entries({ user_id: f.user_id, from: f.from, to: f.to, status: ['pending', 'earned', 'paid', 'void'].includes(f.status) ? f.status : '' }).filter(([, v]) => v));
    const d = await GET(`/api/commissions?${q}`);
    const rows = f.status === 'unpaid' ? d.rows.filter(r => r.status === 'pending' || r.status === 'earned') : d.rows;
    mount(pane, html`
      ${d.my_plan !== null && !d.can_pay ? html`<div class="note" style="margin-bottom:14px">💼 <b>Your plan:</b> ${planText(d.my_plan)}</div>` : ''}
      <div class="kpis">
        <div class="kpi"><div class="label">Waiting (not earned yet)</div><div class="value">${money(d.totals.pending)}</div><div class="hint">install or payment still to come</div></div>
        <div class="kpi ${d.totals.earned ? 'alert' : ''}"><div class="label">Earned, not paid</div><div class="value">${money(d.totals.earned)}</div></div>
        <div class="kpi"><div class="label">Paid</div><div class="value">${money(d.totals.paid)}</div></div>
      </div>
      <div class="filters">
        <div class="seg" data-status>${[['unpaid', 'Not paid'], ['earned', 'Earned'], ['pending', 'Waiting'], ['paid', 'Paid'], ['all', 'All']].map(([k, l]) => html`<button data-v="${k}" class="${f.status === k ? 'on' : ''}">${l}</button>`)}</div>
        ${people.length ? html`<select data-user aria-label="Salesperson"><option value="">Everyone</option>${people.map(p => html`<option value="${p.user_id}" ${String(p.user_id) === String(f.user_id) ? raw('selected') : ''}>${p.name}</option>`)}</select>` : ''}
        <label class="small">From <input type="date" data-from value="${f.from}"></label><label class="small">To <input type="date" data-to value="${f.to}"></label>
        <button class="btn sm" data-csv>Export CSV</button>
        ${d.can_pay ? html`<button class="btn sm primary" data-pay disabled>Mark selected paid</button>` : ''}
      </div>
      <div class="card"><div class="card-body flush">${dataTable({
        rows, empty: 'No commissions here. A line is added when a salesperson’s proposal is signed (set up their plan under Plans & goals setup).',
        columns: [
          ...(d.can_pay ? [{ label: html`<input type="checkbox" data-all aria-label="Select all earned">`, render: r => r.status === 'earned' ? html`<input type="checkbox" data-sel="${r.id}" aria-label="Select">` : '' }] : []),
          { label: 'Signed', render: r => fmtDate(r.signed_at) },
          ...(d.can_pay || can.manage() ? [{ label: 'Salesperson', render: r => r.salesperson }] : []),
          { label: 'Deal', render: r => html`<a href="#/proposals/${r.proposal_id}">#${r.proposal_number}</a> ${r.customer}<div class="small muted">${r.title || ''}</div>` },
          { label: 'Sale', render: r => money(r.sale_amount), cls: 'num' },
          { label: 'Monthly', render: r => r.monthly_amount ? money(r.monthly_amount) : '—', cls: 'num' },
          { label: 'Rate', render: r => html`<span class="small">${[r.pct_sale ? `${r.pct_sale}%` : '', r.rmr_multiple ? `${r.rmr_multiple}× mo.` : '', r.flat ? `+${money(r.flat)}` : ''].filter(Boolean).join(' + ') || '—'}</span>` },
          { label: 'Commission', render: r => html`<b>${money(r.final)}</b>${r.adjusted_amount != null ? html`<div class="small muted" title="${r.adjust_note || ''}">was ${money(r.amount)} · ${r.adjust_note || 'adjusted'}</div>` : ''}`, cls: 'num' },
          { label: 'Status', render: r => html`<span class="badge ${STATUS_BADGE[r.status]}">${r.status === 'pending' ? `waiting (${r.earn_on})` : r.status}</span>${r.paid_at ? html`<div class="small muted">${fmtDate(r.paid_at)}${r.paid_by ? ` · ${r.paid_by}` : ''}</div>` : ''}` },
          ...(d.can_manage ? [{ label: '', cls: 'actions-cell', render: r => r.status !== 'paid' ? html`<button class="btn sm ghost" data-adj="${r.id}">Adjust</button>` : '' }] : []),
        ] })}</div></div>`);
    $$('[data-status] button', pane).forEach(b => b.addEventListener('click', () => { f.status = b.dataset.v; draw(); }));
    $('[data-user]', pane)?.addEventListener('change', e => { f.user_id = e.target.value; draw(); });
    $('[data-from]', pane).addEventListener('change', e => { f.from = e.target.value; draw(); });
    $('[data-to]', pane).addEventListener('change', e => { f.to = e.target.value; draw(); });
    const sel = () => $$('[data-sel]:checked', pane).map(x => Number(x.dataset.sel));
    const upd = () => { const b = $('[data-pay]', pane); if (b) { const n = sel().length; b.disabled = !n; b.textContent = n ? `Mark ${n} paid (${money(rows.filter(r => sel().includes(r.id)).reduce((t, r) => t + r.final, 0))})` : 'Mark selected paid'; } };
    $$('[data-sel]', pane).forEach(x => x.addEventListener('change', upd));
    $('[data-all]', pane)?.addEventListener('change', e => { $$('[data-sel]', pane).forEach(x => { x.checked = e.target.checked; }); upd(); });
    $('[data-pay]', pane)?.addEventListener('click', async () => {
      const r = await POST('/api/commissions/pay', { ids: sel() });
      toast(`${r.paid} commission${r.paid === 1 ? '' : 's'} marked paid`); draw();
    });
    $('[data-csv]', pane).addEventListener('click', () => downloadCsv(`commissions-${new Date().toISOString().slice(0, 10)}.csv`,
      [['Signed', 'Salesperson', 'Proposal', 'Customer', 'Sale', 'Monthly', '% of sale', 'x monthly', 'Flat', 'Calculated', 'Adjusted', 'Note', 'Commission', 'Status', 'Earned', 'Paid', 'Paid by'],
        ...rows.map(r => [String(r.signed_at || '').slice(0, 10), r.salesperson, r.proposal_number, r.customer, r.sale_amount, r.monthly_amount, r.pct_sale, r.rmr_multiple, r.flat, r.amount, r.adjusted_amount ?? '', r.adjust_note || '', r.final, r.status, String(r.earned_at || '').slice(0, 10), String(r.paid_at || '').slice(0, 10), r.paid_by || ''])]));
    $$('[data-adj]', pane).forEach(b => b.addEventListener('click', () => {
      const r = rows.find(x => x.id === Number(b.dataset.adj));
      promptForm({
        title: `Commission on #${r.proposal_number} (${r.salesperson})`,
        intro: html`<p class="small muted" style="margin-top:0">Calculated: <b>${money(r.amount)}</b> (${[r.pct_sale ? `${r.pct_sale}% of ${money(r.sale_amount)}` : '', r.rmr_multiple ? `${r.rmr_multiple}× ${money(r.monthly_amount)}/mo` : '', r.flat ? `${money(r.flat)} flat` : ''].filter(Boolean).join(' + ')}).</p>`,
        fields: [
          { name: 'adjusted_amount', label: 'Pay this amount instead (blank = calculated)', type: 'number', step: '0.01', value: r.adjusted_amount ?? '' },
          { name: 'adjust_note', label: 'Why (required when changing the amount)', value: r.adjust_note || '' },
          { name: 'status', label: 'Status', type: 'select', value: r.status, options: [{ value: r.status, label: `Keep: ${r.status}` }, ...(r.status === 'pending' ? [{ value: 'earned', label: 'Earned now (don’t wait)' }] : []), ...(r.status !== 'void' ? [{ value: 'void', label: 'Void (deal fell through / not commissionable)' }] : [{ value: 'earned', label: 'Restore as earned' }])] },
        ],
        onSubmit: async v => { await PUT(`/api/commissions/${r.id}`, v); toast('Saved'); draw(); },
      });
    }));
  };
  await draw();
}

// ------------------------------------------------------------------ plans (owners/admins)
async function plans(pane) {
  const rows = await GET('/api/commissions/plans');
  const others = (await GET('/api/commissions/people')).filter(p => !rows.some(r => r.user_id === p.id));
  mount(pane, html`
    <div class="note" style="margin-bottom:14px">Set how each salesperson is paid and their <b>monthly base</b> (the minimum you expect).
      Commission = <b>% of the one-time sale</b> (before tax) + <b>× the monthly fee</b> (e.g. 2× monitoring) + a <b>flat amount</b> per deal — use any mix.
      A line is created when their proposal is signed and becomes payable at the point you choose. If a month ends under the base, you and the salesperson get an alert.</div>
    <div class="card"><div class="card-body flush">${dataTable({
      rows, empty: 'No salespeople yet. Users with the Sales role show here automatically; add anyone else below.',
      columns: [
        { label: 'Salesperson', render: r => html`<b>${r.name}</b> ${r.active ? '' : html`<span class="badge">no commission</span>`}<div class="small muted">${r.role}</div>` },
        { label: 'Plan', render: r => html`<span class="small">${r.active ? planText(r) : '—'}</span>` },
        { label: 'Monthly base', render: r => html`<span class="small">${[r.goal_sales ? `${money(r.goal_sales)} sales` : '', r.goal_rmr ? `${money(r.goal_rmr)} new monthly` : '', r.goal_deals ? `${r.goal_deals} deals` : ''].filter(Boolean).join(' · ') || html`<span class="muted">none</span>`}</span>` },
        { label: '', cls: 'actions-cell', render: r => html`<button class="btn sm" data-plan="${r.user_id}">Edit</button>` },
      ] })}</div></div>
    ${others.length ? html`<div class="row" style="margin-top:12px"><select data-add aria-label="Add a person"><option value="">Add someone else who sells…</option>${others.map(p => html`<option value="${p.id}">${p.name} (${p.role})</option>`)}</select></div>` : ''}`);
  const edit = (uid, name) => {
    const r = rows.find(x => x.user_id === uid) || { user_id: uid, name, active: 1, earn_on: 'signed' };
    promptForm({
      title: `Commission plan — ${r.name || name}`, size: '',
      fields: [
        { name: 'active', label: 'Pays commission', type: 'checkbox', value: r.active ?? 1 },
        { name: 'pct_sale', label: '% of the one-time sale (before tax)', type: 'number', step: '0.01', value: r.pct_sale || '' },
        { name: 'rmr_multiple', label: 'Times the monthly fee (e.g. 2 = two months of monitoring)', type: 'number', step: '0.01', value: r.rmr_multiple || '' },
        { name: 'flat', label: 'Flat amount per deal ($)', type: 'number', step: '0.01', value: r.flat || '' },
        { name: 'earn_on', label: 'Earned', type: 'select', value: r.earn_on || 'signed', options: Object.entries(EARN).map(([value, label]) => ({ value, label })) },
        { name: 'goal_sales', label: 'Monthly base: one-time sales ($)', type: 'number', step: '1', value: r.goal_sales || '' },
        { name: 'goal_rmr', label: 'Monthly base: new monthly revenue ($/mo)', type: 'number', step: '1', value: r.goal_rmr || '' },
        { name: 'goal_deals', label: 'Monthly base: number of deals', type: 'number', step: '1', value: r.goal_deals || '' },
        { name: 'notes', label: 'Notes', type: 'textarea', value: r.notes || '' },
      ],
      onSubmit: async v => { await PUT(`/api/commissions/plans/${uid}`, { ...v, active: !!v.active }); toast('Plan saved'); refresh(); },
    });
  };
  $$('[data-plan]', pane).forEach(b => b.addEventListener('click', () => edit(Number(b.dataset.plan))));
  $('[data-add]', pane)?.addEventListener('change', e => { const p = others.find(x => x.id === Number(e.target.value)); if (p) edit(p.id, p.name); });
}

// ------------------------------------------------------------------ goals
const bar = g => html`<div class="goal-row"><div class="row small" style="justify-content:space-between"><span>${g.key === 'sales' ? 'Sales' : g.key === 'rmr' ? 'New monthly' : 'Deals'}</span>
  <span><b>${g.key === 'deals' ? g.actual : money(g.actual)}</b> of ${g.key === 'deals' ? g.goal : money(g.goal)} · ${g.pct}%</span></div>
  <div class="progress ${g.actual >= g.goal ? 'ok' : g.on_pace ? '' : 'bad'}"><span style="width:${Math.min(100, g.pct)}%"></span></div></div>`;
const personCard = (p, monthDone) => html`<div class="card"><div class="card-head"><h2>${p.name}</h2>
    ${!p.has_goal ? html`<span class="badge">no base set</span>` : p.met ? html`<span class="badge ok">base met</span>` : p.goals.every(g => g.on_pace) ? html`<span class="badge">on pace</span>` : html`<span class="badge bad">behind</span>`}</div>
  <div class="card-body">${p.has_goal ? p.goals.map(bar) : html`<div class="small muted">${p.deals} deals · ${money(p.sales)} sales · ${money(p.rmr)}/mo new</div>`}
    ${p.has_goal && monthDone < 100 ? html`<div class="small muted" style="margin-top:6px">${monthDone}% of the month gone</div>` : ''}</div></div>`;

async function goals(pane, query) {
  const month = query.month || thisMonth();
  const d = await GET(`/api/goals?month=${month}${query.user ? `&user_id=${query.user}` : ''}`);
  mount(pane, html`
    <div class="filters"><label class="small">Month <input type="month" data-month value="${month}"></label>
      ${query.user ? html`<a class="btn sm ghost" href="#/commissions?tab=goals&month=${month}">Show everyone</a>` : ''}</div>
    ${d.people.length ? html`<div class="grid g3">${d.people.map(p => personCard(p, p.month_done_pct))}</div>` : html`<div class="empty">No salespeople with a base yet.${can.manage() ? html` Set one under <a href="#/commissions?tab=plans">Plans & goals setup</a>.` : ''}</div>`}`);
  $('[data-month]', pane).addEventListener('change', e => { location.hash = `#/commissions?tab=goals&month=${e.target.value}`; });
}

// ------------------------------------------------------------------ monthly statements → payroll
const ST_BADGE = { pending: ['waiting for the owner', 'warn'], approved: ['approved — add to payroll', ''], paid: ['paid in payroll', 'ok'] };
async function statements(pane, query) {
  const d = await GET('/api/commissions/statements');
  const id = Number(query.id) || d.statements[0]?.id;
  mount(pane, html`
    <div class="note" style="margin-bottom:14px">Salespeople are paid commission <b>through payroll</b> (it's wages). Early each month, last month's earned commissions become a statement.
      The <b>owner approves</b> it (and can take a line off until next month); accounting gets the list by email, adds each amount to the next <b>QuickBooks Payroll</b> run as <i>Commission</i>, then marks it paid here with the payroll date. Salespeople are emailed at each step.</div>
    <div class="filters">
      <select data-st aria-label="Statement">${d.statements.map(st => html`<option value="${st.id}" ${st.id === id ? 'selected' : ''}>${new Date(`${st.period}-15T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })} — ${money(st.total)} (${ST_BADGE[st.status]?.[0] || st.status})</option>`)}</select>
      ${d.waiting.n ? html`<span class="small muted">${d.waiting.n} earned commission${d.waiting.n === 1 ? '' : 's'} (${money(d.waiting.t)}) not on a statement yet</span>` : ''}
      ${can.manage() ? html`<button class="btn sm" data-make>Make a statement now</button>` : ''}
    </div>
    <div data-detail>${d.statements.length ? '' : html`<div class="empty">No statements yet. The first one is made on the statement day (Settings → Automatic billing), or press “Make a statement now”.</div>`}</div>`);
  $('[data-st]', pane)?.addEventListener('change', e => { location.hash = `#/commissions?tab=payroll&id=${e.target.value}`; });
  $('[data-make]', pane)?.addEventListener('click', () => promptForm({
    title: 'Make a commission statement', fields: [{ name: 'period', label: 'For the month (earned up to its end)', type: 'month', value: new Date(new Date().setDate(0)).toISOString().slice(0, 7) }],
    onSubmit: async v => { const st = await POST('/api/commissions/statements', v); location.hash = `#/commissions?tab=payroll&id=${st.id}`; },
  }));
  if (!id) return;
  const st = await GET(`/api/commissions/statements/${id}`);
  const [label, cls] = ST_BADGE[st.status] || [st.status, ''];
  mount($('[data-detail]', pane), html`
    <div class="kpis"><div class="kpi"><div class="label">${st.label}</div><div class="value">${money(st.total)}</div><div class="hint"><span class="badge ${cls}">${label}</span></div></div>
      <div class="kpi"><div class="label">Approved</div><div class="value" style="font-size:16px">${st.approved_by ? `${st.approved_by}` : '—'}</div><div class="hint">${st.approved_at ? fmtDate(st.approved_at) : ''}</div></div>
      <div class="kpi"><div class="label">Paid in payroll</div><div class="value" style="font-size:16px">${st.paid_at ? fmtDate(st.paid_at) : '—'}</div><div class="hint">${st.paid_by || ''}</div></div></div>
    <div class="row" style="gap:8px;margin-bottom:12px">
      ${st.status === 'pending' && d.can_approve ? html`<button class="btn primary" data-approve>Approve ${money(st.total)}</button>` : ''}
      ${st.status === 'pending' && !d.can_approve ? html`<span class="small muted">Waiting for the owner to approve.</span>` : ''}
      ${st.status === 'approved' && d.can_pay ? html`<button class="btn primary" data-paid>Paid in payroll…</button>` : ''}
      <button class="btn" data-csv>Download for payroll (CSV)</button><button class="btn" data-print>Print</button></div>
    <div class="card"><div class="card-head"><h2>For QuickBooks Payroll: add as Commission</h2></div><div class="card-body flush">${dataTable({
      rows: st.people, columns: [
        { label: 'Employee in QuickBooks', render: p => html`<b>${p.qbo_name || p.name}</b>${p.qbo_name ? '' : html`<div class="small muted">not linked: Team → Pay rates → Match with QuickBooks</div>`}` },
        { label: 'Deals', render: p => p.lines.length, cls: 'num' }, { label: 'Commission', render: p => html`<b>${money(p.total)}</b>`, cls: 'num' }] })}</div></div>
    <div class="card" style="margin-top:14px"><div class="card-head"><h2>Every deal on it</h2></div><div class="card-body flush">${dataTable({
      rows: st.people.flatMap(p => p.lines), columns: [
        { label: 'Salesperson', render: l => l.salesperson }, { label: 'Deal', render: l => html`<a href="#/proposals/${l.proposal_id}">#${l.proposal_number}</a> ${l.customer}` },
        { label: 'Earned', render: l => fmtDate(l.earned_at) }, { label: 'Commission', render: l => html`${money(l.final)}${l.adjust_note ? html`<div class="small muted">${l.adjust_note}</div>` : ''}`, cls: 'num' },
        ...(st.status === 'pending' && d.can_approve ? [{ label: '', cls: 'actions-cell', render: l => html`<button class="btn sm ghost" data-out="${l.id}" title="Moves it to next month's statement">Not this month</button>` }] : [])] })}</div></div>`);
  $('[data-approve]', pane)?.addEventListener('click', async () => {
    if (!await confirmDialog(`Approve ${money(st.total)} of commission for ${st.label}? Accounting will add it to the next payroll.`, { okLabel: 'Approve' })) return;
    await POST(`/api/commissions/statements/${st.id}/approve`, {}); toast('Approved. Accounting and the salespeople have been emailed.'); statements(pane, query);
  });
  $('[data-paid]', pane)?.addEventListener('click', () => promptForm({
    title: 'Paid in payroll', fields: [{ name: 'payroll_date', label: 'Payroll pay date', type: 'date', value: new Date().toISOString().slice(0, 10) }],
    onSubmit: async v => { await POST(`/api/commissions/statements/${st.id}/paid`, v); toast('Marked paid'); statements(pane, query); },
  }));
  $$('[data-out]', pane).forEach(b => b.addEventListener('click', async () => { if (!(await confirmDialog('Take this commission off this statement? It moves to next month’s.', { okLabel: 'Move to next month' }))) return; await POST(`/api/commissions/statements/${st.id}/remove`, { commission_id: Number(b.dataset.out) }); statements(pane, query); }));
  $('[data-csv]', pane).addEventListener('click', () => downloadCsv(`commissions-${st.period}.csv`, [['Employee', 'Pay type', 'Amount', 'Deals', 'Period'], ...st.people.map(p => [p.qbo_name || p.name, 'Commission', p.total.toFixed(2), p.lines.length, st.period])]));
  $('[data-print]', pane).addEventListener('click', () => window.print());
}

/** Dashboard card: this month against the base (own, or everyone's for owners/accounting). */
export async function goalsCard(el) {
  if (!el) return;
  try {
    const d = await GET(`/api/goals?month=${thisMonth()}`);
    const people = d.people.filter(p => p.has_goal);
    mount(el, html`<div class="card-head"><h2>Sales goals</h2><a class="small" href="#/commissions?tab=goals">Details</a></div>
      <div class="card-body">${people.length ? people.map(p => html`<div style="margin-bottom:10px"><div class="row small" style="justify-content:space-between"><b>${p.name}</b>
        ${p.met ? html`<span class="badge ok">met</span>` : p.goals.every(g => g.on_pace) ? html`<span class="badge">on pace</span>` : html`<span class="badge bad">behind</span>`}</div>${p.goals.map(bar)}</div>`)
        : html`<div class="small muted">No sales base set for this month.${can.manage() ? html` <a href="#/commissions?tab=plans">Set one</a>.` : ''}</div>`}</div>`);
  } catch { mount(el, html`<div class="card-head"><h2>Sales goals</h2></div><div class="card-body small muted">Not available.</div>`); }
}

export function downloadCsv(name, rows) {
  const esc = v => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob([rows.map(r => r.map(esc).join(',')).join('\n')], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
void state;
