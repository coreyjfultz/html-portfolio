// The office filter on lists (Customers, Service calls, Proposals, Dispatch board).
// It only appears once there is more than one office, and opens on the person's home office
// (or the last office they picked). "All offices" is always one click away.
import { html } from './ui.js';
import { R } from './api.js';
import { state } from './app.js';

// One choice for every screen: pick Cambridge once and the other lists follow.
const key = () => `office-filter:${state.user?.id ?? ''}`;

/** Offices people serve customers from (warehouses aren't offered). */
export async function officeChoices() {
  return (await R.list('offices', { active: 1 }).catch(() => [])).filter(o => o.kind !== 'warehouse');
}

/** The office to start a screen on: the link's, else the last one picked, else the home office. */
export function startingOffice(screen, query, offices) {
  if (offices.length < 2) return '';
  if (query.office_id !== undefined) return String(query.office_id);
  let saved = null;
  try { saved = localStorage.getItem(key(screen)); } catch { /* private mode */ }
  if (saved !== null && (saved === '' || offices.some(o => String(o.id) === saved))) return saved;
  const home = state.user?.office_id;
  return home && offices.some(o => o.id === home) ? String(home) : '';
}

export function rememberOffice(screen, value) {
  try { localStorage.setItem(key(screen), value); } catch { /* private mode */ }
}

/** The <select>, or nothing with only one office. */
export const officeSelect = offices => offices.length > 1
  ? html`<select data-office aria-label="Office"><option value="">All offices</option>${offices.map(o => html`<option value="${o.id}">${o.name}</option>`)}</select>`
  : '';

/** Wire the select: set its value and call back (after remembering) when it changes. */
export function bindOffice(view, screen, value, onChange) {
  const sel = view.querySelector('[data-office]');
  if (!sel) return;
  sel.value = value;
  sel.addEventListener('change', () => { rememberOffice(screen, sel.value); onChange(sel.value); });
}
