# DigiTell Sales Desk

In-house customer follow-up and sales system: a daily call list per person, a file for every company, deals, quotes the client opens and accepts online, step-by-step follow-ups, automatic rules, forecast and reports. Arabic, works on phone and computer.

- Node 22.13+, no npm packages. Data is one SQLite file in `DATA_DIR` (default `./data`).
- Run: `node server.js`. Tests: `npm test`.
- Settings: copy `.env.example` to `.env`.

## Server

`docker compose up -d --build` starts container `digitell-sales` on port 3000 inside network `digitell_default`. Caddy sends the site address to `digitell-sales:3000`.

## Loading companies

Company lists are never stored in this repository. Load one from Settings-level access in the app (الشركات > تحميل ملف) or on the server:

    docker cp companies.csv digitell-sales:/tmp/companies.csv
    docker exec digitell-sales node tools/import.js /tmp/companies.csv

Loading the same list again is safe: existing companies are matched by name and country, then website, then phone plus a shared name word. Whatever the team wrote is kept.

## Backup

A copy of the database is made every day in `data/backups`, last 14 kept. To go back: stop the container, replace `data/sales.db` with a copy, delete `data/sales.db-wal` and `data/sales.db-shm`, start it.

## Rules worth knowing

- One company belongs to one person, so two people never call the same company.
- The list skips countries on their weekend and 800 numbers, which cannot be dialled from Egypt.
- No answer: tries again the same day, then after 2 and 4 working days, then rests for 60 days.
- The app never sends messages by itself. WhatsApp and email open on the person's device with the text ready.
- "طلبوا محدش يكلمهم" blocks every kind of contact for that company.
- Photos: Unsplash licence. Icons: Phosphor (MIT). Font: IBM Plex Sans Arabic (OFL).
