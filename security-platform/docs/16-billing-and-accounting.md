# 16 — Billing and accounting

This guide covers invoices (one-off, from jobs and monthly), payments (cash, check, card, bank ACH), online payments through Stripe, expenses, the reports, and QuickBooks / other accounting software. These areas are for **owners, administrators and accounting** (and custom roles with *Billing & accounting*).

---

## Invoices

**Menu → Invoices.** Filter by status (draft, sent, partial, paid, void, **overdue**), kind, customer and date.

### Kinds

| Kind | Comes from |
|---|---|
| **Monthly** | **Run monthly billing**: every recurring charge due that month (monitoring, service plans), whether billed monthly, quarterly, every 6 months or yearly. |
| **Service** | A completed service call (**Create invoice** on the job). |
| **Installation** | Installs, and **deposit invoices** created automatically when a proposal is signed. |
| **Other** | Anything else (**+ New invoice**). |

### Statuses

**Draft** (not sent yet) → **Sent** → **Partial** (some paid) → **Paid**. **Void** cancels an invoice but keeps it on record (**Restore (un-void)** if done by mistake). An invoice past its due date with a balance shows as **overdue**.

### Creating and editing

- **+ New invoice:** customer, kind, issue date, due date (issue date + *Payment terms* from Settings), tax rate (from Settings; 0 for tax-exempt customers), notes (printed).
- **+ Line item:** description, quantity, unit price, taxable. Pick an inventory item to fill in its description and sell price.
- **From a job:** on a completed service call → **Create invoice** adds labor (hours × rate if billable) and parts, and prints the customer's signature.
- **Edit details** changes dates, notes and tax; lines can be edited until the invoice is paid.
- **Print / PDF** opens a clean invoice with your logo, company details, the *invoice footer* (payment instructions) and, for job invoices, the work performed and signature. Use the browser's *Save as PDF* to keep a file.
- **Mark sent** (or **Mark drafts sent** for many) when you've delivered it.
- **Delivering invoices:** with Stripe connected, **Get paid online → Send a "Pay now" link** emails the customer the amount due and a secure payment link; otherwise use **Print / PDF** and send the file. Portal customers see every invoice in the portal.

Invoice numbers continue from *Next invoice #* in Settings.

### Monthly billing

Once a month (the dashboard reminds you): **Invoices → Run monthly billing**.

1. Choose the **billing period** (month).
2. The list shows every customer with a recurring charge **due that month** and what they'll be billed (charges are summed per customer, with tax where marked taxable). Charges billed less often are marked, e.g. *"Cloud storage (quarterly)"*; on the invoice the line says what it covers, e.g. *"Cloud storage — January 2026 to March 2026 (3 months × $15.00)"*.
3. Optionally tick **Create as drafts for review** to check them before sending.
4. **Create invoices.** Customers already billed for that month are skipped, so running it twice doesn't double-bill.
5. If drafts: review, then **Mark drafts sent** (or send each).

**How often each charge is billed.** Each recurring charge has a **monthly rate** and a frequency ([12](12-customers-and-sales.md#recurring-charges-monthly-quarterly-every-6-months-yearly)):

| Billed | Invoiced in | Amount on the invoice |
|---|---|---|
| Monthly | every month | the monthly rate |
| Every 3 months (quarterly) | the *first billed* month, then every 3 months | 3 × the monthly rate |
| Every 6 months | the *first billed* month, then every 6 months | 6 × the monthly rate |
| Yearly | the *first billed* month each year | 12 × the monthly rate |

In the months between, the charge is skipped (a customer with only a yearly charge doesn't appear). The invoice line says which months it covers. Billing is **in advance**: the January quarterly invoice covers January to March. To change when a quarterly or yearly customer is billed, change *First billed in*. Monthly recurring revenue on the reports always uses the monthly rate, whatever the frequency.

### Automatic billing and autopay

**Settings → Automatic billing & booking** (owner/administrators). Off until you turn it on. **Leave it off while another system (e.g. WorkHorse) is still billing the same customers**, or they'd be billed twice.

When it's on, every day after the hour you choose:

1. **Invoices are created ahead of time**: *N* days before the 1st of the month they're for (the default, e.g. 10 days, or the charge's own **Invoice this many days before the month**), due on the 1st. Same rules as the monthly run: one invoice per customer per month, quarterly/yearly charges only in their months, never twice.
2. **They go out**: by email with a **Pay now** link, or — for customers on **autopay** — a notice that the card or bank on file will be charged on the due date. Customers whose **Invoice delivery** is *mail* (or *email and mail*) go on **Reports → Invoices to print & mail**.
3. **Autopay customers are charged on the due date** (saved card or bank account through Stripe). A bank (ACH) payment takes 3–5 days to clear and is recorded when it does.
4. **Declines are retried** after the days you set (e.g. *3,7* = 3 and 7 days after the first decline). Each time, the customer gets an email and text with a link to update their card in the portal, the office gets an alert, and it shows in the *Card & bank payment declines* report. After the last retry the alert says to call them.
5. **The office gets a summary email**: invoices created, collected, declined.

On the customer (Edit → Billing): tick **Autopay** and choose **Invoice delivery** (email, mail, email and mail). Autopay needs a saved card or bank account: add one from the customer's Billing tab, or the customer adds it in the portal.

**Preview** on the settings page shows exactly what today's run would create and charge, without doing it; **Run now** runs it immediately (once on). **Autopay history** lists every attempt. The wording of the notices is under **Settings → Message templates** (*Invoice*, *New invoice (autopay customers)*, *Autopay declined*).

Imported from WorkHorse: each subscription keeps its *days in advance*, customers on *Auto Draft* are set to autopay, and *mail* delivery is kept. Saved cards can't come across by file: they move from WorkHorse's card processor to Stripe (arranged with both), or customers add their card once in the portal.

Without automatic billing, creating invoices doesn't email them by itself. To deliver them: with Stripe connected, send each customer a **Pay now** link (**Get paid online → Send a "Pay now" link**) — the email contains the invoice amount and a secure payment page; or **Print / PDF** and mail or email the file yourself. Customers using the portal also see new invoices there.

---

## Payments

**Record payment** on an invoice:

| Field | Notes |
|---|---|
| Amount | Defaults to the balance; less is a partial payment. |
| **Method** | Cash, Check, Credit card, Bank ACH, Other. |
| Date, reference | Check #, last 4 digits, transaction ID… |

The invoice status updates (Partial / Paid). Every payment is listed under **Menu → Payments**, and on the customer's Billing tab. Payments can be edited (**Edit**) or removed if entered by mistake.

Cash and checks are simply recorded. Card and ACH payments are recorded **automatically** when paid online.

### Online payments with Stripe

With Stripe connected ([20](20-integrations.md#stripe-card-and-bank-payments)), each unpaid invoice has **Get paid online ▾**:

| Option | What happens |
|---|---|
| **Send a "Pay now" link** | Emails the customer a secure Stripe payment page for the balance (card, or bank ACH if enabled). |
| **Copy link** | Copy the same link to send by text or paste anywhere. |
| **Charge a saved payment method** | If the customer saved a card or bank account (in the portal, or by ticking *save* when paying), **Charge $… now** charges it on the spot, e.g. after a phone call. |

When the customer pays, Stripe tells Covenant Systems (webhook) and the payment is recorded on the invoice with the method and Stripe reference. ACH payments take a few days to clear; they're recorded when Stripe confirms them.

Card and bank numbers are **never stored in Covenant Systems**; they stay with Stripe. Stripe's fees are about 2.9% + 30¢ per card payment and 0.8% (capped at $5) for ACH; check Stripe's current pricing.

Customers can also pay from the **customer portal**, and save or change their payment method there ([12](12-customers-and-sales.md#the-customer-portal)).

---

## Credits and write-offs

A **credit memo** takes money off what a customer owes without a payment: a service issue, a billing error, a referral reward, an overpayment. A **write-off** closes a balance the customer won't pay (bad debt). Neither is a payment, so cash reports and deposit slips are unaffected; the original sale still counts in revenue.

### Giving a credit

From the customer's **Billing** tab (**Credits & write-offs → + Give credit**) or from an invoice (**Credits & collections → Give credit**):

| Field | Notes |
|---|---|
| Credit amount | From an invoice it defaults to that invoice's balance. |
| Reason | Pick one of your reasons or type another. Shows on the customer's statement. |
| Date, notes | Notes are for the office only. |

Each credit gets a number (**CM-1001**, **CM-1002**…). It's used straight away:

1. On the invoice it was given from, if any.
2. Then on the customer's **oldest open invoices**.
3. Anything left stays **on the account** and is used on their next invoice as soon as it's sent (monthly billing, automatic billing and **Send drafts** all do this). The Billing tab shows **$… credit available**; the portal shows it to the customer.

Untick *Use credits automatically* (**Settings → Payments**) to decide yourself: then **Use…** on a credit picks the invoice and amount, and **Use credit on open invoices** applies everything left.

On an invoice, credits show as a **Credits −$…** line above the balance (on the PDF and in the portal too). **✕** next to a credit on the invoice takes it off that invoice and puts it back on the account. **Void** on the Billing tab cancels a credit completely: it comes off every invoice it was used on, and those invoices are owed again.

### Writing off an invoice

On an unpaid invoice: **Credits & collections → Write off**. Choose the amount (the whole balance, or less to leave part owed) and a reason. The write-off (**WO-1003**…) closes the invoice; it shows **Paid** with a Credits line. Voiding the write-off makes it owed again. Voiding the invoice cancels its write-offs and puts any credits used on it back on the account.

Use a write-off, not **Void invoice**, for money you won't collect: the sale stays on record, and the **Write-offs (bad debt)** report totals them by reason for your accountant.

### In QuickBooks

With QuickBooks connected, each credit and write-off is sent as a **credit memo** (same number) and linked to the invoices it was used on, so balances match in both systems. Voiding one here deletes it in QuickBooks. Write-offs can post to their own item (**Accounting → Post write-offs (bad debt) to**), for example a *Bad debt* item tied to an expense account. Ask your accountant.

---

## Late fees and past-due reminders

Both are **off** until you turn them on in **Settings → Payments**. They run once a day (after 8 am by default) with automatic billing.

### Late fees

When an invoice is still unpaid a set number of days after it's due (the **grace period**, 10 days by default), a **Late fee** line is added to that invoice: a percentage of what's past due (1.5%, at least $5) or a flat amount. The line reads e.g. *Late fee — Dec 10, 2026 (1.5% of $420.00 past due)*, isn't taxed, and shows on the invoice, in the portal and in QuickBooks.

| Setting | Default | |
|---|---|---|
| Fee | percentage | Percentage of the balance, or a flat amount. |
| Percentage / minimum / flat fee | 1.5% / $5 / $10 | |
| Grace period | 10 days after the due date | |
| How often | each month | Again each month it stays unpaid, or once per invoice. |
| At most | 3 fees per invoice | |
| Only when at least this much is owed | $10 | Small balances are left alone. |

On the invoice (**Credits & collections**): **Waive** takes a fee off (with an optional reason); **Add late fee** adds one by hand. The **Late fees** report lists every fee and which were waived. Tick **No late fees or past-due reminders for this customer** on a customer (Edit) to leave them out, e.g. a city account with long payment terms.

Check your state's rules on late fees and put your fee in your terms and on your invoices.

### Past-due reminders

On the days you choose after the due date (**3, 15 and 30** by default), the customer gets **one** email, and a text if they allow texts, listing **everything** they have past due, with a link to pay (a Stripe link for a single invoice, otherwise the portal). Each invoice is reminded once per stage. Autopay customers aren't reminded while autopay is still retrying the card.

**Send reminder** on an overdue invoice sends one now. The invoice shows which reminders went out and when. The wording is in **Settings → Message templates → Past-due reminder**.

### What would happen today

**Settings → Payments → What would happen today → Preview** lists the late fees and reminders today's run would make, without sending anything. **Run now** (owner/admin) runs it immediately. After each run the office email gets a summary.

---

## Statements

A **statement** is the customer's account for a period: the **balance forward**, every invoice, payment, credit and write-off with a running balance, then what's still **open**, how many days late each is, and **aging** (current, 1–30, 31–60, 61–90, over 90). It's a PDF with your logo and a pay-online link.

- **One customer:** Billing tab → **Statement**. Pick the dates (*Last month*, *This month*, *Last 90 days*, *This year*), see the totals and the PDF, then **Download PDF** or **Email** it.
- **Many customers:** **Menu → Billing → Statements**. Choose the period; everyone who owes at least the minimum at the end of it is listed with what's past due. Tick who gets one and **Send statements**: customers with an email get it emailed (PDF attached); customers set to get mail, or with no email, are listed for you to print. **Sent** lists every statement with its PDF and **Email** to send it again.
- **Automatically:** turn on **Email statements automatically each month** (**Settings → Payments → Statements**). On the day you choose (the 1st by default) statements for the month before go to everyone who owes at least the minimum.
- **Portal:** customers can download their own statement (the last 3 months) from **Invoices → Statement (PDF)**.

The email wording is **Settings → Message templates → Account statement**. A message for every statement (e.g. *Thank you for your business!*) can be set in **Settings → Payments**.

---

## Expenses

**Menu → Expenses → + Expense:** date, **category** (Parts & equipment, Fuel, Vehicle maintenance, Payroll, Subcontractors, Tools, Insurance, Rent & utilities, Phone & software, Monitoring center fees, Marketing, Office supplies, Licenses & permits, Other), vendor, description, amount, **paid with** (card, check, ACH, cash, other), and optionally the **vehicle**, **technician** or **service call** it belongs to. Receiving a supplier invoice adds its expense automatically ([15](15-inventory-trucks-and-fleet.md#receiving-supplier-invoices)). Expenses tied to a job count against that job's profit; vehicle expenses show on the vehicle.

Each expense shows where it came from: **Entered here**, **Supplier invoice** (made when a supplier invoice is received, with a link to it), or **QuickBooks** (imported, [below](#expenses-from-quickbooks)). *✓ in QuickBooks* means the same cost was also found in QuickBooks and is counted once.

---

## Money in & out

**Menu → Money in & out:** invoices (money in) and expenses (money out) in one list for any dates, with totals and the difference. Filter **Money in** / **Money out**, and expenses by where they came from (entered here, supplier invoices, QuickBooks).

- An invoice shows what's **still owed**.
- A **received supplier invoice** is its own item: **▸ N items received** opens the parts that went into stock (part #, item, quantity, cost), each linked to the inventory item.
- An expense from QuickBooks shows its QuickBooks account.

---

## Budget

**Menu → Budget** (owners, administrators, accounting). Plan what the company expects to bring in and spend each month, then see how it's going.

**Set the budget** (per year): a row per line, a column per month.

- **Income:** Recurring (monitoring & service plans), Installations, Service & repair, Other income (by the *kind* of invoice).
- **Spending:** one row per expense category.
- Type each month, or type a yearly amount in the **Year** box to spread it evenly over 12 months.
- **Start from last year's actual numbers…** fills every line from last year, adjusted by a percent you choose (e.g. +5%). Then change what you need and **Save budget**.

**Budget vs actual:** for **this month**, **a month**, **this quarter**, **year to date** or the **full year**:

- Income, spending and profit: actual against budget, with the difference.
- Every line: budget, actual, difference and a progress bar. Income **ahead** of budget and spending **under** budget show green; income **behind** and spending **over** show red.
- *Actual* income is invoiced sales (sent, partly paid, paid); *actual* spending is expenses by category, including supplier invoices and expenses from QuickBooks.

**Projection** (tab): where the year is heading. Finished months are what happened; the rest follow the last 3 months' pace, shaped by last year's seasons; monitoring income uses today's monthly total; signed work not yet installed is added. Shows the projected year for every line against the budget, flags lines **heading over** (spending) or **behind** (income), and spending **on pace to go over this month** (e.g. 85% of the fuel budget used with 60% of the month gone). **Use this projection as the budget…** fills the budget from it.

**Actual numbers from QuickBooks:** after pulling your history (below), choose **Actual numbers from: QuickBooks** on the Budget page, and *Start from last year's actual numbers* can use QuickBooks' numbers, so the budget and projection work from your real history, including years before the company used this app.

The **Budget this month** dashboard card (accounting and owner dashboards by default) shows income, spending and profit against the budget, and which categories are over.

---

## Profit by category

**Menu → Profit by category** (owners, administrators, accounting). What each kind of work really made, from every finished job's **direct costs** (crew time, materials at cost, truck, other job costs) against what it **billed** ([13](13-service-calls-and-scheduling.md#job-cost-what-the-job-really-cost)).

- **Group by** kind of work (cameras, alarm, fire alarm, sprinkler, extinguisher, access control…), job type (installation, service, inspection…), **technician** (a crew's job is shared by each person's hours) or customer type. Pick the dates (this month, last month, last 3 months, year to date, last 12 months).
- Each line: jobs, billed, labor, materials, truck, other, **profit**, **margin** (green at or above the target, amber below, red for a loss), how many jobs **lost money** or came in **under the target**.
- **+ Monitoring:** monitoring and service-plan income (monthly invoices) is shown **separately**, counted toward its category by each plan's *Category* (on the customer's recurring charges), and included in the category's **Total** for the month or year.
- Tap a line to list its jobs; tap a job for its cost breakdown.
- **Shop & unassigned time:** clock time not spent on a job or driving to one, per person, with its cost. It isn't charged to any category.
- **Overhead:** spending not tied to a job (rent, insurance, phones…). Parts, fuel, vehicle repairs and payroll are shown but **not added again**: they're already counted in jobs (parts when used, the truck cost per mile, labor and shop time).
- **Operating profit (estimate)** = profit on jobs + monitoring − shop time − overhead.

**Settings → Tracking & maps → Job costs:** target margin (default 30%), average truck MPG (each vehicle can have its own), wear & tear per mile (default $0.25), and the gas price: set it yourself, or the **weekly published average** from the U.S. Energy Information Administration for your region (free API key from eia.gov/opendata; updated daily).

---

## Reports

**Menu → Insights → Reports** opens the **reports hub**: every report, grouped, with a **Find a report** box. Each table report has **From / To** dates (with *This month*, *Last month*, *This year*, *Last 12 months*), an **office** filter when you have more than one office, **Print** and **Download CSV**. Click a row to open the invoice, customer or proposal.

| Group | Reports |
|---|---|
| **Sales & deals** | Sales by salesperson · Deal audit (every proposal, its status, deposit, install job, commission) · Commission · Revenue by month |
| **Accounting** | Invoice register · Revenue by type · Sales tax (taxable/non-taxable sales and tax by month and rate) · Daily report · Credit memos · Write-offs (bad debt) · Late fees · Voided invoices · Aging · Profit & loss · General ledger (Money in & out) · Budget vs actual · Profit by category |
| **Payments & invoices** | Cash receipts / payment history · Deposit slip (cash & checks) · Card & bank payment declines · Invoices to print & mail (customers with no email) · Invoices · Payments |
| **Customers & subscriptions** | Active customer list (with RMR and balance) · Subscriptions (every recurring charge) · Attrition & cancellations · New customers · Master customer list (CSV) · Customer segments |
| **Operations & communications** | Missing emails / phones · Failed emails & texts · Equipment usage · Stock by office / warehouse · Technician time tracking · Technician workload · Jobs report · Customer ratings |
| **Dashboards** | Snapshot (the period at a glance) · Sales goals |

Salespeople see the sales reports; accounting and the owner/administrators see all of them.

The original report screens (tabs):

| Report | Shows |
|---|---|
| **Profit & loss** | By month: revenue billed (residential vs commercial), collected, expenses by category, estimated labor cost (technician hours × hourly cost), **net**. |
| **Job profitability** | Each completed job: billed, parts cost, labor cost, expenses, profit and margin. Find the jobs that lose money. |
| **Technician workload** | Per tech: booked hours vs capacity, number of calls, emergencies, labor billed and labor cost, backlog. Who's busiest, who has room. |
| **Residential vs commercial** | Customers, monthly recurring revenue (MRR) and yearly (ARR), revenue, open balance, by segment. |
| **Accounts receivable** | **A/R aging**: what each customer owes, split current / 30 / 60 / 90+ days. Use it for collections. |

The dashboard shows the headline numbers (MRR, billed and collected this month, outstanding / overdue).

---

## Accounting and QuickBooks

**Menu → Accounting.**

### QuickBooks Online (automatic sync)

After a one-time connection ([20](20-integrations.md#quickbooks-online)), Covenant Systems keeps QuickBooks Online up to date by itself:

- **Real time:** a new invoice is in QuickBooks **within a few seconds** of being created here (the short pause lets an invoice's lines go together). Edits, voids and payments follow the same way.
- **Customers** are created in QuickBooks with their first invoice.
- **Draft invoices** go too, as soon as they're created (untick *Send draft invoices too* to wait until they're sent). Deleting a draft here deletes it in QuickBooks.
- **Payments** are recorded against the matching invoices.
- **If QuickBooks can't be reached** (or refuses something), it's retried every 5 minutes and the office gets an alert with the reason. Nothing is lost or sent twice.

**Sync now** pushes anything pending immediately. The page shows the last sync and any item that failed, with the reason (e.g. a QuickBooks setting). **Disconnect** stops syncing (nothing is deleted in QuickBooks). History imported from WorkHorse is never sent (it's already in QuickBooks).

Choose the QuickBooks **item** used for invoice lines and for sales tax on the Accounting page. Ask your accountant which to use.

### No duplicates in QuickBooks

- **Customers:** before a customer is created in QuickBooks, it's looked for there, by name (ignoring case, punctuation, *Inc/LLC*, and “Smith, John” vs “John Smith”), email and phone. One clear match by name is **linked** instead of created. If several QuickBooks customers match, or the only match is by email/phone (maybe the same customer under another name), that customer's invoices **wait** with an alert until someone decides.
- **Invoice numbers:** if QuickBooks already has an invoice with the same number, it's linked when it's the same invoice (customer and total), otherwise it's **stopped** with a message instead of being posted twice.
- **Accounting → Duplicate check** (run it before turning on the sync, and any time): how many customers are already linked, will link, will be new, and those **you need to decide** (**Link** to a QuickBooks customer, or **It's a different customer**); duplicates that already exist **inside** QuickBooks (to merge there); and whether **invoice numbers** are safe: if the next number here isn't above QuickBooks' highest, **Start at …** fixes it. Importing from WorkHorse sets the next invoice number above WorkHorse's automatically.

### Paying suppliers through QuickBooks

When a supplier invoice is **received** (Receiving), it needs paying:

1. It waits for **approval** by the owner or an administrator (an alert says so; **Receiving → Bills to approve** lists them). Small ones can be approved automatically (Settings → Automatic billing & booking → *Approve automatically when under*).
2. **Approve for payment** sends it to QuickBooks as a **bill** within seconds: the vendor (created if new), invoice number, date, due date (from the invoice, else 30 days) and the account chosen on the Accounting page (*Post approved supplier bills to*).
3. Pay it in **QuickBooks** with bill pay (bank transfer or check); **Pay in QuickBooks ↗** on the invoice opens it there.
4. Once QuickBooks shows it paid, it's marked **paid** here too (checked every 10 minutes).

The expense recorded when it was received is linked to the QuickBooks bill, so the expense import doesn't count it twice. **Already paid** marks one that was paid some other way.

### Expenses from QuickBooks

With QuickBooks connected, **purchases** (credit card, check, cash) and **bills** entered in QuickBooks come in as **expenses** every hour, so profit, the budget and Money in & out include them. **Accounting → Expenses from QuickBooks:**

- **Bring in expenses from QuickBooks** (on by default) and **Starting from** (default: January 1 this year). **Import now** brings them in straight away.
- **No double counting:** if the same cost is already here (a received supplier invoice, a receipt someone entered), with the same amount, a date within 10 days and a similar vendor, the two are **matched** instead of added twice.
- **Categories:** each QuickBooks expense account goes to a category here. The app guesses (e.g. *Automobile:Fuel* → Fuel, *Job Materials* → Parts & equipment); change any under *Which category each QuickBooks account goes to*, and that account's expenses move.
- **Keeping in step:** amounts, dates and vendors are changed **in QuickBooks** and update here on the next import; deleted ones disappear. Here you can still set the category, vehicle, technician, job and notes.
- Bill **payments** aren't imported (the bill is the expense). Card refunds/credits come in as negative amounts.

### Past numbers from QuickBooks

**Accounting → Past numbers from QuickBooks:** choose a starting year and **Pull from QuickBooks**: the Profit & Loss report, **month by month and account by account**, up to last month. Each income account goes to a budget income line (recurring, installations, service & repair, other) and each expense account to a category; the app guesses from the names and you can change any. Pull again any time to refresh (e.g. after your bookkeeper closes a month).

### Other accounting software (exports)

For QuickBooks Desktop, Xero, FreshBooks, Wave, Zoho, Sage or Excel, download files for a date range:

| Export | For |
|---|---|
| **QuickBooks Desktop — invoices (IIF)** | QuickBooks Desktop (File → Utilities → Import → IIF Files). |
| **QuickBooks Online — invoices (CSV)** | QuickBooks Online's own invoice import (if you don't use the sync). |
| **Xero — sales invoices (CSV)** | Xero's sales invoice import. |
| **Any software — invoice lines (CSV)** | FreshBooks, Wave, Zoho, Sage, Excel… |
| **Payments (CSV)** | Payments received in the period. |

Set the **income account** and **sales tax account** names used in exports (ask your accountant).

> 🧾 Have your accountant confirm the **sales tax rate** and which items are taxable in your state, and the QuickBooks items/accounts to use.
