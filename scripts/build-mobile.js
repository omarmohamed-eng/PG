// Copies the web app into mobile-www/ and points it at the production API server.
// Usage: API_BASE=https://app.example.sa node scripts/build-mobile.js
const fs = require('fs');
const path = require('path');

const apiBase = (process.env.API_BASE || '').replace(/\/$/, '');
if (!/^https:\/\//.test(apiBase)) {
  console.error('Set API_BASE to the https address of the server, e.g. API_BASE=https://app.example.sa');
  process.exit(1);
}
const root = path.join(__dirname, '..');
const out = path.join(root, 'mobile-www');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true });
fs.writeFileSync(path.join(out, 'config.js'), `window.API_BASE = ${JSON.stringify(apiBase)};\n`);
// Bundled pages are served from the app itself, so asset paths must be relative.
for (const f of ['index.html', 'book.html']) {
  const p = path.join(out, f);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/(href|src)="\/(?!\/)/g, '$1="'));
}
console.log('mobile-www ready, API_BASE =', apiBase);
