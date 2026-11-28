# Covenant Systems website

The public website for covenantsys.com (and covenantsys.app / covenantsystems.app):

| File | Page |
|---|---|
| `index.html` | Landing page |
| `privacy.html` | Privacy policy (linked from the app stores and the app) |
| `support.html` | Support, contact and **account deletion** (Google Play requires a deletion page) |
| `assets/` | Stylesheet, logo, screenshots |

Plain HTML and CSS: no build step, no cookies, analytics, external fonts or scripts. Upload the whole
folder to any web host (it's set up for the Hostinger Business Web Hosting plan) so `index.html` is the
site's home page.

Before publishing:

- Have an attorney review `privacy.html`, and update the company name if the business is registered
  under a different legal name (for example an LLC doing business as Covenant Systems).
- Create the mailboxes (or forwarders) the pages use: hello@, support@ and privacy@covenantsys.com.

Screenshots come from the demo data (`npm run seed`); retake them after big screen changes.
