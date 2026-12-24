// تذكيرات الويب والآيفون (بعد إضافته للشاشة الرئيسية).
// نص التذكير بيتشفر هنا لمتصفح الجهاز ده (RFC 8291)، والسيرفر بيعرف المعاد بس.
import { api, toB64, fromB64 } from './core.js';
const S = crypto.subtle, enc = new TextEncoder();
const url64 = (s) => fromB64(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const hkdf = async (salt, ikm, info, len) => new Uint8Array(await S.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await S.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), len * 8));

export async function sealPush(text, p256dh, auth) {
  const pair = await S.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), mine = new Uint8Array(await S.exportKey('raw', pair.publicKey));
  const theirs = await S.importKey('raw', p256dh, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await S.deriveBits({ name: 'ECDH', public: theirs }, pair.privateKey, 256));
  const ikm = await hkdf(auth, secret, cat(enc.encode('WebPush: info\0'), p256dh, mine), 32), salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await S.importKey('raw', await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']), iv = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const body = new Uint8Array(await S.encrypt({ name: 'AES-GCM', iv }, key, cat(enc.encode(text), Uint8Array.of(2))));
  return cat(salt, Uint8Array.of(0, 0, 16, 0, 65), mine, body);
}

export const pushable = () => 'PushManager' in window && 'serviceWorker' in navigator;
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

let last = '', queue = Promise.resolve();
const subscription = async () => {
  const reg = await navigator.serviceWorker.ready, { key } = await api('GET', 'push/key'), want = url64(key);
  let s = await reg.pushManager.getSubscription();
  const have = s?.options?.applicationServerKey;
  if (s && have && toB64(have) !== toB64(want)) { await s.unsubscribe(); s = null; }
  return s || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
};
// بترجع true لو التذكيرات فعلا وصلت للسيرفر
export function syncPush(list, force) {
  const job = queue.then(async () => {
    if (!pushable() || Notification.permission !== 'granted') return false;
    const jobs = list.slice(0, 60), sig = JSON.stringify(jobs);
    if (!force && sig === last) return true;
    const s = await subscription(), p = new Uint8Array(s.getKey('p256dh')), a = new Uint8Array(s.getKey('auth'));
    await api('POST', 'push', { endpoint: s.endpoint, jobs: await Promise.all(jobs.map(async (n) => ({ at: +n.at, body: toB64(await sealPush(JSON.stringify({ t: n.title, b: n.body }), p, a)) }))) });
    last = sig; return true;
  });
  queue = job.catch(() => {}); return job;
}
export async function dropPush() { last = ''; if (!pushable()) return; const s = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription(); await s?.unsubscribe(); }
