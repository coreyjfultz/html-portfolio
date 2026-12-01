// Customer → Communications: every email, text and call with this customer, newest first, with
// whether each one got through; text or email them from here.
import { html, mount, $, $$, fmtDateTime, badge, openModal, toast } from '../ui.js';
import { GET, POST } from '../api.js';
import { state } from '../app.js';

const KINDS = [['all', 'All'], ['email', 'Emails'], ['sms', 'Texts'], ['call', 'Calls']];
const ICON = { email: '✉️', sms: '💬', call: '📞' };
const STATUS = {
  sent: ['Sent', ''], delivered: ['Delivered', 'good'], received: ['Received', 'info'], failed: ['Not delivered', 'bad'], skipped: ['Not sent', 'warn'],
  completed: ['Answered', 'good'], answered: ['Answered', 'good'], voicemail: ['Voicemail', 'warn'], 'no-answer': ['No answer', 'warn'], missed: ['Missed', 'warn'], busy: ['Busy', 'warn'], ringing: ['Ringing', ''],
};
const REL = { invoice: ['Invoice', 'invoices'], proposal: ['Proposal', 'proposals'], service_call: ['Job', 'calls'], inspection: ['Inspection', 'inspections'] };
const dur = s => s ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : '';

export async function communicationsTab(pane, c) {
  let kind = 'all';
  const draw = async () => {
    const rows = await GET(`/api/customers/${c.id}/communications`, { kind });
    mount(pane, html`<div class="card"><div class="card-head"><div><h2>Communications</h2><div class="small muted">Every email, text and call with ${c.name}, and whether it got through</div></div>
        <div class="row" style="gap:6px">${c.phone ? html`<button class="btn sm" data-send="sms">💬 Text</button>` : ''}${c.email ? html`<button class="btn sm" data-send="email">✉️ Email</button>` : ''}</div></div>
      <div class="card-body" style="padding-bottom:4px"><div class="seg" data-kind>${KINDS.map(([v, l]) => html`<button data-v="${v}" class="${kind === v ? 'on' : ''}">${l}</button>`)}</div></div>
      <div class="comms">${rows.length ? rows.map(m => {
        const [label, cls] = STATUS[m.status] || [m.status || '', ''];
        const rel = m.related && REL[m.related.type];
        return html`<div class="comm ${m.direction === 'in' ? 'in' : 'out'} ${m.status === 'failed' || m.status === 'skipped' ? 'problem' : ''}">
          <div class="comm-icon" aria-hidden="true">${ICON[m.kind] || '•'}</div>
          <div class="comm-main">
            <div class="comm-top"><b>${m.kind === 'call' ? (m.direction === 'in' ? 'Call from customer' : 'Call to customer') : m.direction === 'in' ? 'Text from customer' : m.kind === 'email' ? (m.subject || 'Email') : 'Text'}</b>
              ${label ? badge(label, cls) : ''}${m.opened_at ? html` <span class="badge good" title="Opened ${m.open_count > 1 ? `${m.open_count} times, first ` : ''}${fmtDateTime(m.opened_at)}">👁 Opened ${fmtDateTime(m.opened_at)}</span>` : m.kind === 'email' && m.status === 'sent' && m.direction !== 'in' ? html` <span class="small muted">not opened yet</span>` : ''}${rel ? html` <a class="small" href="#/${rel[1]}/${m.related.id}">${rel[0]} →</a>` : ''}
              <span class="small muted comm-when">${fmtDateTime(m.at)}</span></div>
            <div class="small muted">${m.direction === 'in' ? `from ${m.from || m.to}` : `to ${m.to || '—'}`}${m.sent_by ? ` · sent by ${m.sent_by}` : ''}${m.answered_by ? ` · answered by ${m.answered_by}` : ''}${m.duration ? ` · ${dur(m.duration)}` : ''}</div>
            ${m.error ? html`<div class="small" style="color:var(--bad)">${m.error}</div>` : ''}
            ${m.body ? html`<div class="comm-body ${m.kind === 'email' ? 'clamp' : ''}" data-body>${m.body}</div>` : ''}
            ${m.voicemail_url ? html`<audio controls preload="none" src="${m.voicemail_url}.mp3" style="margin-top:6px;max-width:100%"></audio>` : ''}
          </div></div>`; })
        : html`<div class="empty">Nothing yet. Emails and texts the app sends this customer (confirmations, “on my way”, invoices, proposals) and calls through the company number show here.</div>`}</div></div>`);
    $$('[data-kind] button', pane).forEach(b => b.addEventListener('click', () => { kind = b.dataset.v; draw(); }));
    $$('.comm-body.clamp', pane).forEach(b => b.addEventListener('click', () => b.classList.toggle('clamp')));
    $$('[data-send]', pane).forEach(b => b.addEventListener('click', () => compose(b.dataset.send)));
  };
  const compose = async channel => {
    // Saved replies for this kind of message (Settings → Message templates).
    const snippets = (await GET('/api/message-snippets').catch(() => [])).filter(s => s.channel === 'both' || s.channel === channel);
    const company = state.settings?.company_name || state.company || '';
    const fillIn = t => String(t || '').replace(/\{customer\}/g, c.contact_name || c.name).replace(/\{company\}/g, company);
    const { el, close } = openModal({
      title: channel === 'sms' ? `Text ${c.name}` : `Email ${c.name}`, size: 'sm',
      body: html`<form class="stack" data-f style="gap:10px"><div class="small muted">To ${channel === 'sms' ? c.phone : c.email}</div>
        ${snippets.length ? html`<div class="field"><label for="cm_t">Saved reply</label><select id="cm_t" data-snip><option value="">— write my own —</option>${snippets.map(s => html`<option value="${s.id}">${s.name}</option>`)}</select></div>` : ''}
        ${channel === 'email' ? html`<div class="field"><label for="cm_s">Subject</label><input id="cm_s" name="subject" type="text"></div>` : ''}
        <div class="field"><label for="cm_b">Message</label><textarea id="cm_b" name="body" rows="${channel === 'sms' ? 4 : 8}" required></textarea>
          ${channel === 'sms' ? html`<span class="help" data-count></span>` : ''}</div></form>`,
      foot: html`<button class="btn" data-close>Cancel</button><button class="btn primary" data-go>Send</button>`,
    });
    const f = $('[data-f]', el);
    $('[data-snip]', el)?.addEventListener('change', e => {
      const s = snippets.find(x => x.id === Number(e.target.value));
      if (!s) return;
      f.body.value = fillIn(s.body);
      if (f.subject && s.subject) f.subject.value = fillIn(s.subject);
      f.body.dispatchEvent(new Event('input'));
    });
    f.body.addEventListener('input', () => { const n = $('[data-count]', el); if (n) n.textContent = `${f.body.value.length} characters${f.body.value.length > 160 ? ` · ${Math.ceil(f.body.value.length / 153)} texts` : ''}`; });
    $('[data-go]', el).addEventListener('click', async e => {
      e.target.disabled = true;
      try { await POST(`/api/customers/${c.id}/message`, { channel, body: f.body.value, subject: f.subject?.value }); toast('Sent'); close(); draw(); }
      catch (x) { toast(x.message, 'error'); e.target.disabled = false; }
    });
  };
  await draw();
}
