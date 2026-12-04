# GPL Automations

A cloud-ready automation dashboard for **Godrej Properties (GPL)** designed for **Vercel**, allowing you to run automations from anywhere (desktop or mobile) without your laptop.

## Key Features

- **Extensible Platform Architecture**: Add new automations in `src/automations/<id>/` and register them in `src/automations/registry.ts`.
- **Strictly Isolated Report Vaults**: Every automation stores its reports under its own isolated namespace (`reports/<automation-id>/`), so reports from different automations never mix.
- **Date & Time Stamped History**: Every execution records its exact IST date & time, duration, Run ID, and full results.
- **Responsive Desktop & Mobile UI**: Clean table layout on desktop and stacked card layout on mobile phones.
- **One-Click Exports**: Download any saved report as **Excel (`.xlsx`)**, standalone **HTML**, **CSV**, or **JSON**.
- **Built-in Automation — SSL & Domain Expiry Monitor (`ssl-domain-expiry`)**:
  - Audits SSL Certificate Expiry (via Node TLS handshake) and Domain Registration Expiry (via RDAP with WHOIS fallback) across all configured property URLs.
  - Edit, paste, or import target URLs directly from the dashboard.
- **Built-in Automation — LP Monotype & Page Analysis (`monotype-page-analysis`)**:
  - Audits GPL landing pages using headless Chromium (`playwright-core` + `@sparticuz/chromium` on Vercel) with cache-busting (`?busted=`), HTTP 200 availability, password protection checks, and strict Monotype GI Sans typography validation.
  - Generates isolated 5-column Excel (`.xlsx`), responsive HTML, CSV, and JSON reports.
- **Built-in Automation — Landing Page Analysis (`landing-page-analysis`)**:
  - Full 20-column GPL landing page QA & tracking audit via headless Chromium: cache-busting, HTTP 200, password protection, `GTM-M7T2KZD` & other GTM tags, Salesforce Beacon, Microsoft Clarity, Monotype GI Sans, live lead form submission + GCLID/IP payload & API response capture, SEO metadata, and Desktop/Mobile Page Speed.
  - Generates isolated 20-column Excel (`.xlsx`), responsive HTML, CSV, and JSON reports.

---

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser. Local reports and custom URL lists are stored cleanly inside `storage/reports/<automation-id>/` and `storage/configs/<automation-id>/`.

The original Playwright CLI suite also remains available:

```bash
npm test
```

---

## Deploying on Vercel

1. Push this project to a GitHub/GitLab/Bitbucket repository (or deploy directly with `npx vercel`).
2. Import the repository into **Vercel** (Next.js is auto-detected).
3. **Enable Permanent Report Storage (Recommended)**:
   - In your Vercel project dashboard, go to **Storage** → **Create Database / Store** → **Blob**.
   - Connect the Blob store to your project (this automatically sets `BLOB_READ_WRITE_TOKEN`).
   - Redeploy so all saved reports and custom URL lists persist permanently across deployments and cold starts.
4. *(Optional)* Set `DASHBOARD_PASSWORD` in **Project Settings → Environment Variables** if you want to require a password before anyone can access the dashboard.

---

## Adding Future Automations

1. Create a new module at `src/automations/<new-automation-id>/index.ts` implementing `AutomationDefinition`.
2. Add it to `REGISTERED_AUTOMATIONS` in `src/automations/registry.ts`.
3. Reports and configs for `<new-automation-id>` will automatically save in `reports/<new-automation-id>/` and `configs/<new-automation-id>/`, completely isolated from `ssl-domain-expiry` and all other automations.
