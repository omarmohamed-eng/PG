import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createApp } from '../server.js';

Object.assign(globalThis, { indexedDB: { open: () => ({}) } });
const { newWidget, sealWidget } = await import('../public/widget.js');
const src = fs.readFileSync(new URL('../public/widget-iphone.js', import.meta.url), 'utf8');

// بنشغل سكريبت الآيفون نفسه على نسخة مقلدة من Scriptable
async function run({ w, family, reply, files = {} }) {
  const texts = [], node = () => ({ addText: (t) => { assert.equal(typeof t, 'string'); texts.push(t); return {}; }, addStack: node, addSpacer() {}, centerAlignContent() {}, setPadding() {} });
  let shown = null, sent = null;
  const font = () => ({});
  const ctx = {
    FileManager: { local: () => ({ documentsDirectory: () => '/d', joinPath: (a, b) => `${a}/${b}`, fileExists: (f) => f in files, readString: (f) => files[f], writeString: (f, t) => { files[f] = t; }, remove: (f) => { delete files[f]; } }) },
    Request: class { constructor(u) { sent = this; this.url = u; } async loadJSON() { const r = await reply(this); this.response = { statusCode: r.status }; return r.json; } },
    ListWidget: class { constructor() { Object.assign(this, node()); } }, LinearGradient: class {}, Color: class {}, Point: class {}, Font: { boldSystemFont: font, systemFont: font, semiboldSystemFont: font },
    config: { widgetFamily: family, runsInWidget: true }, Script: { setWidget: (x) => { shown = x; }, complete() {} },
  };
  await vm.runInNewContext(`(async()=>{${src.replace('__URL__', 'https://x.co').replace('__ID__', w.id).replace('__KEY__', w.key)}\n})()`, ctx);
  assert.ok(shown); return { texts, sent, files };
}
const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('سكريبت الآيفون بيفك التشفير ويعرض، ومن غير نت بيعرض آخر نسخة', async () => {
  const w = newWidget();
  for (const extra of [0, 1, 7, 15, 16, 33]) {
    const data = { lang: 'ar', left: '12,300 ج.م', upto: day(3), list: [{ n: `إيجار${'x'.repeat(extra)}`, d: day(1), a: '12,000 ج.م' }, { n: 'Netflix', d: day(5), a: '' }] };
    const body = await sealWidget(w.key, JSON.stringify(data)), ok = async () => ({ status: 200, json: { body } });
    const r = await run({ w, family: 'medium', reply: ok });
    assert.equal(r.sent.url, 'https://x.co/api/widget'); assert.equal(r.sent.headers.Authorization, `Bearer ${w.id}`);
    assert.ok(r.texts.includes(data.list[0].n) && r.texts.includes('بكرة · 12,000 ج.م') && r.texts.includes('بعد 5 أيام') && r.texts.includes('فاضل معاك 12,300 ج.م'), r.texts.join('|'));
    for (const family of ['small', 'large', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular']) assert.ok((await run({ w, family, reply: ok })).texts.join().includes('إيجار'));
    const off = await run({ w, family: 'medium', files: r.files, reply: async () => { throw new Error('offline'); } });
    assert.ok(off.texts.includes('Netflix'));
    const wrong = await run({ w: { ...w, key: newWidget().key }, family: 'medium', reply: ok });
    assert.ok(!wrong.texts.join().includes('إيجار'));
    const gone = await run({ w, family: 'medium', files: r.files, reply: async () => ({ status: 404, json: {} }) });
    assert.ok(gone.texts.includes('الويدجت مقفول من حسابي')); assert.deepEqual(gone.files, {});
  }
});

test('السيرفر: كل واحد ويدجته بس، وبيتقفل ويتمسح مع الحساب', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fk-')), s = createApp({ dataDir: dir, rates: false, push: false });
  await new Promise((r) => s.listen(0, r)); t.after(() => { s.closeAllConnections(); s.close(); });
  const base = `http://127.0.0.1:${s.address().port}/api/`, b = (n) => Buffer.alloc(n, 7).toString('base64');
  const user = async (email) => { let ck = ''; const f = async (p, body) => { const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify(body) }); ck = r.headers.get('set-cookie')?.split(';')[0] || ck; return r.status; }; if (email) await f('register', { email, salt: b(16), auth: b(32), wrap: b(60), recAuth: b(32), recWrap: b(60), vault: b(64) }); return f; };
  const get = (id) => fetch(`${base}widget`, { headers: { authorization: `Bearer ${id}` } });
  const A = await user('a@x.co'), B = await user('b@x.co'), w = newWidget(), body = await sealWidget(w.key, '{}');
  assert.equal(await (await user())('widget', { id: w.id, body }), 401);
  assert.equal(await A('widget', { id: w.id, body }), 200); assert.equal((await (await get(w.id)).json()).body, body);
  assert.equal(await B('widget', { id: w.id, body }), 409); assert.equal(await A('widget', { id: 'x', body }), 400);
  assert.equal((await get('')).status, 404); assert.equal((await get(newWidget().id)).status, 404);
  assert.equal(await A('widget', { id: '' }), 200); assert.equal((await get(w.id)).status, 404);
  await A('widget', { id: w.id, body }); assert.equal(await A('delete', { auth: b(32) }), 200); assert.equal((await get(w.id)).status, 404);
});
