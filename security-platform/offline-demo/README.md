# Covenant Systems offline demo (Android)

A phone app that contains **all of Covenant Systems, server included**, filled with the demo company. It needs no server, no Wi-Fi and no signal, so you can demo anywhere: in a truck, at a customer's, on a plane.

- **App name on the phone:** Covenant Demo (app ID `com.covenantsys.demo`). It installs **next to** the real Covenant Systems app; the two don't affect each other.
- **Size:** about 7 MB to download; the demo company takes a few MB more once it's running.
- **What's in it:** the same screens and the same server code as the real system: customers, proposals with e-signing and PDFs, service calls with photos, dispatch, inventory and trucks, billing, the customer portal, chat, reports, settings. Changes you make in the demo are kept until you reset it.

## Installing it on an Android phone

1. Get the file **`Covenant-Demo-offline.apk`** onto the phone: email it to yourself, put it in Google Drive, or copy it over USB.
2. On the phone, tap the file. If Android asks, allow your browser or Files app to **install unknown apps** (it's a one-time switch for that app).
3. Tap **Install**, then **Open**. If Play Protect warns that it doesn't recognise the app, choose **More details → Install anyway** (it's a test build, signed by you rather than by Google Play).

The **first launch takes about 10–20 seconds** while it builds the demo company. After that it opens straight away.

## Using it

- **Tap to sign in:** the sign-in screen lists the demo people (Owner, Office admin, Sales, Accounting, HR, Technician). Tap one to sign in as them. The password for all of them is `demo1234` if you'd rather type.
- **Customer portal:** tap **Customer portal** under the list, then **Customer** (Tom & Linda Becker). **Staff app** takes you back.
- **Switching people:** sign out (top right), then tap someone else.
- **Reset demo data:** on the sign-in screen, **Reset demo data** puts the demo company back the way it started, with dates moved up to today.
- **Emails and texts** "send" without leaving the phone. They show as sent on the customer's Communications tab and in the message log, so you can show the flow without anyone receiving anything.

### What needs the internet (and simply doesn't work offline)

- **Map backgrounds** (the job map and vehicle map show pins, but no streets without signal).
- **Outside services:** QuickBooks, card payments (Stripe), real texting and phone calls (Twilio), the AI assistant, vehicle GPS feeds, gas prices, off-site backups and push notifications. Their screens open, but connecting or using them fails with a message.
- **Backups and restore:** not available in the demo.

## How it works (for whoever maintains it)

```
 Phone: Covenant Demo app (Capacitor)
 ┌───────────────────────────────────────────────────────────────┐
 │ The normal web app (security-platform/public)                 │
 │        │  /api/... requests                                    │
 │        ▼                                                       │
 │ Service worker (dist/sw.js) = the real server code             │
 │   server/*.js bundled with esbuild, unchanged                  │
 │   node:sqlite  → SQLite compiled to WebAssembly (shims/sqlite) │
 │   node:fs      → files in memory (shims/fs)                    │
 │   node:crypto  → @noble hashes / ciphers (shims/crypto)        │
 │   saved to the phone's storage (IndexedDB) after each change   │
 └───────────────────────────────────────────────────────────────┘
```

| Path | What it is |
|---|---|
| `build.mjs` | Builds `dist/`: copies `../public`, adds the demo starter to each page, and bundles `src/sw.js` with the server. |
| `src/sw.js` | The service worker: starts SQLite, loads the saved demo (or runs `server/seed.js` on first launch), and answers `/api/` requests with the server's own request handler. |
| `src/boot.js`, `src/demo.css` | Runs before each page: waits for the built-in server, shows the start-up screen, adds the tap-to-sign-in list and **Reset demo data**. |
| `shims/` | Stand-ins for the parts of Node.js a phone doesn't have. |
| `app/` | The Android project (Capacitor 8). Its web folder is `../dist`. |
| `tools/wasm-hook.mjs` | Runs the server's test suite on the WebAssembly SQLite, to check the stand-in (see below). |

Because the server code is bundled **unchanged**, every improvement to Covenant Systems reaches the demo app the next time you build it.

## Building a new APK

### On GitHub (nothing to install)

Repository → **Actions** → **Covenant Systems offline demo (Android)** → **Run workflow**. When it finishes, download **Covenant-Demo-offline** from the run's **Artifacts**.

### On your own computer

Needs Node.js 22, Java 21 and the Android SDK (Android Studio installs both).

```bash
cd security-platform && npm ci            # the server's own packages (pdf-lib, …)
cd offline-demo && npm ci                 # esbuild, SQLite WebAssembly, crypto
cd app && npm ci --legacy-peer-deps       # Capacitor
cd .. && npm run android                  # builds dist/ and the APK
# → app/android/app/build/outputs/apk/debug/app-debug.apk
```

`npm run build` only rebuilds `dist/`. To try the demo in a desktop browser, serve `dist/` on `localhost` (for example `npx serve dist` or `python3 -m http.server --directory dist`) and open it in Chrome.

### Checking the SQLite stand-in

From `security-platform/`:

```bash
node --import ./offline-demo/tools/wasm-hook.mjs --test test/*.test.js
```

This runs the server's own tests with `node:sqlite` swapped for the WebAssembly version. Everything passes except the backup tests, which write database files to disk (not offered in the demo).

## Updating the app on a phone

Install the new APK over the old one. The demo company and anything you changed are kept. If a new version changes the demo data a lot, use **Reset demo data**.

The build is a **debug (test) build**, signed with a test key. Installing a build made on a different computer over an existing one fails with "App not installed"; uninstall the old **Covenant Demo** first.
