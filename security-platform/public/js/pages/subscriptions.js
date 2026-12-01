// All subscriptions (recurring charges) in one place: RMR totals, what bills last / this / next
// month, a searchable table, bulk "days in advance", and CSV — the WorkHorse "All Subscriptions" view.
import { html, mount, $, $$, money, fmtDate, badge, dataTable, openForm, promptForm, toast, loading } from '../ui.js';
import { downloadCsv } from './commissions.js';
import { GET, POST } from '../api.js';
import { can } from '../app.js';
import { BILLING_FREQ } from '../schema.js';

const FREQ_SHORT = { monthly: 'M', quarterly: 'Q', semiannual: 'S', annual: 'A' };
const monthName = p => new Date(`${p}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

export async function render(view, _, query) {
  const f = { q: query.q || '', status: query.status || 'live', frequency: '', system: '', product: '' };
  const picked = new Set();
  mount(view, html`
    <div class="page-head"><div><h1>Subscriptions</h1><div class="sub">Every recurring charge: monitoring, cloud video, inspections and service plans</div></div>
      <div class="actions">${can.billing() ? html`<button class="btn" data-bulk>Bulk update days in advance</button><button class="btn primary" data-new>+ New subscription</button>` : ''}</div></div>
    <div data-body></div>`);
  const body = $('[data-body]', view);

  const load = async () => {
    loading(body);
    const d = await GET('/api/subscriptions');
    const s = d.summary;
    const systems = [...new Set(d.rows.map(r => r.system_type).filter(Boolean))].sort();
    const products = [...new Set(d.rows.flatMap(r => String(r.products || '').split(',').map(x => x.trim())).filter(Boolean))].sort();
    const monthCard = (title, m) => html`<div class="card sub-month"><div class="card-head"><div><h2>${title}</h2><div class="small muted">${monthName(m.period)}</div></div></div>
      <div class="card-body"><div class="sub-big">${money(m.amount)}</div><div class="small muted">${m.count} subscription${m.count === 1 ? '' : 's'} bill · ${money(m.rmr)} active RMR${m.invoiced ? html` · ${money(m.invoiced)} invoiced` : ''}</div>
        <table class="mini"><tr>${['monthly', 'quarterly', 'semiannual', 'annual'].map(k => html`<th title="${BILLING_FREQ[k].label}">${FREQ_SHORT[k]}</th>`)}</tr>
          <tr>${['monthly', 'quarterly', 'semiannual', 'annual'].map(k => html`<td>${m[k].count}<div class="small muted">${money(m[k].amount)}</div></td>`)}</tr></table></div></div>`;
    const filtered = () => d.rows.filter(r => (f.status === 'all' || r.status === f.status) && (!f.frequency || r.frequency === f.frequency) && (!f.system || r.system_type === f.system)
      && (!f.product || String(r.products || '').split(',').map(x => x.trim()).includes(f.product))
      && (!f.q || [r.customer, r.description, r.products, r.site_name, r.address, r.address2, r.note, r.account_number, String(r.site_id || '')].join(' ').toLowerCase().includes(f.q.toLowerCase())));
    mount(body, html`
      <div class="kpis">
        <div class="kpi"><div class="label">Subscriptions</div><div class="value">${s.live}</div><div class="hint">${s.count - s.live} canceled / inactive</div></div>
        <div class="kpi"><div class="label">Active RMR</div><div class="value">${money(s.rmr)}</div><div class="hint">monthly recurring revenue</div></div>
        <div class="kpi"><div class="label">Annual RMR</div><div class="value">${money(s.annual)}</div><div class="hint">× 12</div></div>
        <div class="kpi"><div class="label">Average RMR</div><div class="value">${money(s.average)}</div><div class="hint">per subscription</div></div>
        <div class="kpi"><div class="label">Next billing</div><div class="value">${s.next ? fmtDate(s.next.date) : '—'}</div><div class="hint">${s.next ? html`${s.next.count} for ${monthName(s.next.period)} · ${money(s.next.amount)}` : 'nothing scheduled'}${s.auto_billing ? '' : html`<br><span class="muted">automatic billing is off</span>`}</div></div>
      </div>
      <div class="grid g3" style="margin-bottom:16px">${monthCard('Last month', s.last)}${monthCard('This month', s.this)}${monthCard('Next month', s.next_month)}</div>
      <div class="filters">
        <input type="search" placeholder="Search customer, site, address, product…" value="${f.q}" data-q style="min-width:260px">
        <select data-f="status">${[['live', 'Live'], ['canceled', 'Canceled'], ['inactive', 'Inactive'], ['all', 'All']].map(([v, l]) => html`<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`)}</select>
        <select data-f="frequency"><option value="">Any frequency</option>${Object.entries(BILLING_FREQ).map(([k, v]) => html`<option value="${k}" ${f.frequency === k ? 'selected' : ''}>${v.label}</option>`)}</select>
        <select data-f="system"><option value="">Any system</option>${systems.map(x => html`<option ${f.system === x ? 'selected' : ''}>${x}</option>`)}</select>
        <select data-f="product"><option value="">Any product</option>${products.map(x => html`<option ${f.product === x ? 'selected' : ''}>${x}</option>`)}</select>
        <button class="btn" data-csv>Export CSV</button>
      </div>
      <div class="card"><div class="card-body flush" data-table></div></div>`);

    const drawTable = () => {
      const rows = filtered();
      mount($('[data-table]', body), dataTable({
        rows, empty: 'No subscriptions match.',
        columns: [
          ...(can.billing() ? [{ label: html`<input type="checkbox" data-all title="Select all shown">`, render: r => html`<input type="checkbox" data-pick="${r.id}" ${picked.has(r.id) ? 'checked' : ''}>` }] : []),
          { label: 'Actions', render: r => can.billing() ? html`<button class="btn sm ghost" data-edit="${r.id}">Edit</button>` : '' },
          { label: 'Note', render: r => r.note ? html`<span class="small">${r.note}</span>` : '' },
          { label: 'System', render: r => r.system_type || '' },
          { label: 'Products', render: r => html`${r.products || r.description}${r.products && r.description && r.description !== r.products ? html`<div class="small muted">${r.description}</div>` : ''}` },
          { label: 'Status', render: r => r.status === 'live' ? badge('live', 'good') : badge(r.status, r.status === 'canceled' ? 'bad' : '') },
          { label: 'Term', render: r => r.term_days != null ? `${r.term_days} days` : '', cls: 'nowrap' },
          { label: 'Days in adv.', render: r => html`${r.days_in_advance_used}${r.days_in_advance == null ? html` <span class="small muted">(default)</span>` : ''}`, cls: 'num' },
          { label: 'Frequency', render: r => html`${BILLING_FREQ[r.frequency]?.label || r.frequency}<div class="small muted">${money(r.amount)}/mo${r.months > 1 ? ` · ${money(r.amount * r.months)} a bill` : ''}</div>` },
          { label: 'Customer', render: r => html`<a href="#/customers/${r.customer_id}?tab=billing">${r.customer}</a>` },
          { label: 'Site ID', render: r => r.site_id || '' },
          { label: 'Site name', render: r => r.site_name || '' },
          { label: 'Address', render: r => r.address || '' },
          { label: 'Address 2', render: r => r.address2 || '' },
        ],
        foot: html`<tr><td colspan="${can.billing() ? 9 : 8}">${rows.length} shown · ${money(rows.filter(r => r.status === 'live').reduce((t, r) => t + r.amount, 0))} RMR</td><td colspan="5"></td></tr>`,
      }));
      $$('[data-edit]', body).forEach(b => b.addEventListener('click', () => openForm('recurring_charges', { record: d.rows.find(r => r.id === Number(b.dataset.edit)), onSaved: load, onDeleted: load })));
      $$('[data-pick]', body).forEach(b => b.addEventListener('change', () => { b.checked ? picked.add(Number(b.dataset.pick)) : picked.delete(Number(b.dataset.pick)); }));
      $('[data-all]', body)?.addEventListener('change', e => { rows.forEach(r => (e.target.checked ? picked.add(r.id) : picked.delete(r.id))); drawTable(); });
    };
    drawTable();
    $('[data-q]', body).addEventListener('input', e => { f.q = e.target.value; drawTable(); });
    $$('[data-f]', body).forEach(sel => sel.addEventListener('change', () => { f[sel.dataset.f] = sel.value; drawTable(); }));
    $('[data-csv]', body).addEventListener('click', () => {
      const rows = filtered();
      downloadCsv(`subscriptions-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Customer', 'Site ID', 'Site name', 'Address', 'Address 2', 'System', 'Products', 'Description', 'Status', 'Term (days)', 'Days in advance', 'Frequency', 'Monthly rate', 'Amount per bill', 'First billed', 'Canceled', 'Note'],
        ...rows.map(r => [r.customer, r.site_id || '', r.site_name || '', r.address || '', r.address2 || '', r.system_type || '', r.products || '', r.description, r.status, r.term_days ?? '', r.days_in_advance_used,
          BILLING_FREQ[r.frequency]?.label || r.frequency, r.amount, Math.round(r.amount * r.months * 100) / 100, r.start_month || '', r.cancel_date || '', r.note || '']),
      ]);
    });
    bulk = () => {
      const ids = picked.size ? [...picked] : filtered().map(r => r.id);
      promptForm({ title: 'Days in advance', submitLabel: `Update ${ids.length}`,
        intro: html`<p class="small muted" style="margin-top:0">${picked.size ? `${ids.length} selected subscription${ids.length === 1 ? '' : 's'}` : `All ${ids.length} shown (tick rows to choose fewer)`}: how many days before the billing month their invoice is made. Leave blank to use the company default.</p>`,
        fields: [{ name: 'days', label: 'Days in advance', type: 'number' }],
        onSubmit: async x => { const r = await POST('/api/subscriptions/bulk', { ids, days_in_advance: x.days === '' ? null : Number(x.days) }); toast(`${r.updated} updated`); picked.clear(); load(); } });
    };
  };
  let bulk = () => {};
  $('[data-bulk]', view)?.addEventListener('click', () => bulk());
  $('[data-new]', view)?.addEventListener('click', () => openForm('recurring_charges', { title: 'New subscription', onSaved: load }));
  await load();
}
