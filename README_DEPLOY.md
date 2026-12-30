# Glass Nexus India SaaS v1.0 — Deployment & Migration Guide

## 1. Folder Overview
- Root HTML pages: `login.html`, `index.html`, `office.html`, `update.html`, `pending.html`, `dispatch.html`, `search.html`, `size-finder.html`, `breakage.html`, `load-monitoring.html`, `reports.html`, `history.html`, `archive.html`, `admin.html`, `super-admin.html`
- Shared assets: `styles.css`, `core.js`, `logoManager.js`, `reports.js`
- Security & Serverless: `database.rules.json`, `netlify.toml`, `netlify/functions/ai-ocr.js`

## 2. Configure Test & Live Environments
1. Create a second Firebase project for staging/testing (`glass-erp-test`).
2. Update `FIREBASE_TEST_CONFIG` in `core.js` if not already filled during ZIP export.
3. Push this folder to a GitHub repository with two branches: `main` (Live) and `test` (Staging).
4. Connect the repository to Netlify and enable Branch Deploy for `test` so Netlify serves:
   - Live: `https://yourapp.netlify.app`
   - Test: `https://test--yourapp.netlify.app`

## 3. Configure AI OCR Environment Variables on Netlify
Go to **Netlify -> Site configuration -> Environment variables** and add:
- `GEMINI_API_KEYS` = `AIzaKey1,AIzaKey2,AIzaKey3`
- `GROQ_API_KEY` = `gsk_...` (optional secondary audit)
- `OPENROUTER_API_KEY` = `sk-or-...` (optional fallback audit)

## 4. Publish Firebase Security Rules
Open **Firebase Console -> Realtime Database -> Rules**, paste the contents of `database.rules.json`, and click **Publish**.

## 5. Enable Google Sign-In & Authorized Domains
Open **Firebase Console -> Authentication -> Sign-in method**, enable Email/Password and Google, and add your Netlify domains to **Authorized domains**.

## 6. Grant Yourself Super Admin Access
1. Log into `super-admin.html` with your primary Google or Email account.
2. Copy the UID shown on the access screen.
3. In Firebase Realtime Database, create node: `super_admins/{YOUR_UID}: true`.
4. Reload `super-admin.html` to create and manage unlimited companies.

## 7. Migrate Existing Single-Company Data
Use Tab 3 ("Old DB -> SaaS Converter") in the ZIP Builder tool to wrap your exported single-company backup JSON under `companies/cmp_amba_001/`, add `company_codes/AMBA01`, and tag existing users with `companyId`.
Always test the import on your Staging Firebase project first before importing into Live.
