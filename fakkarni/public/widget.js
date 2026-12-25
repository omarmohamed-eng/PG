// ملخص الويدجت: بيتشفر على الجهاز بمفتاح لوحده، والسيرفر بيشيله من غير ما يقدر يقراه.
import { api, toB64, fromB64 } from './core.js';
const rnd = (n) => crypto.getRandomValues(new Uint8Array(n));
export const newWidget = () => ({ id: [...rnd(24)].map((b) => b.toString(16).padStart(2, '0')).join(''), key: toB64(rnd(32)) });
export async function sealWidget(key, text) {
  const iv = rnd(12), k = await crypto.subtle.importKey('raw', fromB64(key), 'AES-GCM', false, ['encrypt']);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(text))), out = new Uint8Array(12 + c.length);
  out.set(iv); out.set(c, 12); return toB64(out);
}
let last = '';
export async function syncWidget(w, data, force) {
  const text = JSON.stringify(data);
  if (!force && text === last) return;
  await api('POST', 'widget', { id: w.id, body: await sealWidget(w.key, text) }); last = text;
}
export async function dropWidget() { last = ''; await api('POST', 'widget', { id: '' }); }
