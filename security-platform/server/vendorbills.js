// Paying suppliers through QuickBooks.
//
// A received supplier invoice waits for approval (owner/administrator), unless it's under the
// auto-approve amount. Approved, it goes to QuickBooks as a bill within seconds, where it's paid
// with QuickBooks bill pay (bank transfer or check). When QuickBooks shows it paid, it's marked paid
// here too. The expense recorded when it was received is linked to the QuickBooks bill, so the
// expense import doesn't count it twice.
import { getSettings } from './db.js';
import { HttpError, round2, todayLocal, addDays, nowLocal } from './resources.js';
import { audit } from './security.js';
import { raiseAlert } from './alerts.js';
import { qbo, qboQuery, qstr, qboConnected, qboConfig } from './quickbooks.js';
import { G } from '../public/js/schema.js';

const MANAGE = G.manage;
export const billLink = (db, id) => `https://app.${qboConfig(db).env === 'production' ? '' : 'sandbox.'}qbo.intuit.com/app/bill?txnId=${id}`;

/** Called when a supplier invoice is received into stock: it now needs paying. */
export function billReceived(db, id) {
  const s = getSettings(db);
  const inv = db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(id);
  if (!inv || inv.pay_status) return;
  const limit = Number(s.bill_auto_approve_under) || 0;
  if (s.bill_approval === '0' || (limit > 0 && (inv.total || 0) < limit)) {
    db.prepare("UPDATE purchase_invoices SET pay_status = 'approved', approved_by = 'Automatic', approved_at = ? WHERE id = ?").run(nowLocal(), id);
    pushSoon(db, id);
    return;
  }
  db.prepare("UPDATE purchase_invoices SET pay_status = 'to approve' WHERE id = ?").run(id);
  raiseAlert(db, { kind: 'bill_approval', severity: 'info', roles: 'owner,admin', link: `#/receiving/${id}`, dedupeHours: 1,
    title: `Supplier bill to approve: ${inv.vendor || 'Supplier'} $${round2(inv.total || 0).toFixed(2)}`, body: `Invoice ${inv.invoice_number || ''} dated ${inv.invoice_date || ''}. Approve it to send it to QuickBooks for payment.` });
}

export function approveBill(db, id, user, { pay = true } = {}) {
  const inv = db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(id);
  if (!inv) throw new HttpError(404, 'Not found');
  if (inv.status !== 'received') throw new HttpError(400, 'Receive the invoice first');
  if (!pay) {
    db.prepare("UPDATE purchase_invoices SET pay_status = 'paid elsewhere', approved_by = ?, approved_at = ? WHERE id = ?").run(user.name, nowLocal(), id);
    audit(db, user, 'supplier bill paid elsewhere', 'purchase_invoices', id);
    return { ok: true };
  }
  if (!['to approve', 'approved', null, ''].includes(inv.pay_status ?? null)) throw new HttpError(409, `Already ${inv.pay_status}`);
  db.prepare("UPDATE purchase_invoices SET pay_status = 'approved', approved_by = ?, approved_at = ?, pay_note = NULL WHERE id = ?").run(user.name, nowLocal(), id);
  audit(db, user, 'approve supplier bill', 'purchase_invoices', id, `$${inv.total}`);
  pushSoon(db, id);
  return { ok: true, quickbooks: qboConnected(db) };
}

let chain = Promise.resolve();
function pushSoon(db, id) {
  if (!qboConnected(db)) return;
  chain = chain.then(() => pushBill(db, id)).catch(() => {});
}

async function vendorRef(db, name) {
  const n = String(name || 'Supplier').trim().slice(0, 100);
  const found = (await qboQuery(db, `select Id from Vendor where DisplayName = '${qstr(n)}'`)).Vendor?.[0];
  if (found) return found.Id;
  return (await qbo(db, 'POST', '/vendor', { DisplayName: n })).Vendor.Id;
}

/** Send one approved supplier invoice to QuickBooks as a bill. */
export async function pushBill(db, id) {
  const inv = db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(id);
  if (!inv || inv.pay_status !== 'approved' || inv.qbo_bill_id) return null;
  const s = getSettings(db);
  try {
    if (!s.qbo_bill_account) throw new Error('Choose the QuickBooks account for supplier bills (Accounting page → QuickBooks).');
    const VendorRef = { value: await vendorRef(db, inv.vendor) };
    const date = inv.invoice_date || todayLocal();
    const bill = await qbo(db, 'POST', '/bill', {
      VendorRef, TxnDate: date, DueDate: inv.due_date || addDays(date, Number(s.bill_terms_days) || 30),
      DocNumber: String(inv.invoice_number || `PI-${inv.id}`).slice(0, 21),
      PrivateNote: `Covenant Systems supplier invoice #${inv.id}${inv.approved_by ? `, approved by ${inv.approved_by}` : ''}`,
      Line: [{ DetailType: 'AccountBasedExpenseLineDetail', Amount: round2(inv.total || 0), Description: `${inv.vendor || 'Supplier'} invoice ${inv.invoice_number || ''}`.trim(),
        AccountBasedExpenseLineDetail: { AccountRef: { value: s.qbo_bill_account } } }],
    });
    const billId = bill.Bill.Id;
    db.prepare("UPDATE purchase_invoices SET qbo_bill_id = ?, pay_status = 'in QuickBooks', pay_note = NULL WHERE id = ?").run(billId, id);
    // The expense made when it was received IS this bill: link them so the import doesn't add it again.
    if (inv.expense_id) db.prepare('UPDATE expenses SET qbo_id = ? WHERE id = ?').run(`bill:${billId}`, inv.expense_id);
    return billId;
  } catch (e) {
    db.prepare('UPDATE purchase_invoices SET pay_note = ? WHERE id = ?').run(String(e.message).slice(0, 300), id);
    raiseAlert(db, { kind: 'qbo_sync', severity: 'warn', roles: 'owner,admin,accounting', link: `#/receiving/${id}`, dedupeHours: 24,
      title: `QuickBooks: supplier bill from ${inv.vendor || 'supplier'} didn't go through`, body: e.message });
    return null;
  }
}

/** Retry approved bills that didn't reach QuickBooks, and mark paid the ones QuickBooks shows as paid. */
export async function syncBills(db) {
  if (!qboConnected(db)) return { pushed: 0, paid: 0 };
  let pushed = 0, paid = 0;
  for (const r of db.prepare("SELECT id FROM purchase_invoices WHERE pay_status = 'approved' AND qbo_bill_id IS NULL LIMIT 50").all()) if (await pushBill(db, r.id)) pushed++;
  const open = db.prepare("SELECT id, qbo_bill_id FROM purchase_invoices WHERE pay_status = 'in QuickBooks' AND qbo_bill_id IS NOT NULL LIMIT 200").all();
  for (let i = 0; i < open.length; i += 50) {
    const part = open.slice(i, i + 50);
    const bills = (await qboQuery(db, `select Id, Balance from Bill where Id in (${part.map(p => `'${qstr(p.qbo_bill_id)}'`).join(',')})`)).Bill || [];
    for (const b of bills) {
      if (Number(b.Balance) === 0) {
        const p = part.find(x => String(x.qbo_bill_id) === String(b.Id));
        db.prepare("UPDATE purchase_invoices SET pay_status = 'paid', paid_at = ? WHERE id = ?").run(todayLocal(), p.id);
        paid++;
      }
    }
  }
  return { pushed, paid };
}

export function scheduleBillSync(db) {
  setInterval(() => { syncBills(db).catch(e => console.error('QuickBooks bills:', e.message)); }, 10 * 60e3).unref?.();
}

export function registerBillRoutes(r) {
  r('POST', '/api/receiving/:id/approve-bill', MANAGE, ({ db, params, body, user }) => approveBill(db, Number(params.id), user, { pay: body.paid_elsewhere ? false : true }));
  r('POST', '/api/bills/sync', [...new Set([...MANAGE, ...G.billing])], ({ db }) => syncBills(db));
  r('GET', '/api/bills', [...new Set([...MANAGE, ...G.billing])], ({ db }) => db.prepare(`SELECT id, vendor, invoice_number, invoice_date, due_date, total, pay_status, approved_by, approved_at, qbo_bill_id, paid_at, pay_note
    FROM purchase_invoices WHERE status = 'received' AND COALESCE(pay_status,'') <> '' ORDER BY CASE pay_status WHEN 'to approve' THEN 0 WHEN 'approved' THEN 1 WHEN 'in QuickBooks' THEN 2 ELSE 3 END, invoice_date DESC LIMIT 500`).all()
    .map(b => ({ ...b, qbo_link: b.qbo_bill_id ? billLink(db, b.qbo_bill_id) : null })));
  r('GET', '/api/qbo/accounts', [...new Set([...MANAGE, ...G.billing])], async ({ db }) => {
    if (!qboConnected(db)) return [];
    const r2 = await qboQuery(db, "select Id, Name, AccountType from Account where Active = true maxresults 1000");
    return (r2.Account || []).filter(a => ['Expense', 'Cost of Goods Sold', 'Other Expense'].includes(a.AccountType)).map(a => ({ id: a.Id, name: a.Name, type: a.AccountType }));
  });
}
