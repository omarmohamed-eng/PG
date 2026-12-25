# DigiTell Apps

One page that shows every app and opens it, at its own address, apart from the hub. Node 22, no packages.

- `apps.json`: the list. To add an app, add a line, an icon in `public/icons.js` and a picture in `public/covers/<id>.jpg`. The id is small letters only. `"like": "Jira"` writes "بديل Jira" on the card, with the logo from `like/jira.svg` in the data volume when it is there. Other companies' logos stay out of this public repository. `"soon": true` shows it without a link. The pictures of internal apps and client dashboards are drawings, without real data.
- `extra.json` in the data volume: more groups and apps in the same format, for client dashboards. Client names never go in this public repository. A change to it needs a restart of the container.
- Sign-in is checked by DigiTell Tasks. No password is kept here. Only emails in `ALLOWED_EMAILS` come in. The other apps still ask for their own sign-in.
- Each person has their own pinned apps and last opened app.
- Every two minutes the server asks each address for an answer. After two failures the card says the app is not working.

Try it: `DEMO=1 npm start`, then http://localhost:3000. Tests: `npm test`.

## Settings, `/opt/digitell-apps/.env` on the server

| Name | What it does |
| --- | --- |
| `PUBLIC_URL` | `https://apps.digi-tell.co` |
| `DIGITELL_LOGIN_URL` | `http://digitell-tasks:3000/api/login` |
| `ALLOWED_EMAILS` | Who may come in, separated by commas. Empty means nobody |
| `CHECK_APPS` | `0` stops the check of the addresses |

`DEMO=1` opens the page without a sign-in. Never set it on the server.

## On the server

`deploy/release.sh <commit>` builds, runs the tests, switches, and brings the old version back if the new one does not answer. `deploy/release.sh --back` goes back one version. The Caddyfile needs one block, then `caddy validate` and `caddy reload`, never a restart:

```
apps.digi-tell.co {
	reverse_proxy digitell-apps:3000
}
```

Real pictures of internal pages show company data and must not go in this public repository. To use one, put it in `/app/data/covers/<id>.jpg` in the volume `digitell-apps-data`; it wins over the drawing.
