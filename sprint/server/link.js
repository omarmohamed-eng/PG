// For someone who cannot sign in (the password is forgotten, or DigiTell Tasks is down). On the server:
//   docker exec digitell-sprint node server/link.js name@company.com
// It prints a link where that person chooses a password for this program. The link works once, for one hour,
// and using it closes everything they had open. Send it to that person only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, get, open } from './db.js';

const file = process.env.DB_FILE || path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url))), 'data', 'sprint.db'),
  email = String(process.argv[2] || '').trim(),
  stop = (text) => {
    console.error(text);
    process.exit(1);
  };
if (!email) stop('Say whose link it is: node server/link.js name@company.com');
if (!fs.existsSync(file)) stop(`There is no database at ${file}.`);
open(file);
const { invite } = await import('./auth.js'),
  { audit } = await import('./audit.js'),
  u = get('SELECT id, name, active FROM users WHERE email=?', email);
if (!u) stop('Nobody here has this email.');
if (!u.active) stop('This account is turned off. Turn it on in Admin, People.');
audit(null, 'people', 'made a sign-in link', u.name);
console.log(`${(process.env.PUBLIC_URL || '').replace(/\/$/, '')}${invite(u.id, 1 / 24)}`);
db.close();
