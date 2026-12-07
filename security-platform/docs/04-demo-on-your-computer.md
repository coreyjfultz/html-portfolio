# 04 — Demo server on your own computer

This guide runs a complete Covenant Systems **demo** in a virtual machine (VM) on your desktop or laptop, filled with a realistic demo company, so you can show someone how it all works: the office screens on your computer, and the technician side on real phones, including the Android app.

Allow **about 45 minutes** the first time, most of it waiting for downloads. After that, starting the demo takes a minute.

> ⚠️ **For demos only.** The demo sign-ins and their password are written in this guide, and the secure phone link can be reached from the internet while it's on. Don't put real customers or real passwords in the demo, and turn the link off when you're not demoing. To look at your **own** data, use the separate [private company copy](#a-private-copy-with-your-companys-own-data). For the real company, use a proper server ([01](01-install-server.md)).

---

## What you'll end up with

```
 Your computer
 ┌──────────────────────────────────────────────┐
 │  VirtualBox (or UTM on a Mac)                │
 │  ┌────────────────────────────────────────┐  │      phones on Wi-Fi or cellular
 │  │ Ubuntu Server VM                       │  │     ┌──────────────────────┐
 │  │  Covenant Systems  :3000 ◀─────────────┼──┼──── │ https://….trycloudflare.com │
 │  │  demo data (Demo Security & Fire)      │  │     │ (secure link, temporary)    │
 │  │  cloudflared  ───────────▶ Cloudflare ─┼──┼──▶  └──────────────────────┘
 │  └────────────────────────────────────────┘  │
 │  Browser: http://<VM address>:3000           │
 └──────────────────────────────────────────────┘
```

- **On your computer:** the office side in the browser at `http://<VM address>:3000`.
- **On phones:** a temporary secure `https://` link, so installing the app, notifications, camera, location and in-app calls all work, on Wi-Fi or cellular.

---

## What you need

| Item | Details |
|---|---|
| A computer | Windows 10/11 or a Mac, with **8 GB of memory or more** and **30 GB free disk**. |
| Virtualization software (free) | **Windows or an Intel Mac:** [VirtualBox](https://www.virtualbox.org/wiki/Downloads). **Apple-silicon Mac (M1/M2/M3/M4):** [UTM](https://mac.getutm.app). |
| Ubuntu Server 24.04 LTS (free) | From [ubuntu.com/download/server](https://ubuntu.com/download/server). Intel/AMD computers: the normal **amd64** download. Apple-silicon Macs: **Ubuntu Server for ARM** (*arm64*). |
| Internet | For the downloads and the phone link. |
| Phones (optional) | Any iPhone or Android phone. For the Android app, the `.apk` file (see [Step 7](#step-7--the-android-app)). |

> **Windows tip:** if VirtualBox complains that hardware virtualization is off, turn on *Intel VT-x* or *AMD-V/SVM* in the computer's BIOS/UEFI settings. If you use Hyper-V, WSL or Docker Desktop, VirtualBox 7.1+ still works, just a little slower.

---

## Step 1 — Create the virtual machine

### Windows or Intel Mac (VirtualBox)

1. Install VirtualBox and open it. Click **New**.
2. **Name:** `covenant-demo`. **ISO image:** choose the Ubuntu Server file you downloaded.
3. Tick **Skip Unattended Installation** (you'll install it yourself in Step 2; it's simpler to follow).
4. **Hardware:** memory **4096 MB**, processors **2**.
5. **Hard disk:** **25 GB**, leave the rest as it is. Click **Finish**.
6. Select the VM → **Settings → Network → Adapter 1 → Attached to: Bridged Adapter**, and pick your computer's Wi-Fi or Ethernet adapter. (This gives the VM its own address on your home network, so your computer's browser and phones on the same Wi-Fi can reach it.) Click **OK**.
7. Click **Start**.

### Apple-silicon Mac (UTM)

1. Install UTM and open it. Click **+ → Virtualize → Linux**.
2. **Boot ISO image:** the Ubuntu Server **arm64** file. Memory **4096 MB**, CPU cores **2**, storage **25 GB**. Save.
3. Before starting it, open the VM's settings → **Network → Network Mode: Bridged (Advanced)**, and choose your Wi-Fi (`en0`). Save.
4. Click **▶ Play**.

---

## Step 2 — Install Ubuntu Server

The installer is text-only: use the **arrow keys**, **Space** to tick, **Enter** to continue.

1. Language: **English**. If offered an installer update, choose **Continue without updating**.
2. Keyboard: your layout. Installation type: **Ubuntu Server** (not *minimized*).
3. Network: you should see an address like `192.168.1.57/24` next to the network card. **Write that address down**; it's the VM's address. (No address? Go back to the network setting in Step 1; it must be **Bridged**.)
4. Proxy: leave blank. Mirror: leave as is.
5. Storage: **Use an entire disk** (it's the VM's own 25 GB virtual disk, not your computer's) → **Done** → **Continue**.
6. Profile: your name, server name `covenant-demo`, username (e.g. `demo`) and a password you'll remember.
7. Ubuntu Pro: **Skip for now**.
8. **SSH: tick "Install OpenSSH server"** (so you can copy and paste commands from your computer in Step 3).
9. Featured snaps: tick nothing → **Done**.
10. Wait for **Installation complete**, choose **Reboot now**. If it says to remove the installation medium, just press **Enter**.

When you see `covenant-demo login:`, it's ready.

---

## Step 3 — Connect from your computer (so you can paste commands)

Typing long commands into the VM window is painful, and pasting doesn't work there. Connect from your computer instead:

- **Windows:** open **PowerShell** (Start menu → type *PowerShell*).
- **Mac:** open **Terminal** (Applications → Utilities).

Then, using your username and the address from Step 2:

```bash
ssh demo@192.168.1.57
```

Type `yes` the first time, then your password (nothing shows while you type; that's normal). You're in when the prompt looks like `demo@covenant-demo:~$`.

> Lost the address? Log in on the VM window and run `hostname -I`; the first number is the address.

---

## Step 4 — Install the demo (one command)

First, enter your password once (the one you made in Step 2). Nothing shows while you type it; press **Enter**:

```bash
sudo -v
```

Then run the installer. Type it exactly, or copy and paste it (in Windows Terminal, right-click or **Ctrl+Shift+V** pastes):

```bash
curl -fsSL https://covenantsys.com/demo.sh | sudo bash
```

In 3–5 minutes it:

1. installs Node.js 22 and Cloudflare's `cloudflared`;
2. downloads Covenant Systems;
3. loads the demo company (**Demo Security & Fire**: customers, jobs, technicians, inspections, inventory, trucks, time off, chat…);
4. sets it to start by itself whenever the VM starts;
5. opens a temporary **secure link** for phones.

It finishes by printing something like:

```
  Covenant Systems demo is running.

  On this network (computer browser):  http://192.168.1.57:3000
  Secure link for phones (anywhere):   https://quiet-river-example.trycloudflare.com

  Sign in:  owner@demo.local / demo1234   (also admin@, sales@, accounting@, hr@,
            and technicians mike@, sam@, jen@demo.local, same password)
```

---

## Step 5 — Open it on your computer

Open your browser at the **"On this network"** address, e.g. `http://192.168.1.57:3000`, and sign in as **owner@demo.local** / **demo1234**.

Everything in the office works here: dashboard, customers, scheduling, proposals, billing, inventory, reports, settings. (Your browser may say *Not secure* for this address because it's plain `http` on your own network; that's expected for a demo. Use the secure link if you'd rather not see it.)

**Make it look like his company (2 minutes):** **Settings → Company & billing** → change the company name, then **Upload logo** (the company icon is made automatically). Every screen, the sign-in page and the phone app pick it up.

---

## Step 6 — Phones: install it from the browser

Open the **secure link** (`https://….trycloudflare.com`) on the phone. Text it to yourself to avoid typing it.

- **iPhone:** in **Safari** → **Share** → **Add to Home Screen** → **Add**. Open it from the Home Screen.
- **Android:** in **Chrome** → **⋮** → **Install app** (or **Add to Home screen**).

Sign in as a **technician** (**mike@demo.local** / **demo1234**) to show the field side:
- **My Day:** today's jobs, clock in (it asks for location), start-of-day and vehicle checks.
- **A job:** "On my way", before/after photos with the camera, adding parts from the truck, the customer signing with a finger.
- **Team chat → Turn on** notifications, then send a message from the office computer and watch it pop up on the phone.

> The secure link changes every time the demo restarts. Get the current one any time with `sudo covenant-demo link`.

---

## Step 7 — The Android app

The Covenant app (the one that will go in Google Play later) can be installed now from a file:

1. Get **`Covenant-test-1.0.0.apk`**: download it from the repository's GitHub **Actions** page (**Covenant Systems mobile apps** → latest run → **Artifacts → Covenant-android-test**, a zip containing `app-debug.apk`), or use the copy you were sent.
2. Put it on the Android phone (email it to yourself, Google Drive, or a USB cable) and tap it.
3. Android asks to allow installing from this source (your browser, Gmail or Files app): **Settings → Allow from this source**, go back, **Install**. If Play Protect warns about an unknown app, tap **More details → Install anyway**. That's normal for apps from outside the Play Store.
4. Open **Covenant**, type the **secure link** (just `quiet-river-example.trycloudflare.com` is enough), tap **Continue**, then **Open Demo Security & Fire**, and sign in.

The test version also accepts the plain address on your Wi-Fi (`http://192.168.1.57:3000`), but camera, location and notifications need the secure `https` link.

To show the "Change company" flow, or after the link changes: **My account → This phone → Change company**, or tap **Change company** on the sign-in screen.

The iPhone version needs Apple's developer account first; on iPhones, use Step 6.

---

## No computer at all: the offline demo app (Android)

For a demo away from your desk, there's a separate app, **Covenant Demo**, with everything inside it: the server, the database and the demo company. It needs no VM, no Wi-Fi and no signal.

1. Get **`Covenant-Demo-offline.apk`**: the copy you were sent, or GitHub **Actions** → **Covenant Systems offline demo (Android)** → latest run → **Artifacts → Covenant-Demo-offline**.
2. Install it the same way as the app in Step 7. It installs **next to** the Covenant app and doesn't affect it.
3. Open **Covenant Demo**. The first launch takes 10–20 seconds while it builds the demo company.
4. The sign-in screen lists the demo people: **tap Owner, Office admin, Sales, Accounting, HR or Technician** to sign in as them. **Customer portal** (under the list) opens the customer's side.

Changes you make are kept on the phone. **Reset demo data** (on the sign-in screen) puts the demo company back the way it started, with dates moved up to today. Emails and texts show as *sent* on the customer's Communications tab but never leave the phone. Map backgrounds and the outside services (QuickBooks, card payments, real texts and calls, the AI assistant) need the internet. Details: [`offline-demo/README.md`](../offline-demo/README.md).

---

## Handing someone the demo: one .exe for Windows

To let someone try Covenant Systems on their own Windows PC (no VM, no internet, nothing to install), give them **`Covenant-Demo.exe`**: the copy you were sent, or GitHub **Actions** → **Covenant Systems demo for Windows (.exe)** → latest run → **Artifacts → Covenant-Demo-Windows**.

1. They double-click it. If Windows says **"Windows protected your PC"**, they click **More info → Run anyway** (the file isn't code-signed yet).
2. A black window says **Running at http://localhost:3210/** and the demo opens in their browser.
3. They click a person on the sign-in screen to sign in as them. **Customer portal** and **Reset demo data** are under the list.
4. They keep the black window open while using it; closing it stops the demo, and the next double-click carries on where they left off.

It runs the same server and demo company as this guide's VM, but only on that one computer. Details: [`desktop-demo/README.md`](../desktop-demo/README.md).

---

## A 15-minute demo script

| Minutes | Show | Sign in as |
|---|---|---|
| 0–3 | **Dashboard:** emergencies, accounts on test, alerts, today's jobs, money at a glance | owner (computer) |
| 3–5 | **A customer:** sites, systems with codes hidden behind **Show**, monitoring account, equipment and warranty dates, history | owner |
| 5–7 | **Calendar and dispatch board:** drag a job to another tech; booking over someone's time off is refused | owner |
| 7–10 | **The technician's phone:** clock in, My Day, a job with photos, parts, signature, complete | mike (phone) |
| 10–12 | **Proposal:** site-survey photo with markup, product photos, send it, sign it on the phone; the install job and invoice appear by themselves | sales / owner |
| 12–14 | **Inspections and Maintenance Due:** an inspection report, extinguisher dates | owner |
| 14–15 | **Team:** chat with notification on the phone, time-off request and approval, truck stock counts | owner + mike |

Reset everything to the starting point after a demo with `sudo covenant-demo reset`.

---

## Everyday commands

Run these in the VM (over `ssh`, Step 3):

| Command | What it does |
|---|---|
| `sudo covenant-demo status` | Shows the addresses, the current secure link and the sign-ins. |
| `sudo covenant-demo link` | Prints just the current secure phone link. |
| `sudo covenant-demo link-off` | Turns the secure link **off** (do this after a demo). |
| `sudo covenant-demo link-on` | Turns it back on, with a **new** link. |
| `sudo covenant-demo reset` | Wipes the demo and reloads the original demo company. |
| `sudo covenant-demo update` | Downloads the newest version of Covenant Systems (demo data is kept). |

If `covenant-demo` isn't found, run the Step 4 installer again; it's safe to repeat and keeps your demo data.
| `sudo covenant-demo stop` / `start` | Stops or starts the demo without shutting the VM down. |

**Shutting down:** `sudo poweroff` in the VM (or close the VM window → *Power off*). **Next time:** start the VM, wait for the login prompt, then run `sudo covenant-demo status` for the new link. The app starts by itself.

**Snapshot (optional):** in VirtualBox, **Take Snapshot** after Step 4. If anything ever goes wrong, restore the snapshot instead of reinstalling.

---

## A private copy with your company's own data

Next to the demo company you can run a **private copy holding your real WorkHorse data**. It's a separate app on the same VM, on port **3001**: its own database, its own owner login with a strong password, and nothing shared with the demo. Use it to see your own customers, subscriptions, jobs and payment history in Covenant Systems before you switch over.

**1. Copy the WorkHorse CSV files to the VM.** On your computer, put all the exported CSV files in one folder (e.g. `Documents\workhorse`), open PowerShell (Windows) or Terminal (Mac) **in that folder**, and run (with your VM user and address from Step 2):

```bash
ssh demo@192.168.1.57 "mkdir -p ~/workhorse"
scp *.csv demo@192.168.1.57:~/workhorse/
```

**2. Create the private copy** (in the VM, over `ssh`):

```bash
sudo covenant-demo company ~/workhorse
```

It lists each file and what it was recognised as, imports everything (about half a minute), and prints:

- the **owner login and password**: write it down, it isn't shown again;
- the **monthly recurring revenue** and **payment history** totals next to WorkHorse's own numbers, so you can check nothing was missed;
- the address to open: `http://<vm-address>:3001`.

The company name is taken from the files (add it in quotes to choose your own: `sudo covenant-demo company ~/workhorse "Our Company"`).

**3. Look around.** Customers, sites, recurring charges, products, service-call history with your technicians, proposals from deals, invoices and payments are all there. Texts and emails to customers are **switched off** in this copy, so nobody gets anything from it.

| Command | What it does |
|---|---|
| `sudo covenant-demo company ~/workhorse` | Creates the copy, or — with newer CSVs — updates it (no duplicates). |
| `sudo covenant-demo company-password` | Makes a new owner password (if it's lost). |
| `sudo covenant-demo company-link-on` / `company-link-off` | A temporary secure link to open it on phones away from your network. Turn it off when you're done. |
| `sudo covenant-demo company-remove` | Deletes the copy and all its data (asks you to type DELETE). |

> 🔒 **It's real customer data.** Keep the owner password private, only turn the phone link on while you need it, and remove the copy (and the CSVs: `rm -r ~/workhorse`) when you no longer need them. Don't run **monthly billing** in it while WorkHorse is still billing the same customers.

`sudo covenant-demo update` updates both the demo and the private copy; `status` shows both.

---

## Troubleshooting

| Problem | Fix |
|---|---|
| Step 2 shows no network address | The VM's network isn't **Bridged**. Power off the VM, fix it in Settings → Network, start again. On some office/guest Wi-Fi bridging is blocked; use a home network or a phone hotspot. |
| `curl: (22) The requested URL returned error: 404` | The address was mistyped. It's exactly `https://covenantsys.com/demo.sh`. |
| `sudo: Authentication failed` | Wrong password: it's the one you created in the Ubuntu installer (Step 2), not your Windows password. Run `sudo -v` first, then the installer. |
| `ssh` says *connection refused* or times out | OpenSSH wasn't ticked in Step 2: in the VM window run `sudo apt install -y openssh-server`. Also check the address with `hostname -I`. |
| The computer's browser can't open `http://<address>:3000` | Run `sudo covenant-demo status`. If it's not running: `sudo journalctl -u covenant-demo -n 50`. Make sure you typed `http://` (not https) and `:3000`. |
| No secure link is shown | Wait 10–20 seconds and run `sudo covenant-demo link`. Still nothing: `sudo covenant-demo link-on`. Networks that block outgoing connections (some offices, schools) can stop it; try home Wi-Fi or a hotspot. |
| The secure link stopped working | It changes on each restart and can occasionally drop. Run `sudo covenant-demo link-on` for a fresh one and re-enter it in the app (**Change company**). |
| The phone doesn't ask for location or camera | You're on the plain `http://192.168…` address. Use the secure link. |
| No notifications on iPhone | iOS 16.4+ is required, and it must be opened from the **Home Screen** icon, not from Safari. Then **Team chat → Turn on**. |
| The Android app says "No Covenant Systems server was found" | Check the link with `sudo covenant-demo link` and type it again. Make sure the phone has internet. |
| Everything is messed up after a demo | `sudo covenant-demo reset`. |

Done with the demo for good? Delete the VM in VirtualBox/UTM (**Remove → Delete all files**). Nothing else was installed on your computer except VirtualBox/UTM.
