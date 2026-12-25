// التشفير والحفظ والمزامنة. السيرفر بياخد نص متشفر بس.
import { merge } from './calc.js';

const enc = new TextEncoder(), dec = new TextDecoder(), S = crypto.subtle, AAD = enc.encode('fakkarni:v1');
export const toB64 = (buf) => { const a = new Uint8Array(buf); let s = ''; for (let i = 0; i < a.length; i += 32768) s += String.fromCharCode(...a.subarray(i, i + 32768)); return btoa(s); };
export const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
const aes = (raw, uses = ['encrypt', 'decrypt']) => S.importKey('raw', raw, 'AES-GCM', false, uses);
async function seal(key, bytes) { const iv = rnd(12), c = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv, additionalData: AAD }, key, bytes)); const out = new Uint8Array(12 + c.length); out.set(iv); out.set(c, 12); return toB64(out); }
async function open(key, b64) { const a = fromB64(b64); return new Uint8Array(await S.decrypt({ name: 'AES-GCM', iv: a.subarray(0, 12), additionalData: AAD }, key, a.subarray(12))); }

async function fromPassword(password, salt) {
  const k = await S.importKey('raw', enc.encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-512', salt: fromB64(salt), iterations: 210000 }, k, 512));
  return { auth: toB64(bits.subarray(0, 32)), key: await aes(bits.subarray(32)) };
}
const ALPHA = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789';
export const newCode = () => [...rnd(32)].map((b) => ALPHA[b % 32]).join('').replace(/(.{4})(?=.)/g, '$1-');
async function fromCode(code) {
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0').replace(/U/g, 'V');
  const k = await S.importKey('raw', enc.encode(clean), 'HKDF', false, ['deriveBits']);
  const bits = new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: AAD, info: enc.encode('recovery') }, k, 512));
  return { auth: toB64(bits.subarray(0, 32)), key: await aes(bits.subarray(32)) };
}

// ---- تخزين الجهاز (متشفر هو كمان) ----
const idb = new Promise((ok, no) => { const r = indexedDB.open('fakkarni', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const tx = async (mode, f) => { const db = await idb; return new Promise((ok, no) => { const t = db.transaction('kv', mode), q = f(t.objectStore('kv')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error); }); };
export const local = { get: (k) => tx('readonly', (s) => s.get(k)), set: (k, v) => tx('readwrite', (s) => s.put(v, k)), clear: () => tx('readwrite', (s) => s.clear()) };

export class ApiError extends Error { constructor(status, body) { super(body?.error || 'offline'); this.status = status; this.body = body || {}; } }
export async function api(method, path, body) {
  let r;
  try { r = await fetch(`/api/${path}`, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new ApiError(0); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new ApiError(r.ok ? 502 : r.status, j);
  return j;
}

export const store = {
  state: null, email: null, key: null, version: 0, dirty: false, status: 'ok', onchange: () => {}, onexpired: () => {},
  seq: 0, timer: 0, running: null, writing: Promise.resolve(),

  // الكتابة على الجهاز بالدور، عشان نسخة قديمة ماتكتبش فوق الجديدة
  persist() {
    this.writing = this.writing.catch(() => {}).then(async () => {
      if (!this.key) return;
      const { email, key, version, dirty } = this;
      const vault = await seal(key, enc.encode(JSON.stringify(this.state)));
      if (this.key === key) await local.set('session', { email, key, version, dirty, vault });
    });
    return this.writing;
  },
  async decode(vault) { return JSON.parse(dec.decode(await open(this.key, vault))); },
  put(...recs) {
    for (const r of recs) { const old = this.state.recs[r.id]; r.u = Math.max(Date.now(), (old?.u || 0) + 1); r.c ??= old?.c || r.u; this.state.recs[r.id] = r; }
    this.changed();
  },
  del(...ids) { for (const id of ids) { const o = this.state.recs[id]; if (o) this.state.recs[id] = { id, t: o.t, del: 1, u: Math.max(Date.now(), o.u + 1) }; } this.changed(); },
  changed() {
    this.seq++; this.dirty = true; this.onchange();
    this.persist().catch(() => this.setStatus('disk'));
    clearTimeout(this.timer); this.timer = setTimeout(() => this.sync(), 900);
  },
  setStatus(s) { if (s !== this.status) { this.status = s; this.onchange('status'); } },
  sync() { return this.running ||= this.doSync().finally(() => { this.running = null; }); },
  async doSync() {
    if (!this.key) return;
    const key = this.key;
    try {
      for (let i = 0; i < 6; i++) {
        let remote = null;
        if (this.dirty) {
          const at = this.seq, vault = await seal(key, enc.encode(JSON.stringify(this.state)));
          try {
            const r = await api('PUT', 'vault', { vault, version: this.version });
            if (this.key !== key) return;
            this.version = r.version; if (this.seq === at) this.dirty = false;
            await this.persist(); if (!this.dirty) break; continue;
          } catch (e) { if (e.status !== 409) throw e; remote = e.body; }
        } else {
          const r = await api('GET', `vault?have=${this.version}`);
          if (!r.vault) break; remote = r;
        }
        const theirs = await this.decode(remote.vault);
        if (this.key !== key) return;
        this.state = merge(this.state, theirs); this.version = remote.version;
        this.dirty = JSON.stringify(sorted(this.state)) !== JSON.stringify(sorted(theirs));
        await this.persist(); this.onchange();
        if (!this.dirty) break;
      }
      this.setStatus('ok');
    } catch (e) {
      if (e.status === 401) { this.setStatus('expired'); this.onexpired(); } else this.setStatus(e.status === 0 ? 'offline' : 'error');
    }
  },

  async resume() {
    const s = await local.get('session'); if (!s) return false;
    this.key = s.key; this.email = s.email; this.version = s.version; this.dirty = s.dirty;
    this.state = await this.decode(s.vault); return true;
  },
  async adopt(email, dek, r) {
    const old = await local.get('session').catch(() => null);
    this.key = await aes(dek); this.email = email; this.version = r.version; this.dirty = false;
    this.state = await this.decode(r.vault);
    if (old?.email === email && old.dirty) try { this.state = merge(this.state, await this.decode(old.vault)); this.dirty = true; } catch { /* مفتاح قديم */ }
    if (old && old.email !== email) await local.clear();
    this.status = 'ok'; await this.persist(); if (this.dirty) this.sync();
  },
  async signup(email, password, recs) {
    const e = email.trim().toLowerCase(), dek = rnd(32), code = newCode(), salt = toB64(rnd(16));
    const [p, r, k] = await Promise.all([fromPassword(password, salt), fromCode(code), aes(dek)]);
    const now = Date.now(), state = { v: 1, recs: Object.fromEntries(recs.map((x) => [x.id, { u: now, c: now, ...x }])) };
    const vault = await seal(k, enc.encode(JSON.stringify(state)));
    const { version } = await api('POST', 'register', { email: e, salt, auth: p.auth, wrap: await seal(p.key, dek), recAuth: r.auth, recWrap: await seal(r.key, dek), vault });
    await this.adopt(e, dek, { version, vault });
    return code;
  },
  async login(email, password) {
    const e = email.trim().toLowerCase(), { salt } = await api('POST', 'salt', { email: e });
    const p = await fromPassword(password, salt), r = await api('POST', 'login', { email: e, auth: p.auth });
    await this.adopt(e, await open(p.key, r.wrap), r);
  },
  async recover(email, code, password) {
    const e = email.trim().toLowerCase(), c = await fromCode(code);
    const { recWrap } = await api('POST', 'recover', { email: e, recAuth: c.auth });
    const dek = await open(c.key, recWrap), salt = toB64(rnd(16)), p = await fromPassword(password, salt);
    await this.adopt(e, dek, await api('POST', 'recover', { email: e, recAuth: c.auth, salt, auth: p.auth, wrap: await seal(p.key, dek) }));
  },
  // بترجع كود استرجاع جديد، والقديم بيبطل
  async changePassword(oldPass, newPass) {
    const { salt } = await api('POST', 'salt', { email: this.email }), o = await fromPassword(oldPass, salt);
    const dek = await open(o.key, (await api('POST', 'unwrap', { auth: o.auth })).wrap);
    const s2 = toB64(rnd(16)), code = newCode(), [p, r] = await Promise.all([fromPassword(newPass, s2), fromCode(code)]);
    await api('POST', 'password', { old: o.auth, salt: s2, auth: p.auth, wrap: await seal(p.key, dek), recAuth: r.auth, recWrap: await seal(r.key, dek) });
    return code;
  },
  async forget() { clearTimeout(this.timer); this.key = null; this.state = null; this.email = null; await this.writing.catch(() => {}); await local.clear(); },
  async logout() { await this.sync(); if (this.dirty) throw new ApiError(0); await api('POST', 'logout', {}).catch(() => {}); await this.forget(); },
  async destroy(password) {
    const { salt } = await api('POST', 'salt', { email: this.email });
    await api('POST', 'delete', { auth: (await fromPassword(password, salt)).auth }); await this.forget();
  },
};
const sorted = (st) => Object.keys(st.recs).sort().map((k) => { const r = st.recs[k]; return [k, r.u, r.del]; });

// ---- قفل الشاشة برقم سري ----
const pinBits = async (pin, salt) => toB64(await S.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations: 150000 }, await S.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits']), 256));
export const pin = {
  get: () => local.get('pin'),
  async set(v) { if (!v) return local.set('pin', null); const salt = toB64(rnd(16)); return local.set('pin', { salt, h: await pinBits(v, salt) }); },
  async check(v) { const p = await local.get('pin'); return !p || (await pinBits(v, p.salt)) === p.h; },
};
