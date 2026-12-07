# Covenant Systems demo for Windows (.exe)

One file, **`Covenant-Demo.exe`**, with everything inside it: the server, the web app and the demo company. Nothing to install and no internet needed. Give it to anyone with a Windows 10 or 11 PC to try Covenant Systems.

## For the person testing it

1. Save **`Covenant-Demo.exe`** anywhere, for example the Desktop or Downloads.
2. **Double-click it.** Windows may warn you first, because the file isn't signed by a publisher Windows knows yet:
   - **"Windows protected your PC"** (SmartScreen): click **More info**, then **Run anyway**.
   - If your browser or antivirus held back the download, choose **Keep** or **Allow**.
3. A black window opens and says **Running at http://localhost:3210/**, and the demo opens in your web browser. The first time takes a few seconds while it sets up the demo company.
4. On the sign-in screen, **click a person** (Owner, Office admin, Sales, Accounting, HR or Technician) to sign in as them. The password for everyone is `demo1234` if you'd rather type it.
5. **Keep the black window open** while you use the demo. Closing it stops the demo; double-click the .exe again to carry on where you left off.

| To… | Do this |
|---|---|
| See the customer's side | **Customer portal** under the list of people, then **Customer** |
| Switch person | **Sign out** (top right), then click someone else |
| Start over with fresh demo data | **Reset demo data** on the sign-in screen |
| See the phone layout | Make the browser window narrow: the screens rearrange the way they do on a phone |

**Emails and texts** "send" without leaving the computer. They show as sent on the customer's Communications tab, so you can show the flow without anyone receiving anything. **Map backgrounds** and the outside services (QuickBooks, card payments, real texting and calls, the AI assistant) need the internet and real accounts, so they won't connect in the demo.

The demo only answers on this computer (`localhost`). Other computers and phones on the network can't reach it.

### Where it keeps things

`%LOCALAPPDATA%\Covenant Systems Demo` (paste that into File Explorer's address bar). `data` is the demo company, `app` is the unpacked web app. To remove the demo completely, close it, delete the .exe and delete that folder.

## How it's built (for whoever maintains it)

The .exe is the official **Node.js** for Windows with the Covenant Systems server and web app added to it as a [Node single executable application](https://nodejs.org/api/single-executable-applications.html). It runs the same server code as a real installation, on the same built-in SQLite database, so every improvement to Covenant Systems reaches the demo the next time it's built.

| Path | What it is |
|---|---|
| `build.mjs` | Builds `dist/Covenant-Demo.exe`: bundles the server and `src/main.js` with esbuild, packs the web app files, downloads the matching Windows `node.exe` from nodejs.org (checksum checked), injects the bundle, and sets the icon and file details. |
| `src/prelude.cjs` | Runs first: picks the data folder, unpacks the web app, and turns on the "sent, but not really" email and text settings. |
| `src/main.js` | The launcher: starts the server on port 3210 (or the next free one), fills in the demo company the first time, opens the browser, and handles **Reset demo data**. Opening it a second time just opens the browser on the one already running. |
| `covenant.ico` | The icon (made from `public/icons/icon-512.png`). |
| `tools/smoke-test.mjs` | Starts the .exe and checks sign-in, demo data, PDFs, saving, restart and reset. |

The sign-in list and **Reset demo data** come from `../offline-demo/src/boot.js` (shared with the Android demo).

### Building a new .exe

**On GitHub:** **Actions** → **Covenant Systems demo for Windows (.exe)** → **Run workflow**. It builds the .exe, then starts it on a Windows computer and runs the checks. Download **Covenant-Demo-Windows** from the run's **Artifacts**.

**On your own computer** (Windows, macOS or Linux, Node.js 22):

```bash
cd security-platform && npm ci
cd desktop-demo && npm ci && node build.mjs     # → dist/Covenant-Demo.exe (about 87 MB)
node build.mjs --native                          # also dist/covenant-demo for this computer, to try it
node tools/smoke-test.mjs dist/covenant-demo     # (on Windows: dist/Covenant-Demo.exe)
```

The .exe uses the same Node.js version as the computer that builds it.

### Getting rid of the "unknown publisher" warning

The warning appears because the .exe isn't code-signed. For a wider handout, buy a code-signing certificate (an OV or EV certificate from a provider such as Sectigo or DigiCert, roughly $200–$500 a year) or use Microsoft's Azure Trusted Signing, and sign `dist/Covenant-Demo.exe` with `signtool` after building. Signed files build up SmartScreen reputation as more people run them.
