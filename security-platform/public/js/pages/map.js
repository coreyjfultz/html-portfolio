// Live map + team dashboard (owners/admins): where every truck is, today's jobs, and whether
// each tech will make their next appointment.
import { html, mount, $, $$, fmtTime, fmtDateTime, badge, loading, toast, esc, openModal, todayStr, initials } from '../ui.js';
import { GET, POST } from '../api.js';

let leaflet = null;
export function loadLeaflet() {
  if (leaflet) return leaflet;
  leaflet = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css';
    document.head.append(css);
    const s = document.createElement('script');
    s.src = '/vendor/leaflet/leaflet.js';
    s.onload = () => resolve(window.L);
    s.onerror = () => { leaflet = null; reject(new Error('Map failed to load')); };
    document.head.append(s);
  });
  return leaflet;
}

/**
 * On phones and tablets, one finger scrolls the page and two fingers move/zoom the map, so a
 * map never traps the screen. A short hint explains it when someone swipes over the map.
 */
export function touchFriendly(map, el) {
  if (!matchMedia('(pointer: coarse)').matches) return map;
  map.dragging.disable();
  if (map.tap) map.tap.disable();
  const hint = document.createElement('div');
  hint.className = 'map-hint';
  hint.textContent = 'Use two fingers to move the map';
  el.append(hint);
  let timer, startY = null;
  el.addEventListener('touchstart', e => { startY = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  el.addEventListener('touchmove', e => {
    if (e.touches.length !== 1 || startY == null || Math.abs(e.touches[0].clientY - startY) < 12) return;
    hint.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => hint.classList.remove('show'), 1400);
  }, { passive: true });
  return map;
}

const ago = t => {
  if (!t) return 'no signal';
  const m = Math.round((Date.now() - new Date(t)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : fmtDateTime(t);
};
const RISK = { ok: ['On time', 'good'], tight: ['Tight', 'warn'], late: ['Running late', 'bad'] };
export const pin = (L, color, label, shape = 'truck') => L.divIcon({
  className: 'map-pin', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<span class="pin ${shape}" style="--c:${esc(color || '#2563eb')}">${esc(label)}</span>`,
});

const PERSON = { live: ['Sharing', 'good'], stale: ['Not updating', 'warn'], none: ['Location off', 'bad'] };

export async function render(view, _, query = {}) {
  loading(view);
  const d = await GET('/api/tracking/live');
  const tracked = d.vehicles.filter(v => v.lat != null);
  const people = d.people || [];
  mount(view, html`
    <div class="page-head"><div><h1>Live map</h1><div class="sub">${d.phone_tracking ? `${people.filter(p => p.status === 'live').length} of ${people.length} people on the clock sharing location · ` : ''}${tracked.length} of ${d.vehicles.length} trucks reporting${d.last_poll?.at ? ` · updated ${fmtTime(d.last_poll.at)}` : ''}${d.last_poll?.error ? ` · ⚠️ ${d.last_poll.error}` : ''}</div></div>
      <div class="actions">${d.provider && d.provider !== 'none' ? html`<button class="btn" data-refresh>Refresh now</button>` : ''}<a class="btn" href="#/settings?tab=tracking">Tracking settings</a></div></div>
    ${!d.provider || d.provider === 'none' ? html`<div class="note" style="margin-bottom:16px">🛰️ Connect your GPS tracking (Samsara or another provider) under <a href="#/settings?tab=tracking">Settings → Tracking & maps</a> to see trucks move. Jobs and the office show either way.</div>` : ''}
    <div class="map-layout">
      <div class="card map-card"><div id="livemap" class="livemap" role="region" aria-label="Map of trucks and today's jobs"></div></div>
      <div class="stack" style="gap:10px">
        ${d.phone_tracking ? html`<div class="card"><div class="card-head"><h2>On the clock</h2><span class="small muted">phone location</span></div>
          ${people.length ? html`<div class="card-body stack" style="gap:8px">${people.map(p => html`<div class="row person-row" data-person="${p.user_id}" style="justify-content:space-between;gap:8px">
            <div><b><span class="dot" style="background:${p.color || '#2563eb'}"></span> ${p.name}</b>
              <div class="small muted">${p.last ? `${ago(p.last.at)}${p.last.battery != null ? ` · 🔋 ${Math.round(p.last.battery)}%` : ''}` : `clocked in ${fmtTime(p.clock_in)}`}${p.device ? ` · ${p.device}` : ''}</div></div>
            <div class="row" style="gap:6px">${badge(PERSON[p.status][0], PERSON[p.status][1])}<button class="btn sm" data-route="${p.user_id}" data-name="${p.name}">Route</button></div></div>`)}</div>`
          : html`<div class="empty small">Nobody on the clock in a tracked role.</div>`}</div>` : ''}
        ${d.team.filter(t => t.jobs || t.vehicle).map(t => html`<div class="card team-card" data-tech="${t.technician_id}">
        <div class="card-body">
          <div class="row" style="justify-content:space-between"><b><span class="dot" style="background:${t.color}"></span> ${t.name}</b>
            ${t.eta ? badge(RISK[t.eta.risk][0], RISK[t.eta.risk][1]) : ''}</div>
          <div class="small muted" style="margin-top:4px">${t.vehicle ? html`${t.vehicle.unit_name} · ${t.vehicle.lat != null ? `${Math.round(t.vehicle.speed_mph || 0)} mph · ${ago(t.vehicle.recorded_at)}` : 'no GPS'}` : t.location ? `📱 phone · ${ago(t.location.at)}` : 'No truck'}
            · ${t.clock ? `on the clock since ${fmtTime(t.clock.clock_in)}` : 'not clocked in'}</div>
          ${t.current ? html`<div class="small" style="margin-top:6px">${badge(t.current.status)} <a href="#/calls/${t.current.id}">SC-${t.current.number}</a> ${t.current.customer}</div>` : ''}
          ${t.next ? html`<div class="small" style="margin-top:6px">Next: <a href="#/calls/${t.next.id}">${fmtTime(t.next.scheduled_start)} ${t.next.customer}</a>
            ${t.eta ? html`<div class="muted">~${t.eta.minutes} min drive${t.eta.source === 'estimate' ? ' (est.)' : ''} · arrives ${t.eta.arrive}${t.eta.late_minutes ? html` · <b style="color:var(--bad)">${t.eta.late_minutes} min late</b>` : ''}</div>` : ''}</div>`
          : html`<div class="small muted" style="margin-top:6px">${t.done}/${t.jobs} jobs done today</div>`}
          <div class="row" style="margin-top:8px">
            ${t.phone ? html`<a class="btn sm" href="tel:${t.phone}">Call</a>` : ''}
            ${t.vehicle ? html`<a class="btn sm" href="#/vehicles/${t.vehicle.vehicle_id}">Truck</a>` : ''}
            ${t.vehicle?.tracking_url ? html`<a class="btn sm" href="${t.vehicle.tracking_url}" target="_blank" rel="noopener">Tracking ↗</a>` : ''}
            ${t.vehicle?.camera_url ? html`<a class="btn sm" href="${t.vehicle.camera_url}" target="_blank" rel="noopener">Dash cam ↗</a>` : ''}
          </div></div></div>`)}
        ${!d.team.some(t => t.jobs || t.vehicle) ? html`<div class="card"><div class="empty">No technicians scheduled today.</div></div>` : ''}</div>
    </div>`);
  $('[data-refresh]', view)?.addEventListener('click', async () => { const r = await POST('/api/tracking/refresh'); toast(r.error ? r.error : `${r.count} trucks updated`, r.error ? 'error' : ''); render(view); });

  let L;
  try { L = await loadLeaflet(); } catch (e) { mount($('#livemap', view), html`<div class="empty">${e.message}</div>`); return; }
  const el = $('#livemap', view);
  if (!el) return;
  const map = touchFriendly(L.map(el, { scrollWheelZoom: true }), el);
  L.tileLayer(d.tiles, { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const pts = [];
  for (const o of d.offices?.length ? d.offices : d.office ? [{ ...d.office, name: 'Office', kind: 'office' }] : []) {
    L.marker([o.lat, o.lng], { icon: pin(L, '#0f172a', o.kind === 'warehouse' ? '🏭' : '🏢', 'office'), title: o.name }).addTo(map).bindPopup(o.name); pts.push([o.lat, o.lng]);
  }
  for (const j of d.jobs.filter(j => j.point)) {
    L.marker([j.point.lat, j.point.lng], { icon: pin(L, j.color || '#64748b', '●', `job ${j.status.replace(' ', '-')}`), title: j.customer }).addTo(map)
      .bindPopup(`<b>${esc(j.customer)}</b><br>${esc(fmtTime(j.scheduled_start))} · SC-${j.number} · ${esc(j.status)}<br>${esc(j.tech_name || 'Unassigned')}<br><a href="#/calls/${j.id}">Open job</a>`);
    pts.push([j.point.lat, j.point.lng]);
  }
  const vanMarkers = {};
  for (const v of tracked) {
    vanMarkers[v.technician_id] = L.marker([v.lat, v.lng], { icon: pin(L, v.color || '#2563eb', (v.tech_name || v.unit_name).split(' ').map(x => x[0]).join('').slice(0, 2)), title: v.unit_name, zIndexOffset: 1000 }).addTo(map)
      .bindPopup(`<b>${esc(v.unit_name)}</b> — ${esc(v.tech_name || 'unassigned')}<br>${esc(v.address || '')}<br>${Math.round(v.speed_mph || 0)} mph · ${esc(ago(v.recorded_at))}${v.tracking_url ? `<br><a href="${esc(v.tracking_url)}" target="_blank" rel="noopener">Open in tracking ↗</a>` : ''}${v.camera_url ? ` · <a href="${esc(v.camera_url)}" target="_blank" rel="noopener">Dash cam ↗</a>` : ''}`);
    pts.push([v.lat, v.lng]);
  }
  const personMarkers = {};
  const personIcon = p => pin(L, p.color || '#2563eb', initials(p.name), `person ${p.status === 'live' ? '' : 'stale'}`);
  for (const p of people.filter(p => p.last)) {
    personMarkers[p.user_id] = L.marker([p.last.lat, p.last.lng], { icon: personIcon(p), title: p.name, zIndexOffset: 900 }).addTo(map)
      .bindPopup(`<b>${esc(p.name)}</b> (phone)<br>${esc(ago(p.last.at))}${p.last.acc ? ` · ±${Math.round(p.last.acc)} m` : ''}${p.last.speed ? ` · ${Math.round(p.last.speed * 2.237)} mph` : ''}`);
    pts.push([p.last.lat, p.last.lng]);
  }
  if (pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 }); else map.setView([39.5, -98.35], 4);
  $$('[data-route]', view).forEach(b => b.addEventListener('click', () => showRoute(Number(b.dataset.route), b.dataset.name, d.tiles)));
  $$('[data-person]', view).forEach(r => r.addEventListener('click', e => {
    if (e.target.closest('a,button')) return;
    const m = personMarkers[r.dataset.person];
    if (m) { map.setView(m.getLatLng(), 15); m.openPopup(); }
  }));
  if (query.person) showRoute(Number(query.person), people.find(p => p.user_id === Number(query.person))?.name || 'Route', d.tiles);
  $$('[data-tech]', view).forEach(c => c.addEventListener('click', e => {
    if (e.target.closest('a,button')) return;
    const m = vanMarkers[c.dataset.tech];
    if (m) { map.setView(m.getLatLng(), 14); m.openPopup(); }
  }));
  // Keep it live while the page is open.
  const timer = setInterval(async () => {
    if (!document.body.contains(el)) return clearInterval(timer);
    const fresh = await GET('/api/tracking/live').catch(() => null);
    for (const v of fresh?.vehicles || []) if (v.lat != null && vanMarkers[v.technician_id]) vanMarkers[v.technician_id].setLatLng([v.lat, v.lng]);
    for (const p of fresh?.people || []) {
      if (!p.last) continue;
      if (personMarkers[p.user_id]) personMarkers[p.user_id].setLatLng([p.last.lat, p.last.lng]).setIcon(personIcon(p));
      else personMarkers[p.user_id] = L.marker([p.last.lat, p.last.lng], { icon: personIcon(p), title: p.name, zIndexOffset: 900 }).addTo(map);
    }
  }, 60000);
}

/** A person's route for a day (phone locations while on the clock). Viewing it is logged. */
async function showRoute(userId, name, tiles) {
  const { el, close } = openModal({ title: `${name}: route`, size: 'lg', body: html`
    <div class="row" style="margin-bottom:10px;gap:8px"><label class="small muted" for="routeDay">Day</label>
      <input id="routeDay" type="date" value="${todayStr()}" max="${todayStr()}" style="width:auto" data-day>
      <span class="small muted" data-summary></span></div>
    <div class="route-map" data-rmap></div>
    <p class="small muted" style="margin-bottom:0">Only times on the clock are recorded. Viewing a route is noted in the Activity log.</p>` });
  const L = await loadLeaflet();
  const map = touchFriendly(L.map($('[data-rmap]', el)), $('[data-rmap]', el));
  L.tileLayer(tiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const layer = L.layerGroup().addTo(map);
  const load = async () => {
    layer.clearLayers();
    let r;
    try { r = await GET(`/api/tracking/people/${userId}/route?date=${$('[data-day]', el).value}`); } catch (e) { toast(e.message, 'error'); return close(); }
    const pts = r.points.map(p => [p.lat, p.lng]);
    const shifts = r.entries.map(e => `${fmtTime(e.clock_in)}–${e.clock_out ? fmtTime(e.clock_out) : 'now'}`).join(', ');
    mount($('[data-summary]', el), html`${r.points.length ? `${r.points.length} locations` : 'No locations'}${shifts ? ` · on the clock ${shifts}` : ''} · kept ${r.keep_days} days`);
    if (!pts.length) { map.setView([39.5, -98.35], 4); return; }
    L.polyline(pts, { color: '#2563eb', weight: 4, opacity: .8 }).addTo(layer);
    const stop = (p, label) => L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'map-pin', iconSize: [70, 20], iconAnchor: [35, 24], html: `<span class="route-stop">${esc(label)}</span>` }) }).addTo(layer);
    stop(r.points[0], `Start ${fmtTime(r.points[0].at)}`);
    stop(r.points[r.points.length - 1], `Last ${fmtTime(r.points[r.points.length - 1].at)}`);
    // Hour marks along the way.
    let lastHour = r.points[0].at.slice(11, 13);
    for (const p of r.points) if (p.at.slice(11, 13) !== lastHour) { lastHour = p.at.slice(11, 13); L.circleMarker([p.lat, p.lng], { radius: 4, color: '#0f172a', weight: 2, fillOpacity: 1 }).bindTooltip(fmtTime(p.at)).addTo(layer); }
    map.fitBounds(pts, { padding: [30, 30], maxZoom: 16 });
  };
  $('[data-day]', el).addEventListener('change', load);
  setTimeout(() => { map.invalidateSize(); load(); }, 50);
}

/** Vehicle page card: last position, small map, links to the provider and dash cam. */
export async function vehicleLocationCard(card, v) {
  const p = await GET(`/api/vehicles/${v.id}/location`).catch(() => null);
  mount(card, html`<div class="card-head"><div><h2>Location & cameras</h2><div class="small muted">${p ? `${p.address || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`} · ${Math.round(p.speed_mph || 0)} mph · ${ago(p.recorded_at)}` : 'No GPS position yet'}</div></div>
      <div class="row">${v.tracking_url ? html`<a class="btn sm" href="${v.tracking_url}" target="_blank" rel="noopener">Open in tracking ↗</a>` : ''}
        ${v.camera_url ? html`<a class="btn sm primary" href="${v.camera_url}" target="_blank" rel="noopener">Dash cam ↗</a>` : ''}
        <a class="btn sm" href="#/map">Live map</a></div></div>
    ${p ? html`<div class="minimap" data-mini></div>` : html`<div class="card-body small muted">Add this truck's tracker ID and links with “Edit”, and connect tracking under Settings → Tracking & maps.</div>`}`);
  if (!p) return;
  try {
    const L = await loadLeaflet();
    const tiles = (await GET('/api/tracking/setup').catch(() => ({}))).tiles;
    const m = L.map($('[data-mini]', card), { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false }).setView([p.lat, p.lng], 14);
    L.tileLayer(tiles || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(m);
    L.marker([p.lat, p.lng], { icon: pin(L, '#2563eb', '🚚') }).addTo(m);
  } catch { /* map optional */ }
}

/** Settings → Tracking & maps */
export async function settingsPane(pane, { settingsCards, wireSettingsCards }) {
  const [s, setup0, rolesRes, rates] = await Promise.all([GET('/api/settings'), GET('/api/tracking/setup'), GET('/api/roles').catch(() => null), GET('/api/job-costing/rates').catch(() => null)]);
  const setup = { ...setup0, rates, regions: rates?.regions };
  const roles = rolesList(rolesRes);
  const ptRoles = String(s.phone_tracking_roles || 'technician').split(',').filter(Boolean);
  mount(pane, settingsCards(s, [
    { title: 'GPS tracking', intro: html`<p class="muted" style="margin-top:0">${setup.provider !== 'none' ? html`${setup.last_poll?.error ? (/^Waiting on FTS/.test(setup.last_poll.error) ? badge('waiting on FTS', 'warn') : badge('error', 'bad')) : badge('connected', 'good')} ${setup.last_poll?.at ? `Last update ${fmtTime(setup.last_poll.at)} (${setup.last_poll.count} trucks)${setup.last_poll.error ? ` — ${setup.last_poll.error}` : ''}` : 'Waiting for the first update'}` : 'Shows where every truck is on the live map, and live arrival times.'}</p>`,
      fields: [
        ['tracking_provider', 'Tracking provider', 'select', Object.entries(setup.providers).map(([k, p]) => [k, p.label])],
        ['samsara_token', 'Samsara API token (read-only “Vehicles” scope is enough)', 'secret'],
        ['fts_username', 'FTS GPS: API username (from FTS)', 'text'],
        ['fts_password', 'FTS GPS: API password', 'secret'],
        ['fts_api_key', 'FTS GPS: API key (if FTS gives you a key instead)', 'secret'],
        ['fts_api_base', 'FTS GPS: API address (from FTS)', 'text'],
        ['tracking_feed_url', 'Other provider: JSON feed URL', 'text'],
        ['tracking_feed_token', 'Other provider: feed token (optional)', 'secret'],
        ['tracking_poll_minutes', 'Check every (minutes)', 'number'],
      ],
      note: html`${setup.provider === 'fts' && !setup.fts_ready ? html`<b>FTS GPS:</b> FTS gives API access on request. Ask FTS support (support@ftsgps.com, 1-866-221-1864) for API access and its documentation; once it’s connected, trucks show up on the map matched by VIN. ` : ''}Trucks are matched by the tracker ID on each vehicle, else by VIN, else by unit name. Providers that push updates can POST to <span class="mono">${location.origin}${setup.push_url}</span> with <span class="mono">[{"id","lat","lng","speed","time"}]</span>. Dash-cam and tracking links are set per vehicle.` },
    { title: 'Maps & drive times', fields: [
      ['geocoder', 'Find addresses on the map with', 'select', [['off', 'Off'], ['nominatim', 'OpenStreetMap (free, 1 lookup/sec)'], ['google', 'Google Maps (API key)']]],
      ['routing', 'Drive times from', 'select', [['estimate', 'Straight-line estimate'], ['osrm', 'OSRM road routing (free public server or your own)'], ['google', 'Google Maps with live traffic (API key)']]],
      ['google_maps_key', 'Google Maps API key', 'secret'],
      ['osrm_url', 'OSRM server', 'text'],
      ['avg_speed_mph', 'Average speed for estimates (mph)', 'number'],
      ['map_tiles', 'Map tiles URL', 'text'],
    ], extra: html`<div class="row" style="margin-top:10px"><button class="btn sm" data-geo>Look up ${setup.missing_coords} addresses now</button></div>` },
    { title: 'Phone location while on the clock', intro: html`<p class="muted" style="margin-top:0">Optional. While people in the roles below are clocked in, the Covenant app shares their phone's location (in the background, with a visible notice on the phone); a browser shares only while the page is open. Nothing is collected off the clock. Check your state's rules and have your attorney review the policy before turning it on.</p>`,
      fields: [
        ['phone_tracking', 'Share people’s phone location while they’re on the clock', 'check'],
        ['phone_tracking_every', 'Send a location about every (seconds, 30–600)', 'number'],
        ['phone_tracking_stale_min', 'Alert the owner when a phone on the clock hasn’t reported for (minutes)', 'number'],
        ['phone_tracking_keep_days', 'Delete location history after (days)', 'number'],
      ],
      inForm: html`<div class="field"><label>Roles it applies to</label><div class="row" style="flex-wrap:wrap;gap:6px 14px" data-ptroles>
          ${roles.map(r => html`<label class="check-row" style="margin:0"><input type="checkbox" value="${r.key}" ${ptRoles.includes(r.key) ? 'checked' : ''}> <span>${r.label}</span></label>`)}</div>
          <input type="hidden" name="phone_tracking_roles" value="${ptRoles.join(',')}"></div>
        <div class="field"><label for="st_phone_tracking_policy">Location policy people accept before their first tracked clock-in (leave blank for the standard wording)</label>
          <textarea id="st_phone_tracking_policy" name="phone_tracking_policy" rows="8" placeholder="${setup.default_policy || ''}">${s.phone_tracking_policy || ''}</textarea>
          <div class="small muted">Changing the wording asks everyone to accept it again.</div></div>` },
    { title: 'Job costs: trucks & profit target', intro: html`<p class="muted" style="margin-top:0">Used for each job's truck cost and in Profit by category and sales' estimates. Now: <b>${'$' + Number(setup.rates?.per_mile || 0).toFixed(3)}/mile</b> (gas $${Number(setup.rates?.gas || 0).toFixed(2)}, ${setup.rates?.gas_source || ''}).</p>`,
      fields: [
        ['target_margin', 'Target profit margin on jobs (%)', 'number'],
        ['vehicle_mpg', 'Average truck miles per gallon (each vehicle can have its own)', 'number'],
        ['vehicle_wear_per_mile', 'Wear & tear per mile ($): tires, oil, repairs, depreciation', 'number'],
        ['gas_price_source', 'Gas price', 'select', [['manual', 'Set it here'], ['eia', 'Weekly published average (U.S. EIA, free key)']]],
        ['gas_price', 'Gas price per gallon ($), when set here', 'number'],
        ['eia_api_key', 'EIA API key (free at eia.gov/opendata)', 'secret'],
        ['gas_region', 'Region for the published price', 'select', Object.entries(setup.regions || { US: 'U.S. average' })],
        ['road_factor', 'Road miles per straight-line mile (estimates without GPS)', 'number'],
      ], extra: html`<div class="row" style="margin-top:10px"><button class="btn sm" data-gas>Update gas price now</button></div>` },
    { title: 'Scheduling', fields: [
      ['travel_check', 'Block booking a tech where they can’t get there in time (owners/admins can book anyway)', 'select', [['on', 'On'], ['off', 'Off']]],
      ['travel_buffer_min', 'Extra minutes between jobs', 'number'],
    ], note: 'Uses the drive time between the job before and the job after on the same day.' },
  ]));
  wireSettingsCards(pane, () => settingsPane(pane, { settingsCards, wireSettingsCards }));
  const rolesBox = $('[data-ptroles]', pane);
  rolesBox?.addEventListener('change', () => { $('[name=phone_tracking_roles]', pane).value = $$('input:checked', rolesBox).map(i => i.value).join(','); });
  $('[data-gas]', pane)?.addEventListener('click', async () => {
    try { const r = await POST('/api/job-costing/gas-prices'); toast(r.latest ? `Gas: $${r.latest.price} (week of ${r.latest.week})` : 'Updated'); settingsPane(pane, { settingsCards, wireSettingsCards }); }
    catch (e) { toast(e.message, 'error'); }
  });
  $('[data-geo]', pane)?.addEventListener('click', async e => {
    e.target.disabled = true; e.target.textContent = 'Looking up…';
    try { const r = await POST('/api/geocode/missing'); toast(`${r.found} addresses found`); } catch (err) { toast(err.message, 'error'); }
    settingsPane(pane, { settingsCards, wireSettingsCards });
  });
}

/** /api/roles → [{ key, label }] for built-in and custom roles. */
function rolesList(res) {
  const list = Array.isArray(res) ? res : res?.roles || [];
  const out = list.map(r => ({ key: r.key || r.role || r.id, label: r.label || r.name || r.key })).filter(r => r.key && r.key !== 'owner');
  return out.length ? out : [['admin', 'Administrator'], ['sales', 'Sales'], ['accounting', 'Accounting'], ['technician', 'Technician'], ['hr', 'HR']].map(([key, label]) => ({ key, label }));
}
