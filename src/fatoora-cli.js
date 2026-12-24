// Links a clinic to Fatoora from the command line, the same way the settings screen does, then signs and reports its
// latest invoice so the whole path is proven end to end.
//   node src/fatoora-cli.js <clinic-slug> [sandbox|simulation|production] [otp]
// Meant for the demo and for support; clinics normally link from Settings > E-invoice.
process.env.FATOORA_AUTO = '0';
const db = require('./db');
const f = require('./fatoora');

const [slug, env = 'sandbox', otpArg] = process.argv.slice(2);
const clinic = slug && db.prepare('SELECT * FROM clinics WHERE slug=?').get(slug);
if (!clinic || !f.ENVS[env]) { console.error('usage: node src/fatoora-cli.js <clinic-slug> [sandbox|simulation|production] [otp]'); process.exit(1); }

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const pad = (n) => String(n).padStart(2, '0');
const nowLocal = () => { const d = new Date(Date.now() + 3 * 3600e3); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
const noop = () => {};
const mod = require('./fatoora-app')({ get: noop, post: noop }, { auth: noop, role: () => noop, wrap: (x) => x, HttpError, audit: noop, nowLocal });

(async () => {
  const { checks } = await mod.onboard(clinic.id, env, env === 'sandbox' ? f.SANDBOX_OTP : String(otpArg || ''));
  console.log('linked:', clinic.slug, env, checks.map((c) => `${c.kind}=${c.status}`).join(' '));
  const inv = db.prepare('SELECT * FROM invoices WHERE clinic_id=? AND icv IS NOT NULL ORDER BY icv DESC LIMIT 1').get(clinic.id);
  if (!inv) return;
  mod.sign(inv);
  const out = await mod.reportPending(clinic.id);
  const row = db.prepare('SELECT invoice_no, zatca_status, zatca_response FROM invoices WHERE id=?').get(inv.id);
  console.log('latest invoice:', row.invoice_no, row.zatca_status, row.zatca_response, JSON.stringify(out));
})().catch((e) => { console.error('failed:', e.message); process.exit(1); });
