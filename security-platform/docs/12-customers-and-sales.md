# 12 — Customers and sales

This guide covers customer records (with their sites, contacts and parent accounts), the sales pipeline, proposals and agreements with electronic signatures, and the customer portal.

---

## Customers

**Menu → Customers.** The list shows every customer with type, stage, phone, city and status. Use the search box and filters (residential/commercial, stage, status).

### Adding a customer — **+ Customer**

| Field | Notes |
|---|---|
| **Type** | Residential or Commercial. Reports split revenue by this. |
| **Name / Business name** | For homes, the household name ("Smith, John & Mary"); for businesses, the business. |
| **Stage** | Where they are in the sales pipeline (see below). New leads start at *Lead*. |
| **Parent account / owner** | For businesses with one owner (e.g. three restaurants owned by one person): pick the parent customer. The parent sees all of them in the customer portal. |
| **Phone** (required), email (optional), primary contact, alt. phone | Every customer needs a phone number; email is optional (no email = invoices go by mail). Add more people under **Contacts**. |
| **Salesperson** | Who works this lead or account. They get an **email, text and phone notification** when it's assigned to them. |
| **Office** (more than one office) | Which office serves them: their jobs and quotes are run from it and its phone number goes on their messages. Blank = your own home office, else the main office. See [15 — Splitting customers and quotes by office](15-inventory-trucks-and-fleet.md#splitting-customers-and-quotes-by-office). |
| **Monitoring account #** | Quick reference; full monitoring details live under the **Monitoring** tab. |
| **Status** | Active, Inactive (no longer a customer; kept for history) or Prospect. |
| Billing address, city, state, ZIP | Printed on invoices. Used for the map unless there's a service address. |
| Service address (if different) | Where the work is, if different from billing. Customers with several sites use **Locations** instead. |
| **Preferred payment** | Check, card, ACH or cash. A hint for the office and for the portal. |
| **Email / text appointment updates** | Per customer: whether they get appointment confirmations and "on my way" by email, by text, both or neither. |
| **Invite to the customer portal** | Ticking this emails them a sign-in link ([portal](#the-customer-portal)). |
| **Don't send this customer satisfaction surveys** | Opt-out (owners/admins). |
| **Usually nobody on site to sign** | For after-hours commercial work: jobs don't need a customer signature (owners/admins) ([13](13-service-calls-and-scheduling.md#customer-sign-off)). |
| **Lead source** | Referral, website, Google, Facebook, yard sign, builder / contractor, repeat customer, portal sign-up, other. |
| **Tax exempt** | No sales tax on their invoices. |
| **No late fees or past-due reminders** | Leaves the customer out of automatic late fees and reminders ([16](16-billing-and-accounting.md#late-fees-and-past-due-reminders)). |
| **Gate / door code**, **Site access notes** | Shown to the tech on the job (keys, dogs, hours, where to park). |
| **Reporting agency** + email | Where fire, sprinkler and extinguisher **inspection reports** are sent as well as to the customer (the fire marshal / AHJ, or a compliance service). A **site** (Locations) can have its own; it wins over the customer's. |
| **Signed agreement on file** | Tick for customers whose agreement was signed on paper or in the old system, so the **agreement audit** doesn't list them. |
| Notes | Internal only. |

Addresses are placed on the map automatically when an address lookup service is turned on ([15](15-inventory-trucks-and-fleet.md#gps-tracking-and-the-live-map)); if an address can't be found, the record says *Address not found on map*: check the spelling, or enter latitude/longitude.

### The customer page

Opening a customer shows a header (name, type, stage, phone/email buttons, directions link) and tabs:

| Tab | What's there |
|---|---|
| **Overview** | Contact details, balance, recurring charges, recent jobs, notes, *Tech access* (owners/admins). |
| **Locations** | Each site with its own address, site contact, gate code and access notes. Jobs and systems can be tied to a site. |
| **Contacts** | Everyone you deal with: name, role (owner, manager, tenant, accounts payable…), email, phone, **Primary contact**, **Receives invoices**. |
| **Systems** | Camera, alarm and fire systems, and fire extinguishers on file ([14](14-monitoring-systems-and-fire.md#systems-on-file)). |
| **Equipment** | Every serial-numbered device installed, with warranty end dates and photos ([13](13-service-calls-and-scheduling.md#serial-numbers-and-warranty-photos)). |
| **Monitoring** | Central-station accounts, zones, call list, activity ([14](14-monitoring-systems-and-fire.md)). |
| **Service calls** | All service calls, past and upcoming. |
| **Proposals** | Proposals and agreements for this customer. |
| **Site survey** | Photos taken on a site visit, marked up to show where equipment goes, with notes ([below](#site-survey-photos)). Sales, owners, admins and accounting. |
| **Billing** | Invoices, payments, saved payment methods, recurring charges (monthly, quarterly, every 6 months or yearly). |
| **Communications** | Every email and text sent to the customer (appointment confirmations, "on my way", invoices, proposals, portal invites, messages from the office), texts they sent back, and calls through the company number, newest first. Each shows **Sent**, **Delivered** or **Not delivered** with the reason (e.g. *Unknown phone number*, *Landline*, *Replied STOP*), who sent it and a link to the job, invoice or proposal. **💬 Text** and **✉️ Email** send the customer a message from here. Office roles only. |

Fire inspection reports for the customer are listed under **Fire inspections** (menu) and on their systems.

### Duplicate customers

**Customers → Duplicates** (owners and administrators; also a dashboard card) lists customers that look like the same person or business: the same name (“Smith, John” = “John Smith”, “Inc”/“LLC” ignored), email, phone or street address. For each group:

- **Keep this one** merges the others into it: their jobs, invoices, payments, systems, subscriptions, proposals, photos, notes and portal login move over, blank fields are filled in from the duplicate (a second phone becomes the alt. phone), and the duplicate is deleted. It can't be undone. If both were separate customers in QuickBooks, merge them there too (you're told).
- **Not duplicates** (e.g. a family sharing a phone) stops suggesting them.

### Recurring charges (monthly, quarterly, every 6 months, yearly)

Under **Billing → Recurring charges**:

| Field | Notes |
|---|---|
| Description | "Alarm monitoring", "Camera service plan", "Cloud video storage"… |
| **Monthly rate** | Always the price **per month**, even for charges billed less often. |
| **Billed** | **Monthly**, **Every 3 months (quarterly)**, **Every 6 months** or **Yearly (annually)**. |
| **First billed in (YYYY-MM)** | For quarterly, 6-month and yearly charges: the first month it's billed; it's then billed every 3 / 6 / 12 months after. Blank = this month. |
| Taxable, active | Tax applies if taxable; inactive charges are never billed. |

Example: monitoring at **$40/month, billed quarterly, first billed in 2026-01** is invoiced **$120** in January, April, July and October, with the line *"Alarm monitoring — January 2026 to March 2026 (3 months × $40.00)"*. Nothing is billed in the other months.

The **monthly billing run** picks up whatever is due that month ([16](16-billing-and-accounting.md#monthly-billing)). A signed agreement with a monthly fee adds its charge automatically, with the billing frequency chosen on the proposal and starting the month it's signed.

### Parent accounts (one owner, several businesses)

Set **Parent account / owner** on each business to the owner's record. The owner's customer page lists the businesses; in the customer portal they can switch between them. Each business keeps its own sites, systems, jobs and invoices.

### Tech access

Technicians normally see only customers on their own schedule ([11](11-roles-and-permissions.md#technicians-see-only-their-own-customers)). To let a tech see a customer anyway (looking up a system before quoting, or helping another tech), an owner or administrator opens the customer → **Tech access** → picks the technician, how many hours (up to 14 days) and a reason. Access ends by itself. Every grant is logged.

### Inactive customers and deleting

Customers with invoices, payments or other history **can't be deleted**. Set **Status → Inactive** instead: they disappear from everyday lists but their history stays. (If a customer is deleted by mistake, an owner can bring it back from a backup without undoing anything else: [19](19-backups-and-security.md#a-customer-was-deleted-by-mistake).)

---

### Subscriptions (all recurring charges)

**Menu → Subscriptions** (sales and billing) is every recurring charge in one list, like WorkHorse's *All Subscriptions*:

- **Cards:** number of subscriptions, **Active RMR** (monthly recurring revenue), **Annual RMR**, **Average RMR**, and **Next billing** (the next day automatic billing makes invoices, how many and how much).
- **Last month / This month / Next month:** what bills in each month, its active RMR, and the split by **M**onthly, **Q**uarterly, **S**emi-annual and **A**nnual (count and amount). Last month also shows what was actually invoiced.
- **The table:** note, system, products, status (live / canceled / inactive), term (payment days), days in advance, frequency and rate, customer, site ID and name, address. **Search**, filter by status, frequency, system and product, and **Export CSV**.
- **+ New subscription**, **Edit**, and **Bulk update days in advance** (tick rows, or it applies to all shown).

The **amount** on a subscription is always the **monthly rate**; a quarterly bill is 3 × it, a yearly one 12 ×. Imported WorkHorse subscriptions bring their site, products, term, cancel date and note.

### Find equipment

**Menu → Find equipment**: type a brand, model or service, e.g. *Alarm.com*, *Alula*, *Total Connect*, *Vista 20P*, *Hikvision*, and see every customer that has it, and where it was found (alarm panel, communicator, monitoring account, camera or fire system, installed equipment, subscription products). Codes and passwords are never searched. **Export CSV** for a mailing or an upgrade campaign (e.g. 3G/LTE sunsets). Put the communicator or app service in **Communicator / app service** on the alarm system.

### Agreement audit

**Reports → Customers & subscriptions → Agreement audit** (and the dashboard card *Monitored, no agreement*): every active customer paying for **alarm or fire monitoring** with **no signed agreement on file**: none signed in the app (monitoring, installation or service agreement) and *Signed agreement on file* not ticked. Send them a monitoring agreement to sign, or tick the box if you have a paper copy.

## The sales pipeline

### New leads

A new lead (stage *Lead* or status *Prospect*: typed in, from the portal sign-up, or the website) is announced to **everyone in sales** by email, text and phone notification, or, with *Assign new leads to each salesperson in turn* (Settings → Automatic billing & booking → Sales), assigned to the next salesperson (at the lead's office, when salespeople have a home office), who alone is told. Setting or changing **Salesperson** on a customer tells that person too.


**Menu → Pipeline.** Every customer has a **stage**:

| Stage | Meaning |
|---|---|
| **Lead** | New inquiry. |
| **Site survey** | A visit to look at the property is booked. |
| **Bid sent** | A proposal has been sent. |
| **Accepted** | The customer signed. |
| **Installation** | The install is scheduled or under way. |
| **Active** | Installed; an ongoing customer. |
| **Lost** | Didn't go ahead. |

The board shows a column per stage. **Drag a card** to move a customer by hand; you can add a reason (e.g. why a lead was lost). Every move, by hand or automatic, is kept in the customer's stage history.

### Automatic moves

Stages only ever move **forward** automatically:

| When… | The customer moves to |
|---|---|
| A service call of type **Estimate** is scheduled | Site survey |
| A proposal is **sent** | Bid sent |
| A proposal or agreement is **signed** | Accepted |
| An **Installation** call is scheduled | Installation |
| An **Installation** call is completed | Active |

---

## Proposals and agreements

**Menu → Proposals** (or a customer's **Proposals** tab).

### Document types

| Type | Use it for | After signing… |
|---|---|---|
| **Proposal** | A quote for equipment and installation | Install job, materials, deposit invoice, monthly charge (if any) |
| **Installation agreement** | A signed contract for an install | Same as a proposal |
| **Monitoring agreement** | Ongoing monitoring at a monthly fee for a term | Monthly charge starts; no install job |
| **Service agreement** | A maintenance/service plan | Monthly charge starts; no install job |

### Building one

1. **+ Proposal**: customer, site, type, title, valid until (default: today + *Proposals valid for* days from Settings). With more than one office, **Quote from office** (default: the customer's office) puts that office's name, address and phone on the document and runs the install from it.
2. **Scope of work / summary:** plain-language description of what you'll do.
3. **Line items:** add **inventory items** (description and price fill in from Inventory) and **labor** (hours × rate), each with quantity, price and taxable yes/no.
4. **Monthly service fee** and its description (e.g. "24/7 monitoring, cellular"), **agreement term** (months), **deposit due at signing (%)**, **tax rate**.
5. **Terms & conditions:** pre-filled from Settings → Company; adjust for this customer if needed.
6. **Preview** shows exactly what the customer will see, with your logo.

### Billing frequency on the proposal

**Bill the monthly fee:** Monthly, Every 3 months (quarterly), Every 6 months or Yearly. The fee is still entered **per month**; the proposal shows the customer both, e.g. *"$40.00/month"* with *"Billed quarterly: $120.00 every 3 months"* under it. When signed, the recurring charge is created with that frequency. Offer yearly billing as an option (some companies give a discount: lower the monthly fee for yearly customers).

### Product photos on the proposal

Inventory items can have a photo ([15](15-inventory-trucks-and-fleet.md#items---new-item)). With **Show product photos on the proposal** ticked (default), each line item from inventory shows a small picture of the product, so the customer sees what a "4MP turret camera" actually looks like. Untick it for a text-only proposal. Lines without a photo just show the text.

### Site survey photos

The person putting the quote together can take pictures on the site visit of **where things will go**, draw on them, and write notes, all from the phone.

**Where:** the customer's **Site survey** tab (all photos for that customer), or the **Site survey photos** card on a proposal (photos for that proposal).

**Taking one:**

1. **📷 Take photo** opens the phone's camera (or **Upload** for photos already taken, several at once).
2. The **markup** screen opens:
   - **Draw**: freehand, e.g. circle where the camera mounts, trace the wire path;
   - **Arrow**: drag from start to point, e.g. pointing at the outlet;
   - **Label**: tap and type a short label right on the picture ("Cam 1", "Panel", "Run through attic");
   - **5 colors**, **Undo**, **Clear** (back to the original photo).
3. Give it a **title** ("Front entry — camera 1") and **notes** ("Mount above the door at 9 ft. Outlet inside the coat closet. Needs 24 ft ladder.").
4. **Save photo.**

**On the proposal:** in the proposal's card, tick **On proposal** for the photos the customer should see. They print in a **Site survey** section of the proposal, with the title and notes, so the customer sees exactly where each device goes. Photos left unticked stay internal (for the installers and your own notes).

**Editing:** **Mark up / edit** re-opens the markup on the photo (title and notes too). **Delete** removes it.

**Signed proposals:** once signed, the photos shown on it are **locked** (they're part of the signed document and its fingerprint): they can't be edited, removed or unticked. Other photos can still be added to the customer.

**Who:** sales, owners and administrators add and edit; accounting can view. Technicians and HR don't see survey photos. Installers can be shown them by the office, or use the job's notes.

### Will this job make money? (internal estimate)

On every proposal, sales sees **Will this job make money?** (never shown to the customer, not part of the signed document):

- **Kind of work** (cameras, fire alarm…), **who will likely go** (tick technicians) or just a **crew size** (the average technician cost is used), **hours on site** each, and **other costs** (permits, lift rental).
- **Round-trip miles** are worked out by themselves from the **office location** to the customer's address and back: by real roads when road routing is on (*Settings → Tracking & maps → Drive times from*: OSRM or Google), otherwise estimated from the map. The address is looked up on the map if it hasn't been yet. **change** lets you type miles instead.
- **Pay rates stay private:** only the **owner** sees each technician's hourly cost here; everyone else sees names and the crew's combined labor cost. (Technicians' hourly cost is visible only to owners, administrators and accounting anywhere in the app.)
- It works out, live: price (before tax) − equipment at cost (from inventory, or *Your cost* on a line) − labor (on site + driving, each person) − truck (miles × today's cost per mile) − other = **profit** and **margin**, marked *Profitable*, *Below target* or *Loses money*.
- Monitoring/service fees are shown separately (per month and over the term).
- **Similar past jobs:** how finished installs of that kind went in the last 12 months: average margin, hours on site, crew size, any that lost money, and whether they took longer than booked. Adjust hours or crew before you send.
- **Save estimate.** When it's signed, the installation job gets the kind of work, the estimated hours, and the suggested crew in its notes for the office to book.

### Owner approval (estimates made in the field)

An estimate made by **sales or a technician** waits for the **owner's approval** before it can be sent or signed (the owner gets an alert and a dashboard banner; Settings can let administrators approve too, or turn this off). On the proposal: **Approve**, or **Ask for changes** with a note (the salesperson is emailed); they fix it and **Send for approval again**. Changing the lines, price or terms after approval sends it back for approval. Estimates the owner or an administrator make themselves don't need it.

### Customer purchase order

**Customer purchase order → + Attach PO** on the proposal: the customer's **PO number** and the PO itself (PDF or photo). The number goes onto the **install job**, the **deposit invoice** and the **invoice from the job** (printed as *PO #*), and you can **search** proposals, jobs and invoices by it. Attaching it after signing updates the job and open invoices.

### Sending and signing

- **Send** emails the customer a private link to review and sign (it needs email set up). Status goes *Draft → Sent*, and *Viewed* the first time they open it.
- The customer reads it on any phone or computer, types their **name**, **title** and **email**, ticks that they agree, and **signs with a finger or mouse**. They can also **decline** with a reason; the office is emailed.
- The signature records **name, title, email, date and time, IP address, device**, and a **SHA-256 fingerprint of the exact document**. Any later change would no longer match the fingerprint. A **signed document is locked**: it can't be edited or deleted.
- Both sides get an email with the **signed PDF attached** and a link to the signed copy. The PDF is made once at signing and kept (and backed up), so everyone has the same file: the document, the signature and an **electronic signature record** (signer, time, how it was signed, IP address, device, fingerprint).
- **✍️ Sign in person** (sales, owners, administrators): opens the signing screen on your own phone or tablet to hand to the customer, without emailing a link first. It's recorded as *in person, presented by* you, and the customer gets the signed PDF at the email they enter. Afterwards, **Back to the proposal**.
- **📄 Signed PDF** / **PDF** on the proposal page: the signed copy, or an unsigned copy with blank signature lines. The customer can download theirs from their signing link.
- **Duplicate** makes an editable copy (for a revised quote).

> Electronic signatures captured this way follow the U.S. ESIGN Act / UETA principles (intent, consent, identity, record integrity). Have your attorney confirm your terms and any state-specific requirements.

### What happens automatically when it's signed

1. The customer moves to **Accepted** in the pipeline.
2. If there's a **monthly fee**, a recurring charge is added (with the proposal's billing frequency, first billed this month) and the customer is marked **Active**.
3. For proposals and installation agreements with line items, an **installation service call** is created (status *New*, 4 hours, with the items listed) and the equipment is added to that job's **materials** list, ready to check out to a truck ([13](13-service-calls-and-scheduling.md#job-materials)).
4. If there's a **deposit %**, a **deposit invoice** is created and marked sent.

5. The **office is alerted** (and the owner and administrators get a phone notification): *Signed — schedule the install*. The job shows on the dashboard under **Needs scheduling** with the proposal number and PO.

The proposal page links to the job and invoice it created.

### Salesperson and commission

Each proposal records its **Salesperson** — whoever created it (owners/administrators can change it). When it's signed, the salesperson's **commission** is worked out from their plan and kept with the deal. See [Commissions and sales goals](#commissions-and-sales-goals).

### Statuses

*Draft* → *Sent* → *Viewed* → **Signed** (or *Declined*, or *Expired* after the valid-until date).

---

## Commissions and sales goals

**Menu → Customers → Commissions & goals.** Salespeople see their own; owners, administrators and accounting see everyone's.

### Setting up a plan (owners and administrators)

**Plans & goals setup** tab → **Edit** next to the person (users with the Sales role are listed; add anyone else who sells from the drop-down).

| Setting | Example |
|---|---|
| **% of the one-time sale** (before tax) | 5 % |
| **Times the monthly fee** | 2 = two months of monitoring |
| **Flat amount per deal** | $25 |
| **Earned** | when the agreement is **signed**, when the **installation is completed**, or when the **customer has paid** (deposit and job invoice) |
| **Monthly base** | the minimum you expect each month: one-time sales $, new monthly revenue $/mo, number of deals (any of the three) |

Use any mix of the three rates; each deal keeps the rates of the day it was signed, so changing a plan later doesn't change past deals.

### The commission list

- **Waiting** lines become **Earned** by themselves when the install is completed or the customer pays (per the plan).
- **Adjust** (owners/admins): pay a different amount (a reason is required — e.g. *split with Bob*), mark earned now, or **void** (deal fell through).
- **Mark selected paid** (owners/admins/accounting): tick earned lines and mark them paid, e.g. with payroll. Paid lines are locked.
- Filter by status, salesperson and dates; **Export CSV** for payroll.

### Paying commission through payroll

Salespeople are employees, so commission is paid as **wages through payroll** (QuickBooks Payroll), not straight from the app. **Commissions & goals → Monthly statements**:

1. On the statement day (the 1st by default; Settings → Automatic billing & booking), last month's **earned, unpaid** commissions become a statement, and the **owner** gets an alert.
2. The owner looks it over, can move a line to next month (**Not this month**), and **approves** it. Accounting gets an email listing each salesperson by their QuickBooks name and amount; each salesperson gets an email saying what was approved.
3. Accounting adds each amount to the next **QuickBooks Payroll** run as *Commission* (or uses **Download for payroll (CSV)**), then presses **Paid in payroll** with the pay date. The commissions are marked paid and the salespeople are told.

### Goals ("the base")

The **Goals** tab (and the **Sales goals** dashboard card) shows each salesperson's month: sales, new monthly revenue and deals against their base, with **on pace / behind / base met**. In the first days of each month, if someone finished last month **under their base**, the owner, administrators and that salesperson get an alert.

---

## The customer portal

Customers get their own sign-in at **`https://app.yourcompany.com/portal`**, completely separate from staff logins. They can never see staff screens.

### How customers get in

- **Invite:** on the customer, tick **Invite to the customer portal** (or use the invite button on the customer page). They get an email with a link to set their password.
- **Sign up themselves:** on the portal page, *Create an account* with the email you have on file; they confirm it from an email (verification required). Once confirmed, they're linked to the customer with that email; a sign-up that doesn't match any customer becomes a new **Lead** (lead source *portal sign-up*, status *Prospect*) and the office is emailed.
- **Forgot password:** on the portal sign-in page.

### What customers can do in the portal

| Area | What they see / do |
|---|---|
| **Home** | Balance due, next appointment, recent service. |
| **Invoices** | Every invoice; open, print/save as PDF; **Pay now** by card or bank (with Stripe set up). |
| **Payment methods** | Save a card or bank account, choose the default, remove one. Card and bank numbers stay with Stripe ([16](16-billing-and-accounting.md#online-payments-with-stripe)). |
| **Service** | Past and upcoming service calls with the technician's **before/after photos** and the sign-off. |
| **Request service** | Describe the problem and give a **preferred day and time of day** (morning, afternoon, any time), and tick *urgent* if the system is down. It arrives as a new service call with an alert; the office calls or texts to set the exact time. (Optional: [online booking](#online-booking) lets them pick an open time slot themselves.) |
| **Request equipment** | Ask for more cameras, sensors, etc.; it arrives as a draft quote for sales. |
| **Agreements** | Their proposals and agreements; sign ones waiting for signature. |
| **Systems** | The systems you have on file for them (no passwords or codes are shown), with upcoming inspection dates and their **fire inspection reports**. |
| **Monitoring** | Their monitoring account(s) and recent alarm activity. |
| **Profile** | Update contact details and **text/email preferences**, change password. |
| **Switch business** | Owners with several businesses (parent account) switch between them. |

### Online booking

**Optional, off by default.** Normally customers *request* service with a preferred day and time and the office calls to arrange it. Turn on **Settings → Automatic billing & booking → Online booking** if you'd like them to pick an open time slot themselves:

- **Times** come from your **office hours** (Settings → Phone & on-call: days, opening and closing time), cut into slots (e.g. 2 hours), starting after the minimum notice (e.g. 24 hours) and up to *N* days ahead.
- A time is offered only when **a technician is free**: not on another job (as lead or helper), not on approved time off, and not on a **company holiday**. Customers of an office get that office's technicians. Untick **Customers can book online with this technician** on anyone who shouldn't be booked this way.
- **Hold and confirm** (default): the time is held (no one else can take the last free technician), the job appears unassigned at that time with an alert, the customer gets *"We received your booking"*; the office assigns the technician, which sends the normal confirmation.
- **Instant**: the least-busy free technician is assigned and the customer gets the confirmation straight away.
- Choose which kinds of visit can be booked (service, maintenance, inspection, estimate). Emergencies should still call.

The customer portal is optional: everything also works by email links (pay this invoice, sign this agreement) without customers ever creating an account.
