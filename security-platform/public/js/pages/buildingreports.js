// BuildingReports: reports waiting to be filed (picked up by email / upload, or from the API), and the connection settings.
import { html, raw, mount, $, $$, fmtDate, badge, dataTable, openModal, loading, toast, confirmDialog, todayStr } from '../ui.js';
import { R, GET, POST, PUT } from '../api.js';
import { refresh } from '../app.js';
import { REPORT_TYPES } from '../inspections.js';

const STATUS = { processing: ['reading…', 'info'], 'needs review': ['needs review', 'warn'], error: ['couldn’t read', 'bad'], imported: ['filed', 'good'], duplicate: ['already on file', ''], 'not a report': ['not a report', ''], dismissed: ['dismissed', ''] };
const RESULTS = { pass: 'Pass', deficiencies: 'Deficiencies', fail: 'Fail / impaired' };
const showErr = (el, e) => { const b = $('[data-err]', el); b.textContent = e.message; b.classList.remove('hidden'); };

function readPdfs(list) {
  return Promise.all([...list].map(f => new Promise((resolve, reject) => {
    if (f.size > 25 * 1024 * 1024) return reject(new Error(`${f.name} is larger than 25 MB`));
    const r = new FileReader();
    r.onload = () => resolve({ name: f.name, type: f.type || 'application/pdf', data: String(r.result).split(',')[1] || '' });
    r.onerror = () => reject(new Error(`Could not read ${f.name}`));
    r.readAsDataURL(f);
  })));
}
function upload(onDone) {
  const input = document.createElement('input');
  input.type = 'file'; input.multiple = true; input.accept = 'application/pdf,.pdf';
  input.addEventListener('change', async () => {
    if (!input.files.length) return;
    try {
      toast('Uploading…');
      const r = await POST('/api/buildingreports/upload', { files: await readPdfs(input.files) });
      toast(`${r.ids.length} report${r.ids.length === 1 ? '' : 's'} uploaded — reading now`);
      onDone?.();
    } catch (e) { toast(e.message, 'error'); }
  });
  input.click();
}

// ---------------------------------------------------------------- #/inspections/buildingreports
export async function inbox(view, _, query) {
  loading(view);
  let status = query.status || 'review';
  let timer;
  const draw = async () => {
    const rows = await GET('/api/buildingreports/inbox', status === 'all' ? {} : { status });
    mount($('[data-list]', view), dataTable({
      rows,
      empty: status === 'review' ? 'Nothing waiting. Reports BuildingReports sends here are filed automatically when they match a customer.' : 'No reports yet.',
      columns: [
        { label: 'Received', render: r => html`${fmtDate(r.received_at.slice(0, 10))}<div class="small muted">${r.source === 'email' ? 'by email' : r.source === 'api' ? 'from the API' : 'uploaded'}</div>` },
        { label: 'Report', render: r => { const x = r.extracted || {}; return html`<b>${x.building_name || x.customer_name || r.file_name || 'Report'}</b><div class="small muted">${[x.address, x.city].filter(Boolean).join(', ')}</div>`; } },
        { label: 'Inspection', render: r => { const x = r.extracted || {}; return x.inspection_date ? html`${REPORT_TYPES[x.report_type]?.label || 'Inspection'}<div class="small muted">${fmtDate(x.inspection_date)} · ${RESULTS[x.result] || '—'}${x.deficiencies?.length ? ` · ${x.deficiencies.length} deficienc${x.deficiencies.length === 1 ? 'y' : 'ies'}` : ''}</div>` : '—'; } },
        { label: 'Status', render: r => html`${badge(...(STATUS[r.status] || [r.status, '']))}${r.note ? html`<div class="small muted">${r.note}</div>` : ''}` },
        { label: '', cls: 'r', render: r => html`<div class="row" style="justify-content:flex-end;gap:6px;flex-wrap:wrap">
          ${r.has_file ? html`<a class="btn sm" href="/api/buildingreports/inbox/${r.id}/file" target="_blank" rel="noopener">PDF</a>` : ''}
          ${r.report_id ? html`<a class="btn sm" href="#/inspections/${r.report_id}">FIR-${r.report_number}</a>` : ''}
          ${['needs review', 'error'].includes(r.status) ? html`<button class="btn sm primary" data-file="${r.id}">File it</button>${r.has_file ? html`<button class="btn sm" data-reread="${r.id}">Read again</button>` : ''}<button class="btn sm ghost" data-dismiss="${r.id}">Dismiss</button>` : ''}</div>` },
      ] }));
    $$('[data-file]', view).forEach(b => b.addEventListener('click', () => fileDialog(rows.find(r => r.id === Number(b.dataset.file)), draw)));
    $$('[data-reread]', view).forEach(b => b.addEventListener('click', async () => { await POST(`/api/buildingreports/inbox/${b.dataset.reread}/reread`); toast('Reading again…'); draw(); }));
    $$('[data-dismiss]', view).forEach(b => b.addEventListener('click', async () => {
      if (!await confirmDialog('Dismiss this report? It stays in the list under “All”, but nothing is filed.', { okLabel: 'Dismiss' })) return;
      await POST(`/api/buildingreports/inbox/${b.dataset.dismiss}/dismiss`); draw();
    }));
    clearTimeout(timer);
    if (rows.some(r => r.status === 'processing') && document.body.contains(view)) timer = setTimeout(draw, 4000);
  };
  mount(view, html`<div class="crumbs"><a href="#/inspections">Fire inspections</a> /</div>
    <div class="page-head"><div><h1>From BuildingReports</h1><div class="sub">Inspection reports done in BuildingReports, filed on the right customer automatically. Anything that can’t be matched waits here.</div></div>
      <div class="actions"><button class="btn primary" data-up>Upload BuildingReports PDFs</button></div></div>
    <div class="tabs"><button data-st="review">To review</button><button data-st="imported">Filed</button><button data-st="all">All</button></div>
    <div class="card"><div class="card-body flush" data-list></div></div>`);
  const tabs = () => $$('[data-st]', view).forEach(b => b.classList.toggle('on', b.dataset.st === status));
  $$('[data-st]', view).forEach(b => b.addEventListener('click', () => { status = b.dataset.st; tabs(); draw(); }));
  $('[data-up]', view).addEventListener('click', () => upload(draw));
  tabs();
  await draw();
}

/** Choose the customer / site (and fix anything Claude couldn't read), then file it. */
async function fileDialog(row, done) {
  const x = row.extracted || {};
  const customers = await R.list('customers');
  const defText = (x.deficiencies || []).map(d => [d.what, d.where && `(${d.where})`, d.note && `— ${d.note}`].filter(Boolean).join(' ')).join('\n');
  const { el, close } = openModal({
    title: 'File this BuildingReports report', size: 'md',
    body: html`<div class="err-box hidden" data-err></div>
      ${row.note ? html`<div class="note" style="margin-bottom:12px">${row.note}</div>` : ''}
      ${x.address || x.building_name ? html`<p class="muted" style="margin-top:0">The report says: <b>${x.building_name || x.customer_name}</b>${x.address ? `, ${[x.address, x.city, x.state, x.zip].filter(Boolean).join(', ')}` : ''}${x.building_id ? ` (building ${x.building_id})` : ''}</p>` : ''}
      <div class="form-grid">
        <div class="field"><label for="bf_c">Customer</label><select id="bf_c"><option value="">Choose…</option>${customers.map(c => html`<option value="${c.id}">${c.name}</option>`)}</select></div>
        <div class="field"><label for="bf_s">Site</label><select id="bf_s"><option value="">— Main address —</option></select></div>
        <div class="field"><label for="bf_d">Inspection date</label><input id="bf_d" type="date" value="${x.inspection_date || todayStr()}"></div>
        <div class="field"><label for="bf_t">What was inspected</label><select id="bf_t">${Object.entries(REPORT_TYPES).map(([k, t]) => html`<option value="${k}" ${k === (x.report_type || 'fire_alarm') ? raw('selected') : ''}>${t.label}</option>`)}</select></div>
        <div class="field"><label for="bf_r">Result</label><select id="bf_r">${Object.entries(RESULTS).map(([k, l]) => html`<option value="${k}" ${k === (x.result || 'pass') ? raw('selected') : ''}>${l}</option>`)}</select></div>
        <div class="field"><label for="bf_i">Inspector</label><input id="bf_i" value="${x.inspector_name || ''}"></div>
        <div class="field"><label for="bf_n">BuildingReports report #</label><input id="bf_n" value="${x.report_number || ''}"></div>
        <div class="field"><label for="bf_b">BuildingReports building ID</label><input id="bf_b" value="${x.building_id || ''}"><span class="help">Saved on the site, so its next report files itself.</span></div>
        <div class="field full"><label for="bf_f">Deficiencies (one per line)</label><textarea id="bf_f" rows="4">${defText}</textarea></div>
      </div>`,
    foot: html`${row.has_file ? html`<a class="btn" href="/api/buildingreports/inbox/${row.id}/file" target="_blank" rel="noopener">Open PDF</a>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" data-go>File report</button>`,
  });
  const site = $('#bf_s', el);
  $('#bf_c', el).addEventListener('change', async e => {
    const sites = e.target.value ? await R.list('locations', { customer_id: e.target.value }) : [];
    mount(site, html`<option value="">— Main address —</option>${sites.map(s => html`<option value="${s.id}">${s.name}${s.address ? ` — ${s.address}` : ''}</option>`)}`);
    if (sites.length === 1) site.value = sites[0].id;
  });
  $('[data-go]', el).addEventListener('click', async () => {
    const customer_id = $('#bf_c', el).value;
    if (!customer_id) return showErr(el, new Error('Choose the customer'));
    const lines = $('#bf_f', el).value.split('\n').map(s => s.trim()).filter(Boolean);
    try {
      const r = await POST(`/api/buildingreports/inbox/${row.id}/import`, {
        customer_id, site_id: site.value || null, inspection_date: $('#bf_d', el).value, report_type: $('#bf_t', el).value, result: $('#bf_r', el).value,
        inspector_name: $('#bf_i', el).value, report_number: $('#bf_n', el).value, building_id: $('#bf_b', el).value,
        deficiencies: lines.map(what => ({ what })),
      });
      close();
      toast(r.duplicate ? 'That report was already on file' : r.followup_call_id ? 'Filed — a follow-up job was opened for the deficiencies' : 'Filed');
      done?.();
    } catch (e) { showErr(el, e); }
  });
}

// ---------------------------------------------------------------- Settings → BuildingReports
export async function settingsPane(pane) {
  const st = await GET('/api/buildingreports/status');
  const api = st.connector === 'api';
  mount(pane, html`
    <div class="grid g2" style="align-items:start">
      <div class="card"><div class="card-head"><div><h2>BuildingReports</h2><div class="small muted">Inspections done in BuildingReports come into Covenant: filed on the customer, system dates updated, deficiencies turned into a job.</div></div></div>
        <div class="card-body"><form class="stack" data-form style="gap:14px">
          <label class="row"><input type="checkbox" name="enabled" ${st.enabled ? raw('checked') : ''}> <span><b>Connect to BuildingReports</b></span></label>
          <div class="field"><label>How</label>
            <label class="row" style="flex-wrap:nowrap;align-items:flex-start"><input type="radio" name="connector" value="email" ${!api ? raw('checked') : ''}> <span>Report pickup — reports emailed or uploaded here (nothing needed from BuildingReports)</span></label>
            <label class="row" style="flex-wrap:nowrap;align-items:flex-start"><input type="radio" name="connector" value="api" ${api ? raw('checked') : ''}> <span>API — two-way: buildings go to BuildingReports, finished inspections come back automatically</span></label></div>
          <div data-api class="${api ? '' : 'hidden'} stack" style="gap:12px">
            <div class="note">Ask BuildingReports to turn on Integration API access (integration form on buildingreports.com, or 770-495-1993). Best is a user made just for Covenant. Enter that user’s ID and password here.</div>
            <div class="form-grid">
              <div class="field"><label for="br_acct">API user ID</label><input id="br_acct" name="account" autocomplete="off" value="${st.account || ''}"></div>
              <div class="field"><label for="br_key">API password</label><input id="br_key" name="api_key" type="password" autocomplete="new-password" placeholder="${st.api_key_set ? 'Saved — type to replace' : ''}"></div>
              <div class="field"><label for="br_org">Organization ID <span class="muted">(optional)</span></label><input id="br_org" name="org_id" value="${st.org_id || ''}"><span class="help">Only for partner logins that work in several companies’ portals.</span></div>
              <div class="field"><label for="br_poll">Check for new inspections every (minutes)</label><input id="br_poll" name="poll_minutes" type="number" min="15" max="1440" value="${st.poll_minutes}"><span class="help">BuildingReports allows 4 checks an hour and each app is one check, so with ${st.chosen_apps.length || 1} app${st.chosen_apps.length === 1 ? '' : 's'} it’s every ${st.poll_every} minutes at most.</span></div>
            </div>
            <div class="field"><label>Bring in inspections from</label><div class="row" style="gap:14px;flex-wrap:wrap">${Object.entries(st.apps).map(([k, a]) => html`<label class="row" style="gap:6px"><input type="checkbox" name="apps" value="${k}" ${st.chosen_apps.includes(k) ? raw('checked') : ''}> ${a.name}</label>`)}</div></div>
            <label class="row" style="flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" name="mark_fixed" ${st.mark_fixed ? raw('checked') : ''}> <span>When the follow-up job is completed, mark the failed devices fixed in BuildingReports</span></label>
            <details><summary class="small">Advanced</summary><div class="stack" style="gap:12px;margin-top:10px">
              <div class="field"><label for="br_base">API address</label><input id="br_base" name="api_base" placeholder="${st.default_base}" value="${st.api_base || ''}"><span class="help">Leave empty for BuildingReports’ own address.</span></div>
              <div class="field"><label for="br_link">Link to their full report <span class="muted">(optional)</span></label><input id="br_link" name="report_link" placeholder="https://…{token}" value="${st.report_link || ''}"><span class="help">The web address BuildingReports gives for a shared inspection report, with {token} where the share token goes. Each inspection then links to BuildingReports’ full report.</span></div>
            </div></details>
          </div>
          <label class="row" style="flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" name="followup" ${st.followup ? raw('checked') : ''}> <span>Open a follow-up job for deficiencies (unassigned, for the office to schedule)</span></label>
        </form><div class="row" style="margin-top:16px"><button class="btn primary" data-save>Save</button></div></div></div>

      <div class="stack" style="gap:16px">
        <div class="card"><div class="card-head"><h2>Status</h2></div><div class="card-body small stack" style="gap:6px">
          <div>Buildings linked: <b>${st.linked}</b> · Reports filed: <b>${st.reports}</b> · <a href="#/inspections/buildingreports">Waiting to review: <b>${st.inbox.review}</b></a></div>
          <div>Reading PDFs automatically: ${st.ai ? badge('on', 'good') : html`${badge('not set up', 'warn')} <span class="muted">add a Claude API key on the server; until then the office fills in each report by hand</span>`}</div>
          ${api ? html`<div>API: ${st.problem ? badge(st.problem, 'warn') : st.running ? badge('syncing…', 'info') : badge('on', 'good')} · Last sync: ${st.last_sync || 'never'}</div>
            <div>Their buildings: <b>${st.their_buildings}</b>${st.their_unlinked ? html` (${st.their_unlinked} not linked to a customer yet)` : ''} · Your buildings with fire work not in BuildingReports yet: <b>${st.not_linked}</b></div>
            ${st.queue || st.fixes ? html`<div>Waiting to send: ${st.queue} building${st.queue === 1 ? '' : 's'}${st.queue_errors ? html` (${st.queue_errors} with errors)` : ''}, ${st.fixes} repair${st.fixes === 1 ? '' : 's'}</div>` : ''}` : ''}
          <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap">
            ${api ? html`<button class="btn sm" data-test>Test connection</button><button class="btn sm" data-sync>Sync now</button><button class="btn sm" data-all>Send all buildings again</button>` : ''}
            <a class="btn sm" href="/api/buildingreports/export.csv">Download buildings (CSV)</a></div>
          <div class="muted">BuildingReports’ API can update buildings but not add them. The CSV lists every building with fire systems or extinguishers, with its Covenant ID, for loading into BuildingReports. Once a building is there, it links on its own (by that ID or by address).</div></div></div>
        <div class="card"><div class="card-head"><h2>Report pickup address</h2></div><div class="card-body small stack" style="gap:8px">
          <div class="muted">Set up an inbound email address (for example with Postmark) that forwards to this webhook, then add that email address as a report recipient in BuildingReports. Every report they send is filed here.</div>
          <div class="mono" style="word-break:break-all">${st.pickup_url}</div>
          <div><button class="btn sm ghost" data-token>New address</button> <span class="muted">(the old one stops working)</span></div></div></div>
      </div>
    </div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h2>Activity</h2></div><div class="card-body flush">${dataTable({
      rows: st.log, empty: 'Nothing yet.',
      columns: [
        { label: 'When', render: l => l.at },
        { label: '', render: l => ({ in: '⬇ in', out: '⬆ out', sync: '⟳ sync' })[l.direction] || l.direction },
        { label: 'What happened', render: l => l.ok ? l.summary : html`<span style="color:var(--bad)">${l.summary}</span>` },
      ] })}</div></div>`);
  const f = $('[data-form]', pane);
  $$('input[name=connector]', f).forEach(r => r.addEventListener('change', () => $('[data-api]', pane).classList.toggle('hidden', f.connector.value !== 'api')));
  $('[data-save]', pane).addEventListener('click', async () => {
    try {
      const r = await PUT('/api/buildingreports/settings', { enabled: f.enabled.checked, connector: f.connector.value, api_base: f.api_base.value, account: f.account.value, org_id: f.org_id.value,
        ...(f.api_key.value ? { api_key: f.api_key.value } : {}), poll_minutes: f.poll_minutes.value, followup: f.followup.checked, mark_fixed: f.mark_fixed.checked,
        apps: $$('input[name=apps]', f).filter(x => x.checked).map(x => x.value), report_link: f.report_link.value });
      toast(r.queued ? `Saved — ${r.queued} building${r.queued === 1 ? '' : 's'} queued to send` : 'Saved');
      refresh();
    } catch (e) { toast(e.message, 'error'); }
  });
  $('[data-test]', pane)?.addEventListener('click', async () => {
    try { await POST('/api/buildingreports/test'); toast('Connected to BuildingReports'); } catch (e) { toast(e.message, 'error'); }
    refresh();
  });
  $('[data-sync]', pane)?.addEventListener('click', async () => {
    try { const r = await POST('/api/buildingreports/sync'); toast(r.already ? 'A sync is already running' : 'Syncing — the Activity list shows how it went'); } catch (e) { toast(e.message, 'error'); }
    setTimeout(refresh, 1500);
  });
  $('[data-all]', pane)?.addEventListener('click', async () => { const r = await POST('/api/buildingreports/queue-all'); toast(`${r.queued} building${r.queued === 1 ? '' : 's'} queued`); refresh(); });
  $('[data-token]', pane).addEventListener('click', async () => {
    if (!await confirmDialog('Make a new pickup address? The old one stops working, so update your inbound email forwarding.', { okLabel: 'Make new address' })) return;
    await POST('/api/buildingreports/token'); refresh();
  });
}
