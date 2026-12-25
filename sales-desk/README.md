# DigiTell Sales Desk

In-house customer follow-up and sales system: a daily call list per person, a file for every company, deals, quotes the client opens and accepts online, step-by-step follow-ups, automatic rules, forecast and reports. Arabic, works on phone and computer.

Customisable from Settings, no code needed: own fields, tags, statuses, call results, call scripts, pipelines with a checklist per stage, products, roles and permissions, automatic rules, sharing out, score rules, public forms, the order of the company page, and each person's theme, menu, columns and dashboards. After the sale: contracts, payments and renewals.

- Node 22.13+, no npm packages. Data is one SQLite file in `DATA_DIR` (default `./data`).
- Run: `node server.js`. Tests: `npm test`.
- Settings: copy `.env.example` to `.env`.

## Server

`docker compose up -d --build` starts container `digitell-sales` on port 3000 inside network `digitell_default`. Caddy sends the site address to `digitell-sales:3000`.

## Loading companies

Company lists are never stored in this repository. Load one from Settings-level access in the app (الشركات > تحميل ملف) or on the server:

    docker cp companies.csv digitell-sales:/tmp/companies.csv
    docker exec digitell-sales node tools/import.js /tmp/companies.csv

Loading the same list again is safe: existing companies are matched by list id, then name and country, then website, then phone plus a shared name word. Whatever the team wrote is kept. The app takes files up to 60 MB; split a larger list into parts of about 9,000 rows and load them with `tools/import.js` so the container stays inside its memory limit.

## Backup

A copy of the database is made every day in `data/backups`, last 14 kept. To go back: stop the container, replace `data/sales.db` with a copy, delete `data/sales.db-wal` and `data/sales.db-shm`, start it.

Uploaded files are in `data/files` and are not part of that copy.

## Other programs

Settings > الربط makes a key for reading and adding companies, deals, tasks, quotes, payments and contracts under `/api/`, sent as `Authorization: Bearer <key>`.

## Countries

Works for clients in Egypt, Saudi Arabia and the other Gulf states. Settings > الدول والعملات holds, per client country, the currency, tax and tax number, plus where the team works (clock) and the exchange rates used for totals. Rates are typed in, not updated from the internet. Tax starts at 0: check with an accountant before adding it. Quotes are not tax invoices (no ETA or ZATCA link).

## Rules worth knowing

- One company belongs to one person, so two people never call the same company.
- The list skips countries on their weekend and numbers that only work inside the client's country (800).
- No answer: tries again the same day, then after 2 and 4 working days, then rests for 60 days.
- The app never sends messages by itself. WhatsApp and email open on the person's device with the text ready.
- "طلبوا محدش يكلمهم" blocks every kind of contact for that company.
- Photos: Unsplash licence. Icons: Phosphor (MIT). Font: IBM Plex Sans Arabic (OFL).
