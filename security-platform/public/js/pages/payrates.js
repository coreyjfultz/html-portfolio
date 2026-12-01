// Team → Pay rates: what each person costs per hour (for estimates and job costing), and their
// QuickBooks employee name (for commission statements). HR, the owner and administrators edit;
// accounting can look.
import { html, mount, $, $$, money, toast, dataTable, promptForm } from '../ui.js';
import { GET, PUT, POST } from '../api.js';
import { refresh } from '../app.js';

export async function render(view) {
  const d = await GET('/api/pay-rates');
  const payText = p => !p?.rate ? html`<span class="muted">not set</span>` : p.pay_type === 'salary' ? html`${money(p.rate)} / year` : html`${money(p.rate)} / hour`;
  mount(view, html`
    <div class="page-head"><div><h1>Pay rates</h1><div class="sub">What each person costs per hour, used by sales estimates and job costing. Only HR, the owner, administrators and accounting see this page.</div></div>
      <div class="actions">${d.can_edit && d.qbo ? html`<button class="btn" data-qbo>Match with QuickBooks</button>` : ''}${d.can_edit ? html`<button class="btn" data-burden>Default burden: ${d.burden_default}%</button>` : ''}</div></div>
    <div class="note" style="margin-bottom:14px">Cost per hour = hourly pay (or yearly salary ÷ working hours) × (1 + burden). The <b>burden</b> covers payroll taxes, workers’ comp and benefits (typically 15–30%).
      A technician’s cost per hour becomes their <b>hourly cost to company</b>. ${d.qbo ? 'Match with QuickBooks links each person to their QuickBooks employee; people set to “From QuickBooks” take the cost rate on their QuickBooks profile (payroll pay rates themselves aren’t shared with outside apps).' : 'Connect QuickBooks (Accounting page) to link people to their QuickBooks employees.'}</div>
    <div class="card"><div class="card-body flush">${dataTable({
      rows: d.people, empty: 'No one yet.',
      columns: [
        { label: 'Name', render: p => html`<b>${p.name}</b><div class="small muted">${p.role}</div>` },
        { label: 'Pay', render: p => payText(p.pay) },
        { label: 'Burden', render: p => p.pay?.rate ? `${p.pay.burden_pct ?? d.burden_default}%` : '', cls: 'num' },
        { label: 'Cost / hour', render: p => p.cost != null ? html`<b>${money(p.cost)}</b>` : '—', cls: 'num' },
        { label: 'QuickBooks employee', render: p => p.pay?.qbo_name || html`<span class="muted small">not linked</span>` },
        { label: 'From', render: p => p.pay ? (p.pay.source === 'quickbooks' ? 'QuickBooks' : 'entered here') : '' },
        ...(d.can_edit ? [{ label: '', cls: 'actions-cell', render: p => html`<button class="btn sm ghost" data-edit="${p.key}">Edit</button>` }] : []),
      ] })}</div></div>`);
  $$('[data-edit]', view).forEach(b => b.addEventListener('click', () => {
    const p = d.people.find(x => x.key === b.dataset.edit);
    const pay = p.pay || {};
    promptForm({
      title: `Pay — ${p.name}`, size: '',
      fields: [
        { name: 'pay_type', label: 'Paid', type: 'select', value: pay.pay_type || 'hourly', options: [{ value: 'hourly', label: 'By the hour' }, { value: 'salary', label: 'Yearly salary' }] },
        { name: 'rate', label: 'Rate ($ per hour, or $ per year for salary)', type: 'number', step: '0.01', value: pay.rate ?? '' },
        { name: 'burden_pct', label: `Burden % (blank = company default, ${d.burden_default}%)`, type: 'number', step: '0.1', value: pay.burden_pct ?? '' },
        { name: 'hours_per_year', label: 'Working hours a year (for salary)', type: 'number', step: '1', value: pay.hours_per_year ?? 2080 },
        { name: 'source', label: 'Keep up to date from', type: 'select', value: pay.source || 'manual', options: [{ value: 'manual', label: 'What’s entered here' }, { value: 'quickbooks', label: 'QuickBooks (employee cost rate, daily)' }] },
        { name: 'notes', label: 'Notes (e.g. raise effective date)', type: 'textarea', value: pay.notes || '' },
      ],
      onSubmit: async v => { const r = await PUT('/api/pay-rates', { ...v, user_id: p.user_id, technician_id: p.technician_id }); toast(r.cost != null ? `Saved: ${money(r.cost)} / hour` : 'Saved'); refresh(); },
    });
  }));
  $('[data-burden]', view)?.addEventListener('click', () => promptForm({
    title: 'Default burden', fields: [{ name: 'labor_burden_pct', label: 'Payroll taxes, workers’ comp and benefits, as % of pay', type: 'number', step: '0.1', value: d.burden_default }],
    onSubmit: async v => { await PUT('/api/settings', { labor_burden_pct: String(v.labor_burden_pct) }); toast('Saved. Re-save a person to recalculate their cost.'); refresh(); },
  }));
  $('[data-qbo]', view)?.addEventListener('click', async e => {
    e.target.disabled = true;
    try {
      const r = await POST('/api/pay-rates/qbo-sync', {});
      toast(`${r.linked} linked to QuickBooks employees${r.rates ? `, ${r.rates} cost rates updated` : ''}${r.unmatched.length ? `. Not found in QuickBooks: ${r.unmatched.slice(0, 5).join(', ')}${r.unmatched.length > 5 ? '…' : ''}` : ''}`);
      refresh();
    } catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
  });
}
