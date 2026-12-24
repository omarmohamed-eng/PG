const test = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'clinic-clinical-'));
process.env.FATOORA_AUTO = '0';
const { app } = require('../src/server');
const drugs = require('../src/drugs');

async function ctx() {
  const srv = app.listen(0);
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (p, { token, body, method } = {}) => {
    const r = await fetch(base + '/api' + p, { method: method || (body ? 'POST' : 'GET'), headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data };
  };
  const n = Math.random().toString(36).slice(2, 8);
  const a = (await call('/signup', { body: { clinicName: 'C' + n, adminName: 'Admin', email: `${n}@c.sa`, password: 'password1' } })).data.token;
  const b = (await call('/signup', { body: { clinicName: 'D' + n, adminName: 'Admin', email: `${n}@d.sa`, password: 'password1' } })).data.token;
  return { srv, call, a, b };
}
const iso = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);

test('drug check knows brand names in Arabic and English and flags the dangerous pairs', () => {
  assert.strictEqual(drugs.identify('بروفين 400 ملجم').key, 'ibuprofen');
  assert.strictEqual(drugs.identify('Augmentin 1g').key, 'amoxiclav');
  const r = drugs.check({ drugs: ['وارفارين 5', 'Brufen 400'] });
  assert.ok(r.warnings.some((w) => w.kind === 'interaction' && w.severity === 'major'));
  const allergy = drugs.check({ drugs: ['Augmentin 1g'], allergies: 'حساسية من البنسلين' });
  assert.ok(allergy.warnings.some((w) => w.kind === 'allergy' && w.severity === 'major'));
  const late = drugs.check({ drugs: ['ibuprofen'], pregnant: true, pregnancyWeeks: 32 });
  assert.strictEqual(late.warnings.find((w) => w.kind === 'pregnancy').severity, 'major');
  const fine = drugs.check({ drugs: ['paracetamol 500'] });
  assert.strictEqual(fine.warnings.length, 0);
  assert.deepStrictEqual(drugs.check({ drugs: ['دواء غير معروف'] }).unknown, ['دواء غير معروف']);
});

test('readings, growth and pregnancy follow-up work and stay inside the clinic', async () => {
  const { srv, call, a, b } = await ctx();
  try {
    const adult = (await call('/patients', { token: a, body: { name: 'سارة محمد القحطاني', phone: '0551112230', gender: 'أنثى', birth_date: '1994-03-02', allergies: 'بنسلين' } })).data;
    const baby = (await call('/patients', { token: a, body: { name: 'يوسف خالد الشهري', phone: '0551112231', gender: 'ذكر', birth_date: iso(-365) } })).data;

    assert.strictEqual((await call(`/patients/${adult.id}/readings`, { token: a, body: { kind: 'bp', v1: 150, v2: 95 } })).status, 200);
    assert.strictEqual((await call(`/patients/${adult.id}/readings`, { token: a, body: { kind: 'bp', v1: 400, v2: 95 } })).status, 400);
    await call(`/patients/${adult.id}/readings`, { token: a, body: { kind: 'glucose', v1: 130, context: 'fasting', source: 'home' } });
    const ch = (await call(`/patients/${adult.id}/charts`, { token: a })).data;
    assert.strictEqual(ch.bp.length, 1);
    assert.strictEqual(ch.glucose[0].source, 'home');
    assert.strictEqual(ch.growth, undefined);

    // A one-year-old boy of 9.6 kg sits near the WHO median.
    await call(`/patients/${baby.id}/readings`, { token: a, body: { kind: 'weight', v1: 9.6 } });
    const g = (await call(`/patients/${baby.id}/charts`, { token: a })).data.growth;
    assert.strictEqual(g.sex, 'm');
    assert.strictEqual(g.wfa.curves.length, 61);
    const pt = g.wfa.points[0];
    assert.ok(pt.pct > 40 && pt.pct < 60, `percentile ${pt.pct}`);

    // Pregnancy: female only, one at a time, EDD = LMP + 280 days.
    assert.strictEqual((await call(`/patients/${baby.id}/pregnancy`, { token: a, body: { lmp: iso(-60) } })).status, 400);
    const lmp = iso(-224); // 32 weeks
    const preg = (await call(`/patients/${adult.id}/pregnancy`, { token: a, body: { lmp, pre_weight: 60, height: 165 } })).data;
    assert.strictEqual((await call(`/patients/${adult.id}/pregnancy`, { token: a, body: { lmp } })).status, 409);
    await call(`/pregnancies/${preg.id}/visits`, { token: a, body: { weight: 68, bp_sys: 118, bp_dia: 74 } });
    const pv = (await call(`/patients/${adult.id}/charts`, { token: a })).data.pregnancies[0];
    assert.strictEqual(pv.weeks, 32);
    assert.strictEqual(pv.edd, new Date(Date.parse(lmp) + 280 * 864e5).toISOString().slice(0, 10));
    assert.strictEqual(pv.band.label, 'وزن طبيعي');
    assert.strictEqual(pv.visits.length, 1);

    // The prescription check uses her allergy and her pregnancy.
    const rx = (await call('/rx/check', { token: a, body: { patient_id: adult.id, drugs: ['Augmentin 1g', 'بروفين 400'] } })).data;
    assert.ok(rx.pregnant);
    assert.ok(rx.warnings.some((w) => w.kind === 'allergy'));
    assert.ok(rx.warnings.some((w) => w.kind === 'pregnancy' && w.severity === 'major'));

    // Another clinic sees none of it.
    assert.strictEqual((await call(`/patients/${adult.id}/charts`, { token: b })).status, 404);
    assert.strictEqual((await call('/rx/check', { token: b, body: { patient_id: adult.id, drugs: ['x'] } })).status, 404);
    assert.strictEqual((await call(`/pregnancies/${preg.id}/visits`, { token: b, body: { weight: 70 } })).status, 404);

    await call(`/pregnancies/${preg.id}/end`, { token: a, body: { status: 'delivered', outcome: 'ولادة طبيعية' } });
    assert.strictEqual((await call(`/patients/${adult.id}/charts`, { token: a })).data.pregnancies[0].status, 'delivered');
  } finally { srv.close(); }
});
