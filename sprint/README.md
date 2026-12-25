# DigiTell Sprint

Project management for software teams: boards, sprints, backlog, the daily stand-up, estimating together, workflows with approvals, tests by hand before a release, releases, timeline, plans across projects with their promised dates, automation, reports, dashboards, client forms, a welcome for people who are new to a project, and links with GitHub, DigiTell Tasks, Google Sheets, Excel, Claude and ChatGPT. Arabic and English, light and dark, computer and phone.

One Node 22 process with one SQLite file. No outside service is needed.

## Try it on your computer

```bash
npm ci
npm run dev     # builds the page and opens http://localhost:3000 with example data and no passwords
npm test        # the rules of the engine, about seven seconds
```

`npm run dev` only opens a database the demo made itself. It refuses real data, because in a demo anyone comes in as anyone.

## Settings

Real use reads these from the environment. On the server they are in `/opt/digitell-sprint/.env`, readable by root only, and never on GitHub.

| Name                        | What it does                                                                                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`                | The address people should get in every link for someone else, whatever address they opened themselves. When this name goes through Cloudflare, the program also learns from Cloudflare where a person really comes from                                                                |
| `OWNER_EMAIL`, `OWNER_NAME` | The first owners, separated by commas. They are made once, on the first start                                                                                                                                                                                                          |
| `DIGITELL_LOGIN_URL`        | The sign-in of DigiTell Tasks, `http://digitell-tasks:3000/api/login`. With it, people come in with the email and password they already have, and their name, picture and team come along the first time. The sign-in of Project Management (`…/login`) works too, without the picture |
| `TASKS_URL`                 | The address of DigiTell Tasks, to open a linked task                                                                                                                                                                                                                                   |
| `TZ_NAME`                   | Time zone of the company, `Africa/Cairo` if missing                                                                                                                                                                                                                                    |
| `DB_FILE`                   | The database. Files, pictures and backups are kept beside it                                                                                                                                                                                                                           |
| `TRUST_PROXY`               | `1` behind Caddy, so the real address of a visitor is known                                                                                                                                                                                                                            |
| `PORT`                      | `3000` if missing                                                                                                                                                                                                                                                                      |
| `DEMO`, `DEMO_HOURS`        | Example data without passwords, and after how many hours it starts again                                                                                                                                                                                                               |
| `ALLOW_LOCAL_REQUESTS`      | `1` lets automation rules call addresses inside our own network. Off by default                                                                                                                                                                                                        |

Someone who is turned off in Tasks cannot sign in here any more. To close what they still have open, turn their account off in Admin, People too.

Without `OWNER_EMAIL`, the first start writes a code in the log, and the page asks for it to make the owner account.

## On the server

Everything runs in Docker on the network that Caddy already uses.

| Container              | What it is                                                              |
| ---------------------- | ----------------------------------------------------------------------- |
| `digitell-sprint`      | The real one. Data is in the volume `digitell-sprint-data`              |
| `digitell-sprint-demo` | The place to try things. Example data in memory, new every twelve hours |
| `digitell-sprint-old`  | The version before, stopped, ready to come back                         |

### Put a version live

```bash
V=1a2b3c4                                  # the commit on GitHub
mkdir -p /opt/digitell-sprint/code/$V      # its sprint/ folder goes in here
/opt/digitell-sprint/code/$V/deploy/release.sh /opt/digitell-sprint/code/$V $V
```

The script builds the version and runs its tests, tries it on a copy of the data, saves the data to `backups/before-<version>-<time>.db`, then switches. People wait about three seconds, and pages that are open offer to load the new version. If the new version does not answer, the old one comes back by itself. Every release is written in `/opt/digitell-sprint/releases.log`.

A version goes on GitHub first. The name of a version is its commit, so any version can be built again.

### Go back

```bash
/opt/digitell-sprint/code/<version>/deploy/release.sh --back
```

This starts the version before with the data as it is now. To also bring back older data, stop the container, copy the file you want from `backups/` over `sprint.db` in the volume, delete `sprint.db-wal` and `sprint.db-shm`, and start it.

### Address

One block per address in the server's Caddyfile, then `caddy validate` and `caddy reload`. Never restart Caddy, other systems use it. The program compresses its own answers, so the block needs nothing more.

The program answers on every address that leads to it, and people stay signed in on the one they used. `PUBLIC_URL` is the one that goes in invites and copied links. Behind Cloudflare it matters: the number of wrong passwords and the allowed networks (Admin, Security) are counted for the person, not for Cloudflare, and only on the name in `PUBLIC_URL`.

```
sprint.example.com {
	reverse_proxy digitell-sprint:3000
}
```

### When someone cannot sign in

An admin makes a link for them in Admin, People. If nobody can come in, for example because the password is forgotten or DigiTell Tasks is down, the server makes one:

```bash
docker exec digitell-sprint node server/link.js name@company.com
```

The person chooses a password for this program with it. It works once, for one hour, and it is written in the audit log. The DigiTell password keeps working too.

### Backups

Every day the program copies its database to `backups/` in its volume and keeps the last fourteen days. An owner can download any of them from Admin, Backups. Uploaded files are in `files/` in the same volume. A copy outside the server is not part of this program.

## Connect

- **GitHub**: Admin, GitHub, add a repository, then paste the address and the secret in the repository's webhook settings. A branch, commit or pull request that names an item (`CLN-42`) shows up on it. `CLN-42 #done` or `CLN-42 #time 1h 30m` in a commit message moves the item or logs time.
- **Google Sheets and Excel**: any search, the button with three dots, "Live link for Google Sheets and Excel". The sheet reads the search by itself and stays up to date. Whoever made the link can turn it off, and so can an admin. The company can also turn all of them off.
- **Claude and ChatGPT**: Profile, "Claude, ChatGPT and keys", gives each person a private address for `/mcp`. The assistant sees and changes only what that person can.
- **Other systems**: the API under `/api` takes a personal key as `Authorization: Bearer <key>`.
- **Jira**: Admin, "Bring data in", takes the CSV that Jira exports, with comments, links, sprints and sub-tasks.

## Where things are

| Folder    | What is in it                                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/` | The engine. `items.js` items, `jql.js` the search language, `automation.js` rules, `plans.js` plans, `quality.js` tests by hand, `reports.js` numbers, `access.js` who may do what, `auth.js` signing in |
| `shared/` | Dates, planning and names, used by the server and the page                                                                                                                                               |
| `web/`    | The page, Preact and plain CSS. `ar.js` holds the Arabic texts                                                                                                                                           |
| `test/`   | The rules of the engine. `roles.test.js` lists every address of the API and who may use it, so a new address without a line there fails                                                                  |
| `deploy/` | The release script                                                                                                                                                                                       |

## Rules

- Every text on the page goes through `t('…')`. `node build.js --check` lists those without Arabic, and the image does not build while one is missing.
- Permission is checked in the engine, never only on the page.
- `npx prettier --write .` before a commit.
- No real names, emails, passwords or client data in this folder. The example data is invented.
- Everything here was written for DigiTell. Do not copy code, pictures or texts from Jira.
