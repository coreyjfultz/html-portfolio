// Reports hub: ready-made table reports, grouped like the office is used to (sales & deals,
// accounting, payments, customers & subscriptions, operations, dashboards). Each report takes a
// date range (and an office when there are several) and returns columns + rows + totals, which
// the screen shows as a table and can download as CSV.
import { HttpError, round2, todayLocal } from './resources.js';
import { G } from '../public/js/schema.js';
import { agreementAudit } from './officetools.js';

const D = /^\d{4}-\d{2}-\d{2}$/;
const monthStart = () => `${todayLocal().slice(0, 7)}-01`;
const sum = (rows, k) => round2(rows.reduce((t, r) => t + (Number(r[k]) || 0), 0));

// office filter: by the customer's office
const officeWhere = (o, alias = 'c') => (o.office_id ? { sql: ` AND ${alias}.office_id = ?`, args: [o.office_id] } : { sql: '', args: [] });

/** key → { group, title, desc, roles, columns, run(db, o) → rows, totals? } */
export const REPORTS = {
  agreement_audit: {
    group: 'Customers & subscriptions', title: 'Agreement audit', desc: 'Alarm and fire monitoring customers with no signed agreement on file (signed here, or ticked “agreement on file”).', roles: 'salesOrBilling', noDates: true,
    columns: [['name', 'Customer'], ['type', 'Type'], ['phone', 'Phone'], ['email', 'Email'], ['account_number', 'Monitoring #'], ['systems', 'Monitored'], ['rmr', 'Monthly', 'money'], ['last_signed', 'Last signed anything', 'date']],
    run(db) { return agreementAudit(db).map(r => ({ ...r, last_signed: r.last_signed ? r.last_signed.slice(0, 10) : '' })); },
    totals: ['rmr'],
  },
  // ---------------------------------------------------------------- Sales & deals
  sales_by_person: {
    group: 'Sales & deals', title: 'Sales by salesperson', desc: 'Deals signed, one-time sales and new monthly revenue per salesperson.', roles: 'salesOrBilling',
    columns: [['salesperson', 'Salesperson'], ['deals', 'Deals', 'int'], ['sales', 'One-time sales', 'money'], ['rmr', 'New monthly', 'money'], ['avg', 'Average deal', 'money'], ['commission', 'Commission', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT COALESCE(u.name, p.sales_user, 'Unassigned') AS salesperson, COUNT(*) AS deals, ROUND(SUM(p.subtotal),2) AS sales, ROUND(SUM(p.monthly_amount),2) AS rmr,
          ROUND(AVG(p.subtotal),2) AS avg, ROUND(COALESCE(SUM((SELECT COALESCE(adjusted_amount, amount) FROM commissions k WHERE k.proposal_id = p.id AND k.status <> 'void')),0),2) AS commission
        FROM proposals p JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = p.salesperson_id
        WHERE p.status = 'signed' AND substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql} GROUP BY 1 ORDER BY sales DESC`).all(o.from, o.to, ...of.args);
    },
    totals: ['deals', 'sales', 'rmr', 'commission'],
  },
  deal_audit: {
    group: 'Sales & deals', title: 'Deal audit', desc: 'Every proposal created in the period: where it stands, deposit, install job and commission.', roles: 'salesOrBilling',
    columns: [['number', 'Proposal'], ['created', 'Created', 'date'], ['customer', 'Customer'], ['salesperson', 'Salesperson'], ['status', 'Status'], ['sent', 'Sent', 'date'], ['signed', 'Signed', 'date'],
      ['subtotal', 'Sale', 'money'], ['monthly', 'Monthly', 'money'], ['deposit', 'Deposit invoice'], ['install', 'Install job'], ['commission', 'Commission', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT p.id AS proposal_id, p.number, substr(p.created_at,1,10) AS created, c.name AS customer, COALESCE(u.name, p.sales_user, '') AS salesperson, p.status,
          substr(p.sent_at,1,10) AS sent, substr(p.signed_at,1,10) AS signed, p.subtotal, p.monthly_amount AS monthly,
          CASE WHEN i.id IS NULL THEN '' ELSE '#' || i.number || ' (' || i.status || ')' END AS deposit,
          CASE WHEN s.id IS NULL THEN '' ELSE 'SC-' || s.number || ' (' || s.status || ')' END AS install,
          (SELECT COALESCE(adjusted_amount, amount) FROM commissions k WHERE k.proposal_id = p.id AND k.status <> 'void') AS commission
        FROM proposals p JOIN customers c ON c.id = p.customer_id LEFT JOIN users u ON u.id = p.salesperson_id
        LEFT JOIN invoices i ON i.id = p.invoice_id LEFT JOIN service_calls s ON s.id = p.service_call_id
        WHERE substr(p.created_at,1,10) BETWEEN ? AND ?${of.sql} ORDER BY p.id DESC`).all(o.from, o.to, ...of.args);
    },
    totals: ['subtotal', 'monthly', 'commission'],
    link: r => `#/proposals/${r.proposal_id}`,
  },
  commission: {
    group: 'Sales & deals', title: 'Commission', desc: 'Commission lines by when the deal was signed. Adjust and pay them under Commissions & goals.', roles: 'billing', open: '#/commissions',
    columns: [['signed', 'Signed', 'date'], ['salesperson', 'Salesperson'], ['number', 'Proposal'], ['customer', 'Customer'], ['sale', 'Sale', 'money'], ['monthly', 'Monthly', 'money'], ['amount', 'Commission', 'money'], ['status', 'Status'], ['paid', 'Paid', 'date']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT substr(p.signed_at,1,10) AS signed, u.name AS salesperson, p.number, c.name AS customer, k.sale_amount AS sale, k.monthly_amount AS monthly,
          COALESCE(k.adjusted_amount, k.amount) AS amount, k.status, substr(k.paid_at,1,10) AS paid, p.id AS proposal_id
        FROM commissions k JOIN proposals p ON p.id = k.proposal_id JOIN users u ON u.id = k.user_id JOIN customers c ON c.id = p.customer_id
        WHERE substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql} ORDER BY p.signed_at DESC`).all(o.from, o.to, ...of.args);
    },
    totals: ['sale', 'monthly', 'amount'],
    link: r => `#/proposals/${r.proposal_id}`,
  },
  revenue: {
    group: 'Sales & deals', title: 'Revenue by month', desc: 'Invoiced (not drafts or voided), tax and what has been collected, by month.', roles: 'billing',
    columns: [['month', 'Month'], ['invoices', 'Invoices', 'int'], ['subtotal', 'Before tax', 'money'], ['tax', 'Tax', 'money'], ['total', 'Total', 'money'], ['collected', 'Collected in month', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      const inv = db.prepare(`SELECT substr(i.issue_date,1,7) AS month, COUNT(*) AS invoices, ROUND(SUM(i.subtotal),2) AS subtotal, ROUND(SUM(i.tax),2) AS tax, ROUND(SUM(i.total),2) AS total
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void') AND i.issue_date BETWEEN ? AND ?${of.sql} GROUP BY 1 ORDER BY 1`).all(o.from, o.to, ...of.args);
      const pay = Object.fromEntries(db.prepare(`SELECT substr(p.date,1,7) AS m, ROUND(SUM(p.amount),2) AS s FROM payments p JOIN customers c ON c.id = p.customer_id WHERE p.date BETWEEN ? AND ?${of.sql} GROUP BY 1`).all(o.from, o.to, ...of.args).map(r => [r.m, r.s]));
      return inv.map(r => ({ ...r, collected: pay[r.month] || 0 }));
    },
    totals: ['invoices', 'subtotal', 'tax', 'total', 'collected'],
  },

  // ---------------------------------------------------------------- Accounting
  invoice_register: {
    group: 'Accounting', title: 'Invoice register', desc: 'Every invoice issued in the period with tax, paid and balance.', roles: 'billing',
    columns: [['number', 'Invoice'], ['issue_date', 'Date', 'date'], ['customer', 'Customer'], ['kind', 'Kind'], ['status', 'Status'], ['subtotal', 'Before tax', 'money'], ['tax', 'Tax', 'money'], ['total', 'Total', 'money'], ['paid', 'Paid', 'money'], ['balance', 'Balance', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT i.id, i.number, i.issue_date, c.name AS customer, i.kind, i.status, i.subtotal, i.tax, i.total,
          ROUND(COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id),0),2) AS paid, COALESCE(i.credited,0) AS credited
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status <> 'draft' AND i.issue_date BETWEEN ? AND ?${of.sql} ORDER BY i.issue_date, i.id`).all(o.from, o.to, ...of.args)
        .map(r => ({ ...r, balance: r.status === 'void' ? 0 : round2(r.total - r.credited - r.paid) }));
    },
    totals: ['subtotal', 'tax', 'total', 'paid', 'balance'],
    link: r => `#/invoices/${r.id}`,
  },
  revenue_type: {
    group: 'Accounting', title: 'Revenue by type', desc: 'Monthly/recurring, installations, service and other — invoiced in the period.', roles: 'billing',
    columns: [['kind', 'Type'], ['invoices', 'Invoices', 'int'], ['subtotal', 'Before tax', 'money'], ['tax', 'Tax', 'money'], ['total', 'Total', 'money'], ['share', 'Share', 'pct']],
    run(db, o) {
      const of = officeWhere(o);
      const rows = db.prepare(`SELECT COALESCE(i.kind,'other') AS kind, COUNT(*) AS invoices, ROUND(SUM(i.subtotal),2) AS subtotal, ROUND(SUM(i.tax),2) AS tax, ROUND(SUM(i.total),2) AS total
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void') AND i.issue_date BETWEEN ? AND ?${of.sql} GROUP BY 1 ORDER BY total DESC`).all(o.from, o.to, ...of.args);
      const all = sum(rows, 'subtotal') || 1;
      return rows.map(r => ({ ...r, share: Math.round(r.subtotal / all * 100) }));
    },
    totals: ['invoices', 'subtotal', 'tax', 'total'],
  },
  sales_tax: {
    group: 'Accounting', title: 'Sales tax', desc: 'Taxable and non-taxable sales and tax charged, by month and rate. Use it to file your sales tax return.', roles: 'billing',
    columns: [['month', 'Month'], ['tax_rate', 'Rate %', 'num'], ['taxable', 'Taxable sales', 'money'], ['exempt', 'Non-taxable sales', 'money'], ['tax', 'Tax charged', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT substr(i.issue_date,1,7) AS month, COALESCE(i.tax_rate,0) AS tax_rate,
          ROUND(SUM((SELECT COALESCE(SUM(qty*unit_price),0) FROM invoice_items x WHERE x.invoice_id = i.id AND x.taxable = 1)),2) AS taxable,
          ROUND(SUM((SELECT COALESCE(SUM(qty*unit_price),0) FROM invoice_items x WHERE x.invoice_id = i.id AND COALESCE(x.taxable,0) = 0)),2) AS exempt,
          ROUND(SUM(i.tax),2) AS tax
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void') AND i.issue_date BETWEEN ? AND ?${of.sql} GROUP BY 1, 2 ORDER BY 1, 2`).all(o.from, o.to, ...of.args);
    },
    totals: ['taxable', 'exempt', 'tax'],
  },
  daily: {
    group: 'Accounting', title: 'Daily report', desc: 'Each day: invoiced, collected, jobs completed and new customers.', roles: 'billing',
    columns: [['day', 'Day', 'date'], ['invoiced', 'Invoiced', 'money'], ['collected', 'Collected', 'money'], ['jobs', 'Jobs completed', 'int'], ['new_customers', 'New customers', 'int'], ['deals', 'Deals signed', 'int']],
    run(db, o) {
      const of = officeWhere(o);
      const by = (sql, args = []) => Object.fromEntries(db.prepare(sql).all(o.from, o.to, ...args).map(r => [r.d, r.v]));
      const inv = by(`SELECT i.issue_date AS d, ROUND(SUM(i.total),2) AS v FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void') AND i.issue_date BETWEEN ? AND ?${of.sql} GROUP BY 1`, of.args);
      const pay = by(`SELECT p.date AS d, ROUND(SUM(p.amount),2) AS v FROM payments p JOIN customers c ON c.id = p.customer_id WHERE p.date BETWEEN ? AND ?${of.sql} GROUP BY 1`, of.args);
      const jobs = by(`SELECT substr(s.completed_at,1,10) AS d, COUNT(*) AS v FROM service_calls s JOIN customers c ON c.id = s.customer_id WHERE s.status = 'completed' AND substr(s.completed_at,1,10) BETWEEN ? AND ?${of.sql} GROUP BY 1`, of.args);
      const cust = by(`SELECT substr(c.created_at,1,10) AS d, COUNT(*) AS v FROM customers c WHERE substr(c.created_at,1,10) BETWEEN ? AND ?${of.sql} GROUP BY 1`, of.args);
      const deals = by(`SELECT substr(p.signed_at,1,10) AS d, COUNT(*) AS v FROM proposals p JOIN customers c ON c.id = p.customer_id WHERE p.status = 'signed' AND substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql} GROUP BY 1`, of.args);
      const days = [...new Set([inv, pay, jobs, cust, deals].flatMap(Object.keys))].sort().reverse();
      return days.map(d => ({ day: d, invoiced: inv[d] || 0, collected: pay[d] || 0, jobs: jobs[d] || 0, new_customers: cust[d] || 0, deals: deals[d] || 0 }));
    },
    totals: ['invoiced', 'collected', 'jobs', 'new_customers', 'deals'],
  },
  credit_memos: {
    group: 'Accounting', title: 'Credit memos', desc: 'Credits given to customers in the period, why, and how much is still unused.', roles: 'billing',
    columns: [['number', 'Credit'], ['date', 'Date', 'date'], ['customer', 'Customer'], ['reason', 'Reason'], ['created_by', 'Given by'], ['amount', 'Amount', 'money'], ['used', 'Used on invoices', 'money'], ['remaining', 'Unused', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT m.id, m.customer_id, m.number, m.date, c.name AS customer, m.reason, COALESCE(m.created_by,'') AS created_by, m.amount,
          ROUND(COALESCE((SELECT SUM(a.amount) FROM credit_applications a WHERE a.credit_id = m.id),0),2) AS used
        FROM credit_memos m JOIN customers c ON c.id = m.customer_id WHERE m.kind = 'credit' AND m.voided_at IS NULL AND m.date BETWEEN ? AND ?${of.sql} ORDER BY m.date, m.id`).all(o.from, o.to, ...of.args)
        .map(r => ({ ...r, remaining: round2(r.amount - r.used) }));
    },
    totals: ['amount', 'used', 'remaining'],
    link: r => `#/customers/${r.customer_id}?tab=billing`,
  },
  write_offs: {
    group: 'Accounting', title: 'Write-offs (bad debt)', desc: 'Invoice balances written off in the period, with the reason. Group by reason to see the totals.', roles: 'billing',
    columns: [['number', 'Write-off'], ['date', 'Date', 'date'], ['customer', 'Customer'], ['invoice', 'Invoice'], ['invoice_date', 'Invoice date', 'date'], ['reason', 'Reason'], ['created_by', 'By'], ['amount', 'Amount', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT m.number, m.date, c.name AS customer, i.id, COALESCE('#' || i.number, '') AS invoice, i.issue_date AS invoice_date, m.reason, COALESCE(m.created_by,'') AS created_by, m.amount
        FROM credit_memos m JOIN customers c ON c.id = m.customer_id LEFT JOIN invoices i ON i.id = m.invoice_id
        WHERE m.kind = 'write_off' AND m.voided_at IS NULL AND m.date BETWEEN ? AND ?${of.sql} ORDER BY m.date, m.id`).all(o.from, o.to, ...of.args);
    },
    totals: ['amount'],
    link: r => (r.id ? `#/invoices/${r.id}` : null),
  },
  late_fees: {
    group: 'Accounting', title: 'Late fees', desc: 'Late fees added in the period, and which were waived.', roles: 'billing',
    columns: [['charged_on', 'Date', 'date'], ['customer', 'Customer'], ['invoice', 'Invoice'], ['how', 'Added'], ['status', 'Status'], ['amount', 'Fee', 'money'], ['kept', 'Kept (not waived)', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT f.charged_on, c.name AS customer, i.id, '#' || i.number AS invoice, CASE WHEN f.auto = 1 THEN 'Automatically' ELSE COALESCE(f.created_by,'By hand') END AS how,
          CASE WHEN f.waived_at IS NOT NULL THEN 'Waived' || COALESCE(' by ' || f.waived_by, '') WHEN i.status = 'paid' THEN 'Paid' ELSE 'Owed' END AS status,
          f.amount, CASE WHEN f.waived_at IS NULL THEN f.amount ELSE 0 END AS kept
        FROM late_fees f JOIN invoices i ON i.id = f.invoice_id JOIN customers c ON c.id = i.customer_id WHERE f.charged_on BETWEEN ? AND ?${of.sql} ORDER BY f.charged_on, f.id`).all(o.from, o.to, ...of.args);
    },
    totals: ['amount', 'kept'],
    link: r => `#/invoices/${r.id}`,
  },
  voided: {
    group: 'Accounting', title: 'Voided invoices', desc: 'Invoices voided in the period (replaced or cancelled). Unpaid balances are better written off, which keeps the sale on record.', roles: 'billing',
    columns: [['number', 'Invoice'], ['issue_date', 'Issued', 'date'], ['customer', 'Customer'], ['total', 'Amount', 'money'], ['paid', 'Paid before void', 'money'], ['updated', 'Voided', 'date']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT i.id, i.number, i.issue_date, c.name AS customer, i.total, ROUND(COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id),0),2) AS paid, substr(i.updated_at,1,10) AS updated
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status = 'void' AND substr(i.updated_at,1,10) BETWEEN ? AND ?${of.sql} ORDER BY i.updated_at DESC`).all(o.from, o.to, ...of.args);
    },
    totals: ['total', 'paid'],
    link: r => `#/invoices/${r.id}`,
  },

  // ---------------------------------------------------------------- Payments & invoices
  cash_receipts: {
    group: 'Payments & invoices', title: 'Cash receipts / payment history', desc: 'Every payment received, with method and reference.', roles: 'billing',
    columns: [['date', 'Date', 'date'], ['customer', 'Customer'], ['invoice', 'Invoice'], ['method', 'Method'], ['reference', 'Reference / check #'], ['amount', 'Amount', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      const m = o.method ? ' AND p.method = ?' : '';
      return db.prepare(`SELECT p.date, c.name AS customer, CASE WHEN i.id IS NULL THEN '' ELSE '#' || i.number END AS invoice, p.method, COALESCE(p.reference,'') AS reference, p.amount, p.invoice_id
        FROM payments p JOIN customers c ON c.id = p.customer_id LEFT JOIN invoices i ON i.id = p.invoice_id
        WHERE p.date BETWEEN ? AND ?${of.sql}${m} ORDER BY p.date DESC, p.id DESC`).all(o.from, o.to, ...of.args, ...(m ? [o.method] : []));
    },
    totals: ['amount'],
    summary: rows => Object.entries(rows.reduce((a, r) => ({ ...a, [r.method]: round2((a[r.method] || 0) + r.amount) }), {})).map(([k, v]) => ({ label: k, value: v })),
    link: r => (r.invoice_id ? `#/invoices/${r.invoice_id}` : null),
  },
  deposit_slip: {
    group: 'Payments & invoices', title: 'Deposit slip (cash & checks)', desc: 'Cash and checks received, to take to the bank.', roles: 'billing',
    columns: [['date', 'Date', 'date'], ['customer', 'Customer'], ['method', 'Method'], ['reference', 'Check #'], ['amount', 'Amount', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT p.date, c.name AS customer, p.method, COALESCE(p.reference,'') AS reference, p.amount FROM payments p JOIN customers c ON c.id = p.customer_id
        WHERE p.method IN ('cash','check') AND p.date BETWEEN ? AND ?${of.sql} ORDER BY p.method, p.date, p.id`).all(o.from, o.to, ...of.args);
    },
    totals: ['amount'],
    summary: rows => ['cash', 'check'].map(k => ({ label: k === 'cash' ? 'Cash' : 'Checks', value: sum(rows.filter(r => r.method === k), 'amount') })),
  },
  declines: {
    group: 'Payments & invoices', title: 'Card & bank payment declines', desc: 'Online and saved-card/bank payments that failed.', roles: 'billing',
    columns: [['at', 'When', 'date'], ['invoice', 'Invoice'], ['customer', 'Customer'], ['reason', 'Reason']],
    run(db, o) {
      return db.prepare(`SELECT substr(a.created_at,1,16) AS at, CASE WHEN i.id IS NULL THEN '' ELSE '#' || i.number END AS invoice, COALESCE(c.name,'') AS customer, a.detail AS reason, i.id AS invoice_id
        FROM audit_log a LEFT JOIN invoices i ON i.id = a.record_id AND a.resource = 'invoices' LEFT JOIN customers c ON c.id = i.customer_id
        WHERE a.action IN ('payment failed', 'autopay failed', 'charge failed') AND substr(a.created_at,1,10) BETWEEN ? AND ? ORDER BY a.id DESC`).all(o.from, o.to);
    },
    link: r => (r.invoice_id ? `#/invoices/${r.invoice_id}` : null),
  },
  to_mail: {
    group: 'Payments & invoices', title: 'Invoices to print & mail', desc: 'Unpaid invoices for customers set to get mail, or with no email address.', roles: 'billing', noDates: true,
    columns: [['number', 'Invoice'], ['issue_date', 'Date', 'date'], ['customer', 'Customer'], ['address', 'Mailing address'], ['total', 'Total', 'money'], ['balance', 'Balance', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT i.id, i.number, i.issue_date, c.name AS customer, TRIM(COALESCE(c.billing_address,'') || ', ' || COALESCE(c.city,'') || ' ' || COALESCE(c.state,'') || ' ' || COALESCE(c.zip,''), ', ') AS address, i.total,
          ROUND(i.total - COALESCE(i.credited,0) - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id),0),2) AS balance
        FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status IN ('sent','overdue','partial') AND (COALESCE(c.email,'') = '' OR c.invoice_delivery IN ('mail','email and mail'))${of.sql} ORDER BY c.name`).all(...of.args).filter(r => r.balance > 0);
    },
    totals: ['balance'],
    link: r => `#/invoices/${r.id}`,
  },

  // ---------------------------------------------------------------- Customers & subscriptions
  active_customers: {
    group: 'Customers & subscriptions', title: 'Active customer list', desc: 'Active customers with their monthly revenue (RMR) and balance.', roles: 'billing', noDates: true,
    columns: [['name', 'Customer'], ['type', 'Type'], ['office', 'Office'], ['phone', 'Phone'], ['email', 'Email'], ['city', 'City'], ['mrr', 'Monthly', 'money'], ['balance', 'Balance', 'money'], ['since', 'Customer since', 'date']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT c.id, c.name, c.type, COALESCE(f.name,'') AS office, COALESCE(c.phone,'') AS phone, COALESCE(c.email,'') AS email, COALESCE(NULLIF(c.service_city,''), c.city, '') AS city,
          ROUND(COALESCE((SELECT SUM(r.amount) FROM recurring_charges r WHERE r.customer_id = c.id AND r.active = 1),0),2) AS mrr,
          ROUND(COALESCE((SELECT SUM(i.total - COALESCE(i.credited,0) - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id),0)) FROM invoices i WHERE i.customer_id = c.id AND i.status NOT IN ('draft','void','paid')),0),2) AS balance,
          substr(c.created_at,1,10) AS since
        FROM customers c LEFT JOIN offices f ON f.id = c.office_id WHERE c.status = 'active'${of.sql} ORDER BY c.name COLLATE NOCASE`).all(...of.args);
    },
    totals: ['mrr', 'balance'],
    link: r => `#/customers/${r.id}`,
  },
  subscriptions: {
    group: 'Customers & subscriptions', title: 'Subscriptions (recurring charges)', desc: 'Every active recurring charge: monitoring, service plans, inspections.', roles: 'billing', noDates: true,
    columns: [['customer', 'Customer'], ['description', 'Charge'], ['system_type', 'System'], ['frequency', 'How often'], ['amount', 'Amount', 'money'], ['monthly', 'Per month', 'money'], ['start_month', 'Since']],
    run(db, o) {
      const of = officeWhere(o);
      const per = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };
      return db.prepare(`SELECT c.id AS customer_id, c.name AS customer, r.description, COALESCE(r.system_type,'') AS system_type, COALESCE(r.frequency,'monthly') AS frequency, r.amount, COALESCE(r.start_month,'') AS start_month
        FROM recurring_charges r JOIN customers c ON c.id = r.customer_id WHERE r.active = 1${of.sql} ORDER BY c.name COLLATE NOCASE`).all(...of.args)
        .map(r => ({ ...r, monthly: round2(r.amount / (per[r.frequency] || 1)) }));
    },
    totals: ['amount', 'monthly'],
    link: r => `#/customers/${r.customer_id}?tab=billing`,
  },
  attrition: {
    group: 'Customers & subscriptions', title: 'Attrition & cancellations', desc: 'Customers marked lost or inactive in the period, with the monthly revenue lost.', roles: 'billing',
    columns: [['date', 'Date', 'date'], ['customer', 'Customer'], ['change', 'Change'], ['reason', 'Reason'], ['by', 'By'], ['mrr', 'Monthly (inactive charges)', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT substr(l.created_at,1,10) AS date, c.id AS customer_id, c.name AS customer, COALESCE(l.from_stage,'') || ' → ' || l.to_stage AS change, COALESCE(l.reason,'') AS reason, COALESCE(l.user_name,'') AS by,
          ROUND(COALESCE((SELECT SUM(r.amount) FROM recurring_charges r WHERE r.customer_id = c.id AND r.active = 0),0),2) AS mrr
        FROM customer_stage_log l JOIN customers c ON c.id = l.customer_id WHERE l.to_stage = 'lost' AND substr(l.created_at,1,10) BETWEEN ? AND ?${of.sql}
        UNION ALL
        SELECT substr(c.updated_at,1,10), c.id, c.name, 'status → inactive', '', '', ROUND(COALESCE((SELECT SUM(r.amount) FROM recurring_charges r WHERE r.customer_id = c.id AND r.active = 0),0),2)
        FROM customers c WHERE c.status = 'inactive' AND c.stage <> 'lost' AND substr(c.updated_at,1,10) BETWEEN ? AND ?${of.sql}
        ORDER BY 1 DESC`).all(o.from, o.to, ...of.args, o.from, o.to, ...of.args);
    },
    totals: ['mrr'],
    link: r => `#/customers/${r.customer_id}`,
  },
  new_customers: {
    group: 'Customers & subscriptions', title: 'New customers', desc: 'Customers added in the period and where they came from.', roles: 'salesOrBilling',
    columns: [['since', 'Added', 'date'], ['name', 'Customer'], ['type', 'Type'], ['stage', 'Stage'], ['lead_source', 'Lead source'], ['office', 'Office']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT c.id, substr(c.created_at,1,10) AS since, c.name, c.type, c.stage, COALESCE(c.lead_source,'') AS lead_source, COALESCE(f.name,'') AS office
        FROM customers c LEFT JOIN offices f ON f.id = c.office_id WHERE substr(c.created_at,1,10) BETWEEN ? AND ?${of.sql} ORDER BY c.created_at DESC`).all(o.from, o.to, ...of.args);
    },
    link: r => `#/customers/${r.id}`,
  },

  // ---------------------------------------------------------------- Operations & communications
  missing_contact: {
    group: 'Operations & communications', title: 'Missing emails / phones', desc: 'Active customers we can’t email or text (invoices go by mail, no reminders).', roles: 'billing', noDates: true,
    columns: [['name', 'Customer'], ['type', 'Type'], ['phone', 'Phone'], ['email', 'Email'], ['missing', 'Missing']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT c.id, c.name, c.type, COALESCE(c.phone,'') AS phone, COALESCE(c.email,'') AS email,
          CASE WHEN COALESCE(c.email,'') = '' AND COALESCE(c.phone,'') = '' THEN 'email and phone' WHEN COALESCE(c.email,'') = '' THEN 'email' ELSE 'phone' END AS missing
        FROM customers c WHERE c.status = 'active' AND (COALESCE(c.email,'') = '' OR COALESCE(c.phone,'') = '')${of.sql} ORDER BY c.name COLLATE NOCASE`).all(...of.args);
    },
    link: r => `#/customers/${r.id}`,
  },
  failed_messages: {
    group: 'Operations & communications', title: 'Failed emails & texts', desc: 'Messages that could not be sent or were not delivered, and why.', roles: 'staff',
    columns: [['at', 'When', 'date'], ['channel', 'Type'], ['to', 'To'], ['customer', 'Customer'], ['subject', 'About'], ['status', 'Status'], ['error', 'Reason']],
    run(db, o) {
      return db.prepare(`SELECT substr(n.created_at,1,16) AS at, n.channel, COALESCE(n.to_addr,'') AS "to", COALESCE(c.name,'') AS customer, c.id AS customer_id, COALESCE(n.subject, substr(n.body,1,60)) AS subject, n.status, COALESCE(n.error,'') AS error
        FROM notifications n LEFT JOIN customers c ON c.id = n.customer_id WHERE n.status IN ('failed','undelivered') AND substr(n.created_at,1,10) BETWEEN ? AND ? ORDER BY n.id DESC LIMIT 2000`).all(o.from, o.to);
    },
    link: r => (r.customer_id ? `#/customers/${r.customer_id}?tab=messages` : null),
  },
  equipment_usage: {
    group: 'Operations & communications', title: 'Equipment usage', desc: 'Parts and equipment used on jobs, by item.', roles: 'billing',
    columns: [['item', 'Item'], ['sku', 'SKU'], ['jobs', 'Jobs', 'int'], ['qty', 'Qty used', 'num'], ['cost', 'Cost', 'money'], ['billed', 'Billed', 'money']],
    run(db, o) {
      const of = officeWhere(o);
      return db.prepare(`SELECT i.id, i.name AS item, COALESCE(i.sku,'') AS sku, COUNT(DISTINCT p.service_call_id) AS jobs, SUM(p.qty) AS qty,
          ROUND(SUM(p.qty * COALESCE(p.unit_cost, i.unit_cost, 0)),2) AS cost, ROUND(SUM(p.qty * COALESCE(p.unit_price,0)),2) AS billed
        FROM service_call_parts p JOIN inventory_items i ON i.id = p.item_id JOIN service_calls s ON s.id = p.service_call_id JOIN customers c ON c.id = s.customer_id
        WHERE substr(COALESCE(s.completed_at, s.scheduled_start, p.created_at),1,10) BETWEEN ? AND ?${of.sql} GROUP BY i.id ORDER BY cost DESC`).all(o.from, o.to, ...of.args);
    },
    totals: ['jobs', 'qty', 'cost', 'billed'],
    link: r => `#/inventory/${r.id}`,
  },
  stock_by_place: {
    group: 'Operations & communications', title: 'Stock by office / warehouse', desc: 'Units and value at each office, warehouse and truck.', roles: 'billing', noDates: true,
    columns: [['place', 'Where'], ['kind', 'Kind'], ['items', 'Items', 'int'], ['units', 'Units', 'num'], ['value', 'Value at cost', 'money']],
    run(db) {
      return db.prepare(`SELECT s.location_id, CASE WHEN s.location_id > 0 THEN 'truck' ELSE 'office / warehouse' END AS kind,
          COUNT(*) AS items, SUM(s.qty) AS units, ROUND(SUM(s.qty * COALESCE(i.unit_cost,0)),2) AS value
        FROM stock s JOIN inventory_items i ON i.id = s.item_id WHERE s.qty <> 0 GROUP BY s.location_id ORDER BY s.location_id <= 0 DESC, value DESC`).all()
        .map(r => ({ ...r, place: r.location_id === 0 ? (db.prepare('SELECT name FROM offices WHERE main_stock = 1').get()?.name || 'Warehouse') : r.location_id < 0 ? db.prepare('SELECT name FROM offices WHERE id = ?').get(-r.location_id)?.name || 'Office' : db.prepare('SELECT unit_name FROM vehicles WHERE id = ?').get(r.location_id)?.unit_name || 'Truck' }));
    },
    totals: ['units', 'value'],
  },

  // ---------------------------------------------------------------- Dashboards
  snapshot: {
    group: 'Dashboards', title: 'Snapshot', desc: 'The period at a glance: new customers, deals, sales, new monthly revenue, invoiced, collected, jobs and what’s owed.', roles: 'billing',
    columns: [['measure', 'Measure'], ['value', 'Value']],
    run(db, o) {
      const of = officeWhere(o);
      const one = (sql, args = []) => db.prepare(sql).get(...args)?.v || 0;
      const range = [o.from, o.to];
      const m = v => `$${Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      return [
        ['New customers', one(`SELECT COUNT(*) AS v FROM customers c WHERE substr(c.created_at,1,10) BETWEEN ? AND ?${of.sql}`, [...range, ...of.args])],
        ['Deals signed', one(`SELECT COUNT(*) AS v FROM proposals p JOIN customers c ON c.id = p.customer_id WHERE p.status = 'signed' AND substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql}`, [...range, ...of.args])],
        ['One-time sales signed', m(one(`SELECT SUM(p.subtotal) AS v FROM proposals p JOIN customers c ON c.id = p.customer_id WHERE p.status = 'signed' AND substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql}`, [...range, ...of.args]))],
        ['New monthly revenue signed', m(one(`SELECT SUM(p.monthly_amount) AS v FROM proposals p JOIN customers c ON c.id = p.customer_id WHERE p.status = 'signed' AND substr(p.signed_at,1,10) BETWEEN ? AND ?${of.sql}`, [...range, ...of.args]))],
        ['Invoiced', m(one(`SELECT SUM(i.total) AS v FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void') AND i.issue_date BETWEEN ? AND ?${of.sql}`, [...range, ...of.args]))],
        ['Collected', m(one(`SELECT SUM(p.amount) AS v FROM payments p JOIN customers c ON c.id = p.customer_id WHERE p.date BETWEEN ? AND ?${of.sql}`, [...range, ...of.args]))],
        ['Jobs completed', one(`SELECT COUNT(*) AS v FROM service_calls s JOIN customers c ON c.id = s.customer_id WHERE s.status = 'completed' AND substr(s.completed_at,1,10) BETWEEN ? AND ?${of.sql}`, [...range, ...of.args])],
        ['Open jobs now', one(`SELECT COUNT(*) AS v FROM service_calls s JOIN customers c ON c.id = s.customer_id WHERE s.status IN ('new','scheduled','in progress','on hold')${of.sql}`, of.args)],
        ['Active customers now', one(`SELECT COUNT(*) AS v FROM customers c WHERE c.status = 'active'${of.sql}`, of.args)],
        ['Monthly recurring revenue now', m(one(`SELECT SUM(r.amount) AS v FROM recurring_charges r JOIN customers c ON c.id = r.customer_id WHERE r.active = 1${of.sql}`, of.args))],
        ['Owed to us now (A/R)', m(one(`SELECT SUM(i.total - COALESCE(i.credited,0) - COALESCE((SELECT SUM(amount) FROM payments p WHERE p.invoice_id = i.id),0)) AS v FROM invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status NOT IN ('draft','void','paid')${of.sql}`, of.args))],
      ].map(([measure, value]) => ({ measure, value }));
    },
  },
};

// Reports that already have their own screen, shown in the hub next to the table reports.
export const LINKS = [
  { group: 'Accounting', title: 'Aging (who owes what)', desc: 'Unpaid invoices by how overdue they are.', href: '#/reports?tab=aging', roles: 'billing' },
  { group: 'Accounting', title: 'Profit & loss', desc: 'Income, costs and profit by month.', href: '#/reports?tab=pnl', roles: 'billing' },
  { group: 'Accounting', title: 'General ledger (money in & out)', desc: 'Invoices, payments and expenses together.', href: '#/money', roles: 'billing' },
  { group: 'Accounting', title: 'Budget vs actual', desc: 'Planned against real income and spending.', href: '#/budget', roles: 'billing' },
  { group: 'Accounting', title: 'Profit by category', desc: 'Which kinds of jobs make money, job by job.', href: '#/profit', roles: 'billing' },
  { group: 'Payments & invoices', title: 'Invoices', desc: 'All invoices with filters.', href: '#/invoices', roles: 'billing' },
  { group: 'Payments & invoices', title: 'Payments', desc: 'All payments with filters.', href: '#/payments', roles: 'billing' },
  { group: 'Customers & subscriptions', title: 'Master customer list (CSV)', desc: 'Every customer with every field, for spreadsheets.', href: '/api/export/customers', roles: 'billing', download: true },
  { group: 'Customers & subscriptions', title: 'Customer segments', desc: 'Residential vs commercial, by system type.', href: '#/reports?tab=segments', roles: 'billing' },
  { group: 'Operations & communications', title: 'Technician time tracking', desc: 'Clock in/out and hours by person.', href: '#/timeclock', roles: 'timesheets' },
  { group: 'Operations & communications', title: 'Technician workload', desc: 'Jobs and hours by technician.', href: '#/reports?tab=techs', roles: 'billing' },
  { group: 'Operations & communications', title: 'Jobs report', desc: 'Completed jobs, hours and revenue.', href: '#/reports?tab=jobs', roles: 'billing' },
  { group: 'Operations & communications', title: 'Customer ratings', desc: 'Survey scores by technician.', href: '#/ratings', roles: 'manage' },
  { group: 'Dashboards', title: 'Sales goals', desc: 'Each salesperson against their monthly base.', href: '#/commissions?tab=goals', roles: 'salesOrBilling' },
];
export const GROUPS = ['Sales & deals', 'Accounting', 'Payments & invoices', 'Customers & subscriptions', 'Operations & communications', 'Dashboards'];

const allowed = (roles, user) => (G[roles] || []).includes(user.role);

export function runReport(db, key, query, user) {
  const def = REPORTS[key];
  if (!def) throw new HttpError(404, 'No such report');
  if (!allowed(def.roles, user)) throw new HttpError(403, 'Not allowed');
  const o = {
    from: D.test(query.from || '') ? query.from : monthStart(), to: D.test(query.to || '') ? query.to : todayLocal().slice(0, 10),
    office_id: Number(query.office_id) || null, method: /^[a-z]{2,12}$/.test(query.method || '') ? query.method : null,
  };
  const rows = def.run(db, o);
  const totals = def.totals ? Object.fromEntries(def.totals.map(k => [k, sum(rows, k)])) : null;
  return { key, title: def.title, desc: def.desc, group: def.group, no_dates: !!def.noDates, open: def.open || null, from: o.from, to: o.to,
    columns: def.columns.map(([k, label, type]) => ({ key: k, label, type: type || 'text' })), rows: rows.map(r => ({ ...r, _link: def.link?.(r) || null })), totals, summary: def.summary?.(rows) || null };
}

export function registerReportHubRoutes(r) {
  r('GET', '/api/reports/hub', G.staff, ({ user }) => ({
    groups: GROUPS,
    reports: [...Object.entries(REPORTS).filter(([, d]) => allowed(d.roles, user)).map(([key, d]) => ({ key, group: d.group, title: d.title, desc: d.desc })),
      ...LINKS.filter(l => allowed(l.roles, user)).map(l => ({ ...l, key: null }))],
  }));
  r('GET', '/api/reports/run/:key', G.staff, ({ db, params, query, user }) => runReport(db, params.key, query, user));
}
