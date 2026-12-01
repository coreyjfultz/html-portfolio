// Settings → Import from WorkHorse: upload the CSV exports, import, check the numbers.
import { html, mount, $, $$, toast, confirmDialog, dataTable, money, num } from '../ui.js';
import { GET, POST, api } from '../api.js';
import { state } from '../app.js';

const LABEL = { account: 'Commercial customers (companies)', contact: 'Residential customers (contacts)', payer: 'Customers found only in payment history', sites: 'Sites / locations',
  account_contact: 'Contacts on companies', subscription: 'Recurring charges', product: 'Products', technicians: 'Technicians', work_order: 'Service call history',
  deal: 'Proposals (deals)', lead: 'Prospects (leads)', wh_invoice: 'Invoices', wh_payment: 'Payments', declines: 'Declined payments', subscriptions: 'Subscriptions',
  deals: 'Deals', leads: 'Leads', transactions: 'Transactions', relationships: 'Relationships', contacts: 'Contacts', sites_skip: 'Sites' };

export async function importPane(pane) {
  const d = await GET('/api/import/workhorse');
  const owner = state.user.role === 'owner';
  mount(pane, html`
    <div class="note" style="margin-bottom:14px"><b>Moving from WorkHorse.</b> In WorkHorse, export each list to CSV (Sites, Companies, Contacts, Subscriptions, Products, Work orders, Deals, Leads, Transactions…) and upload them here — all at once is fine. Each file is recognised by its columns.
      Then press <b>Import</b>. History comes in quietly: no texts or emails to customers, nothing sent to QuickBooks, and recurring charges start billing here from WorkHorse's next invoice date.
      You can import again later with newer exports (e.g. the day you switch over): records are updated, not duplicated. <b>Remove imported data</b> takes it all back out.</div>
    <div class="card"><div class="card-head"><h2>Files</h2><label class="btn primary sm">Upload CSV files<input type="file" accept=".csv,text/csv" multiple hidden data-files></label></div>
      <div class="card-body flush">${dataTable({
        rows: d.files, empty: 'Nothing uploaded yet.',
        columns: [{ label: 'File', render: f => html`<b>${f.name}</b><div class="small muted">${f.uploaded_at} · ${f.uploaded_by || ''}</div>` },
          { label: 'Recognised as', render: f => d.kinds[f.kind]?.label || f.kind }, { label: 'Rows', render: f => num(f.rows), cls: 'num' },
          { label: 'Becomes', render: f => html`<span class="small ${d.kinds[f.kind]?.skip ? 'muted' : ''}">${d.kinds[f.kind]?.becomes || ''}</span>` },
          { label: '', cls: 'actions-cell', render: f => html`<button class="btn sm ghost danger" data-del="${f.id}">Remove</button>` }],
      })}</div></div>
    ${d.wanted.length ? html`<div class="card" style="margin-top:14px"><div class="card-head"><h2>Also useful, if WorkHorse can export it</h2></div><div class="card-body"><ul class="small" style="margin:0;padding-left:18px">${d.wanted.map(([, t]) => html`<li style="margin-bottom:6px">${t}</li>`)}</ul></div></div>` : ''}
    <div class="row" style="margin-top:14px;gap:10px">
      <button class="btn primary" data-run ${d.files.length ? '' : 'disabled'}>Import</button>
      ${owner && Object.keys(d.imported).length ? html`<button class="btn ghost danger" data-undo>Remove imported data</button>` : ''}
      ${d.last ? html`<span class="small muted">Last import ${d.last.created_at}</span>` : ''}</div>
    <div data-result style="margin-top:16px"></div>`);

  $('[data-files]', pane).addEventListener('change', async e => {
    for (const file of e.target.files) {
      try { const r = await POST('/api/import/upload', { name: file.name, text: await file.text() }); toast(`${file.name}: ${r.label}, ${num(r.rows)} rows`); }
      catch (x) { toast(x.message, 'error'); }
    }
    importPane(pane);
  });
  $$('[data-del]', pane).forEach(b => b.addEventListener('click', async () => { if (!(await confirmDialog('Remove this uploaded file? Nothing already imported is changed.', { okLabel: 'Remove', danger: true }))) return; await api('DELETE', `/api/import/files/${b.dataset.del}`); importPane(pane); }));
  $('[data-undo]', pane)?.addEventListener('click', async () => {
    if (!await confirmDialog('Remove every customer, site, job, invoice, payment and product that came from WorkHorse? Anything you added yourself stays.', { okLabel: 'Remove imported data', danger: true })) return;
    const n = await POST('/api/import/workhorse/undo', {});
    toast(`Removed ${num(Object.values(n).reduce((a, b) => a + b, 0))} records`); importPane(pane);
  });
  $('[data-run]', pane).addEventListener('click', async e => {
    if (!await confirmDialog('Import the uploaded WorkHorse files now? This can take a minute for large files.', { okLabel: 'Import' })) return;
    e.target.disabled = true; e.target.textContent = 'Importing…';
    try {
      const r = await POST('/api/import/workhorse/run', {});
      const c = r.checks;
      const ok = (a, b, tol) => Math.abs(a - b) <= tol;
      mount($('[data-result]', pane), html`
        <div class="kpis">
          <div class="kpi"><div class="label">Monthly recurring (RMR)</div><div class="value">${money(c.rmr_imported)}</div><div class="hint">${ok(c.rmr_imported, c.rmr_workhorse, 1) ? '✅ matches' : '⚠️ WorkHorse says'} ${money(c.rmr_workhorse)} (before tax)</div></div>
          <div class="kpi"><div class="label">Payments history</div><div class="value">${money(c.payments_imported)}</div><div class="hint">${ok(c.payments_imported, c.payments_workhorse, 1) ? '✅ matches' : '⚠️ WorkHorse says'} ${money(c.payments_workhorse)}</div></div>
          <div class="kpi"><div class="label">Customers</div><div class="value">${num(c.customers_active)}</div><div class="hint">active · ${num(c.customers_inactive)} past customers kept as inactive</div></div>
          <div class="kpi"><div class="label">Open invoices</div><div class="value">${num(c.open_invoices)}</div></div>
        </div>
        <div class="card"><div class="card-head"><h2>What was imported</h2></div><div class="card-body flush">${dataTable({
          rows: Object.entries(r.report).filter(([, v]) => v.created || v.updated || v.skipped).map(([k, v]) => ({ k, ...v })),
          columns: [{ label: 'What', render: x => LABEL[x.k] || x.k }, { label: 'New', render: x => num(x.created), cls: 'num' }, { label: 'Updated', render: x => num(x.updated), cls: 'num' },
            { label: 'Skipped', render: x => html`${num(x.skipped)}${x.unmatched.length ? html`<div class="small muted">couldn't match: ${x.unmatched.slice(0, 8).join(', ')}${x.unmatched.length > 8 ? '…' : ''}</div>` : ''}`, cls: 'num' }],
        })}</div></div>
        <p class="small muted">Skipped deals are ones still at “Lead” in WorkHorse; skipped transactions are voided or refunded payments. Spot-check a few customers you know well before you switch over.</p>`);
      toast('Import finished');
    } catch (x) { toast(x.message, 'error'); }
    e.target.disabled = false; e.target.textContent = 'Import';
  });
}
