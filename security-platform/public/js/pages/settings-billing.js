// Settings → Automatic billing & online booking.
import { html, mount, $, money, toast, dataTable, fmtDate, confirmDialog } from '../ui.js';
import { GET, POST } from '../api.js';
import { state } from '../app.js';

export async function billingPane(pane, { settingsCards, wireSettingsCards }) {
  const s = await GET('/api/settings');
  const on = s.auto_billing === '1';
  mount(pane, html`
    <div class="note ${on ? '' : 'warn'}" style="margin-bottom:14px">${on
      ? html`✅ <b>Automatic billing is on.</b> Every day after ${s.bill_hour || 7}:00, recurring invoices are created and sent, and autopay customers are charged on the due date. The office gets a summary email.`
      : html`⏸ <b>Automatic billing is off.</b> Recurring invoices are only made with <b>Invoices → Run monthly billing</b>. Leave it off until you stop billing in your old system, or customers would be billed twice.`}</div>
    ${settingsCards(s, [
      { title: 'Automatic billing', fields: [
        ['auto_billing', 'Turn on automatic billing (create, send and collect recurring invoices every day)', 'check'],
        ['bill_days_ahead', 'Create invoices this many days before the 1st of the month they’re for (unless the charge says otherwise)', 'number'],
        ['bill_hour', 'Run each day after this hour (0–23)', 'number'],
        ['autopay_retry_days', 'Try declined autopay again after these days (comma-separated)', 'text', 'e.g. 3,7'],
      ], note: 'Who pays automatically: tick Autopay on the customer (Billing tab). How invoices go out: Invoice delivery on the customer (email, mail, or both). Wording: Settings → Message templates (Invoice, Autopay notice, Autopay declined).' },
      { title: 'Commission statements (payroll)', fields: [
        ['commission_statements', 'Make a commission statement for the owner to approve each month', 'check'],
        ['commission_statement_day', 'On this day of the month (for the month before)', 'number'],
      ], note: 'Approved statements are emailed to accounting to add to QuickBooks Payroll as Commission; Commissions & goals → Monthly statements.' },
      { title: 'Supplier bills', fields: [
        ['bill_approval', 'Received supplier invoices need the owner’s or an administrator’s approval before they go to QuickBooks to pay', 'check'],
        ['bill_auto_approve_under', 'Approve automatically when under this amount ($, 0 = never)', 'number'],
        ['bill_terms_days', 'Due this many days after the invoice date (when the invoice doesn’t say)', 'number'],
      ], note: 'Approved bills go to QuickBooks within seconds (account chosen on the Accounting page) and are paid there with bill pay; they’re marked paid here when QuickBooks shows them paid.' },
      { title: 'Online booking (optional)', intro: html`<p class="small muted" style="margin-top:0">Off: customers <b>request</b> service in the portal with a preferred day and time of day, and the office calls to arrange it. On: they can also pick an open time slot themselves.</p>`, fields: [
        ['online_booking', 'Let customers pick an open time themselves (optional)', 'check'],
        ['booking_mode', 'When a customer books', 'select', [['confirm', 'Hold the time; the office assigns a technician and confirms'], ['instant', 'Assign a free technician and confirm right away']]],
        ['booking_slot_hours', 'Length of each time slot (hours)', 'number'],
        ['booking_notice_hours', 'Earliest booking: this many hours from now', 'number'],
        ['booking_days', 'How far ahead customers can book (days)', 'number'],
        ['booking_types', 'Kinds of visit customers can book (comma-separated: service, maintenance, inspection, estimate)', 'text'],
      ], note: 'Times come from your office hours (Settings → Phone & on-call) and technicians’ schedules, time off and company holidays. Untick “Customers can book online” on a technician to leave them out. Customers of an office get that office’s technicians.' },
    ])}
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>What automatic billing would do today</h2>
      <div class="row">${state.user.role === 'owner' || state.user.role === 'admin' ? html`<button class="btn sm" data-run ${on ? '' : 'disabled'}>Run now</button>` : ''}<button class="btn sm primary" data-preview>Preview</button></div></div>
      <div class="card-body" data-out><p class="small muted" style="margin:0">Press Preview to see the invoices that would be created and the autopay charges that would be made today. Nothing is sent.</p></div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Autopay history</h2></div><div class="card-body flush" data-hist></div></div>`);
  wireSettingsCards(pane, () => billingPane(pane, { settingsCards, wireSettingsCards }));
  const hist = await GET('/api/billing/auto/history');
  mount($('[data-hist]', pane), dataTable({ rows: hist, empty: 'No autopay attempts yet.', href: h => `#/invoices/${h.invoice_id}`,
    columns: [{ label: 'When', render: h => h.attempted_at.replace('T', ' ') }, { label: 'Customer', render: h => h.customer }, { label: 'Invoice', render: h => `#${h.number}` },
      { label: 'Result', render: h => html`<span class="badge ${h.result === 'paid' ? 'ok' : h.result === 'failed' ? 'bad' : ''}">${h.result}</span>${h.detail ? html`<div class="small muted">${h.detail}</div>` : ''}` }] }));
  const show = d => mount($('[data-out]', pane), html`
    <div class="kpis"><div class="kpi"><div class="label">Invoices to create</div><div class="value">${d.invoices.length}</div><div class="hint">${money(d.invoices.reduce((t, x) => t + x.total, 0))}</div></div>
      <div class="kpi"><div class="label">Autopay charges</div><div class="value">${d.charges.length}</div><div class="hint">${money(d.charges.reduce((t, x) => t + x.balance, 0))}</div></div></div>
    ${d.invoices.length ? html`<h3 style="margin:8px 0">Invoices</h3>${dataTable({ rows: d.invoices.slice(0, 300), columns: [
      { label: 'Customer', render: x => html`<a href="#/customers/${x.customer_id}?tab=billing">${x.customer}</a>` }, { label: 'Month', render: x => x.period }, { label: 'Due', render: x => fmtDate(x.due) },
      { label: 'Sent by', render: x => x.delivery === 'mail' || !x.email ? 'mail' : x.delivery }, { label: 'Autopay', render: x => x.autopay ? 'yes' : '' }, { label: 'Total', render: x => money(x.total), cls: 'num' }] })}` : ''}
    ${d.charges.length ? html`<h3 style="margin:8px 0">Autopay charges</h3>${dataTable({ rows: d.charges, columns: [
      { label: 'Customer', render: x => x.customer }, { label: 'Invoice', render: x => html`<a href="#/invoices/${x.invoice_id}">#${x.number}</a>` }, { label: 'Due', render: x => fmtDate(x.due_date) },
      { label: 'Try', render: x => x.attempt > 1 ? `retry ${x.attempt - 1}` : 'first' }, { label: 'Amount', render: x => money(x.balance), cls: 'num' }] })}` : ''}`);
  $('[data-preview]', pane).addEventListener('click', async () => { try { show(await GET('/api/billing/auto/preview')); } catch (e) { toast(e.message, 'error'); } });
  $('[data-run]', pane)?.addEventListener('click', async () => {
    if (!await confirmDialog('Create and send today’s invoices and charge autopay customers now?', { okLabel: 'Run now' })) return;
    try { const r = await POST('/api/billing/auto/run', {}); toast(`${r.created.length} invoices, ${r.paid.length} paid, ${r.declined.length + r.gave_up.length} declined`); billingPane(pane, { settingsCards, wireSettingsCards }); }
    catch (e) { toast(e.message, 'error'); }
  });
}
