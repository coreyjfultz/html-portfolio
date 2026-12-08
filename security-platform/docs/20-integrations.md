# 20 — Connecting outside services

Every outside service is **optional**: Covenant Systems runs without any of them. Each one switches on features. Create every account with a **company email**, pay with the **company card**, and turn on **two-factor sign-in**. Keys and passwords you paste into Covenant Systems are stored encrypted and never shown again (fields say *Saved — leave blank to keep*).

| Service | Turns on | Guide |
|---|---|---|
| Email (SMTP) | Confirmations, calendar invites, invoices/pay links, signing links, portal invites, alerts | [Email](#email-smtp) |
| Twilio | Texts, the company phone line, click-to-call | [18](18-phone-texting-and-twilio.md) |
| Stripe | Card and bank (ACH) payments, saved payment methods | [Stripe](#stripe-card-and-bank-payments) |
| QuickBooks Online | Automatic accounting sync | [QuickBooks](#quickbooks-online) |
| Outlook / Google / iPhone calendars | Jobs in everyone's normal calendar | [Calendars](#calendars) |
| GPS tracking (Samsara, FTS GPS or other) | Live map, ETAs, dash-cam links | [GPS](#gps-tracking) |
| Maps & routing (OpenStreetMap, OSRM, Google) | Addresses on the map, drive times | [Maps](#maps-and-drive-times) |
| Claude API (Anthropic) | Reading supplier invoices, the help assistant | [Claude](#claude-api) |
| Inbound email (Postmark, Power Automate…) | Supplier invoices by email | [Supplier invoices](#supplier-invoices-by-email) |
| BuildingReports | Inspection reports done in BuildingReports filed automatically; two-way building sync | [BuildingReports](#buildingreports) |
| Off-site storage (Backblaze B2, S3…) | Off-site backups | [19](19-backups-and-security.md#step-3--off-site-copy) |
| Push notifications | Phone/computer notifications | [Nothing to set up](#push-notifications) |

---

## Email (SMTP)

*Settings → Texts & email → Email (SMTP).* Covenant Systems sends mail through a normal company mailbox, e.g. `office@yourcompany.com` (a shared or dedicated mailbox is best).

| Field | Microsoft 365 / Outlook.com | Google Workspace / Gmail | Other (your host's mail) |
|---|---|---|---|
| SMTP server | `smtp.office365.com` | `smtp.gmail.com` | from your email provider |
| Port | `587` | `587` | usually `587` (or `465`) |
| Username | the mailbox address | the mailbox address | the mailbox address |
| Password | the mailbox password (see below) | an **app password** (see below) | the mailbox password |
| Send from address | the same mailbox (or an alias it may send as) | the same mailbox | the same mailbox |

**Microsoft 365:** an administrator must allow **SMTP AUTH** for that mailbox: Microsoft 365 admin center → **Users → Active users →** the mailbox → **Mail → Manage email apps → tick "Authenticated SMTP"**. If the organization has *Security defaults* on, SMTP AUTH may be blocked; a dedicated mailbox with an exception, or an app password where allowed, solves it.

**Gmail / Google Workspace:** turn on 2-Step Verification for the account, then create an **App password** (Google Account → Security → 2-Step Verification → *App passwords*) and paste that 16-character password.

Click **Send test email**; the badge turns **Ready**. The *Recent messages* table on the same page shows every email/text with sent/failed status.

To improve delivery (avoid spam folders), ask whoever manages the domain to make sure **SPF and DKIM** are set up for the company domain (standard for Microsoft 365 / Google).

---

## Stripe (card and bank payments)

1. Create an account at **stripe.com** with the company's legal details and bank account (for payouts). Turn on two-step authentication.
2. Start in **Test mode** (toggle in the Stripe dashboard).
3. **Developers → API keys:** copy the **Secret key** (`sk_test_…` in test mode, `sk_live_…` later).
4. **Developers → Webhooks → Add endpoint:**
   - **Endpoint URL:** the address shown in Covenant Systems (*Settings → Payments*), e.g. `https://app.yourcompany.com/api/stripe/webhook`;
   - **Events:** `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.succeeded`, `payment_intent.payment_failed`.

   Save, then reveal and copy the **Signing secret** (`whsec_…`).
5. In Covenant Systems, *Settings → Payments → Stripe connection*: paste the **Secret key** and **Webhook signing secret**; choose whether to **offer bank (ACH) payments as well as cards**; **Save**.
6. **Test:** make a small invoice → **Get paid online → Copy link** → pay with test card `4242 4242 4242 4242` (any future date, any CVC, any ZIP). The payment should appear on the invoice within seconds.
7. **Go live:** switch Stripe to live mode, create the **live** webhook (same URL and events) and paste the **live** secret key and **live** signing secret into Covenant Systems.

For ACH, also turn on **US bank account / ACH Direct Debit** under Stripe *Settings → Payment methods*. Stripe's fees are deducted from payouts (about 2.9% + 30¢ per card payment; 0.8% capped at $5 for ACH; check current pricing).

---

## QuickBooks Online

**Menu → Accounting → QuickBooks Online.** One-time setup (allow 20 minutes). The screen repeats these steps with your exact *Redirect URI*:

1. Sign in at **developer.intuit.com** with the company's QuickBooks login → **Dashboard → Create an app** → *QuickBooks Online and Payments* → scope **Accounting**.
2. In the app's **Keys & credentials** (or *Keys & OAuth*), add the **Redirect URI** shown in Covenant Systems (`https://app.yourcompany.com/api/qbo/callback`).
3. Copy the **Client ID** and **Client Secret** into Covenant Systems.
4. **Environment:** start with **Sandbox (testing)** using the development keys and Intuit's sandbox company. Click **Connect to QuickBooks**, approve, then try **Sync now** with a test invoice.
5. For real use: in Intuit's portal complete the production questionnaire to get **production keys**, add the same redirect URI under *Production*, paste the production keys, set **Environment: Production**, **Connect to QuickBooks** again and choose the real company.
6. Pick the QuickBooks **item for invoice lines** and the **sales tax item** (your accountant can advise).

From then on customers, invoices (with edits and voids) and payments sync automatically ([16](16-billing-and-accounting.md#quickbooks-online-automatic-sync)), and QuickBooks **purchases and bills come in as expenses** every hour ([16](16-billing-and-accounting.md#expenses-from-quickbooks)); the same *Accounting* permission covers both. After the first import, check which category each QuickBooks expense account goes to. The connection renews itself as long as it's used; if it goes unused for about 100 days (or someone revokes it in QuickBooks), the Accounting page shows it's disconnected; click **Connect to QuickBooks** again.

---

## Calendars

Nothing to sign up for:

- **Email invites to technicians** need [email](#email-smtp) set up.
- **Subscribed feeds** work right away: **Calendar → Sync to Outlook / Google** ([13](13-service-calls-and-scheduling.md#outlook-google-and-iphone-calendars)).
- Set the **company time zone** and **public web address** in *Settings → Calendars*.

---

## GPS tracking

*Settings → Tracking & maps → Tracking provider.*

**Samsara:**

1. In Samsara: **Settings → Organization → API Tokens → Add an API token**, name it "Covenant Systems", scope **Read** for *Vehicles* (and *Vehicle locations*).
2. Paste it as **Samsara API token**; save.
3. On each Covenant Systems vehicle, set **GPS tracker / vehicle ID** to the vehicle's name or ID in Samsara. Optionally paste the vehicle's Samsara page as **Tracking page link** and the dash-cam view as **Dash cam link**.

**FTS GPS (Forward Thinking Systems / IntelliHub):**

1. FTS gives API access on request and doesn't publish its documentation. Contact FTS support (support@ftsgps.com, 1-866-221-1864) and ask for:
   - API access for your account;
   - the API documentation;
   - the login or key to use;
   - whether there's a cost.
2. Once the FTS request is connected, choose **FTS GPS**, paste the API username and password (or key) and the API address they give you, and save. Until then the settings page says *Waiting on FTS*.
3. Trucks are matched by **VIN**, so make sure each Covenant Systems vehicle has its VIN, and that it matches FTS. A **GPS tracker / vehicle ID** on the vehicle, if filled in, wins over the VIN.

If FTS can send positions to another system or offers a data feed, you can use it straight away with **Other provider** below.

**Any other provider** (Verizon Connect, Motive/KeepTruckin, GPS Insight, Linxup, Bouncie…):

- **JSON feed:** if they offer a URL that returns current positions, paste it (and a token if needed). Each vehicle record needs an ID and `lat`/`lng` (or `latitude`/`longitude`), optionally speed, heading, time and address.
- **Push (webhook):** have them POST positions to the private **push address** shown on the settings page, in the same JSON shape.

Then set each vehicle's tracker ID to match, or rely on the **VIN** if the provider sends one (`vin`).

---

## Maps and drive times

*Settings → Tracking & maps.*

| Setting | Free option | Paid option |
|---|---|---|
| **Find addresses on the map with** | **OpenStreetMap** (Nominatim; about 1 lookup/second; fine for a small company) | **Google Maps** (Geocoding API) |
| **Drive times from** | **Straight-line estimate** (no service), or **OSRM** road routing (public server, light use; or run your own) | **Google Maps with live traffic** (Distance Matrix API) |

**Google Maps key:** in **console.cloud.google.com** create a project → enable **Geocoding API** and **Distance Matrix API** → *APIs & Services → Credentials → Create credentials → API key* → **restrict** it to those two APIs (and ideally to your server's IP address) → paste as *Google Maps API key*. Google bills per request after a monthly free allowance; set a **budget alert** in Google Cloud billing.

---

## Claude API

Used for two optional features: **reading supplier invoices** (PDFs, photos, email text) and the **help assistant**.

1. Create an account at **console.anthropic.com** (company email), add a payment method, and set a **monthly spend limit** (*Settings → Limits*).
2. **API keys → Create key**, name it "Covenant Systems server". Copy it (shown once).
3. On the server, put it in `.env`: `ANTHROPIC_API_KEY=sk-ant-…`, then `docker compose up -d`.
4. *Settings → Receiving* shows **On** for automatic reading. For the assistant, also tick *Settings → Help assistant → Turn on*.

**Costs:** pay-as-you-go. A one-page supplier invoice typically costs a few cents to read; an assistant question similar. The assistant has a per-person daily limit.

**Data:** supplier invoice documents, and assistant questions with the matching training-library content, are sent to Anthropic's API to be processed. Customer records are not sent.

---

## Supplier invoices by email

*Settings → Receiving → Email intake* shows a **private address** (keep it secret). Get distributor invoice emails to it one of two ways:

**Postmark Inbound** (simplest; free tier fits typical volume):

1. Create a Postmark account → a **Server** → **Inbound** stream.
2. Set the inbound stream's **Webhook URL** to Covenant Systems' private address.
3. Postmark gives you an inbound email address (`…@inbound.postmarkapp.com`).
4. In Outlook / Microsoft 365 or Gmail, add a **rule**: emails **from your distributors** (or sent to `invoices@yourcompany.com`) → **forward** to the Postmark address.

**Microsoft Power Automate / Zapier / Make:** a flow *"When a new email arrives"* (filter by sender or folder) → **HTTP POST** to the private address with JSON:

```json
{ "from": "billing@adiglobal.com", "subject": "Invoice 12345", "text": "email body",
  "attachments": [ { "filename": "12345.pdf", "contentType": "application/pdf", "content": "<base64 file contents>" } ] }
```

Each PDF, image or CSV attachment becomes its own Receiving entry. Then add your distributors' email domains under **Trusted distributor email domains** (e.g. `adiglobal.com, anixter.com, wesco.com`) so their fully-matched invoices are received automatically; mail from anyone else always waits for review. If the address ever leaks, **Make a new address**.

---

## BuildingReports

For companies whose technicians do fire inspections in **BuildingReports** (barcode scanning, NFPA reports). Each finished BuildingReports inspection comes into Covenant Systems and is handled like one done here:

- it's filed on the right **customer and site**, matched by BuildingReports **building ID**, else by **address** (the ZIP must agree), else by name;
- the **fire system's** last/next inspection dates move on (never backwards). For an extinguisher report, every extinguisher at that building gets its annual date and a history entry;
- the **inspection job** on the schedule for that visit is linked to it;
- **deficiencies** open an unassigned **follow-up job** for the office to schedule (you can turn this off);
- the **BuildingReports PDF** is kept with the report. Staff open it with **BuildingReports PDF**; the customer and fire-marshal link has **Full BuildingReports report (PDF)**.

A report that can't be matched waits under **Fire inspections → From BuildingReports**. Choose the customer (and site), check what was read, and click **File report**. The building ID is saved, so the next report for that building files itself. A corrected report from BuildingReports (same report number) updates the one on file. BuildingReports reports can't be reopened here: correct them in BuildingReports.

Set it up in *Settings → BuildingReports*. There are two ways to connect.

### Report pickup (works today, nothing needed from BuildingReports)

1. Make an inbound email address that forwards to the **Report pickup address** shown in Settings. Use the same steps as [supplier invoices](#supplier-invoices-by-email): Postmark Inbound, or a Power Automate / Zapier flow.
2. In BuildingReports, add that email address as a **report recipient** for your buildings (or have reports cc'd to it).
3. Each PDF is read automatically by the [Claude API](#claude-api). Without a Claude key every report waits on the review list for the office to fill in.

Office staff can also **Upload BuildingReports PDFs** on the *From BuildingReports* page.

### API (two-way)

BuildingReports has an API. Its specification and keys come from BuildingReports on request: use the integration form on buildingreports.com or call 770-495-1993. Ask for:

- the API specification and how keys / logins work;
- which records can be read and written (buildings, devices, inspections, deficiencies, PDFs);
- whether they can notify another system when an inspection is finished;
- the cost.

Once the requests are filled in for their API, choose **API** in Settings and paste the address, account ID and key. Then:

- **Out:** every building with fire systems or extinguishers is sent to BuildingReports, and its building ID is saved here. Changes to a customer, site, fire system or extinguisher send that building again.
- **In:** finished inspections come back every 15 minutes (adjustable) through the same filing steps as above. **Sync now** runs it straight away.

Until the API is filled in, the page says *waiting on BuildingReports* and report pickup keeps working. **Download buildings (CSV)** lists every building with fire work and its Covenant ID, for loading into BuildingReports by hand.

---

## Push notifications

Nothing to sign up for. The server creates its own notification keys automatically; each person just taps **Turn on** in Team chat on each device ([02](02-install-devices.md)). Notifications go through Apple's, Google's or Microsoft's push service **without the message text**: the app fetches the text privately when the notification arrives.

---

## Alarm monitoring stations

See [14 — Receiving alarm signals](14-monitoring-systems-and-fire.md#receiving-alarm-signals-signal-feed). Give the station (or your receiver/middleware provider) the station's private **signal feed** address.
