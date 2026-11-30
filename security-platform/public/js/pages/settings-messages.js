// Settings → Messages: the wording of every email and text customers get, plus saved replies.
import { html, raw, mount, $, $$, toast, promptForm, confirmDialog, dataTable, openModal } from '../ui.js';
import { GET, PUT, POST, api } from '../api.js';

const fillSample = (t, v) => String(t || '').replace(/\{(\w+)\}/g, (m, k) => (k in v ? v[k] : m));

export async function messagesPane(pane) {
  const [d, snippets] = await Promise.all([GET('/api/message-templates'), GET('/api/message-snippets')]);
  const groups = [...new Set(d.messages.map(m => m.group))];
  mount(pane, html`
    <div class="note" style="margin-bottom:16px">Change the wording of what customers receive. Words in <b>{braces}</b> are filled in when it is sent —
      click one to add it where your cursor is. <b>Preview</b> shows it with example details; <b>Reset</b> puts the original wording back.
      When each message goes out (and to whom) is set under <a href="#/settings?tab=notifications">Texts &amp; email</a>.</div>
    ${groups.map(g => html`<h3 style="margin:18px 0 8px">${g}</h3>
      ${d.messages.filter(m => m.group === g).map(m => html`<details class="card tpl-card" data-key="${m.key}" style="margin-bottom:10px">
        <summary class="card-head" style="cursor:pointer"><div><h2>${m.label} ${m.edited ? html`<span class="badge">edited</span>` : ''}</h2><div class="small muted">Sent when: ${m.when}</div></div></summary>
        <div class="card-body stack" style="gap:10px">
          <div class="field"><label>Email subject</label><input type="text" name="subject" value="${m.subject}"></div>
          <div class="field"><label>Email</label><textarea name="email" rows="9">${m.email}</textarea></div>
          ${m.has_sms ? html`<div class="field"><label>Text message <span class="small muted" data-len></span></label><textarea name="sms" rows="3">${m.sms}</textarea>
            <span class="help">Keep texts short; over 160 characters is sent as 2+ texts. Include “Reply STOP to opt out” in the first text a customer gets.</span></div>` : ''}
          <div class="chips small">${m.vars.map(v => html`<button type="button" class="chip" data-var="${v}" title="${d.vars[v] || ''}">{${v}}</button>`)}</div>
          <div class="row"><button class="btn primary" data-save>Save</button><button class="btn" data-preview>Preview</button>
            ${m.edited ? html`<button class="btn ghost danger" data-reset>Reset to original</button>` : ''}</div>
        </div></details>`)}`)}
    <h3 style="margin:26px 0 8px">Saved replies</h3>
    <div class="card"><div class="card-head"><div><h2>Ready-made texts and emails</h2><div class="small muted">Pick one when texting or emailing a customer from their Communications tab. {customer} and {company} are filled in.</div></div>
      <button class="btn primary sm" data-new-snip>+ New saved reply</button></div>
      <div class="card-body flush">${dataTable({
        rows: snippets, empty: 'None yet. Add replies you send often: “Running late”, “Payment reminder”, “Need access to the panel”…',
        columns: [{ label: 'Name', render: s => html`<b>${s.name}</b>` }, { label: 'For', render: s => ({ sms: 'Texts', email: 'Emails', both: 'Texts & emails' })[s.channel] },
          { label: 'Message', render: s => html`<span class="small">${s.subject ? html`<b>${s.subject}</b> — ` : ''}${s.body.slice(0, 120)}${s.body.length > 120 ? '…' : ''}</span>` },
          { label: '', cls: 'actions-cell', render: s => html`<button class="btn sm ghost" data-edit-snip="${s.id}">Edit</button><button class="btn sm ghost danger" data-del-snip="${s.id}">Delete</button>` }],
      })}</div></div>`);

  let lastField = null;
  $$('.tpl-card', pane).forEach(card => {
    const m = d.messages.find(x => x.key === card.dataset.key);
    const val = n => card.querySelector(`[name=${n}]`)?.value ?? null;
    $$('input, textarea', card).forEach(el => el.addEventListener('focus', () => { lastField = el; }));
    const len = () => { const l = card.querySelector('[data-len]'); if (l) l.textContent = `(${val('sms').length} characters)`; };
    card.querySelector('[name=sms]')?.addEventListener('input', len); len();
    $$('[data-var]', card).forEach(b => b.addEventListener('click', () => {
      const el = lastField && card.contains(lastField) ? lastField : card.querySelector('[name=email]');
      const t = `{${b.dataset.var}}`, at = el.selectionStart ?? el.value.length;
      el.value = el.value.slice(0, at) + t + el.value.slice(el.selectionEnd ?? at);
      el.focus(); el.selectionStart = el.selectionEnd = at + t.length; len();
    }));
    $('[data-save]', card).addEventListener('click', async () => {
      try { await PUT(`/api/message-templates/${m.key}`, { subject: val('subject'), email: val('email'), sms: val('sms') }); toast('Saved'); messagesPane(pane); }
      catch (e) { toast(e.message, 'error'); }
    });
    $('[data-reset]', card)?.addEventListener('click', async () => {
      if (!await confirmDialog(`Put the original wording back for “${m.label}”?`, { okLabel: 'Reset' })) return;
      await api('DELETE', `/api/message-templates/${m.key}`); toast('Original wording restored'); messagesPane(pane);
    });
    $('[data-preview]', card).addEventListener('click', () => {
      const v = m.sample;
      openModal({ title: `Preview — ${m.label}`, size: 'wide', body: html`
        <div class="small muted">Subject</div><div style="margin-bottom:10px"><b>${fillSample(val('subject'), v)}</b></div>
        <div class="small muted">Email</div><pre class="tpl-preview">${fillSample(val('email'), v)}</pre>
        ${m.has_sms ? html`<div class="small muted" style="margin-top:10px">Text</div><div class="sms-bubble">${fillSample(val('sms'), v)}</div>` : ''}` });
    });
  });

  const snipForm = s => promptForm({
    title: s ? 'Edit saved reply' : 'New saved reply', size: '',
    fields: [{ name: 'name', label: 'Name (only you see this)', value: s?.name || '', required: true },
      { name: 'channel', label: 'Use for', type: 'select', value: s?.channel || 'both', options: [{ value: 'both', label: 'Texts and emails' }, { value: 'sms', label: 'Texts' }, { value: 'email', label: 'Emails' }] },
      { name: 'subject', label: 'Email subject (optional)', value: s?.subject || '' },
      { name: 'body', label: 'Message ({customer} and {company} are filled in)', type: 'textarea', value: s?.body || '' }],
    onSubmit: async v => { await (s ? PUT(`/api/message-snippets/${s.id}`, v) : POST('/api/message-snippets', v)); toast('Saved'); messagesPane(pane); },
  });
  $('[data-new-snip]', pane).addEventListener('click', () => snipForm(null));
  $$('[data-edit-snip]', pane).forEach(b => b.addEventListener('click', () => snipForm(snippets.find(s => s.id === Number(b.dataset.editSnip)))));
  $$('[data-del-snip]', pane).forEach(b => b.addEventListener('click', async () => {
    if (!await confirmDialog('Delete this saved reply?', { okLabel: 'Delete', danger: true })) return;
    await api('DELETE', `/api/message-snippets/${b.dataset.delSnip}`); messagesPane(pane);
  }));
  void raw;
}
