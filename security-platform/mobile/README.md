# Covenant Systems phone apps (Android and iPhone)

This folder is the **Covenant Systems app** for Android and iPhone. You publish it and you're in charge of it; the companies that use Covenant Systems each run their own server.

- **App ID:** `com.covenantsys.app` (permanent: never change it once people have installed the app)
- **Name on the home screen:** Covenant (short enough to fit under the icon)
- **Name in the App Store / Google Play:** Covenant Systems (set in App Store Connect and the Play Console)
- **Publisher:** Covenant Systems
- **Web addresses:** covenantsys.app (sign-in, app links, the store listings' support/privacy pages), covenantsys.com (company website), covenantsystems.app (redirects to covenantsys.app)
- **Built with:** [Capacitor 8](https://capacitorjs.com) (a standard way to package a web app as a real phone app)

---

## 1. How it works

```
 Phone app (this folder)                        A company's Covenant Systems server
 ┌──────────────────────────┐   first launch    ┌────────────────────────────┐
 │ "Company address" screen │ ───────────────▶  │ /api/public/app-info       │
 │  app.dadscompany.com     │   "yes, I'm       │  name, logo                │
 └──────────────────────────┘    Covenant Systems"     └────────────────────────────┘
              │ remembered on the phone
              ▼
 ┌──────────────────────────┐                   ┌────────────────────────────┐
 │ The company's Covenant Systems  │ ◀──── loads ───── │ the normal Covenant Systems app   │
 │ in a full-screen view,   │                   │ (same as in a browser)     │
 │ + notifications, camera, │ ── device token ▶ │ /api/push/device           │
 │   location, microphone   │                   │                            │
 └──────────────────────────┘                   └────────────────────────────┘
```

- **One app, any company.** On first launch it asks for the company's address (like Slack does). It checks that a Covenant Systems server answers there, shows the company's name and logo, and remembers it. **Change company** is on the sign-in screen and under **My account → This phone**.
- **The screens come from the server.** The app is a native shell around the company's own Covenant Systems, so **almost every improvement reaches the app the moment the server is updated**, with no new app version. You only release a new app version when this folder changes (native features, icons, permissions, the address screen).
- **Only the chosen company's server gets the native features.** It's loaded as the app's own origin; any other website opens in the phone's browser.
- **Each company's branding:** the address screen shows the company's icon and name as soon as it's found; after that, sign-in, the menu and every screen use the company's logo, icon and name from its server (*Settings → Company & billing → Logo / Company icon*). The "can't reach" screen keeps the company's name and icon on the phone. The installed app's own icon and name stay **Covenant Systems** (one app for every company); on Android, **My account → This phone → Add [company] to home screen** adds a shortcut with the company's own icon and name.
- **Permissions it asks for:** camera (job and survey photos), microphone (in-app calls), location (only at the moment of clocking in or out), notifications.

| Folder / file | What it is |
|---|---|
| `www/` | The app's own screens: the company-address screen (`index.html`, `connect.js`) and the "can't reach your company" screen (`offline.html`). |
| `capacitor.config.json` | App ID, name, settings. |
| `android/` | The Android project. Custom code: `app/src/main/java/com/covenantsys/app/` (`MainActivity.java`, `CompanyPlugin.java`). |
| `ios/` | The iPhone project (open `ios/App/App.xcodeproj` in Xcode). Custom code: `ios/App/App/CovenantApp.swift`. |
| `tools/make-icons.cjs` | Redraws the app icons and launch screens from the Covenant Systems shield. |
| `../.github/workflows/covenant-mobile.yml` (repository root) | Builds both apps on GitHub's computers. |

On the server side, the app uses `server/native.js` (app-info, device tokens, sending notifications) and `public/js/native.js` (the web app's side of the bridge).

---

## 2. Accounts you (the publisher) need

| For | Account | Cost | Needed when |
|---|---|---|---|
| Android | None to build and hand out the APK yourself. | Free | Now |
| Android, long term | Google **developer verification** for apps installed outside the Play Store (Google is phasing this in; check its current rules), or a **Google Play Console** account to publish on Play. | $25 once (Play) | Before Google's rule reaches the U.S., or to publish on Play |
| iPhone | **Apple Developer Program**, in your name or your business's. | $99 / year | Before any iPhone can install the app |
| Notifications (both) | **Firebase** project (Google), free tier. | Free | To get notifications in the app |

Keep these accounts in **your** name: you publish the app for every company that uses Covenant Systems.

---

## 3. Building

### On GitHub (no software needed on your computer)

Open the repository on GitHub → **Actions** → **Covenant Systems mobile apps** → **Run workflow**. It also runs by itself whenever this folder changes. When it finishes, open the run and download from **Artifacts**:

| Artifact | What | Needs |
|---|---|---|
| `Covenant-android-test` | `app-debug.apk`: a test build anyone can install. Allows `http://` addresses for testing on a local network. | Nothing |
| `Covenant-android-release` | Signed `app-release.apk` (to hand out) and `app-release.aab` (for Google Play). | The Android signing secrets ([4.1](#41-your-signing-key-do-this-once-and-guard-it)) |
| `Covenant-ios` | Signed `.ipa`. | The Apple secrets ([6.3](#63-signing-secrets-for-github)) |

The iPhone job always **compiles** the app on a Mac (to catch mistakes) even without Apple secrets.

### On your own computer

Install [Node.js 22](https://nodejs.org), then in this folder:

```bash
npm ci --legacy-peer-deps      # once, and after updating packages
npx cap sync                   # after changing www/ or capacitor.config.json
```

- **Android:** install [Android Studio](https://developer.android.com/studio), then `npx cap open android` and press ▶ (with a phone plugged in or an emulator). Or from the command line: `npm run android:debug` → `android/app/build/outputs/apk/debug/app-debug.apk`.
- **iPhone:** needs a **Mac with Xcode**. `npx cap open ios`, choose your team under *Signing & Capabilities*, plug in an iPhone and press ▶.

---

## 4. Android: handing out the app without the Play Store

### 4.1 Your signing key (do this once, and guard it)

Every release must be signed with **the same key**, or phones refuse to update and people must uninstall first. **If you lose this key you can never update the app for existing users.**

Create it once (needs Java; Android Studio includes it):

```bash
keytool -genkeypair -v -keystore covenant-upload.jks -alias covenant -keyalg RSA -keysize 4096 -validity 10000
```

- Pick a strong password and store **the `.jks` file and the password** in your password manager **and** an offline backup (e.g. a USB drive in a safe).
- **Never** commit it to Git (the repository ignores `*.jks`).

Then either:

- **Local builds:** create `android/keystore.properties` (ignored by Git):
  ```
  storeFile=/full/path/to/covenant-upload.jks
  storePassword=...
  keyAlias=covenant
  keyPassword=...
  ```
  and run `npm run android:release` → `android/app/build/outputs/apk/release/app-release.apk`.
- **GitHub builds:** repository → **Settings → Secrets and variables → Actions → New repository secret**:

  | Secret | Value |
  |---|---|
  | `ANDROID_KEYSTORE_BASE64` | The key file as text: `base64 -w0 covenant-upload.jks` (Mac: `base64 -i covenant-upload.jks`) |
  | `ANDROID_KEYSTORE_PASSWORD` | Its password |
  | `ANDROID_KEY_ALIAS` | `covenant` |
  | `ANDROID_KEY_PASSWORD` | The key password (same as above if you only set one) |

### 4.2 Hand it out

1. Put `app-release.apk` somewhere people can download it: the company's website, a shared drive, or the Covenant Systems server itself (e.g. at `https://app.yourcompany.com/Covenant Systems.apk`, see below).
2. Text or email the link. On the phone: tap the link → **Download** → open it → Android asks to **allow installing apps from this source** (once) → **Install**.
3. Open **Covenant Systems**, enter the company address, sign in, and allow notifications, camera and location when asked.

Android may show **"Unknown app"** or a **Play Protect** scan the first time; that's normal for apps from outside the Play Store. Tap *More details → Install anyway* if needed.

To serve the APK from a Covenant Systems server, copy it into `security-platform/public/` on that server (for example as `Covenant Systems.apk`). Files there are served as-is.

### 4.3 Releasing an update

1. In `android/app/build.gradle`, raise `versionCode` by 1 and set `versionName` (e.g. `1.0.1`). Also raise the iPhone version (5.3) so they match.
2. Build the signed APK (same key!) and replace the download.
3. Tell people to download and install it over the old one (their sign-in and company address are kept).

Remember: most changes are server changes and **don't need an app update**.

### 4.4 Google Play (optional, later)

Upload `app-release.aab` in the Play Console (create the app with ID `com.covenantsys.app`; let Google manage the app signing key; your `.jks` becomes the *upload* key). Play needs a privacy policy URL, the data-safety form, screenshots, and a review. Then updates are automatic for everyone.

**Location while on the clock:** the app uses a *foreground service* of type `location` (with a permanent notification) and only "while in use" location permission; it does **not** ask for "all the time" (background) location. In the Play Console, fill in the **foreground service** declaration (type: location; purpose: shares the employee's location with their employer while they're clocked in, started by the user clocking in, stopped at clock-out; a short video of clock-in → notification → clock-out helps) and, in the data-safety form, declare **precise location**, collected, shared with the employer (the company running the server), for app functionality.

---

## 5. Notifications in the app (Firebase)

In a browser, Covenant Systems uses Web Push. Inside the app, notifications go through **Firebase Cloud Messaging (FCM)**, which also delivers to iPhones through Apple. You set this up **once for the app**; then each company's server gets the same key file.

Until it's set up, the app works fine; it just doesn't show notifications (the Team chat "Turn on" banner doesn't appear).

### 5.1 Create the Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Add project** → name it `Covenant Systems App` (Google Analytics not needed).
2. **Add an Android app:** package name `com.covenantsys.app` → **Register** → download **`google-services.json`**.
3. **Add an iOS app:** bundle ID `com.covenantsys.app` → download **`GoogleService-Info.plist`**.
4. **iPhone notifications:** in your Apple Developer account → *Certificates, Identifiers & Profiles* → **Keys** → **+** → tick **Apple Push Notifications service (APNs)** → download the `.p8` key (once only!). In Firebase → *Project settings → Cloud Messaging → Apple app configuration* → **upload the APNs key**, with its Key ID and your Team ID.
5. **Server key:** Firebase → *Project settings → Service accounts* → **Generate new private key** → a `.json` file. Treat it like a password.

### 5.2 Put the files in place

| File | Where | Committed to Git? |
|---|---|---|
| `google-services.json` | `mobile/android/app/google-services.json`, or GitHub secret `GOOGLE_SERVICES_JSON` (paste the file's contents) | No (ignored) |
| `GoogleService-Info.plist` | `mobile/ios/App/App/GoogleService-Info.plist`, or GitHub secret `GOOGLE_SERVICE_INFO_PLIST` | No (ignored). In Xcode, also drag it into the *App* group once so it's included in the app. |
| Service account `.json` | **On each company's server** (below) | Never |

Then rebuild the apps.

### 5.3 Turn it on for a company's server

On the server (Docker install), next to `docker-compose.yml`:

1. Copy the service-account file there as `firebase-service-account.json`.
2. In `docker-compose.yml`, remove the `#` from the line `- ./firebase-service-account.json:/config/firebase.json:ro`.
3. In `.env`, add `FCM_SERVICE_ACCOUNT_FILE=/config/firebase.json`.
4. `docker compose up -d`.

Without Docker: put the file somewhere only the service can read, and add `FCM_SERVICE_ACCOUNT_FILE=/path/to/file.json` to `/etc/secureops.env`.

**Check:** `https://app.thecompany.com/api/public/app-info` shows `"app_notifications":true`. In the app, **Team chat → Turn on** notifications.

**What's sent:** the notification title and short text (e.g. "Mike asked for time off", or a chat message's first line) pass through Google (and Apple for iPhones) to reach the phone, as with any app's notifications. Nothing else is shared.

---

## 6. iPhone

Apple doesn't allow installing apps from a website link in the U.S., so every option goes through your **Apple Developer** account.

### 6.1 Choosing how to hand it out

| Option | Best for | How |
|---|---|---|
| **Ad hoc** | Employees of a small company, quickly | Register each iPhone (up to 100 per year) in your developer account, make an *Ad Hoc* profile, build, and share the `.ipa` (e.g. through a link page or Apple Configurator). New phones need a rebuild. |
| **Unlisted App Store app** | Long term, any number of companies and phones | Submit to App Store review, then request *unlisted* distribution. It never shows in search; only people with the link can install it. Updates are automatic. **Recommended** once things settle. |
| **TestFlight** | Trying it out | Up to 10,000 testers by email or link. Each build expires after 90 days. |
| Enterprise program | Not for you | Only for large organizations' internal apps. |

### 6.2 With a Mac (simplest)

`npx cap open ios` → select the **App** target → *Signing & Capabilities* → choose your team (Xcode creates the certificates and profiles) → **Product → Archive** → **Distribute App** → *App Store Connect* (TestFlight / App Store / unlisted) or *Release Testing* (ad hoc).

Check *Signing & Capabilities* shows **Push Notifications** and **Background Modes → Remote notifications** (the project includes both).

### 6.3 Signing secrets for GitHub (no Mac needed)

Create in your developer account: an **Apple Distribution certificate** (export it with its private key as a `.p12`; this step needs a Mac's Keychain once, or generate the request with OpenSSL) and a **provisioning profile** for `com.covenantsys.app` (*Ad Hoc* or *App Store*). Then add these repository secrets:

| Secret | Value |
|---|---|
| `IOS_CERTIFICATE_P12_BASE64` | `base64` of the `.p12` |
| `IOS_CERTIFICATE_PASSWORD` | The `.p12` password |
| `IOS_PROVISIONING_PROFILE_BASE64` | `base64` of the `.mobileprovision` |
| `IOS_TEAM_ID` | Your 10-character Team ID |
| `IOS_EXPORT_METHOD` | `release-testing` (ad hoc) or `app-store-connect` |

The workflow then produces a signed `.ipa` (artifact `Covenant-ios`). Upload App Store builds with Apple's **Transporter** app or `xcrun altool`.

### 6.4 iPhone version numbers

In Xcode → App target → *General*: **Version** (e.g. 1.0.1, matching Android's `versionName`) and **Build** (raise by 1 for every upload).

---

## 7. Testing

- **Against a test server on your network:** the Android *test* build (`app-debug.apk`) accepts `http://192.168.x.x:3000` addresses. Release builds and iPhones require `https://`.
- **Things to check on a real phone** after each app release: the address screen finds the company; sign-in survives closing the app; **Change company**; job photo from the camera; site survey photo with markup; clock in (location prompt); in-app call (microphone); notifications on and a test chat message; tapping a notification opens the right screen; the back button.

---

## 8. Known limits (and the workarounds)

| Limit | Workaround |
|---|---|
| **Downloads** (CSV exports, backups, PDFs) don't save from inside the app. | Do those from a computer's browser (they're office tasks). Customers get signed PDFs by email. |
| iPhone: the app needs the internet to start (no offline copy of the screens). | Same as the browser version: Covenant Systems always works live against the server. |
| No notifications until Firebase is set up. | Section 5. |
| Android: Google's developer verification for apps outside Play is being phased in. | Register as a developer with Google when it applies to the U.S., or publish on Play. |
| iPhone: location while on the clock stops if the person swipes the app away. | It starts again when they open the app; the office is alerted in between. App Store review: explain in the notes that location is shared only while the employee is clocked in, with the location indicator showing (Background Modes → Location updates is on for this). |

---

## 9. Release checklist

- [ ] Versions raised (Android `versionCode`/`versionName`, iPhone Version/Build).
- [ ] `npx cap sync` run; GitHub build green for both apps.
- [ ] Tested on a real Android phone and iPhone (section 7).
- [ ] Signed with **the same** Android key; `.jks` still backed up.
- [ ] New APK uploaded where people download it; iPhone build submitted / shared.
- [ ] Note in the repository what changed.
