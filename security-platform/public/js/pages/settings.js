import { html, raw, mount, $, $$, dataTable, promptForm, toast, badge, loading, confirmDialog, pickPhotos, resizeImage, openModal } from '../ui.js';
import { GET, PUT, POST, R, api } from '../api.js';
import { ROLES, ROLE_INFO, G, PERMISSIONS, CUSTOMER_ACCESS, isPrivilegedRole } from '../schema.js';
import { state, refresh } from '../app.js';
import { inApp, platform as appPlatform, appInfo, changeCompany, addHomeShortcut } from '../native.js';

const SETTINGS = [
  ['company_name', 'Company name'], ['company_phone', 'Phone'], ['company_email', 'Email'], ['company_license', 'License #'],
  ['company_address', 'Address (printed on invoices)', 'textarea'],
  ['tax_rate', 'Sales tax rate %', 'number'], ['payment_terms_days', 'Payment terms (days)', 'number'], ['default_labor_rate', 'Default labor rate / hr', 'number'],
  ['invoice_next_number', 'Next invoice #', 'number'], ['call_next_number', 'Next service call #', 'number'],
  ['invoice_footer', 'Invoice footer (payment instructions)', 'textarea'],
  ['proposal_valid_days', 'Proposals valid for (days)', 'number'], ['proposal_next_number', 'Next proposal #', 'number'],
  ['proposal_terms', 'Default terms & conditions for proposals and agreements (have your attorney review)', 'textarea'],
];

export async function render(view, _, query) {
  const role = state.user.role;
  const mg = G.manage.includes(role);
  const TABS = [['overview', 'All settings', mg], ['company', 'Company & billing', mg], ['payments', 'Payments', mg], ['billing', 'Automatic billing & booking', mg], ['notifications', 'Texts & email', mg], ['messages', 'Message templates', mg], ['rmr', 'Raise prices', mg], ['calendars', 'Calendars', mg], ['receiving', 'Receiving', mg], ['buildingreports', 'BuildingReports', mg], ['field', 'Field rules', mg], ['phone', 'Phone & on-call', mg], ['tracking', 'Tracking & maps', mg], ['hr', 'HR & time off', G.hr.includes(role)], ['dashboard', 'Dashboards', mg], ['assistant', 'Help assistant', mg], ['users', 'Users & logins', G.people.includes(role)], ['roles', 'Roles & permissions', mg || G.people.includes(role)], ['audit', 'Activity log', mg], ['data', 'Backup & data', mg], ['import', 'Import (WorkHorse)', mg]].filter(t => t[2]);
  const tab = TABS.some(t => t[0] === query.tab) ? query.tab : TABS[0]?.[0];
  mount(view, html`<div class="page-head"><div><h1>Settings</h1><div class="sub">${mg ? 'Company, users and data' : 'The settings your role can change'}</div></div></div>
    <div class="tabs">${TABS.map(([k, l]) => html`<button class="${k === tab ? 'on' : ''}" data-tab="${k}">${l}</button>`)}</div>
    <div data-pane></div>`);
  $$('[data-tab]', view).forEach(b => b.addEventListener('click', () => { location.hash = `#/settings?tab=${b.dataset.tab}`; }));
  const pane = $('[data-pane]', view);
  loading(pane);

  if (tab === 'company') {
    const s = await GET('/api/settings');
    mount(pane, html`<div class="card"><div class="card-body"><form class="form-grid" data-form>
      ${SETTINGS.map(([k, l, t]) => html`<div class="field ${t === 'textarea' ? 'full' : ''}"><label for="s_${k}">${l}</label>
        ${t === 'textarea' ? html`<textarea id="s_${k}" name="${k}" rows="${k === 'proposal_terms' ? 12 : 3}">${s[k]}</textarea>` : html`<input id="s_${k}" name="${k}" type="${t || 'text'}" step="any" value="${s[k]}">`}</div>`)}
      </form><div class="row" style="margin-top:16px"><button class="btn primary" data-save>Save settings</button></div></div></div>
      <div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Logo</h2><div class="small muted">Shown on invoices, proposals, the customer portal and the app. PNG or JPG, ideally wide and on a transparent or white background.</div></div></div>
        <div class="card-body row" style="gap:16px">${state.logo ? html`<img src="/api/public/logo?v=${state.logo}" alt="Current logo" style="max-height:64px;max-width:220px;background:#fff;padding:6px;border:1px solid var(--border);border-radius:8px">` : html`<span class="muted">No logo yet</span>`}
          <button class="btn" data-logo>Upload logo</button>${state.logo ? html`<button class="btn ghost danger" data-nologo>Remove</button>` : ''}</div></div>
      <div class="card" style="margin-top:16px"><div class="card-head"><div><h2>Company icon</h2><div class="small muted">A square version of your brand: the browser tab, the icon when someone adds Covenant Systems to a phone's home screen, the menu, the customer portal and the Covenant Systems phone app. Made from your logo automatically; upload a square image to use your own.</div></div></div>
        <div class="card-body row" style="gap:16px;flex-wrap:wrap">
          <img class="brand-icon" src="/api/public/icon?v=${state.icon || 'default'}" alt="Current icon" style="width:72px;height:72px;border:1px solid var(--border)">
          <div class="small muted" style="min-width:160px">${state.icon ? 'Your company icon' : 'The Covenant Systems shield (no company icon yet)'}</div>
          <button class="btn" data-icon>Upload square icon</button>
          ${state.logo ? html`<button class="btn ghost" data-iconlogo>Make from logo</button>` : ''}
          <button class="btn ghost" data-iconinitials>Use initials</button>
          ${state.icon ? html`<button class="btn ghost danger" data-noicon>Remove</button>` : ''}</div></div>`);
    const saveIcon = async (src, opts) => { const data = await squareIcon(src, opts); const r = await POST('/api/settings/icon', { data }); state.icon = r.icon; };
    $('[data-icon]', pane).addEventListener('click', async () => {
      const [file] = await pickPhotos({ camera: false, multiple: false });
      if (!file) return;
      try { await saveIcon(URL.createObjectURL(file), { pad: 0 }); toast('Icon updated'); location.reload(); } catch (e) { toast(e.message, 'error'); }
    });
    $('[data-iconlogo]', pane)?.addEventListener('click', async () => {
      try { await saveIcon(`/api/public/logo?v=${state.logo}`, { pad: 0.12 }); toast('Icon made from your logo'); location.reload(); } catch (e) { toast(e.message, 'error'); }
    });
    $('[data-iconinitials]', pane).addEventListener('click', async () => {
      try {
        const color = state.logo ? await logoColor(`/api/public/logo?v=${state.logo}`) : null;
        const r = await POST('/api/settings/icon', { data: initialsIcon(state.settings.company_name || state.company, color) });
        state.icon = r.icon; toast('Icon updated'); location.reload();
      } catch (e) { toast(e.message, 'error'); }
    });
    $('[data-noicon]', pane)?.addEventListener('click', async () => { if (!(await confirmDialog('Remove the app icon and go back to the standard one?', { okLabel: 'Remove', danger: true }))) return; await api('DELETE', '/api/settings/icon'); toast('Icon removed'); location.reload(); });
    $('[data-logo]', pane).addEventListener('click', async () => {
      const [file] = await pickPhotos({ camera: false, multiple: false });
      if (!file) return;
      try {
        const data = file.type === 'image/png' ? await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); }) : await resizeImage(file, 800, 0.9);
        await POST('/api/settings/logo', { data });
        // No company icon yet: make one from the new logo so the tab and home screen match.
        if (!state.icon) await autoIcon(data, state.settings.company_name || state.company).then(d => POST('/api/settings/icon', { data: d })).catch(() => {});
        toast('Logo updated'); location.reload();
      } catch (e) { toast(e.message, 'error'); }
    });
    $('[data-nologo]', pane)?.addEventListener('click', async () => { if (!(await confirmDialog('Remove your logo from the app, invoices and proposals?', { okLabel: 'Remove', danger: true }))) return; await api('DELETE', '/api/settings/logo'); toast('Logo removed'); location.reload(); });
    $('[data-save]', pane).addEventListener('click', async () => {
      const data = Object.fromEntries(new FormData($('[data-form]', pane)));
      state.settings = await PUT('/api/settings', data);
      toast('Settings saved');
      $('.sidebar .brand span').textContent = state.settings.company_name;
    });
  }

  if (tab === 'payments') {
    const [s2, cfg] = await Promise.all([GET('/api/settings'), GET('/api/payments/config')]);
    mount(pane, html`<div class="grid g2">
      <div class="card"><div class="card-head"><h2>Accepted payment methods</h2></div><div class="card-body small">
        <p>✔ <b>Cash</b> and ✔ <b>Check</b>: record them on the invoice with “Record payment”.</p>
        <p>✔ <b>Credit card</b> and ✔ <b>Bank ACH</b>: customers pay online from a “Pay now” link or the customer portal, or you charge a card/bank they've saved. Payments post to the invoice automatically.</p>
        <p class="muted">Online payments run through Stripe (about 2.9% + 30¢ per card payment; ACH 0.8%, capped at $5). Card and bank numbers stay with Stripe and never touch this system.</p></div></div>
      <div class="card"><div class="card-head"><h2>Stripe connection</h2>${cfg.ok ? html`<span class="badge good">${cfg.test ? 'Connected (test mode)' : 'Connected'}</span>` : html`<span class="badge warn">Not connected</span>`}</div>
        <div class="card-body"><form class="stack" data-pform style="gap:12px">
          <div class="field"><label for="sk">Secret key</label><input id="sk" type="password" name="stripe_secret" placeholder="${s2.stripe_secret__set ? 'Saved — leave blank to keep' : 'sk_live_… (Stripe Dashboard → Developers → API keys)'}" autocomplete="off"></div>
          <div class="field"><label for="wh">Webhook signing secret</label><input id="wh" type="password" name="stripe_webhook_secret" placeholder="${s2.stripe_webhook_secret__set ? 'Saved — leave blank to keep' : 'whsec_…'}" autocomplete="off">
            <span class="help">In Stripe: Developers → Webhooks → Add endpoint <span class="mono">${cfg.webhook_url}</span> with events <span class="mono">checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, payment_intent.succeeded, payment_intent.payment_failed</span>, then paste its signing secret here.</span></div>
          <label class="row"><input type="checkbox" name="stripe_ach" ${s2.stripe_ach !== '0' ? raw('checked') : ''}> Offer bank (ACH) payments as well as cards</label>
          <div><button class="btn primary">Save</button></div></form></div></div></div>`);
    $('[data-pform]', pane).addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      await PUT('/api/settings', { stripe_secret: f.stripe_secret.value.trim(), stripe_webhook_secret: f.stripe_webhook_secret.value.trim(), stripe_ach: f.stripe_ach.checked ? '1' : '0' });
      toast('Saved'); refresh();
    });
    import('./billingtools.js').then(m => m.collectionsSettings(pane, s2, { settingsCards, wireSettingsCards }));
  }

  if (tab === 'notifications') {
    const [s2, log] = await Promise.all([GET('/api/settings'), GET('/api/notifications')]);
    const chk = (k, label) => html`<label class="row"><input type="checkbox" name="${k}" ${s2[k] === '1' ? raw('checked') : ''}> ${label}</label>`;
    const inp = (k, label, extra = {}) => html`<div class="field"><label for="n_${k}">${label}</label><input id="n_${k}" name="${k}" type="${extra.type || 'text'}" value="${extra.type === 'password' ? '' : s2[k] ?? ''}" placeholder="${extra.ph || ''}" autocomplete="off">${extra.help ? html`<span class="help">${extra.help}</span>` : ''}</div>`;
    mount(pane, html`<form data-nform class="stack">
      <div class="grid g2">
        <div class="card"><div class="card-head"><h2>Email (SMTP)</h2>${s2.email_ready ? html`<span class="badge good">Ready</span>` : html`<span class="badge warn">Not set up</span>`}</div><div class="card-body form-grid">
          ${inp('smtp_host', 'SMTP server', { ph: 'smtp.office365.com or smtp.gmail.com' })}${inp('smtp_port', 'Port', { ph: '587' })}
          ${inp('smtp_user', 'Username', { ph: 'office@yourcompany.com' })}${inp('smtp_pass', 'Password / app password', { type: 'password', ph: s2.smtp_pass__set ? 'Saved — leave blank to keep' : '' })}
          ${inp('mail_from', 'Send from address', { ph: 'office@yourcompany.com', help: 'Microsoft 365: use an account with SMTP AUTH enabled. Gmail: create an app password.' })}
          <div class="field"><label>&nbsp;</label><button type="button" class="btn" data-test="email">Send test email</button></div></div></div>
        <div class="card"><div class="card-head"><h2>Text messages (Twilio)</h2>${s2.sms_ready ? html`<span class="badge good">Ready</span>` : html`<span class="badge warn">Not set up</span>`}</div><div class="card-body form-grid">
          ${inp('twilio_sid', 'Account SID', { ph: 'AC…' })}${inp('twilio_token', 'Auth token', { type: 'password', ph: s2.twilio_token__set ? 'Saved — leave blank to keep' : '' })}
          ${inp('twilio_from', 'Texting number', { ph: '+15555550100', help: 'A Twilio number registered for business texting (A2P 10DLC).' })}
          <div class="field"><label>&nbsp;</label><button type="button" class="btn" data-test="sms">Send test text</button></div>
          ${s2.sms_inbound_url ? html`<div class="field full small"><b>Customer replies:</b> in Twilio, open this number → Messaging → “A message comes in” → Webhook, and paste <span class="mono" style="word-break:break-all">${s2.sms_inbound_url}</span>. Replies then show on the customer's <b>Communications</b> tab and alert the office. ${s2.sms_status_ok ? 'Delivery reports (delivered / not delivered) come back by themselves.' : 'Delivery reports need the public https web address set (Company & billing).'}</div>` : ''}</div></div>
      </div>
      <div class="card"><div class="card-head"><h2>When to send</h2></div><div class="card-body stack" style="gap:10px">
        ${chk('notify_on_schedule', 'Confirm with the customer when a job is scheduled or moved (email and/or text, per customer)')}
        ${chk('notify_on_way', 'Text/email the customer when the technician taps “On my way”')}
        ${chk('notify_tech_invites', 'Email technicians a calendar invite (Outlook/Gmail) when they’re booked, moved or unassigned')}
        <p class="small muted" style="margin:0">Each customer can be set to email only, text only, both or neither on their profile.</p></div></div>
      <div class="card"><div class="card-head"><div><h2>Message wording</h2><div class="small muted">Change what every email and text says — appointments, on my way, invoices, receipts, proposals, surveys, portal invites — and keep saved replies.</div></div>
        <a class="btn" href="#/settings?tab=messages">Edit message templates</a></div></div>
      <div><button class="btn primary">Save</button></div></form>
      <div class="card" style="margin-top:16px"><div class="card-head"><h2>Recent messages</h2></div><div class="card-body flush">${dataTable({
        rows: log, empty: 'Nothing sent yet.',
        columns: [{ label: 'When', key: 'created_at' }, { label: 'Type', render: m => m.channel === 'sms' ? 'Text' : 'Email' }, { label: 'To', render: m => m.to_addr },
          { label: 'Subject / message', render: m => (m.subject || m.body || '').slice(0, 90) },
          { label: 'Status', render: m => html`${badge(m.status, m.status === 'sent' ? 'good' : m.status === 'failed' ? 'bad' : '')}${m.error ? html`<div class="small muted">${m.error}</div>` : ''}` }],
      })}</div></div>`);
    const form = $('[data-nform]', pane);
    const collect = () => {
      const d = Object.fromEntries(new FormData(form));
      for (const k of ['notify_on_schedule', 'notify_on_way', 'notify_tech_invites']) d[k] = form.elements[k].checked ? '1' : '0';
      return d;
    };
    form.addEventListener('submit', async e => { e.preventDefault(); await PUT('/api/settings', collect()); toast('Saved'); refresh(); });
    $$('[data-test]', pane).forEach(b => b.addEventListener('click', async () => {
      await PUT('/api/settings', collect());
      const channel = b.dataset.test;
      promptForm({
        title: channel === 'sms' ? 'Send a test text' : 'Send a test email',
        fields: [{ name: 'to', label: channel === 'sms' ? 'Mobile number' : 'Email address', type: channel === 'sms' ? 'tel' : 'email', value: channel === 'sms' ? '' : state.user.email }],
        submitLabel: 'Send',
        onSubmit: async d => { await POST('/api/notifications/test', { channel, to: d.to }); toast('Sent!'); },
      });
    }));
  }

  if (tab === 'calendars') {
    const [f, s2] = await Promise.all([GET('/api/calendar/feeds'), GET('/api/settings')]);
    mount(pane, html`<div class="grid g2">
      <div class="card"><div class="card-head"><h2>Time zone</h2></div><div class="card-body"><form class="stack" data-tz style="gap:12px">
        <div class="field"><label for="tz">Company time zone (used for Outlook/Google calendars)</label>
          <select id="tz" name="timezone">${['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu'].map(z => html`<option ${z === s2.timezone ? raw('selected') : ''}>${z}</option>`)}</select></div>
        <div class="field"><label for="pu">Public web address (optional)</label><input id="pu" type="text" name="public_url" placeholder="https://app.yourcompany.com" value="${s2.public_url}">
          <span class="help">Used in calendar links, texts and emails. Leave blank to use the address you're on now.</span></div>
        <div><button class="btn primary">Save</button></div></form></div></div>
      <div class="card"><div class="card-head"><h2>How it works</h2></div><div class="card-body small">
        <p>• Every technician gets an <b>email invite</b> when a job is booked, moved or cancelled, so it lands in their Outlook or Gmail calendar right away.</p>
        <p>• Anyone can also <b>subscribe</b> to a live calendar feed (below, or the “Sync to Outlook / Google” button on the Calendar page).</p>
        <p class="muted">Feeds are read-only: make changes in Covenant Systems and they flow out to the calendars.</p></div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-head"><h2>Calendar feeds</h2></div><div class="card-body flush">${dataTable({
        rows: [...(f.central ? [{ id: 'central', name: 'Central — all technicians', url: f.central }] : []), ...f.technicians],
        columns: [{ label: 'Calendar', render: r => html`${r.color ? html`<span class="dot" style="background:${r.color}"></span> ` : ''}<b>${r.name}</b>` },
          { label: 'Link', render: r => html`<span class="mono small" style="word-break:break-all">${r.url}</span>` },
          { label: '', cls: 'actions-cell', render: r => html`<button class="btn sm" data-copy="${r.url}">Copy</button> <button class="btn sm ghost danger" data-reset="${r.id}">Reset link</button>` }],
      })}</div></div></div>`);
    $('[data-tz]', pane).addEventListener('submit', async e => { e.preventDefault(); await PUT('/api/settings', { timezone: e.target.timezone.value, public_url: e.target.public_url.value.trim() }); toast('Saved'); });
    $$('[data-copy]', pane).forEach(b => b.addEventListener('click', () => navigator.clipboard?.writeText(b.dataset.copy).then(() => toast('Copied'))));
    $$('[data-reset]', pane).forEach(b => b.addEventListener('click', async () => {
      if (!(await confirmDialog('Make a new link? The old link stops working, so anyone subscribed must subscribe again.', { okLabel: 'Reset link', danger: true }))) return;
      await POST(`/api/calendar/reset/${b.dataset.reset}`); toast('New link created'); refresh();
    }));
  }

  if (tab === 'receiving') {
    const [s, info] = await Promise.all([GET('/api/settings'), GET('/api/receiving/info')]);
    const url = `${location.origin}${info.inbound_path}`;
    mount(pane, html`<div class="grid g2">
      <div class="card"><div class="card-head"><h2>Automatic receiving</h2></div><div class="card-body"><form class="stack" data-form style="gap:14px">
        <label class="row"><input type="checkbox" name="auto_receive" ${s.auto_receive === '1' ? raw('checked') : ''}> <span><b>Add stock automatically</b> when every line on an invoice matches a part # you already stock</span></label>
        <label class="row"><input type="checkbox" name="receiving_update_costs" ${s.receiving_update_costs === '1' ? raw('checked') : ''}> <span>Update each item's unit cost to the price on the latest invoice</span></label>
        <div class="field"><label for="tvd">Trusted distributor email domains</label>
          <input id="tvd" name="trusted_vendor_domains" value="${s.trusted_vendor_domains}" placeholder="adiglobal.com, anixter.com, wesco.com">
          <span class="help">Emailed invoices are only received automatically when they come from one of these domains. Anything else waits for review, so a fake email can't change your stock.</span></div>
        <div><button class="btn primary" type="submit">Save</button></div></form></div></div>
      <div class="card"><div class="card-head"><h2>Reading PDFs & photos</h2></div><div class="card-body">
        ${info.ai ? html`<p><span class="badge good">On</span> PDFs, photos and emails are read with Claude (AI).</p>`
          : html`<p><span class="badge warn">Not set up</span> Add a Claude API key to the server as <span class="mono">ANTHROPIC_API_KEY</span> and restart it. Until then, CSV files are still read automatically, and PDFs/photos can be entered by hand on the review screen.</p>`}
        <p class="small muted">Get a key at console.anthropic.com. A typical one-page invoice costs a few cents to read.</p></div></div>
      <div class="card" style="grid-column:1/-1"><div class="card-head"><h2>Email intake</h2></div><div class="card-body">
        <p>Distributor invoices can flow in by email. Use an inbound-email service (for example Postmark's free "Inbound" stream) or an automation (Zapier, Make, or Microsoft Power Automate) to send each email to this private address:</p>
        <div class="row"><input readonly value="${url}" class="mono" data-url style="flex:1;min-width:260px"><button class="btn" data-copy>Copy</button><button class="btn danger" data-regen>Make a new address</button></div>
        <p class="small muted">Then add a rule in your mailbox that forwards emails from your distributors to that service. Full steps are in the README under “Supplier invoices”. Keep this address private: anyone who has it can send documents into your Receiving inbox (they still can't change stock unless they also come from a trusted domain).</p>
      </div></div></div>`);
    $('[data-form]', pane).addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target;
      state.settings = await PUT('/api/settings', { auto_receive: f.auto_receive.checked ? '1' : '0', receiving_update_costs: f.receiving_update_costs.checked ? '1' : '0', trusted_vendor_domains: f.trusted_vendor_domains.value });
      toast('Receiving settings saved');
    });
    $('[data-copy]', pane).addEventListener('click', () => navigator.clipboard?.writeText(url).then(() => toast('Copied')));
    $('[data-regen]', pane).addEventListener('click', async () => {
      if (!(await confirmDialog('Make a new private email address? The old one stops working immediately, so update your email service afterwards.', { okLabel: 'Make new address', danger: true }))) return;
      await POST('/api/receiving/token'); toast('New address created'); refresh();
    });
  }

  if (tab === 'overview') await (await import('./settings-overview.js')).overviewPane(pane);
  if (tab === 'rmr') await (await import('./settings-overview.js')).rmrPane(pane);
  if (tab === 'messages') await (await import('./settings-messages.js')).messagesPane(pane);
  if (tab === 'billing') await (await import('./settings-billing.js')).billingPane(pane, { settingsCards, wireSettingsCards });
  if (tab === 'import') await (await import('./settings-import.js')).importPane(pane);
  if (tab === 'hr') await hrPane(pane);
  if (tab === 'dashboard') await dashboardPane(pane);
  if (tab === 'roles') await rolesPane(pane);
  if (tab === 'assistant') await (await import('./library.js')).settingsPane(pane, { settingsCards, wireSettingsCards });
  if (tab === 'buildingreports') await (await import('./buildingreports.js')).settingsPane(pane);
  if (tab === 'tracking') await (await import('./map.js')).settingsPane(pane, { settingsCards, wireSettingsCards });
  if (tab === 'phone') await (await import('./phone.js')).settingsPane(pane, { settingsCards, wireSettingsCards });

  if (tab === 'field') {
    const [s, users] = await Promise.all([GET('/api/settings'), GET('/api/users')]);
    mount(pane, settingsCards(s, [
      { title: 'Completing a job', fields: [
        ['require_photos', 'Require at least one “before” and one “after” photo', 'check'],
        ['photo_exempt_types', 'Job types that don’t need photos (comma-separated)', 'text', 'e.g. estimate, warranty'],
        ['require_parts', 'Require the parts used to be recorded, or “No parts used” ticked', 'check'],
        ['require_training', 'Installations: require a tick that the customer was shown how to use their system (owners/admins can waive it per job)', 'check'],
        ['require_signature', 'Require the customer’s signature (owners/admins can pre-approve jobs where nobody will be on site)', 'check'],
        ['signature_exempt_types', 'Job types that don’t need a signature (comma-separated)', 'text', 'e.g. estimate'],
        ['require_serials', 'Require serial numbers for serial-tracked equipment used on the job', 'check'],
        ['require_serial_photos', '…and a photo of each one’s label / warranty info', 'check'],
      ], note: 'Owners and administrators can still complete a job without them by giving a reason, which is saved on the job.' },
      { title: 'Who books jobs', fields: [
        ['techs_create_calls', 'Technicians can create service calls (for example, an on-call tech logging an after-hours emergency). New calls are assigned to the tech who made them.', 'check'],
      ], note: 'Technicians never reschedule, reassign, cancel or delete jobs: the office does. They work the jobs on their schedule and message the office if something needs to move.' },
      { title: 'Truck stock', fields: [
        ['truck_count_day', 'Weekly truck count day', 'select', ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => [String(i), d])],
        ['truck_count_reminders', 'Text each tech a reminder on count day; flag trucks that are overdue', 'check'],
        ['inventory_manager_id', 'Inventory manager (also gets count results)', 'select', [['', '— Owner only —'], ...users.filter(u => u.active).map(u => [String(u.id), `${u.name} (${u.role})`])]],
      ] },
      { title: 'Customer surveys', fields: [
        ['survey_enabled', 'Text / email a short survey after each completed job (per the customer’s preferences)', 'check'],
        ['survey_delay_hours', 'Hours after the job to send it', 'number'],
        ['survey_min_days', 'Survey the same customer at most once every (days)', 'number'],
        ['survey_skip_types', 'Job types to skip (comma-separated)', 'text', 'e.g. estimate'],
        ['survey_alert_below', 'Alert the owner at this many stars or fewer', 'number'],
        ['review_url', 'Google review link (offered to 5-star customers)', 'text', 'https://g.page/r/…/review'],
        ['survey_training_question', 'After installations, also ask “Did the technician show you how to use your new system?” (a “No” alerts the office)', 'check'],
        ['tpl_survey_sms', 'Text message ({company} {tech} {link})', 'text'],
      ], note: 'Results: Field work → Customer ratings. Customers can be excluded on their record. The survey wording is under Message templates.' },
      { title: 'Vehicle checklist', fields: [
        ['vehicle_check_frequency', 'How often techs check their truck', 'select', [['daily', 'Every day'], ['weekly', 'Once a week'], ['off', 'Off']]],
        ['vehicle_check_required', 'Must be done before starting the first job', 'check'],
        ['vehicle_check_photos', 'Photos', 'select', [['damage', 'Only when there’s damage'], ['always', 'Every check: front, back, left and right']]],
      ], note: 'Oil, tire pressures (set each truck’s target on the vehicle), lights, damage walk-around, clean truck. Problems alert the owner/admins.' },
      { title: 'Start-of-day check', fields: [
        ['readiness_required', 'Technicians must confirm their equipment before starting their first job', 'check'],
        ['readiness_spares', 'Spares to carry beyond what the jobs need', 'number'],
      ], note: 'Only an owner or administrator can let a technician start without a completed check (Truck stock → Start-of-day checks).' },
      { title: 'Alerts to the owner', fields: [
        ['alert_email', 'Email alerts to the owner(s)', 'check'],
        ['alert_sms', 'Also text important alerts', 'check'],
        ['alert_phone', 'Owner mobile for alert texts', 'tel'],
      ], note: 'Alerts: truck count differences and missing tools, techs short on equipment, clock-ins away from the office.' },
      { title: 'Time clock & office location', wide: true, note: html`Offices and warehouses (addresses, map location, clock-in area) are under <a href="#/offices">Offices &amp; warehouses</a>; clocking in at any of them counts as at the office. The address below is the main office's.`, fields: [
        ['office_address', 'Main office address', 'text'],
        ['office_lat', 'Office latitude', 'number'], ['office_lng', 'Office longitude', 'number'],
        ['office_radius_m', 'Counts as “at the office” within (metres, default)', 'number'],
        ['clock_alert', 'Alert the owner when someone clocks in away from the office or without a location', 'check'],
        ['clock_alert_out', 'Also alert on clock-outs away from the office', 'check'],
        ['clock_allow_jobsite', 'Clocking in at a job you’re scheduled for today is OK (no alert)', 'check'],
      ], extra: html`<div class="row" style="margin-top:10px"><button class="btn sm" data-here>Use this device’s location</button><button class="btn sm" data-geo>Look up the address</button></div>` },
    ]));
    wireSettingsCards(pane);
    const setLL = (lat, lng) => { pane.querySelector('[name=office_lat]').value = lat.toFixed(6); pane.querySelector('[name=office_lng]').value = lng.toFixed(6); toast('Location filled in — press Save'); };
    $('[data-here]', pane).addEventListener('click', async () => {
      const p = await (await import('./timeclock.js')).getPosition();
      if (p) setLL(p.lat, p.lng); else toast('This device did not share a location', 'error');
    });
    $('[data-geo]', pane).addEventListener('click', async () => {
      try { const g = await POST('/api/geocode', { address: pane.querySelector('[name=office_address]').value }); setLL(g.lat, g.lng); }
      catch (e) { toast(e.message, 'error'); }
    });
  }

  if (tab === 'users') {
    const [users, techs, offices] = await Promise.all([GET('/api/users'), R.list('technicians'), R.list('offices', { active: 1 }).catch(() => [])]);
    // Home office: lists open on it, and the customers and quotes they add belong to it.
    const offs = offices.filter(o => o.kind !== 'warehouse');
    const officeField = value => offs.length > 1 ? [{ name: 'office_id', label: 'Home office (their lists open on it; customers and quotes they add belong to it)', type: 'select', options: [{ value: '', label: '— all offices —' }, ...offs.map(o => ({ value: o.id, label: o.name }))], value: value ?? '' }] : [];
    const techOpts = [{ value: '', label: '— not a technician —' }, ...techs.map(t => ({ value: t.id, label: t.name }))];
    const mgr = G.manage.includes(state.user.role);
    const roleOpts = ROLES.filter(r => (r !== 'owner' || state.user.role === 'owner') && (mgr || !isPrivilegedRole(r))).map(r => ({ value: r, label: `${ROLE_INFO[r].label} — ${ROLE_INFO[r].desc}` }));
    const supOpts = except => [{ value: '', label: '— nobody (top of the chart) —' }, ...users.filter(u => u.active && u.id !== except).map(u => ({ value: u.id, label: `${u.name}${u.job_title ? ` — ${u.job_title}` : ''}` }))];
    mount(pane, html`<div class="card"><div class="card-head"><div><h2>Users</h2><div class="small muted">Everyone who can sign in. Link technicians to their technician profile so "My Day" shows their jobs. “Reports to” sets who approves their time off (see <a href="#/team">Our team</a>).</div></div>
        <button class="btn primary sm" data-new>+ Add user</button></div>
      <div class="card-body flush">${dataTable({
        rows: users,
        columns: [
          { label: 'Name', render: u => html`<b>${u.name}</b><div class="small muted">${u.job_title ? `${u.job_title} · ` : ''}${u.email}</div>` },
          { label: 'Role', render: u => badge(ROLE_INFO[u.role]?.label || u.role, u.role === 'owner' ? 'primary' : u.role === 'admin' ? 'info' : '') },
          { label: 'Reports to', render: u => u.supervisor_name || html`<span class="muted">—</span>` },
          ...(offs.length > 1 ? [{ label: 'Office', render: u => u.office_name || html`<span class="muted">all</span>` }] : []),
          { label: 'Technician profile', render: u => u.technician_name || '—' },
          { label: 'Last sign-in', render: u => u.last_login || 'never' },
          { label: 'Status', render: u => u.active ? badge('active') : badge('inactive') },
          { label: '', cls: 'actions-cell', render: u => mgr || !isPrivilegedRole(u.role) ? html`<button class="btn sm ghost" data-edit="${u.id}">Edit</button>` : '' },
        ] })}</div></div>`);
    $('[data-new]', pane).addEventListener('click', () => promptForm({
      title: 'Add user', size: '',
      fields: [
        { name: 'name', label: 'Name', required: true }, { name: 'email', label: 'Email (used to sign in)', type: 'email' },
        { name: 'password', label: 'Temporary password (8+ characters)', type: 'password', autocomplete: 'new-password' },
        { name: 'role', label: 'Role', type: 'select', options: roleOpts, value: 'technician' },
        { name: 'job_title', label: 'Job title (optional)', placeholder: 'e.g. Lead Technician' },
        { name: 'supervisor_id', label: 'Reports to (approves their time off)', type: 'select', options: supOpts(null), value: '' },
        ...officeField(null),
        { name: 'technician_id', label: 'Technician profile', type: 'select', options: techOpts, value: '' },
      ],
      submitLabel: 'Create user',
      onSubmit: async d => { await POST('/api/users', d); toast('User created — share the temporary password with them'); refresh(); },
    }));
    $$('[data-edit]', pane).forEach(b => b.addEventListener('click', () => {
      const u = users.find(x => x.id === Number(b.dataset.edit));
      promptForm({
        title: `Edit ${u.name}`, size: '',
        fields: [
          { name: 'name', label: 'Name', value: u.name }, { name: 'email', label: 'Email', type: 'email', value: u.email },
          { name: 'role', label: 'Role', type: 'select', options: roleOpts, value: u.role },
          { name: 'job_title', label: 'Job title', value: u.job_title || '' },
          { name: 'supervisor_id', label: 'Reports to (approves their time off)', type: 'select', options: supOpts(u.id), value: u.supervisor_id ?? '' },
          ...officeField(u.office_id),
          { name: 'technician_id', label: 'Technician profile', type: 'select', options: techOpts, value: u.technician_id ?? '' },
          { name: 'password', label: 'Reset password (leave blank to keep)', type: 'password', autocomplete: 'new-password' },
          { name: 'active', label: 'Active (uncheck to block sign-in)', type: 'checkbox', value: !!u.active },
        ],
        onSubmit: async d => { if (!d.password) delete d.password; await PUT(`/api/users/${u.id}`, d); toast('User updated'); refresh(); },
      });
    }));
  }

  if (tab === 'audit') {
    const rows = await GET('/api/audit', { limit: 500 });
    mount(pane, html`<div class="card"><div class="card-head"><div><h2>Activity log</h2><div class="small muted">Sign-ins, changes, deletes and every time a stored password/code is revealed</div></div></div>
      <div class="card-body flush">${dataTable({
        rows,
        columns: [{ label: 'When', key: 'created_at' }, { label: 'User', render: r => r.user_name || '—' },
          { label: 'Action', render: r => r.action === 'reveal' ? html`<span class="badge warn">reveal</span>` : r.action === 'delete' ? html`<span class="badge bad">delete</span>` : r.action },
          { label: 'Record', render: r => r.resource ? `${r.resource}${r.record_id ? ' #' + r.record_id : ''}` : '—' }, { label: 'Detail', render: r => r.detail || '' }],
      })}</div></div>`);
  }

  if (tab === 'data') {
    if (state.user.role !== 'owner') {
      mount(pane, html`<div class="card"><div class="card-head"><h2>Export to spreadsheet</h2></div><div class="card-body">
        <p class="small muted" style="margin-top:0">CSV files open in Excel or Google Sheets. Passwords are never exported. Backups are managed by the owner.</p>
        <div class="row" style="flex-wrap:wrap">${['customers', 'contacts', 'invoices', 'payments', 'expenses', 'service_calls', 'inventory_items', 'camera_systems', 'fire_systems', 'extinguishers', 'vehicles'].map(r => html`<a class="btn sm" href="/api/export/${r}">${r.replace(/_/g, ' ')}</a>`)}</div></div></div>`);
    } else await (await import('./backups.js')).backupPane(pane, { settingsCards, wireSettingsCards });
  }
}

/**
 * Draw an image onto a 512 x 512 white square, as a PNG data URL. `pad` is the margin
 * (0.12 = 12% each side) so a wide logo sits comfortably inside the rounded icon shape.
 */
function squareIcon(src, { pad = 0.12, size = 512 } = {}) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      const x = c.getContext('2d');
      x.fillStyle = '#fff'; x.fillRect(0, 0, size, size);
      const box = size * (1 - 2 * pad);
      // A square-ish upload fills the icon; anything else is fitted inside it.
      const ratio = img.width / img.height;
      const cover = pad === 0 && ratio > 0.8 && ratio < 1.25;
      const s = cover ? Math.max(size / img.width, size / img.height) : Math.min(box / img.width, box / img.height);
      const w = img.width * s, h = img.height * s;
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      resolve(c.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('That image couldn’t be read. Try a PNG or JPG.'));
    img.src = src;
  });
}

const loadImage = src => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('That image couldn’t be read. Try a PNG or JPG.'));
  img.src = src;
});

/** The logo's main color (ignoring white, near-white and transparent), or null. */
async function logoColor(src) {
  const img = await loadImage(src);
  const c = document.createElement('canvas'), n = 64;
  c.width = n; c.height = Math.max(1, Math.round(n * img.height / img.width));
  const x = c.getContext('2d');
  x.drawImage(img, 0, 0, c.width, c.height);
  const px = x.getImageData(0, 0, c.width, c.height).data, buckets = new Map();
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (a < 200 || (r > 225 && g > 225 && b > 225)) continue;
    const sat = Math.max(r, g, b) - Math.min(r, g, b);
    const k = `${r >> 4},${g >> 4},${b >> 4}`;
    const e = buckets.get(k) || { n: 0, r: 0, g: 0, b: 0, sat: 0 };
    e.n++; e.r += r; e.g += g; e.b += b; e.sat = Math.max(e.sat, sat);
    buckets.set(k, e);
  }
  // Prefer a colorful shade over black text when there's a fair amount of it.
  const list = [...buckets.values()].sort((a, b) => (b.n * (b.sat > 60 ? 3 : 1)) - (a.n * (a.sat > 60 ? 3 : 1)));
  const top = list[0];
  if (!top) return null;
  const h = v => Math.round(v / top.n).toString(16).padStart(2, '0');
  return `#${h(top.r)}${h(top.g)}${h(top.b)}`;
}

/** Initials ("Demo Security & Fire" → "DS") in white on the given color. */
function initialsIcon(name, color, size = 512) {
  const words = String(name || 'Covenant Systems').split(/\s+/).filter(w => /^[A-Za-z0-9]/.test(w) && !/^(and|of|the|inc\.?|llc|co\.?)$/i.test(w));
  const letters = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] || 'S').slice(0, 2)).toUpperCase();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d');
  x.fillStyle = color || '#0f1b2d'; x.fillRect(0, 0, size, size);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `700 ${size * (letters.length > 1 ? 0.42 : 0.52)}px system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`;
  x.fillText(letters, size / 2, size * 0.53);
  return c.toDataURL('image/png');
}

/** After a logo upload: a squarish logo becomes the icon; a wide one gives initials in its color. */
async function autoIcon(logoSrc, name) {
  const img = await loadImage(logoSrc);
  if (img.width / img.height < 1.6) return squareIcon(logoSrc, { pad: 0.1 });
  return initialsIcon(name, await logoColor(logoSrc));
}

export async function account(view) {
  const org = await GET('/api/org/me').catch(() => ({}));
  mount(view, html`<div class="page-head"><div><h1>My account</h1><div class="sub">${state.user.name} · ${state.user.email} · ${state.user.role}</div>
      <div class="small" style="margin-top:4px">Reports to: <b>${org.supervisor ? `${org.supervisor.name}${org.supervisor.job_title ? ` (${org.supervisor.job_title})` : ''}` : '—'}</b>${org.direct_reports?.length ? html` · Your team: ${org.direct_reports.map(p => p.name).join(', ')}` : ''} · <a href="#/team">Our team</a></div></div></div>
    <div class="grid g2"><div class="card"><div class="card-head"><h2>Change password</h2></div><div class="card-body">
      <form class="stack" data-pw style="gap:12px">
        <div class="field"><label for="cur">Current password</label><input id="cur" type="password" name="current" autocomplete="current-password"></div>
        <div class="field"><label for="np">New password (8+ characters)</label><input id="np" type="password" name="password" autocomplete="new-password"></div>
        <div><button class="btn primary">Update password</button></div></form></div></div>
      ${inApp ? html`<div class="card"><div class="card-head"><h2>This phone</h2></div><div class="card-body" data-thisphone>
        <p>You're using the Covenant Systems app${state.settings.company_name ? html` for <b>${state.settings.company_name}</b>` : ''}.</p>
        <p class="small muted" data-appver></p>
        <p class="small">Work for a different company, or typed the wrong address? Change it here. You'll sign in again.</p>
        ${appPlatform === 'android' ? html`<p class="small" style="margin-top:14px">Put an icon with your company's name and logo on your home screen (it opens this app).</p>
        <button class="btn" data-shortcut>Add ${state.settings.company_name || 'company'} to home screen</button>` : ''}
        <button class="btn" data-change-company style="margin-top:8px">Change company</button></div></div>`
      : html`<div class="card"><div class="card-head"><h2>Install the app</h2></div><div class="card-body">
        <p><b>iPhone / iPad:</b> open this site in Safari → Share → <i>Add to Home Screen</i>.</p>
        <p><b>Android:</b> open in Chrome → ⋮ menu → <i>Install app</i>.</p>
        <p><b>Windows / Mac:</b> in Chrome or Edge, click the install icon in the address bar.</p>
        <p class="muted small">It then opens full-screen like a regular app, with its own icon.</p></div></div>`}</div>`);
  if (inApp) {
    appInfo().then(i => { const el = $('[data-appver]', view); if (el) el.textContent = `Company address: ${location.host} · App version ${i.version || '?'} (${i.platform || ''})`; });
    $('[data-shortcut]', view)?.addEventListener('click', async () => {
      try { await addHomeShortcut(state.settings.company_name || 'Covenant Systems'); toast('Confirm on the next screen to add it'); } catch (e) { toast(e.message, 'error'); }
    });
    $('[data-change-company]', view).addEventListener('click', async () => {
      if (await confirmDialog('Change company? You’ll go back to the app’s first screen and sign in again.', { okLabel: 'Change company' })) changeCompany();
    });
  }
  $('[data-pw]', view).addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target;
    try { await POST('/api/auth/password', { current: f.current.value, password: f.password.value }); toast('Password updated'); f.reset(); }
    catch (err) { toast(err.message, 'error'); }
  });
}

// Small helper for settings tabs that are just a few switches and fields.
export function settingsCards(s, cards) {
  const field = ([k, label, type, opts]) => {
    if (type === 'check') return html`<label class="check-row"><input type="checkbox" name="${k}" ${s[k] === '1' ? raw('checked') : ''}> <span>${label}</span></label>`;
    if (type === 'select') return html`<div class="field"><label for="st_${k}">${label}</label><select id="st_${k}" name="${k}">${opts.map(([v, l]) => html`<option value="${v}" ${String(s[k] ?? '') === v ? raw('selected') : ''}>${l}</option>`)}</select></div>`;
    if (type === 'secret') return html`<div class="field"><label for="st_${k}">${label}</label><input id="st_${k}" name="${k}" type="password" autocomplete="off" placeholder="${s[k] ? '•••••••• (saved — leave blank to keep)' : ''}"></div>`;
    return html`<div class="field"><label for="st_${k}">${label}</label><input id="st_${k}" name="${k}" type="${type || 'text'}" value="${s[k] ?? ''}" ${type === 'number' ? raw('step="any"') : ''} placeholder="${typeof opts === 'string' ? opts : ''}" autocomplete="off"></div>`;
  };
  return html`<div class="grid g2">${cards.map(c => html`<div class="card ${c.wide ? 'span2' : ''}" ${c.wide ? raw('style="grid-column:1/-1"') : ''}><div class="card-head"><h2>${c.title}</h2></div><div class="card-body">
    ${c.intro || ''}<form class="stack" data-settings style="gap:12px">${c.fields.map(field)}${c.inForm || ''}
    ${c.note ? html`<p class="small muted" style="margin:0">${c.note}</p>` : ''}
    <div><button class="btn primary" type="submit">Save</button></div></form>${c.extra || ''}</div></div>`)}</div>`;
}
export function wireSettingsCards(pane, onSaved) {
  $$('[data-settings]', pane).forEach(f => f.addEventListener('submit', async e => {
    e.preventDefault();
    const body = {};
    for (const el of f.elements) {
      if (!el.name) continue;
      if (el.type === 'checkbox') body[el.name] = el.checked ? '1' : '0';
      else if (el.type === 'password') { if (el.value) body[el.name] = el.value; }
      else body[el.name] = el.value;
    }
    try {
      state.settings = await PUT('/api/settings', body); toast('Saved'); onSaved?.();
      if ('addon_pay' in body) location.reload();
    } catch (err) { toast(err.message, 'error'); }
  }));
}

// ---- Roles & permissions: built-in roles (read-only) and custom roles (owner builds them).
async function rolesPane(pane) {
  const d = await GET('/api/roles');
  const isOwner = state.user.role === 'owner';
  const permLabel = k => PERMISSIONS.find(p => p.key === k)?.label || k;
  mount(pane, html`<div class="card"><div class="card-head"><div><h2>Roles & permissions</h2>
      <div class="small muted">A role decides what someone can see and do. Built-in roles are fixed; make a custom role for anything in between (e.g. “Dispatcher”, “Service manager”, “Office assistant”).${isOwner ? '' : ' Only an owner can create or change roles.'}</div></div>
      ${isOwner ? html`<button class="btn primary sm" data-newrole>+ New role</button>` : ''}</div>
    <div class="card-body flush">${dataTable({
      rows: d.roles,
      columns: [
        { label: 'Role', render: r => html`<b>${r.name}</b>${r.builtin ? html` ${badge('built-in', '')}` : ''}<div class="small muted">${r.description || ''}</div>` },
        { label: 'Customers & jobs', render: r => html`<span class="small">${CUSTOMER_ACCESS[r.customer_access]}</span>` },
        { label: 'Can also', render: r => html`<span class="small">${r.key === 'owner' ? 'Everything' : r.permissions.length ? r.permissions.map(permLabel).join(', ') : '—'}</span>` },
        { label: 'People', cls: 'num', render: r => r.users },
        { label: '', cls: 'actions-cell', render: r => isOwner ? (r.builtin ? (r.key === 'owner' ? '' : html`<button class="btn sm ghost" data-copy="${r.key}">Copy</button>`) : html`<button class="btn sm ghost" data-editrole="${r.key}">Edit</button>`) : '' },
      ] })}</div></div>
    <p class="small muted">Everyone can use tasks, team chat and calls, time off requests, the training library and the calendar. Owners can always do everything.</p>`);
  const form = (role, copyOf) => {
    const r = role || (copyOf ? { ...copyOf, name: `${copyOf.name} (copy)`, key: null } : { name: '', description: '', customer_access: 'all', permissions: ['staff'] });
    const { el, close } = openModal({
      title: role ? `Edit ${role.name}` : 'New role', size: 'sm',
      body: html`<div class="err-box hidden" data-err></div>
        <div class="field"><label for="rl_n">Name</label><input id="rl_n" type="text" value="${r.name}" maxlength="40" placeholder="e.g. Dispatcher"></div>
        <div class="field" style="margin-top:10px"><label for="rl_d">Description (optional)</label><input id="rl_d" type="text" value="${r.description || ''}" maxlength="200"></div>
        <h3 style="margin:16px 0 6px">Customers & jobs</h3>
        <div class="stack" style="gap:4px">${Object.entries(CUSTOMER_ACCESS).map(([k, l]) => html`<label class="check-row"><input type="radio" name="rl_a" value="${k}" ${r.customer_access === k ? 'checked' : ''}> <span>${l}</span></label>`)}</div>
        <h3 style="margin:16px 0 6px">Can also</h3>
        <div class="stack" style="gap:6px">${PERMISSIONS.map(p => html`<label class="check-row"><input type="checkbox" value="${p.key}" data-perm ${r.permissions.includes(p.key) ? 'checked' : ''}> <span><b>${p.label}</b><span class="small muted" style="display:block">${p.desc}</span></span></label>`)}</div>`,
      foot: html`${role ? html`<button class="btn ghost danger" data-del>Delete</button>` : ''}<button class="btn" data-close>Cancel</button><button class="btn primary" data-save>${role ? 'Save' : 'Create role'}</button>`,
    });
    const err = m => { const b = $('[data-err]', el); b.textContent = m; b.classList.remove('hidden'); };
    $('[data-save]', el).addEventListener('click', async () => {
      const body = { name: $('#rl_n', el).value, description: $('#rl_d', el).value, customer_access: $('input[name=rl_a]:checked', el)?.value || 'none', permissions: $$('[data-perm]:checked', el).map(c => c.value) };
      try {
        if (role) await PUT(`/api/roles/${role.key}`, body); else await POST('/api/roles', body);
        close(); toast(role ? 'Role saved. People with it get the change next time they open the app.' : 'Role created. Give it to people under Users & logins.');
        location.reload();
      } catch (e) { err(e.message); }
    });
    $('[data-del]', el)?.addEventListener('click', async () => {
      if (!(await confirmDialog(`Delete the ${role.name} role?`, { okLabel: 'Delete', danger: true }))) return;
      try { await api('DELETE', `/api/roles/${role.key}`); close(); location.reload(); } catch (e) { err(e.message); }
    });
  };
  $('[data-newrole]', pane)?.addEventListener('click', () => form(null));
  $$('[data-editrole]', pane).forEach(b => b.addEventListener('click', () => form(d.roles.find(r => r.key === b.dataset.editrole))));
  $$('[data-copy]', pane).forEach(b => b.addEventListener('click', () => form(null, d.roles.find(r => r.key === b.dataset.copy))));
}

async function hrPane(pane) {
  const [s, hols] = await Promise.all([GET('/api/settings'), GET('/api/holidays', { from: `${new Date().getFullYear()}-01-01`, to: `${new Date().getFullYear() + 1}-12-31` })]);
  mount(pane, html`${settingsCards(s, [
    { title: 'Time off', fields: [
      ['workday_hours', 'Hours in a workday', 'number'],
      ['pto_default_vacation', 'Vacation hours per year (default for everyone)', 'number'],
      ['pto_default_sick', 'Sick hours per year (default)', 'number'],
      ['pto_default_personal', 'Personal hours per year (default)', 'number'],
      ['pto_allow_negative', 'Let people request more than they have left', 'check'],
    ], note: 'Set different amounts or carryover for a person on the Time off page (Balances → Set).' },
    { title: 'Who handles time-off requests', intro: html`<p class="small muted" style="margin-top:0">Each request goes to the person’s supervisor (set under Users → Reports to; see <a href="#/team">Our team</a>). Anyone without a supervisor goes to owners and admins.</p>`, fields: [
      ['timeoff_notify_managers', 'Owners and admins also get every request (phone notification + email)', 'check'],
      ['timeoff_managers_decide', 'Owners and admins can approve or deny any request (off = supervisors only)', 'check'],
    ] },
    { title: 'Pay & benefits (optional add-on)', fields: [
      ['addon_pay', 'Turn on “My pay & benefits” for everyone', 'check'],
      ['payroll_provider', 'Payroll provider', 'select', [['quickbooks', 'QuickBooks Payroll (Workforce)'], ['gusto', 'Gusto'], ['adp', 'ADP'], ['paychex', 'Paychex'], ['other', 'Other']]],
      ['payroll_portal_url', 'Employee payroll site (blank = the provider’s usual sign-in page)', 'text', 'https://workforce.intuit.com'],
      ['payroll_label', 'Name to show for “Other”', 'text'],
      ['payroll_contact', 'Payroll questions go to', 'text', 'e.g. Ann in accounting, ext. 204'],
      ['payroll_note', 'Note for employees (pay schedule, how to sign up…)', 'text'],
    ], note: 'Pay stubs, W-2s, direct deposit and W-4 changes stay in your payroll provider’s own employee site; this links to it. Benefit plans and private documents (owner/accounting post them) are managed on the My pay & benefits page.' },
    { title: 'Holidays', fields: [['holiday_blocks', 'Ask before booking a job on a company holiday (emergencies excepted)', 'check']],
      extra: html`<div class="stack" style="gap:6px;margin-top:12px">${hols.length ? hols.map(h => html`<div class="row" style="justify-content:space-between"><span><b>${h.name}</b> <span class="muted">${new Date(h.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</span></span><button class="btn sm ghost danger" data-delhol="${h.id}">Remove</button></div>`) : html`<div class="muted">No holidays yet.</div>`}</div>
        <div class="row" style="margin-top:12px"><button class="btn sm" data-preset="${new Date().getFullYear()}">Add US holidays for ${new Date().getFullYear()}…</button><button class="btn sm" data-preset="${new Date().getFullYear() + 1}">…for ${new Date().getFullYear() + 1}</button><button class="btn sm ghost" data-addhol>+ Other holiday</button></div>` },
  ])}`);
  wireSettingsCards(pane);
  $$('[data-delhol]', pane).forEach(b => b.addEventListener('click', async () => { if (!(await confirmDialog('Delete this holiday?', { okLabel: 'Delete', danger: true }))) return; await api('DELETE', `/api/holidays/${b.dataset.delhol}`); hrPane(pane); }));
  $('[data-addhol]', pane).addEventListener('click', () => promptForm({
    title: 'Add a holiday', fields: [{ name: 'name', label: 'Name', type: 'text', required: true }, { name: 'date', label: 'Date', type: 'date', required: true }],
    onSubmit: async d => { await POST('/api/holidays', d); hrPane(pane); },
  }));
  $$('[data-preset]', pane).forEach(b => b.addEventListener('click', async () => {
    const list = await GET('/api/holidays/presets', { year: b.dataset.preset });
    const common = new Set(['new_year', 'memorial', 'independence', 'labor', 'thanksgiving', 'christmas']);
    const { el, close } = (await import('../ui.js')).openModal({
      title: `US holidays ${b.dataset.preset}`, size: 'sm',
      body: html`<p class="muted" style="margin-top:0">Weekend holidays use the observed Friday or Monday.</p><div class="stack" style="gap:4px">${list.map(h => html`<label class="check-row"><input type="checkbox" value="${h.key}" ${h.added ? 'checked disabled' : common.has(h.key) ? 'checked' : ''}> <span>${h.name} <span class="muted small">${new Date(h.date + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}${h.added ? ' · added' : ''}</span></span></label>`)}</div>`,
      foot: html`<button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Add selected</button>`,
    });
    $('[data-go]', el).addEventListener('click', async () => {
      const keys = new Set($$('input:checked:not(:disabled)', el).map(i => i.value));
      const r = await POST('/api/holidays', { holidays: list.filter(h => keys.has(h.key)).map(h => ({ date: h.date, name: h.name })) });
      toast(`${r.added} holidays added`); close(); hrPane(pane);
    });
  }));
}

// Settings → Dashboards: the layout each role starts with. Everyone can still customize their own.
async function dashboardPane(pane) {
  const [{ roles }, { CARD }, { openLayoutEditor }] = await Promise.all([GET('/api/dashboard/defaults'), import('../dashboard-cards.js'), import('./dashboard.js')]);
  const draw = () => dashboardPane(pane);
  mount(pane, html`<div class="note" style="margin-bottom:16px">Each role starts with the dashboard layout set here. Everyone can still change their own with <b>⚙ Customize</b> on the dashboard; changing a role's default doesn't override layouts people already customized. <b>Needs attention</b> (emergency calls and approvals) is always shown first.</div>
    <div class="card"><div class="card-body flush">${dataTable({
      rows: roles,
      columns: [
        { label: 'Role', render: r => html`<b>${r.label}</b><div class="small muted">${r.custom ? 'Set by you' : 'Standard layout'}</div>` },
        { label: 'Cards, in order', render: r => html`<span class="small">${r.cards.map(id => CARD[id]?.label).filter(Boolean).join(' · ')}</span>` },
        { label: '', cls: 'actions-cell', render: r => html`<button class="btn sm" data-edit="${r.role}">Edit</button>${r.custom ? html` <button class="btn sm ghost" data-std="${r.role}">Use standard</button>` : ''}` },
      ] })}</div></div>`);
  $$('[data-edit]', pane).forEach(b => b.addEventListener('click', () => {
    const r = roles.find(x => x.role === b.dataset.edit);
    openLayoutEditor({
      title: `Default dashboard: ${r.label}`,
      intro: `The cards a new ${r.label.toLowerCase()} sees, in order. Only cards this role is allowed to see are listed.`,
      available: r.available, cards: r.cards,
      onSave: async cards => { await PUT('/api/dashboard/defaults', { role: r.role, cards }); toast('Default saved'); draw(); },
    });
  }));
  $$('[data-std]', pane).forEach(b => b.addEventListener('click', async () => { await PUT('/api/dashboard/defaults', { role: b.dataset.std, reset: true }); toast('Back to the standard layout'); draw(); }));
}
