// The dashboard is made of cards. Everyone can choose which cards they see and in what order;
// owners and administrators set the starting layout for each role. Shared by the server (which
// checks layouts) and the screens.
import { G, customerAccess, isFieldRole } from './schema.js';

// who: which roles may use the card — 'all', 'cust' (anyone who sees customers or jobs), or a
// permission group (staff, billing, manage…). wide: spans the full width of the dashboard.
export const DASHBOARD_CARDS = [
  { id: 'attention', label: 'Needs attention', desc: 'Emergency calls and requests waiting for you. Always shown at the top.', who: 'all', wide: true, pinned: true },
  { id: 'clock', label: 'Time clock', desc: 'Clock in and out, and your hours today and this week.', who: 'all', wide: true },
  { id: 'tasks', label: 'My tasks', desc: 'Your tasks due today or overdue.', who: 'all', wide: true },
  { id: 'alerts', label: 'Alerts', desc: 'Truck counts, missing tools, vehicle problems, clock-ins away, voicemails, failed backups…', who: 'staff', wide: true },
  { id: 'numbers', label: 'Key numbers', desc: 'Customers, open calls, maintenance overdue; money figures for billing roles.', who: 'cust', wide: true },
  { id: 'billing', label: 'Billing to-dos', desc: 'Draft invoices, completed jobs not invoiced, supplier invoices to check.', who: 'billing', wide: true },
  { id: 'toschedule', label: 'Needs scheduling', desc: 'Jobs with no technician or time yet: signed installs, automatic inspections, customer requests.', who: 'manage', wide: true },
  { id: 'schedule', label: "Today's schedule", desc: 'Every job today, with the technician and status.', who: 'cust' },
  { id: 'map', label: "Today's jobs on the map", desc: 'Where today’s jobs are, colored by technician.', who: 'cust' },
  { id: 'ontest', label: 'Accounts on test', desc: 'Monitoring accounts on test and when each comes off.', who: 'cust' },
  { id: 'inspections', label: 'Inspections: overdue & next 30 days', desc: 'Overdue inspections and those due in 30 days, with their work order and when it’s booked.', who: 'staff', wide: true },
  { id: 'maintenance', label: 'Maintenance & inspections due', desc: 'Inspections, services, extinguishers and vehicles due in 30 days.', who: 'cust' },
  { id: 'duplicates', label: 'Possible duplicate customers', desc: 'Customers that look like the same person or business (name, phone, email, address).', who: 'manage' },
  { id: 'agreements', label: 'Monitored, no agreement', desc: 'Alarm and fire monitoring customers with no signed agreement on file.', who: 'salesOrBilling' },
  { id: 'budget', label: 'Budget this month', desc: 'Income, spending and profit against the budget; categories over budget.', who: 'billing' },
  { id: 'goals', label: 'Sales goals', desc: 'This month’s sales against each salesperson’s base (salespeople see their own).', who: 'salesOrBilling' },
  { id: 'overdue', label: 'Overdue invoices', desc: 'Invoices past their due date.', who: 'billing' },
  { id: 'lowstock', label: 'Low stock', desc: 'Items below their reorder level.', who: 'cust' },
  { id: 'out', label: "Who's out today", desc: 'Approved time off today.', who: 'staff' },
];
export const CARD = Object.fromEntries(DASHBOARD_CARDS.map(c => [c.id, c]));

export const DASHBOARD_TEMPLATES = {
  owner: { label: 'Owner overview', cards: ['attention', 'clock', 'alerts', 'numbers', 'toschedule', 'inspections', 'schedule', 'map', 'ontest', 'maintenance', 'overdue', 'budget', 'goals', 'agreements', 'duplicates', 'lowstock', 'tasks', 'out', 'billing'] },
  dispatch: { label: 'Office & dispatch', cards: ['attention', 'clock', 'tasks', 'toschedule', 'inspections', 'schedule', 'map', 'ontest', 'alerts', 'maintenance', 'out', 'lowstock'] },
  accounting: { label: 'Accounting', cards: ['attention', 'clock', 'tasks', 'numbers', 'billing', 'budget', 'overdue', 'out'] },
  sales: { label: 'Sales', cards: ['attention', 'clock', 'goals', 'tasks', 'schedule', 'map', 'numbers'] },
  technician: { label: 'Technician', cards: ['attention', 'clock', 'tasks', 'schedule', 'map', 'ontest', 'maintenance'] },
  simple: { label: 'Simple', cards: ['attention', 'clock', 'tasks'] },
};

export function cardAllowed(id, role) {
  const c = CARD[id];
  if (!c) return false;
  if (c.who === 'all') return true;
  if (c.who === 'cust') return customerAccess(role) !== 'none';
  return (G[c.who] || []).includes(role);
}

/** The template a role starts from when no default has been set for it. */
export function templateFor(role) {
  if (G.manage.includes(role)) return 'owner';
  if (isFieldRole(role)) return 'technician';
  if (G.billing.includes(role)) return 'accounting';
  if (G.sales.includes(role)) return 'sales';
  return 'simple';
}

/** Keep only cards this role may use, once each, with "Needs attention" first. */
export function cleanLayout(cards, role) {
  const seen = new Set(['attention']);
  const out = ['attention'];
  for (const id of Array.isArray(cards) ? cards : []) {
    if (typeof id !== 'string' || seen.has(id) || !cardAllowed(id, role)) continue;
    seen.add(id); out.push(id);
  }
  return out;
}

export const availableCards = role => DASHBOARD_CARDS.filter(c => cardAllowed(c.id, role)).map(c => c.id);
