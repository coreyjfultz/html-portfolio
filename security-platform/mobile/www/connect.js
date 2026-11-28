// First-launch screen: find the company's Covenant Systems server, then hand the address to the
// native side, which remembers it and reopens the app on that server.
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const form = $('f'), input = $('addr'), msg = $('msg'), go = $('go');
  let checked = null;

  const native = (method, options) => window.Capacitor && window.Capacitor.nativePromise
    ? window.Capacitor.nativePromise('Company', method, options || {})
    : Promise.reject(new Error('Open this screen inside the Covenant Systems app.'));

  // "app.acme.com", "https://app.acme.com/", "app.acme.com/portal" → "https://app.acme.com"
  function normalize(raw) {
    let s = String(raw || '').trim();
    if (!s) return null;
    if (!/^[a-z]+:\/\//i.test(s)) s = 'https://' + s;
    let u;
    try { u = new URL(s); } catch (e) { return null; }
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    return u.origin;
  }

  async function check(origin) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(origin + '/api/public/app-info', { signal: ctl.signal, cache: 'no-store' });
      if (!r.ok) throw new Error('bad status');
      const info = await r.json();
      if (!info || info.app !== 'secureops') throw new Error('not secureops');
      return info;
    } finally { clearTimeout(t); }
  }

  // Keep the company's name and icon on the phone, for the "can't reach your company" screen.
  let found = null;
  async function remember(origin) {
    const keep = { url: origin, name: found && found.company || '', icon: '' };
    if (found && (found.icon || found.logo)) {
      try {
        const blob = await (await fetch(origin + (found.icon ? '/api/public/icon' : '/api/public/logo'), { cache: 'no-store' })).blob();
        keep.icon = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => res(''); r.readAsDataURL(blob); });
      } catch (e) { /* no picture: fine */ }
    }
    try { localStorage.setItem('so_company', JSON.stringify(keep)); } catch (e) { /* storage off */ }
  }

  function show(text, kind) { msg.textContent = text || ''; msg.className = 'msg ' + (kind || ''); }

  input.addEventListener('input', () => { checked = null; $('found').hidden = true; go.textContent = 'Continue'; show(''); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    if (checked) {
      go.disabled = true; go.textContent = 'Opening…';
      try { await remember(checked); await native('set', { url: checked }); }
      catch (err) { show(err.message, 'err'); go.disabled = false; go.textContent = 'Open'; }
      return;
    }
    const origin = normalize(input.value);
    if (!origin) return show(/^[^.:/]+(\s+[^.:/]+)*$/.test(input.value.trim())
      ? 'That looks like a name. Enter your company\u2019s web address instead, like app.yourcompany.com. Your office can tell you what it is.'
      : 'Type the web address, like app.yourcompany.com', 'err');
    if (origin.startsWith('http://')) {
      let insecure = false;
      try { insecure = !(await native('allowsInsecure')).value; } catch (e) { insecure = true; }
      if (insecure) return show('The address must start with https:// (a secure connection).', 'err');
    }
    go.disabled = true; go.textContent = 'Checking…'; show('');
    try {
      const info = await check(origin);
      checked = origin; found = info;
      $('fname').textContent = info.company || 'Covenant Systems';
      $('furl').textContent = origin.replace(/^https?:\/\//, '');
      const logo = $('flogo');
      logo.hidden = !(info.icon || info.logo);
      if (info.icon || info.logo) logo.src = origin + (info.icon ? '/api/public/icon' : '/api/public/logo');
      $('found').hidden = false;
      go.textContent = 'Open ' + (info.company || 'Covenant Systems');
    } catch (err) {
      show(err.name === 'AbortError' ? 'That address didn’t answer. Check it and your internet connection.' : 'No Covenant Systems server was found at that address. Check the spelling with your office.', 'err');
      go.textContent = 'Continue';
    } finally { go.disabled = false; }
  });

  // Pre-fill the last company (after "Change company").
  native('get').then(r => { if (r && r.last) input.value = r.last.replace(/^https:\/\//, ''); }).catch(() => {});
})();
