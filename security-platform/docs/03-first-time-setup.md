# 03 — First-time setup checklist

Do these in order after [installing the server](01-install-server.md). Each step links to the detailed guide. You don't have to finish everything on day one: steps 1–6 make the system usable, and the rest switch on more features.

Use **company-owned accounts** (a company email, the company card) for every outside service, so nothing is tied to one person.

---

## Day one: the basics

### 1. Company details — *Settings → Company & billing*

Fill in: company name, phone, email, license number and address (printed on invoices and agreements); sales tax rate; payment terms (days); default labor rate per hour; the next invoice, service call and proposal numbers (set these to continue your current numbering, e.g. if your last invoice was 4317, set 4318); invoice footer (payment instructions such as "Make checks payable to…"); how long proposals stay valid; and your **terms & conditions** for proposals and agreements.

> ⚖️ The default terms are a plain starting point. **Have your attorney review them** for your state and services before customers sign anything.

Click **Upload logo** (PNG or JPG, wide is best). It appears on invoices, agreements, inspection reports, the customer portal and the sign-in page.

Then check the **Company icon** card just below: Covenant Systems makes a square icon from your logo (or your initials in your logo's color, if the logo is wide). That icon and your company name are what everyone sees in the browser tab, on their phone's home screen, at the top of the menu, in the customer portal and in the Covenant Systems phone app. Upload your own square icon if you have one (social-media profile pictures are usually perfect).

### 2. Time zone and web address — *Settings → Calendars*

- **Company time zone:** used for calendars, reminders and times in texts/emails.
- **Public web address:** `https://app.yourcompany.com`. Links in texts and emails (sign this agreement, pay this invoice, survey, inspection report) and the Twilio phone webhooks use it. Set it now.

### 3. Backups — *Settings → Backup & data*

Set a **backup password** today (12+ characters; write it in the password manager and on paper in the safe). Set up the **off-site copy** before you rely on the system. → [19 — Backups](19-backups-and-security.md)

### 4. Email — *Settings → Texts & email → Email (SMTP)*

Enter the company mailbox details and click **Send test email**. Without email, techs don't get calendar invites and customers don't get confirmations, invoices or signing links. → [20 — Email](20-integrations.md#email-smtp)

### 5. Technicians — *Technicians*

Add each field tech: name, mobile, email, calendar color, skills/certifications, hourly cost (for job profitability) and billing rate. The calendar color is used on every calendar and the map.

### 6. Users — *Settings → Users & logins*

Add a login for every person (office and field). For each: name, email (their login), a temporary password, **role**, **job title**, **reports to** (their supervisor) and, for techs, their **technician profile** (this links their login to their jobs, My Day and truck). Tell each person their temporary password in person or by phone and have them change it under *My account*. → [11 — Roles](11-roles-and-permissions.md)

At this point the team can install the app on their phones ([02](02-install-devices.md)) and start using the schedule.

---

## Week one: your operation

### 7. Vehicles — *Vehicles*

Unit name/number, year/make/model, plate, VIN, **assigned technician**, mileage, **tire pressure target** (for the vehicle check), next service mileage/date, registration and insurance expiry. Optional: GPS tracker ID, tracking-page link and dash-cam link. → [15](15-inventory-trucks-and-fleet.md#vehicles)

### 8. Inventory — *Inventory*

Add the items you stock: name, **your part number**, the **distributors' part numbers** (so supplier invoices match automatically), unit cost, sell price, reorder level, whether to **track serial numbers** (cameras, recorders, panels…), warranty months, and the standard truck minimum/maximum. Then receive or count your current warehouse stock and load each truck. → [15](15-inventory-trucks-and-fleet.md)

### 9. Standard truck stock and tools — *Truck stock*, *Tools*

Set the standard minimum/maximum each truck should carry, any per-truck exceptions, the weekly **count day**, and the **inventory manager**. Add tools (ladders, meters, drills…) with asset tags and which truck they're on. → [15](15-inventory-trucks-and-fleet.md#truck-stock-and-weekly-counts)

### 10. Central stations — *Monitoring → Stations*

Add each monitoring company you use (operator phone, dealer number, account-number prefix if you number accounts). → [14](14-monitoring-systems-and-fire.md#central-stations)

### 11. Customers

Add customers (or have a developer import your existing list from a spreadsheet). For each: residential/commercial, contacts, sites (locations), systems on file (camera, alarm, fire, extinguishers), monitoring accounts and **monthly recurring charges** (monitoring, service plans). → [12](12-customers-and-sales.md), [14](14-monitoring-systems-and-fire.md)

### 12. Field rules — *Settings → Field rules*

Decide what's required to complete a job (photos, parts, customer signature, serial numbers), the vehicle check, the start-of-day equipment check, surveys and owner alerts, and set the **office location** for the time clock. → [13](13-service-calls-and-scheduling.md#job-completion-rules), [21](21-settings-reference.md#field-rules)

### 13. HR & time off — *Settings → HR & time off*

Hours in a workday, yearly vacation/sick/personal hours, who handles requests, and **company holidays** (one click adds the US holidays). Set individual allowances and carryover on the **Time off** page. → [17](17-the-team.md#time-off)

---

## When you're ready: phone, payments and accounting

### 14. Texting and the company phone line — Twilio

Create the Twilio account, buy (or port) a number, **register for A2P 10DLC** (US business texting; takes days, so start early), then enter the details under *Settings → Texts & email* and *Settings → Phone & on-call*. Build the **on-call rotation**. → [18](18-phone-texting-and-twilio.md)

### 15. Online payments — Stripe

Create the Stripe account, start in **test mode**, add the webhook, test a payment, then switch to live keys. → [20 — Stripe](20-integrations.md#stripe-card-and-bank-payments)

### 16. QuickBooks Online (optional)

Connect once under *Accounting*; customers, invoices and payments then sync automatically. Try the sandbox first. → [20 — QuickBooks](20-integrations.md#quickbooks-online)

---

## Optional features

| Feature | Where | Guide |
|---|---|---|
| Outlook / Google calendar feeds | Calendar → *Sync to Outlook / Google* | [13](13-service-calls-and-scheduling.md#outlook-google-and-iphone-calendars) |
| GPS tracking, live map, drive-time checks | Settings → Tracking & maps | [15](15-inventory-trucks-and-fleet.md#gps-tracking-and-the-live-map) |
| Supplier invoices by email, automatic reading | Settings → Receiving | [15](15-inventory-trucks-and-fleet.md#receiving-supplier-invoices) |
| Customer portal | Customer → *Invite to the customer portal* | [12](12-customers-and-sales.md#the-customer-portal) |
| Training library and support contacts | Training library, Support contacts | [17](17-the-team.md#training-library-and-support-contacts) |
| Help assistant (AI) | Settings → Help assistant | [17](17-the-team.md#help-assistant-optional) |
| Pay & benefits | Settings → HR & time off | [17](17-the-team.md#pay-and-benefits-optional-add-on) |
| Custom roles | Settings → Roles & permissions | [11](11-roles-and-permissions.md#custom-roles) |
| In-app calls relay server | Settings → Phone & on-call | [18](18-phone-texting-and-twilio.md#relay-server-for-in-app-calls) |

---

## Practice run before going live

With two or three people, walk through a full day using a **test customer**:

1. Create the customer, a site and an alarm system with a test code (check **Show** works and is logged).
2. Create a proposal, send it, sign it on a phone → confirm the installation job, deposit invoice and monthly charge were created.
3. Book a job for a tech; check the tech got the calendar invite and the customer got the confirmation.
4. On the tech's phone: vehicle check, start-of-day check, **On my way**, before/after photos, parts, serial number + label photo, customer signature, complete.
5. Create the invoice from the job, send it, pay it with a Stripe **test** card (`4242 4242 4242 4242`, any future date, any CVC).
6. Clock in/out, request time off, approve it, send a chat message, make an in-app call, create a task.
7. Make a backup, run a restore test.

Then delete the test customer (or mark it inactive) and you're ready.

---

## Moving your data from WorkHorse

**Settings → Import (WorkHorse)** (owners and administrators).

1. In WorkHorse, export these lists to CSV: **Sites**, **Companies**, **Contacts** (and the contact ↔ account relationships), **Subscriptions**, **Products**, **Work orders**, **Deals**, **Leads** and **Transactions**. Estimates and calendar exports can be uploaded too; they're recognised and left out.
2. **Upload CSV files** — all at once is fine. Each file is recognised by its columns and the list says what it will become.
3. Press **Import**. A large company takes about half a minute.
4. Check the numbers on screen against WorkHorse: **monthly recurring revenue** (before tax) and the **payments history** total should both say ✅ *matches*. Then spot-check a few customers you know well.

| From WorkHorse | Becomes |
|---|---|
| Companies (accounts) | Commercial customers |
| Sites | Each site under its company, or — for people without a company — a residential customer. The oldest site date becomes *Customer since*. |
| Contact ↔ account relationships, Contacts | Contacts on commercial customers; phones, cells, emails and *customer since* dates. Made-up addresses WorkHorse fills in when there's no real email (…@workhorse.com, …@wh.com, email@email.com, or your own office's address) are left out, and the second email is used when there is one. |
| Subscriptions | Recurring charges, price **before tax** (taxed ones marked taxable), billed here starting with WorkHorse's **next invoice date** |
| Products | Inventory items and prices (cost, sell price, brand, category) |
| Work orders | Service-call history with technicians (and helpers), times converted to local time. Not "waiting to be invoiced". |
| Deals | Proposals with salesperson, monthly amount and status (deals still at *Lead* are skipped). CS numbers fill the monitoring account #. |
| Leads | Prospects in the pipeline (skipped if they're already a customer) |
| Transactions | Invoices (numbered `WH-…`) and payments, including voided payments and refunds; declined payments show in the *Card & bank payment declines* report |

**Quiet by design:** nothing imported texts or emails customers, nothing is sent to QuickBooks (it's already there from WorkHorse), and no commissions are created from old deals. Customers with a live subscription or activity in the last two years are **active**; the rest are kept as **inactive** past customers.

**Importing again** with newer exports (for example the day you switch over) **updates** what's there and adds what's new — nothing is duplicated. **Remove imported data** (owner) takes everything that came from WorkHorse back out, leaving anything you added yourself.

**Until you switch over:** don't run monthly billing here for real customers while WorkHorse is still billing them.

**More than one office?** Everyone imports into the main office. Then add the other offices (Offices & warehouses) and use **Customers → Move to office…** to move each office's cities or ZIP codes there in one go; their open jobs move too. → [15](15-inventory-trucks-and-fleet.md#splitting-customers-and-quotes-by-office)

What WorkHorse exports don't include yet (ask WorkHorse support for them if you can): saved cards and bank accounts (these move processor-to-processor, not by CSV), invoice line items, central-station account details (zones, call lists, passcodes), and photos/documents.
