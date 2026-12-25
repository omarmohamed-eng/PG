# DigiTell Docs

Pages, databases, templates and a company wiki in one place, on our own server: a block editor people write in together, databases with eleven kinds of view, formulas, automations, forms, published sites, imports from Notion, Excel and Word, exports to PDF and Word, edits that are only suggested until somebody accepts them, twenty ready templates, meeting notes, tables that follow outside sources, calendar links, pages shown as slides, a browser button that saves any web page, an API, an assistant, and agents that work by themselves at a set time, when something changes, or when somebody calls them. Arabic and English, light and dark, computer and phone.

One Node 22 process with one SQLite file. No outside service is needed. The assistant needs a Claude API key, the map view asks OpenStreetMap for pictures.

## Try it on your computer

```bash
npm ci
npm run build && DATA_DIR=/tmp/docs npm start     # http://localhost:3000, an empty copy
node tools/demo.ts http://localhost:3000          # fills it with example people and pages (omar@example.com, password digitell-demo)
npm test                                          # about twenty seconds
```

While working on the page itself: `DATA_DIR=/tmp/docs PORT=4100 npm start` in one window and `npm run dev` in another.

## Settings

Read from the environment. On the server they are in `/opt/digitell-docs/.env`, readable by root only, and never on GitHub.

| Name | What it does |
| --- | --- |
| `PUBLIC_URL` | The address people open. Used in links that leave the app, for connecting Claude and ChatGPT, and for sites on their own domain |
| `TASKS_URL` | DigiTell Tasks as this server reaches it, `http://digitell-tasks:3000`. With it people come in with the email and password they already have, and their name, picture and team come along the first time. It also links pages with tasks |
| `TASKS_PUBLIC_URL` | DigiTell Tasks as people open it, for links to a task |
| `PM_LOGIN_URL` | The sign-in form of Project Management, `http://digitell-app-1:3000/login`. Used when Tasks does not answer, or by itself |
| `ADMIN_EMAILS` | The first owners, separated by commas. With one of the two sign-ins above they are ready from the first start |
| `SETUP_CODE` | Without `ADMIN_EMAILS` the first person makes the owner account, and the page asks for this code. If it is missing, one is written in the log |
| `SPRINT_URL`, `SPRINT_PUBLIC_URL` | DigiTell Sprint, for tables that follow it |
| `TZ_NAME` | Time zone of the company, `Asia/Riyadh` if missing. A workspace can choose its own |
| `ANTHROPIC_API_KEY` | The Claude key for everyone. An owner can also put one in Settings, Assistant, and that one wins |
| `KEEP_DAYS` | How many nightly copies of the database stay, `14` if missing |
| `MAX_FILE_MB`, `MAX_IMPORT_MB` | The largest upload (`512`) and the largest file to import (`6000`) |
| `SEAL_KEY` | Locks the keys that people save for synced tables. Without it the app makes `seal.key` in the data folder on its own |
| `DATA_DIR`, `PORT`, `TRUST_PROXY` | Where everything is kept, the port, and `1` behind Caddy so the real address of a visitor is known. The image sets all three |
| `DEMO_CODE`, `DEMO_URL` | The try-out copy: the code in its link and its address. Without a code there is no try-out copy |

Email for invitations and forgotten passwords, single sign-on, and the assistant are set inside the app, in Settings.

Someone who is turned off in Tasks cannot sign in here any more. To close what they still have open, remove them in Settings, People.

## On the server

Everything runs in Docker on the network that Caddy already uses.

| Container | What it is |
| --- | --- |
| `digitell-docs` | The real one. Data is in the volume `digitell-docs-data` |
| `digitell-docs-demo` | The place to try things. Example data in memory, new every twelve hours, opened with `DEMO_URL/?code=DEMO_CODE` |
| `digitell-docs-old` | The version before, stopped, ready to come back |

### Put a version live

```bash
V=1a2b3c4                                  # the commit on GitHub
mkdir -p /opt/digitell-docs/code/$V        # its docs-app/ folder goes in here
/opt/digitell-docs/code/$V/deploy/release.sh /opt/digitell-docs/code/$V $V
```

The script builds the version and runs its checks and tests, saves the data to `backups/before-<version>-<time>.db`, tries the version on a copy of that data, then switches. People wait about three seconds, and what they write meanwhile is sent when the page is connected again. If the new version does not answer, the old one comes back by itself. Every release is written in `/opt/digitell-docs/releases.log`.

A version goes on GitHub first. The name of a version is its commit, so any version can be built again.

### Go back

```bash
/opt/digitell-docs/code/<version>/deploy/release.sh --back
```

This starts the version before with the data as it is now. To also bring back older data, stop the container, copy the file you want from `backups/` over `docs.db` in the volume, delete `docs.db-wal` and `docs.db-shm`, and start it.

### Address

One block per address in the server's Caddyfile, then `caddy validate` and `caddy reload`. Never restart Caddy, other systems use it.

```
docs.example.com {
	reverse_proxy digitell-docs:3000
}
```

A published site on a domain of its own needs a block like this too, with the same `reverse_proxy` line. The domain itself is typed in the site's settings, in the app.

### When someone cannot sign in

An owner makes a link for them in Settings, People. If no owner can come in, the server makes one:

```bash
docker exec digitell-docs node server/link.ts name@company.com
```

The person chooses a password for this app with it. It works once, for one hour, and it is written in the audit log. The DigiTell password keeps working too.

### Backups

Every night after three the app copies its database to `backups/` in its volume, checks the copy, and keeps the last fourteen. Owners see the copies in Settings, Backups, can make one at any time, and download any of them. A copy that fails is told to the owners in their inbox.

Uploaded files are in `files/` in the same volume. They are never changed after they are saved. `seal.key`, also in the volume, opens the saved keys of synced tables. A copy outside the server is not part of this program:

```bash
docker run --rm -v digitell-docs-data:/d:ro -v "$PWD":/out node:22-slim sh -c 'cd /d && tar czf /out/docs-data.tgz backups files $(ls seal.key 2>/dev/null)'
```

## Where things are

| Folder | What is in it |
| --- | --- |
| `server/` | The engine. `access.ts` who may do what, `pages.ts` pages and sharing, `data.ts` databases, `docs.ts` writing together, `find.ts` search, `compute.ts` formulas, `auto.ts` automations, `site.ts` published pages, `cals.ts` calendar links, `clip.ts` pages saved from the web, `brand.ts` the company's logo and first look, `backup.ts` copies |
| `server/import`, `server/export` | Notion, Excel, Word and Markdown in; HTML, PDF, Word, Markdown and CSV out |
| `server/feeds` | Tables that follow Google Sheets, calendars, GitHub, Jira, Notion, Sprint, Tasks, or any list on the web |
| `server/ai` | The assistant, agents that work by themselves (`agents.ts` how they work, `crew.ts` making and running them), column filling and meeting notes |
| `server/api` | The API (`/v1`), and the connection for Claude and ChatGPT (`/mcp`) |
| `server/templates` | The ready templates, in both languages |
| `shared/` | The shape of a page, dates, filters, formulas, and what people arrange for themselves (`custom.ts`): the same code on the server and in the browser |
| `client/` | The page, React and plain CSS. `look.ts` has the looks and colours, `arrange.tsx` and `pins.tsx` the first page and side list that each person puts in order |
| `test/` | The rules of the engine. The outside services in them are stand-ins, so no key is needed |
| `deploy/`, `tools/` | The release script and the database copy; the example data and the pictures of the templates |

## Rules

- Every text on the page is written in both languages next to each other: `L('عربي', 'English')`.
- Permission is checked in the engine, never only on the page.
- Class names are shared by the whole page. Look in `client/src/css` before using a short one for something new. A word for a state begins with `is-`.
- A database change goes in `MIGRATIONS` in `server/db.ts`, at the end. It only adds, so the version before keeps working on the same data.
- Anything the server uses goes in `dependencies`. The image leaves `devDependencies` out.
- No real names, emails, passwords or client data in this folder. The example data is invented.
- The cover photos are from Unsplash, listed in `client/public/covers/SOURCES.md`. A new picture goes in only with its source next to it.
- Everything here was written for DigiTell. Do not copy code, pictures or texts from Notion. Templates made by other people stay theirs.
