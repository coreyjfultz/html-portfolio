# 15 — Inventory, trucks and the fleet

This guide covers inventory (warehouse and trucks), receiving supplier invoices, standard truck stock and weekly counts, tools, vehicles, the daily vehicle checklist, GPS tracking with the live map, and the drive-time checks used when scheduling.

---

## Offices and warehouses

**Menu → Operations → Offices & warehouses** (owners and administrators make changes; everyone can look). Use it when the company has **more than one office** and/or a **warehouse separate from the office** (e.g. where extinguishers, recharge cylinders and spare equipment are kept).

| Field | Notes |
|---|---|
| **Name**, **What it is** | *office*, *warehouse* or *office + warehouse*. |
| Address, phone, email, manager | The address is put on the map (when address lookup is on, Settings → Tracking & maps); you can also type the latitude/longitude. |
| **Main (head) office** | Only one. Its address is the company address used elsewhere. |
| **Keeps inventory here** | Stock can be received, counted and transferred here. On by default for warehouses. |
| **Main stockroom** | Only one: where stock goes unless you pick another place, and where trucks restock when their own office keeps no stock. Ticking it on another place moves the title (each place keeps its own stock). |
| **Clock-in area** | How close counts as "here" for clocking in and out. |

The list shows each place's technicians, trucks, customers, open jobs and what's in stock (click to see the items).

**What the office does elsewhere:**

- **Customers** have an **Office** (who serves them). **New jobs** use the customer's office (you can change it on the job), and drive miles for job costing and the sales estimate are worked out **from that office**.
- **Technicians** have a **Home office**, **vehicles** are **Based at** an office. A truck **restocks from, and returns extras to, its own office's stockroom** when that office keeps inventory; otherwise the main stockroom. Job materials are picked from the same place.
- **Clocking in at any office or warehouse** counts as "at the office".
- **Customers** and **Service calls** lists get an **office filter**, and most **reports** can be run for one office ([16](16-billing-and-accounting.md#reports)).

### Splitting customers and quotes by office

Once there's more than one office (say Indianapolis and Cambridge), each customer, job and quote belongs to one of them:

- **Home office for each person** (*Settings → Users & logins → Edit → Home office*). Their **Customers, Service calls, Proposals** lists and the **Dispatch board** open on that office. **All offices** is one click away in the office filter, and the app remembers the last office they picked. Leave it blank for people who work across offices (they see everything).
- **New customers** belong to the office of whoever adds them (or the main office); pick another in the **Office** field. The customer page shows their office, and the customer list shows an **Office** column when you look at all offices.
- **Quote from office.** A new proposal is quoted from the **customer's office**; pick another under **Edit details → Quote from office** (e.g. a Cambridge crew quoting a job near Indianapolis). That office's **name, address and phone** go at the top of the proposal, the PDF and the signing page; drive miles in *Will this job make money?* are worked out from it; and when it's signed the **install job is run from that office**. Quotes from the main office look exactly as before.
- **Their phone number on messages.** Appointment confirmations, *on my way* texts and proposal emails give the **job's or quote's office phone** (set **Phone** on the office), else the company phone.
- **Moving a customer** to another office (edit their **Office**) moves their **jobs that haven't started** and **draft quotes** with them. Finished work and signed agreements stay where they were done.
- **Moving many at once, by city or ZIP** (owners and administrators): **Customers → Move to office…** (or the same button on Offices & warehouses). This is how you split the customers after the WorkHorse import, which puts everyone in the main office.
  1. Pick the office to **Move to**, and optionally **Only customers now at** one office.
  2. Type **cities** and/or **ZIP codes**, separated by commas, or click them in the list below (each shows how many customers are there). A ZIP can be its first 3 or 4 digits: *473* means every ZIP from 47301 to 47399. City names aren't case sensitive.
  3. **Preview who matches.** A customer matches when their **service address** (or **billing address**, if they have no service address) or **any of their sites** is in one of those areas. *Matched on* shows which. ⚠ marks customers who also have places elsewhere, so you can decide.
  4. Untick anyone who shouldn't move, then **Move**. Their unstarted jobs and draft quotes go with them, and the Activity log records the move. Inactive customers are left out unless you tick *Include inactive customers*. You can move anyone back the same way.
- **Dispatch board by office:** pick the office to see its technicians and jobs (plus anyone from another office booked on its jobs) and its *Needs scheduling* list.
- **New leads** take turns among the **salespeople at that office** (and those with no home office) when *Assign new leads to each salesperson in turn* is on.
- The **Jobs map** and **Live map** show every office 🏢 and warehouse 🏭.

Moving stock between places: **Inventory → Transfer** (pick from/to: any stockroom or truck).

---

## Inventory

**Menu → Inventory.** Every item you stock, with the quantity at **each office/warehouse that keeps stock** (the main stockroom first), on **each truck**, and in total. Tick **Low stock only** to see what needs reordering.

### Items — **+ New item**

| Field | Notes |
|---|---|
| **SKU / part #** | Your own part number. |
| **Item name**, category, manufacturer | |
| **Unit cost**, **sell price** | Cost is used for inventory value and profit; updated from supplier invoices if you allow it. Sell price fills proposals and invoices. |
| **Reorder when total below** | Low-stock alert level (warehouse + trucks). Shown on the dashboard. |
| **Track serial numbers** | For cameras, recorders, panels…: each unit used on a job needs a serial # (and label photo) ([13](13-service-calls-and-scheduling.md#serial-numbers-and-warranty-photos)). |
| **Manufacturer warranty (months)** | Sets the warranty end date for installed units. |
| **Standard truck stock (per vehicle)** / **Most to keep on a truck** | Minimum and maximum every truck should carry ([below](#truck-stock-and-weekly-counts)). |
| **Distributor part #s** | The part numbers your distributors use for this item, comma-separated (e.g. `ADI: 1234-56, Anixter: QX-9`). Supplier invoices match on these. The system adds them by itself as you match invoice lines. |
| Active, notes | Inactive items disappear from pick lists but keep their history. |

**Product photo:** open an item → **Photo** card → **📷 Add photo** (or **Replace** / **Remove**). Use a clear picture of the product (the manufacturer's product image is ideal). The photo shows as a thumbnail in the inventory list and, if the proposal allows it, next to the item on proposals ([12](12-customers-and-sales.md#product-photos-on-the-proposal)). Owners, administrators and accounting add photos; everyone who sees inventory sees them. Photos are resized automatically.

### Moving stock

| Button | What it does |
|---|---|
| **Receive stock** | Add items to the warehouse (or a truck). Optionally records the purchase as an **expense**. Usually done through **Receiving** instead (below). |
| **Transfer / load truck** | Move items between the warehouse and a truck, or truck to truck. |
| **Physical count** | Enter the counted quantity for a location; the difference is recorded as an adjustment. |

Every movement (received, transferred, used on job SC-1042, counted, returned…) is kept in the item's **history** with who and when. **Parts used on a job are deducted from the tech's truck automatically.**

---

### Where a product was sold

On a product's page, **Where it was sold** lists every invoice line it was on (date, invoice, customer, quantity, amount), plus the proposals and jobs it was on, with totals and **Export CSV**. Parts used on a job carry the product onto the invoice made from the job; older lines that mention the product's SKU are matched too (marked ≈). On invoices, pick the **Product** on a line to link it.

## Receiving (supplier invoices)

**Menu → Receiving.** Distributor invoices and packing slips become stock without typing them in.

### Three ways in

1. **Upload invoice (PDF / photo / CSV)** on the Receiving page.
2. **📷 Photo of slip:** photograph a packing slip on the phone.
3. **Email:** forward distributor emails to the private Receiving address (*Settings → Receiving → Email intake*); each PDF, photo or CSV attachment becomes an entry ([20](20-integrations.md#supplier-invoices-by-email)).

### What happens

- **CSV files** are read directly. **PDFs, photos and email text** are read automatically by the Claude API, if `ANTHROPIC_API_KEY` is set on the server ([20](20-integrations.md#claude-api)); without it, those wait for you to enter the lines by hand.
- Each line is **matched to your inventory** by part # (yours, or the distributor part #s on the item).
- If **every line matches** and the sender's email domain is on the **trusted distributor** list (*Settings → Receiving*), the invoice is **received automatically**: stock added to the warehouse, the purchase logged as an **expense**, and item **costs updated** (if *update costs* is on).
- Otherwise it waits in the **review inbox**, shown **side by side with the original document**. Fix or match lines (**+ Line**, ✕ to remove), then **Receive into stock**, or **Reject**. **Read again** re-reads the document.
- When you match a line by hand, the distributor's part # is remembered on the item, so next time it matches by itself.

Mail from senders that aren't trusted **always** waits for review, so a spoofed email can't change your stock.

---

## Truck stock and weekly counts

**Menu → Truck stock** (owners, admins, accounting) and each technician's **My Day**.

### Standard truck stock

The idea: every truck carries a **standard set** of everyday parts (batteries, contacts, wire, connectors, a spare panel or two). That means enough to work, not a pile of extras.

- On each item, **Standard truck stock (per vehicle)** is the minimum and **Most to keep on a truck** the maximum. **+ Add to standard truck stock** on the Truck stock page does the same.
- **+ Exception:** a different minimum/maximum for one truck (e.g. the fire truck carries more smoke detectors).
- For each truck the page shows what's **short** (below minimum) and what's **too many** (above maximum), with dollar values.
- **Restock from warehouse** fills the shortages in one step; **Return extras** sends the excess back.
- Items a truck keeps using from its stock but that aren't on the standard list are **suggested** for it.

### Weekly blind count

On the **count day** (*Settings → Field rules → Truck stock*, default **Friday**), each tech counts **every item and tool on their truck** from **My Day → Weekly count**. It's a *blind* count: the expected quantities aren't shown, only what they find.

When submitted:

- differences **correct the truck's stock** automatically;
- if anything's off, the **owner and the inventory manager** are alerted with the items and the **dollar value** of the difference;
- **missing tools** are flagged.

Techs get a **reminder text** on count day (if *reminders* is on), and trucks that missed their count are flagged as overdue. On Truck stock, **Mark reviewed** clears a count once someone has looked at it.

---

## Tools

**Menu → Tools.** Ladders, meters, drills, testers, fish tapes: anything that isn't a part.

| Field | Notes |
|---|---|
| Tool, **asset tag**, category, serial # | Label tools with asset tags to tell identical ones apart. |
| **Kept on vehicle** | Which truck it lives on (empty = shop). |
| Qty, status | *In service*, *Needs repair*, *Missing*. |
| Purchased, cost, last counted, notes | |

Tools are part of the **weekly truck count** and the **start-of-day check** ([13](13-service-calls-and-scheduling.md#start-of-day-equipment-check)). Missing tools alert the owner.

---

## Vehicles

**Menu → Vehicles → + New vehicle:** unit # / name, year, make, model, plate, VIN, **assigned technician**, status, current mileage, **tire pressure target (psi)** (used by the vehicle check), next service miles/date, registration and insurance expiry, GPS **tracker / vehicle ID**, **tracking page link**, **dash cam link**, notes.

The vehicle page shows:

- **On-board stock** and its value, with **Load from warehouse**, **Unload to warehouse** and **Count** per item;
- **expenses** for the vehicle (fuel, repairs; **+ Expense**);
- **vehicle check** history with photos;
- the **live location** (with tracking set up), and buttons to open the vehicle in your tracking system and its **dash cam** (owners/admins).

Service, registration and insurance dates appear on **Maintenance Due**.

---

## Vehicle checklist

*Settings → Field rules → Vehicle checklist*: how often (**Every day** (default), **Once a week**, **Off**), whether it **must be done before the first job** (default yes), and **photos** (*only when there's damage* (default) or *every check: front, back, left and right*).

On **My Day**, the tech goes through:

| Section | Items |
|---|---|
| **Under the hood** | Engine oil level; coolant and washer fluid; no leaks under the truck |
| **Tires** | **Pressure of each tire** (entered as numbers, compared with the truck's target); tread depth and sidewalls |
| **Lights** | Headlights (low/high); brake lights; turn signals and hazards; reverse lights / backup alarm; amber / work lights |
| **Walk-around** | No new dents, scratches or damage (**photos required** if there is); windshield, windows, mirrors; wipers; no warning lights on the dash; ladder rack and ladders secured; fire extinguisher and first-aid kit in the truck |
| **Clean truck** | Cab and cargo area clean and organized; outside clean |

Plus the **odometer reading** (keeps the vehicle's mileage current, which drives service reminders).

Any problem (low tire, light out, damage, warning light…) **alerts the owner and admins** with the details and photos. If the check is required, *On my way* / *Start job* wait until it's done. An approved start-of-day check also counts.

---

## GPS tracking and the live map

*Settings → Tracking & maps*. Optional; nothing here is needed to run the business.

### Connecting your tracking system

| Provider | Setup |
|---|---|
| **Samsara** | Create an API token in Samsara (read access to vehicles is enough) and paste it as *Samsara API token*. |
| **Other provider** | Either a **JSON feed URL** the app checks every few minutes (optional token), or have your provider **POST** positions to the private *push address* shown on the settings page. Each position needs a vehicle ID plus `lat`/`lng` (also accepted: `latitude`, `longitude`, `lon`; optional `speed`, `heading`, `time`, `address`). |

Then on each **vehicle**, enter its **GPS tracker / vehicle ID** exactly as the tracking system names it. *Check every (minutes)* sets how often positions are fetched (default 2).

### Address lookup (geocoding)

To put customers and sites on the map, choose *Find addresses on the map with*: **OpenStreetMap** (free, about one lookup per second, fine for a small company) or **Google Maps** (needs a Google Maps API key with the Geocoding API). Addresses are looked up in the background; unknown ones are marked *Address not found on map*.

### The live map

**Menu → Live map** (owners/admins): every truck (colored by technician, with speed and last update), **today's jobs** and the **office**. The **team panel** lists each technician: clocked in or not, current job, next job, **drive time** to it, and **whether they'll make it on time** (late ones highlighted).

### Phone location while on the clock (optional)

Instead of (or as well as) truck trackers, the **Covenant app** can share each person's **phone location while they're clocked in**. No hardware or monthly fee. It's **off** until an owner turns it on.

**Turning it on:** *Settings → Tracking & maps → Phone location while on the clock*:

| Setting | Default | Notes |
|---|---|---|
| Share people's phone location while they're on the clock | off | |
| Roles it applies to | Technician | Tick any roles (custom roles too). Owners are never tracked. |
| Send a location about every (seconds) | 60 | 30–600. The phone also sends more often while driving. |
| Alert the owner when a phone on the clock hasn't reported for (minutes) | 15 | |
| Delete location history after (days) | 30 | Deleted automatically. |
| Location policy | standard wording | What people read and accept. Changing it asks everyone to accept again. |

**Before you turn it on:** give everyone the policy in writing and check your state's rules. Some states (for example New York, Connecticut and Delaware) require written notice of electronic monitoring, and New York also requires a signed acknowledgment. The in-app acceptance (with name, date and time in the Activity log) helps, but have your attorney review the wording. [Sample policy](#sample-location-policy) below.

**What the employee sees:**

1. The first time they clock in after it's turned on, the **policy** appears. **I understand — clock in** records their acceptance (once, and again if the wording changes). **Not now** cancels the clock-in.
2. The phone asks to allow location: choose **While using the app** (Android: *Allow only while using the app*).
3. While clocked in, the clock card says *📍 Sharing your location until you clock out*. **Android** shows a permanent notification (*"on the clock: sharing your location until you clock out"*); **iPhone** shows the blue location indicator.
4. **Clock out** stops it straight away. The server refuses anything sent off the clock.

| On | Sharing in the background? |
|---|---|
| **Android app** (version 1.1 or later) | Yes: screen off, phone in a pocket, other apps open. |
| **iPhone app** (once installed from the App Store / TestFlight) | Yes, with the blue indicator. If they swipe the app away it stops until they open it again (the office is alerted). |
| **Phone or computer browser** | Only while the page is open. |
| Older Android app (1.0) | Only while the app is open. Install 1.1. |

**What the office sees** (owners and administrators only), **Menu → Live map**:

- **On the clock** panel: everyone being tracked, *Sharing* / *Not updating* / *Location off*, how long ago, phone battery and model.
- Their pins on the map (initials; grey if not updating). Technician cards use the phone for the **drive time and arrival estimate** when there's no truck GPS (or the phone is newer).
- **Route**: the day's path with start, hourly marks and last position; pick another day (as far back as history is kept). **Viewing a route is recorded in the Activity log.**
- **Alerts** (Dashboard → Alerts): *"[name] is on the clock but isn't sharing a location"* and *"[name]'s location hasn't updated in N minutes"*. Usually a dead battery, no signal, location turned off, or they clocked in from a computer.

**Mixing with truck GPS:** both show on the map. The truck says where the truck is; the phone says where the person is.

#### Sample location policy

This is the standard wording the app shows (adapt it in Settings; have your attorney review it):

> **Location sharing while on the clock**
>
> While this feature is on, the company app shares your phone's location with the company while you are clocked in, about once a minute and more often while you are driving.
>
> - It starts when you clock in and stops when you clock out. Nothing is collected while you are off the clock.
> - While it is sharing, your phone shows a notice (Android: a "sharing your location" notification; iPhone: the location indicator).
> - It is used to dispatch the closest technician, give customers accurate arrival times, keep you safe when working alone, and check time and travel records.
> - Only owners and administrators can see it. Viewing someone's route is recorded in the activity log.
> - Location history is deleted automatically after the number of days set by the company (30 days unless you are told otherwise).
> - If you turn location off or leave your phone behind while on the clock, the office is told so they can check on you.
>
> Questions about this policy: ask your supervisor or HR.

Many companies also add a line on company-owned vs personal phones and, where the law requires, a signed paper copy kept in the personnel file.

## Drive-time checks when scheduling

With *Block booking a tech where they can't get there in time* **On** (default), booking or moving a job checks the drive from the tech's **previous job** (and to their **next** one), plus *Extra minutes between jobs* (default 10). If it doesn't fit, owners/admins can **Book anyway**.

Drive times come from *Drive times from*:

| Option | Notes |
|---|---|
| **Straight-line estimate** (default) | Distance ÷ *average speed* (default 30 mph). No outside service. |
| **OSRM road routing** | Real road distances, free public server (fine for light use) or your own. |
| **Google Maps with live traffic** | Most accurate; needs a Google Maps API key (Distance Matrix API); billed by Google per lookup. |

Results are cached so the same trip isn't looked up repeatedly. The map tiles (background map) come from OpenStreetMap by default; a different tile server can be set.
