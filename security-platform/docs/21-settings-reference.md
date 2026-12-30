# 21 — Settings reference

Every setting, tab by tab, with its default and what it does. **Menu → Settings.** Owners and administrators see every tab; HR sees *HR & time off*, *Users & logins* and *Roles & permissions*; backup settings are owner-only. Changes take effect immediately after **Save**.

Fields marked 🔒 are secrets: stored encrypted, never shown again (*Saved — leave blank to keep*).

---

## Offices & warehouses

Not a Settings tab: **Menu → Operations → Offices & warehouses** ([15](15-inventory-trucks-and-fleet.md#offices-and-warehouses)). The **office address** on the Field rules tab is the main office's.

## Company & billing

| Setting | Default | What it does |
|---|---|---|
| Company name, phone, email, license # | — | Printed on invoices, agreements, inspection reports, emails, texts (`{company}`), the portal. The company email also receives notices (declined proposals, portal sign-ups). |
| Address (printed on invoices) | — | |
| Sales tax rate % | 0 | Default tax on new invoices and proposals (tax-exempt customers get 0). |
| Payment terms (days) | 30 | Invoice due date = issue date + this. |
| Default labor rate / hr | 95 | Used on jobs and proposals unless the technician or job has its own. |
| Next invoice # / service call # / proposal # | 1001 | Numbering continues from here. Set to continue your existing numbers. |
| Invoice footer | "Thank you for your business!" | Payment instructions printed on every invoice. |
| Proposals valid for (days) | 30 | Default expiry of new proposals. |
| Default terms & conditions | starter text | Printed on proposals/agreements. **Have your attorney review.** |
| **Logo** | — | **Upload logo** / Remove. Used on documents, portal, sign-in page. Uploading one also makes a company icon if there isn't one yet. |
| **Company icon** | Covenant Systems shield | The square version of your brand: browser tab, phone home-screen icon (*Add to Home Screen* / *Install*), the menu, the customer portal and the Covenant Systems phone app. **Upload square icon** (a square image fills it), **Make from logo** (your logo centered on white), **Use initials** (e.g. "DS" in your logo's main color), or Remove. |

The **company name** also names the browser tab, the installed web app and the customer portal's home-screen icon (shortened to whole words that fit under an icon, about 13 characters).

## Payments

| Setting | Default | What it does |
|---|---|---|
| Secret key 🔒 | — | Stripe secret key (`sk_test_…` / `sk_live_…`). |
| Webhook signing secret 🔒 | — | From the Stripe webhook (`whsec_…`). The page shows the webhook URL and events to add. |
| Offer bank (ACH) payments as well as cards | on | |

Guide: [20 — Stripe](20-integrations.md#stripe-card-and-bank-payments).

The same tab has **Credits, late fees, reminders & statements** ([16](16-billing-and-accounting.md#credits-and-write-offs)):

| Setting | Default | What it does |
|---|---|---|
| Use credits automatically | on | New credits pay toward the oldest open invoices; credit left on the account pays toward each new invoice when it's sent. |
| Credit reasons / Write-off reasons | a starter list | One per line; offered when giving a credit or writing off. Any other reason can be typed. |
| Add late fees automatically | off | |
| Fee · Percentage · Minimum · Flat fee | percentage · 1.5% · $5 · $10 | |
| Grace period | 10 days | Days after the due date before the first fee. |
| How often · At most | each month · 3 | Again each month it stays unpaid, or once; the most fees per invoice. |
| Only when at least this much is owed | $10 | |
| Line description | Late fee | |
| Remind customers when invoices are past due | off | |
| Send on these days after the due date | 3,15,30 | One message per customer per stage, listing everything past due. |
| Also text the customer | on | Only customers who allow texts. |
| Run … each day after this hour | 8 | Late fees, reminders and automatic statements run once a day after this hour. |
| Email statements automatically each month | off | |
| On this day of the month | 1 | For the month before (1–28). |
| To customers who owe at least | $1 | |
| Message printed on statements | — | |

**What would happen today → Preview** shows today's late fees and reminders without sending; **Run now** runs them (owner/admin).

## Texts & email

| Setting | Default | What it does |
|---|---|---|
| SMTP server, port, username, password 🔒, send-from address | port 587 | Company mailbox for sending. **Send test email.** |
| Account SID, Auth token 🔒, Texting number | — | Twilio. **Send test text.** |
| Confirm with the customer when a job is scheduled or moved | on | Per customer's email/text preference. |
| Text/email the customer when the technician taps "On my way" | on | |
| Email technicians a calendar invite | on | When booked, moved or unassigned. |
| Message wording | built-in wording | **Edit message templates** opens [Message templates](#message-templates). |
| Recent messages | — | Log of every email/text with status. |

Guides: [20 — Email](20-integrations.md#email-smtp), [18 — Twilio](18-phone-texting-and-twilio.md).

## Automatic billing & booking

| Setting | Default | What it does |
|---|---|---|
| Turn on automatic billing | off | Create, send and collect recurring invoices every day ([16](16-billing-and-accounting.md#automatic-billing-and-autopay)). |
| Days before the 1st to create invoices | 10 | Unless the recurring charge has its own. |
| Run each day after this hour | 7 | |
| Retry declined autopay after | 3,7 | Days after the first decline. |
| Make a commission statement each month / on day | on / 1 | For the owner to approve, then payroll ([12](12-customers-and-sales.md#paying-commission-through-payroll)). |
| Supplier invoices need approval / auto-approve under / due after | on / $0 / 30 days | [16 — Paying suppliers](16-billing-and-accounting.md#paying-suppliers-through-quickbooks). |
| Estimates from sales/technicians need approval / who approves | on / owner | [12 — Owner approval](12-customers-and-sales.md#owner-approval-estimates-made-in-the-field). |
| New leads | tell all of sales | Or assign to each salesperson in turn. Also text them: on. |
| Remind technicians before each job / minutes / also by text | on / 60 / off | Plus the morning list at 6. |
| Tell the office what's coming due / days / to | on / 15 / company email | [14 — Coming due](14-monitoring-systems-and-fire.md#coming-due-the-15-day-heads-up-and-automatic-work-orders). |
| Make the work order automatically / days before | on / 7 | |
| Let customers pick an open time themselves (optional) | off | Off: customers request service with a preferred day and time of day. On: they can also pick a slot ([12 — Online booking](12-customers-and-sales.md#online-booking)). |
| When a customer books | hold & confirm | Or *instant*: assign a free technician and confirm. |
| Slot length / minimum notice / days ahead | 2 h / 24 h / 14 days | |
| Kinds of visit customers can book | service, maintenance, inspection, estimate | |

**Preview** and **Run now**, and the **Autopay history**, are on the same tab.

## Message templates

The wording of every email and text customers get, grouped: **Appointments** (confirmed/changed, on the way, survey), **Billing** (invoice with pay link, payment-method link, receipt, past-due reminder, account statement), **Sales** (proposal ready to sign, signed copy), **Fire & inspections** (inspection report), **Customer portal** (invitation).

- Open one, change the **subject**, **email** and (where there is one) **text**. Click a **{fill-in}** to insert it where your cursor is; the screen refuses unknown fill-ins (a typo like `{custmer}` would otherwise go to the customer as-is).
- **Preview** shows it with example details and your company name; **Reset to original** puts the built-in wording back.
- Texts over 160 characters are sent as 2 or more texts. Keep "Reply STOP to opt out" in the first text a customer gets.

**Saved replies** (same tab): ready-made texts/emails the office picks from when writing to a customer on their **Communications** tab ("Running late", "Payment reminder"…). `{customer}` and `{company}` are filled in.

## Raise prices (RMR updating)

Raise recurring charges for many customers at once: **Raise by %** and/or **add $**, or **set the price**, rounded to the cent, to **.99**, or up to the whole dollar. Narrow it by system, billing frequency, residential/commercial, office, "only charges under $…" and description. **Preview** lists every change (untick anyone to leave out); **Apply** saves them, used from the next bill, and records it in the activity log.

## Import (WorkHorse)

Upload WorkHorse CSV exports, import, check the totals, import again later, or remove imported data. See [03 — Moving your data from WorkHorse](03-first-time-setup.md#moving-your-data-from-workhorse).

## All settings (overview)

The first Settings tab lists every setting in groups (Company, Billing & payments, Sales & deals, Monitoring, Messages, Field work, People, Data) with a search box, each linking to where it's changed. Items marked **coming** aren't built yet.

## Calendars

| Setting | Default | What it does |
|---|---|---|
| Company time zone | America/New_York | Calendar feeds, invites and times in messages. |
| Public web address | — | `https://app.yourcompany.com`. **Required** for links in emails/texts, Twilio webhooks, Stripe/QuickBooks addresses. |
| Calendar feeds | — | Central and per-technician subscription links; make new links if one leaks. |

## Receiving

| Setting | Default | What it does |
|---|---|---|
| **Add stock automatically** when every line matches a part # you stock | on | Only for trusted senders / uploads. |
| Update each item's unit cost to the price on the latest invoice | on | |
| Trusted distributor email domains | — | e.g. `adiglobal.com, anixter.com`. Others always wait for review. |
| Reading PDFs & photos | — | Shows **On** when the server has `ANTHROPIC_API_KEY`. |
| Email intake address | — | Private address for forwarded invoices; **Make a new address** if it leaks. |

Guide: [15 — Receiving](15-inventory-trucks-and-fleet.md#receiving-supplier-invoices), [20 — Supplier invoices by email](20-integrations.md#supplier-invoices-by-email).

## BuildingReports

| Setting | Default | What it does |
|---|---|---|
| Connect to BuildingReports | off | Turns on filing of BuildingReports inspections. |
| How | Report pickup | **Report pickup:** reports emailed to the pickup address or uploaded. **API:** two-way sync through BuildingReports' Integration API. |
| API user ID / password | — | A BuildingReports user with API access. The password is stored encrypted and never shown again. |
| Organization ID | — | Only for partner logins that work in several companies' portals. |
| Bring in inspections from | FireScan, SprinklerScan, SuppressionScan, SafetyScan | The BuildingReports apps to check. |
| Check for new inspections every | 60 min | API only. Never more often than 15 minutes × the number of apps (BuildingReports allows 4 checks an hour). |
| Open a follow-up job for deficiencies | on | Unassigned, status New, for the office to schedule. |
| Mark the failed devices fixed in BuildingReports | on | API only: when the follow-up job is completed. |
| API address (Advanced) | BuildingReports' own | Only change if BuildingReports tells you to. |
| Link to their full report (Advanced) | — | BuildingReports' shared-report web address with `{token}`; each inspection then links to their full report. |
| Report pickup address | — | Private webhook for forwarded report emails; **New address** if it leaks. |

Guide: [20 — BuildingReports](20-integrations.md#buildingreports).

## Field rules

*Installations need a tick that the customer was trained* (default on; owners/admins can waive it per job) and the optional survey question *Did the technician show you how to use your new system?* are here too.

**Completing a job**

| Setting | Default |
|---|---|
| Require at least one "before" and one "after" photo | on |
| Job types that don't need photos | `estimate` |
| Require the parts used to be recorded, or "No parts used" ticked | on |
| Require the customer's signature | on |
| Job types that don't need a signature | `estimate` |
| Require serial numbers for serial-tracked equipment | on |
| …and a photo of each one's label / warranty info | on |

**Who books jobs**

| Setting | Default |
|---|---|
| Technicians can create service calls (e.g. on-call emergencies). A call a tech creates is assigned to them. | off |

Technicians never reschedule, reassign, cancel or delete service calls, whatever this setting says: the office does.

**Truck stock**

| Setting | Default |
|---|---|
| Weekly truck count day | Friday |
| Text each tech a reminder on count day; flag overdue trucks | on |
| Inventory manager (also gets count results) | — |

**Customer surveys**

| Setting | Default |
|---|---|
| Text / email a short survey after each completed job | on |
| Hours after the job to send it | 2 |
| Survey the same customer at most once every (days) | 30 |
| Job types to skip | `estimate` |
| Alert the owner at this many stars or fewer | 3 |
| Google review link (offered to 5-star customers) | — |
| Text message wording (`{company} {tech} {link}`) | built-in |

**Vehicle checklist**

| Setting | Default |
|---|---|
| How often techs check their truck | Every day (or Once a week / Off) |
| Must be done before starting the first job | on |
| Photos | Only when there's damage (or every check: front, back, left, right) |

**Start-of-day check**

| Setting | Default |
|---|---|
| Technicians must confirm their equipment before starting their first job | on |
| Spares to carry beyond what the jobs need | 1 |

**Alerts to the owner**

| Setting | Default |
|---|---|
| Email alerts to the owner(s) | on |
| Also text important alerts | off |
| Owner mobile for alert texts | — |

**Time clock & office location**

| Setting | Default |
|---|---|
| Office address, latitude, longitude | — (**Look up the address** / **Use this device's location**) |
| Counts as "at the office" within (metres) | 300 |
| Alert the owner when someone clocks in away from the office or without a location | on |
| Also alert on clock-outs away from the office | off |
| Clocking in at a job you're scheduled for today is OK (no alert) | on |

## Phone & on-call

**Company phone line (Twilio)**

| Setting | Default |
|---|---|
| Route calls through the app | off |
| Company Twilio number | blank = texting number |
| Office phone to ring during business hours | — |
| Office days (0 = Sun … 6 = Sat) | `1,2,3,4,5` |
| Opens / Closes | 08:00 / 17:00 |
| Webhook address to paste into Twilio, status address, **Make a new link** | — |

**Messages callers hear**: Greeting ("Thank you for calling {company}."), After hours, Voicemail prompt.

**On-call**

| Setting | Default |
|---|---|
| Announce the caller to the tech, who presses 1 to accept | on |
| Hours the answering tech can see that customer in the app | 24 |
| Email calendar invites and text techs about their on-call shifts | on |

**In-app calls (team to team)**

| Setting | Default |
|---|---|
| Allow in-app calls | on |
| Relay server | None (or Twilio / our own coturn) |
| Own relay addresses, own relay shared secret 🔒 | — |
| Address-lookup (STUN) servers | `stun:stun.l.google.com:19302` |

Guide: [18](18-phone-texting-and-twilio.md).

## Tracking & maps

| Setting | Default |
|---|---|
| Tracking provider | Not connected (or Samsara / FTS GPS / Other provider) |
| Samsara API token 🔒 | — |
| FTS GPS: API username, password 🔒 or key 🔒, API address (all from FTS) | — |
| Other provider: JSON feed URL, feed token 🔒; push address shown | — |
| Check every (minutes) | 2 |
| Find addresses on the map with | Off (or OpenStreetMap / Google Maps) |
| Drive times from | Straight-line estimate (or OSRM / Google Maps with live traffic) |
| Google Maps API key 🔒 | — |
| OSRM server | `https://router.project-osrm.org` |
| Average speed for estimates (mph) | 30 |

**Job costs: trucks & profit target** ([16](16-billing-and-accounting.md#profit-by-category))

| Setting | Default |
|---|---|
| Target profit margin on jobs | 30% |
| Average truck miles per gallon (each vehicle can have its own MPG) | 15 |
| Wear & tear per mile | $0.25 |
| Gas price | Set it here ($3.25), or the weekly published average (U.S. EIA, free API key, by region) |
| Road miles per straight-line mile (estimates without GPS) | 1.3 |

**Phone location while on the clock** ([15](15-inventory-trucks-and-fleet.md#phone-location-while-on-the-clock-optional))

| Setting | Default |
|---|---|
| Share people's phone location while they're on the clock | off |
| Roles it applies to | Technician |
| Send a location about every (seconds) | 60 |
| Alert the owner when a phone on the clock hasn't reported for (minutes) | 15 |
| Delete location history after (days) | 30 |
| Location policy people accept | standard wording |
| Map tiles URL | OpenStreetMap |
| Block booking a tech where they can't get there in time | On |
| Extra minutes between jobs | 10 |

Guide: [15](15-inventory-trucks-and-fleet.md#gps-tracking-and-the-live-map).

## HR & time off

| Setting | Default |
|---|---|
| Hours in a workday | 8 |
| Vacation / Sick / Personal hours per year (defaults) | 80 / 40 / 16 |
| Let people request more than they have left | off |
| **Who handles time-off requests:** Owners and admins also get every request | on |
| Owners and admins can approve or deny any request (off = supervisors only) | on |
| Turn on "My pay & benefits" for everyone | off |
| Payroll provider | QuickBooks Payroll (Workforce) (or Gusto / ADP / Paychex / Other) |
| Employee payroll site, name for "Other", payroll questions go to, note for employees | — |
| Ask before booking a job on a company holiday (emergencies excepted) | on |
| Holidays: **Add US holidays for {year}**, **+ Other holiday**, Remove | — |

Per-person allowances and carryover: **Time off → Balances → Set**. Guide: [17](17-the-team.md#time-off).

## Help assistant

| Setting | Default |
|---|---|
| Turn on the help assistant | off |
| Questions per person per day (0 = no limit) | 25 |
| Answer depth | Balanced (or Quick / Thorough) |
| Recent questions | log with answers and ratings |

Needs `ANTHROPIC_API_KEY` on the server. Guide: [17](17-the-team.md#help-assistant-optional).

## Dashboards

Owners and administrators. The **starting dashboard for each role**: which cards, in what order. **Edit** a role (same editor as *⚙ Customize*), or **Use standard** to go back to the built-in layout. People who customized their own dashboard keep it; everyone else sees the change right away. *Needs attention* is always first. Guide: [10 — The dashboard](10-getting-around.md#the-dashboard).

## Users & logins

The list of everyone who can sign in: name, title, email, role, **reports to**, technician profile, last sign-in, status. **+ Add user** / **Edit**: name, email, temporary password, role, job title, reports to, **home office** (with more than one office: their lists open on it, and the customers and quotes they add belong to it; blank = all offices), technician profile, **Active** (untick to block sign-in), reset password. Guide: [11](11-roles-and-permissions.md).

## Roles & permissions

Built-in roles (read-only, **Copy**) and custom roles (**+ New role**, **Edit**, delete when unused); owner-only to change. Guide: [11 — Custom roles](11-roles-and-permissions.md#custom-roles).

## Activity log

Read-only list of sign-ins, changes, deletes, password reveals, exports, chat reviews and backup actions (latest 500). Guide: [19](19-backups-and-security.md#the-activity-log).

## Backup & data (owner)

**Backups on this server**

| Setting | Default |
|---|---|
| Backup folder on the server | data folder → `backups` (or `BACKUP_DIR`) |
| Time of the nightly backup | 2 AM |
| Keep every backup from the last … days | 14 |
| Then one per week for … weeks | 8 |
| And one per month for … months | 12 |
| Backup password 🔒 | — (12+ characters) |

**Off-site copy**

| Setting | Default |
|---|---|
| Upload every backup off-site | off (needs a backup password) |
| Storage company | Backblaze B2 (or Amazon S3 / Cloudflare R2 / Wasabi / Other) |
| Storage address (S3 endpoint), bucket name | — |
| Folder in the bucket | `secureops` |
| Key ID, Secret key 🔒 | — |
| Lock each backup against deletion for … days | 30 |
| Lock type | Compliance |
| Region | worked out from the address |

Plus **Test connection**, **Show off-site backups**, the backups list, **Back up now**, **Run a restore test**, History, restore instructions, and **Export to spreadsheet** (CSV of customers, contacts, invoices, payments, expenses, service calls, inventory, systems, vehicles; passwords never included). Non-owners see only the spreadsheet exports. Guide: [19](19-backups-and-security.md).

---

## Server settings (`.env`)

A few things are set on the server instead of in the app ([01](01-install-server.md#step-7--settings-file-env)):

| Variable | Purpose |
|---|---|
| `DOMAIN` | The web address (Docker/Caddy HTTPS). |
| `TZ` | Server time zone. |
| `ANTHROPIC_API_KEY` | Claude API (invoice reading, help assistant). |
| `BACKUP_DIR`, `BACKUP_HOUR`, `BACKUP_DISABLED=1` | Override backup folder/time; turn nightly backups off. |
| `BACKUP_PASSPHRASE`, `OFFSITE_ENDPOINT`, `OFFSITE_BUCKET`, `OFFSITE_PREFIX`, `OFFSITE_KEY_ID`, `OFFSITE_SECRET` | Used when restoring onto a new server. |
| `TURN_SECRET`, `TURN_URLS` | Your own relay server for in-app calls. |
| `LITESTREAM_*` | Continuous database backup. |
| `APP_SECRET` | Use a fixed encryption key instead of `secret.key`. |
| `SMTP_*`, `TWILIO_*`, `STRIPE_*`, `QBO_*`, `SAMSARA_API_TOKEN`, `GOOGLE_MAPS_KEY` | Optional overrides of the in-app values. |
