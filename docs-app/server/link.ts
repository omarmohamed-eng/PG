// For someone who cannot come in, when no owner can help either. On the server:
//   docker exec digitell-docs node server/link.ts name@company.com
// It prints a link where that person chooses a password for this app. The link works once, for one hour,
// and using it closes everything they had open. Send it to that person only.
import fs from 'node:fs'
import path from 'node:path'

const mail = String(process.argv[2] || '').trim().toLowerCase()
const stop = (text: string) => { console.error(text); process.exit(1) }
if (!mail) stop('Say whose link it is: node server/link.ts name@company.com')
const file = path.join(path.resolve(process.env.DATA_DIR || 'data'), 'docs.db')
if (!fs.existsSync(file)) stop(`There is no database at ${file}.`)
const { loadAll } = await import('./store.ts')
loadAll()
const { byEmail, passLink, wsOf } = await import('./auth.ts')
const { audit } = await import('./rpc.ts')
const u = byEmail(mail)
if (!u) stop('Nobody here has this email.')
if (u!.off) stop('This account is turned off.')
audit({ uid: null, ip: 'server' }, wsOf(u!.id)[0] || null, 'member.link', null, { user: u!.id })
console.log(passLink(u!.id, null, (process.env.PUBLIC_URL || '').replace(/\/$/, '')))
process.exit(0)
