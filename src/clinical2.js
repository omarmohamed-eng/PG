// Clinical safety and follow-up: prescription checks (interactions, allergy, pregnancy, children),
// blood pressure / sugar / weight charts, WHO growth charts for children under five, and pregnancy follow-up.
const db = require('./db');
const drugs = require('./drugs');
const WHO = require('./who-growth');

db.exec(`
CREATE TABLE IF NOT EXISTS patient_readings (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  kind TEXT NOT NULL CHECK (kind IN ('bp','glucose','weight','height','hc')),
  v1 REAL NOT NULL,
  v2 REAL,
  context TEXT,
  taken_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'clinic',
  user_id INTEGER
);
CREATE INDEX IF NOT EXISTS idx_readings_patient ON patient_readings(patient_id, kind);
CREATE TABLE IF NOT EXISTS pregnancies (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  lmp TEXT NOT NULL,
  edd TEXT NOT NULL,
  pre_weight REAL,
  height REAL,
  gravida INTEGER,
  para INTEGER,
  risk TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','delivered','ended')),
  outcome TEXT,
  created_at TEXT NOT NULL,
  ended_at TEXT
);
CREATE TABLE IF NOT EXISTS anc_visits (
  id INTEGER PRIMARY KEY,
  clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  pregnancy_id INTEGER NOT NULL REFERENCES pregnancies(id) ON DELETE CASCADE,
  visit_date TEXT NOT NULL,
  weight REAL, bp_sys INTEGER, bp_dia INTEGER, fundal_cm REAL, fhr INTEGER, urine TEXT, notes TEXT
);
`);

const KINDS = ['bp', 'glucose', 'weight', 'height', 'hc'];
const GLUCOSE_CTX = ['fasting', 'after_meal', 'random', 'hba1c'];
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const addDaysTo = (d, k) => new Date(Date.parse(d + 'T12:00:00Z') + k * 864e5).toISOString().slice(0, 10);

// Standard normal CDF, for turning a WHO z-score into a percentile.
function phi(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)); const d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
const lmsZ = (x, [L, M, S]) => (L ? ((x / M) ** L - 1) / (L * S) : Math.log(x / M) / S);
const lmsX = (z, [L, M, S]) => (L ? M * (1 + L * S * z) ** (1 / L) : M * Math.exp(S * z));
const lmsAt = (table, months) => { const i = Math.max(0, Math.min(59.999, months)); const a = Math.floor(i), f = i - a; const p = table[a], q = table[Math.min(60, a + 1)]; return [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f, p[2] + (q[2] - p[2]) * f]; };

// IOM 2009: total gain and second/third-trimester weekly rate by pre-pregnancy BMI.
function gainBand(bmi) {
  if (bmi < 18.5) return { label: 'نحافة', total: [12.5, 18], rate: [0.44, 0.58] };
  if (bmi < 25) return { label: 'وزن طبيعي', total: [11.5, 16], rate: [0.35, 0.5] };
  if (bmi < 30) return { label: 'زيادة وزن', total: [7, 11.5], rate: [0.23, 0.33] };
  return { label: 'سمنة', total: [5, 9], rate: [0.17, 0.27] };
}
// A usual antenatal schedule; each clinic follows its own protocol.
const ANC_PLAN = [
  [8, 12, 'زيارة الحجز: تاريخ مرضي، ضغط ووزن، صورة دم، فصيلة الدم وRh، سكر، فيروسات (B وC ونقص المناعة والزهري)، تحليل بول، حمض الفوليك'],
  [11, 14, 'سونار تحديد العمر وقياس الشفافية القفوية (NT)'],
  [16, 16, 'زيارة متابعة: ضغط ووزن وبول ونبض الجنين'],
  [18, 22, 'سونار التشوهات (المسح التفصيلي)'],
  [24, 28, 'تحليل سكر الحمل (منحنى السكر 75 جم) وصورة دم'],
  [28, 28, 'حقنة Anti-D لو الأم Rh سالب، ومتابعة الضغط'],
  [32, 32, 'زيارة متابعة: وضع الجنين ونموه'],
  [35, 37, 'مسحة GBS حسب بروتوكول العيادة، وخطة الولادة'],
  [38, 40, 'زيارة كل أسبوع حتى الولادة'],
];

module.exports = function mount(app, { auth, role, wrap, HttpError, audit, today, nowLocal }) {
  const patientOf = (cid, id) => {
    const p = db.prepare('SELECT * FROM patients WHERE id=? AND clinic_id=?').get(id, cid);
    if (!p) throw new HttpError(404, 'المريض غير موجود');
    return p;
  };
  const activePregnancy = (pid) => db.prepare("SELECT * FROM pregnancies WHERE patient_id=? AND status='active' ORDER BY id DESC LIMIT 1").get(pid);
  const ageYears = (p) => (p.birth_date ? (Date.parse(today()) - Date.parse(p.birth_date)) / 31557600000 : null);

  /* ---------- prescription checks ---------- */
  app.get('/api/drugs', auth, wrap(() => drugs.suggestions()));
  app.post('/api/rx/check', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.body.patient_id);
    const list = (Array.isArray(req.body.drugs) ? req.body.drugs : []).map((s) => String(s || '').slice(0, 120)).filter((s) => s.trim()).slice(0, 30);
    // What the patient already takes: anything prescribed here in the last 45 days, outside this visit.
    const current = db.prepare(`SELECT DISTINCT r.drug FROM prescriptions r JOIN visits v ON v.id=r.visit_id WHERE v.patient_id=? AND v.clinic_id=?
      AND substr(v.created_at,1,10) >= date(?, '-45 days') AND v.id <> COALESCE(?, 0)`).all(p.id, cid, today(), req.body.visit_id || null).map((r) => r.drug);
    const preg = activePregnancy(p.id);
    const res = drugs.check({ drugs: list, current, allergies: p.allergies || '', pregnant: !!preg, pregnancyWeeks: preg ? daysBetween(preg.lmp, today()) / 7 : null, ageYears: ageYears(p) });
    return { ...res, current, pregnant: !!preg };
  }));

  /* ---------- readings and charts ---------- */
  app.post('/api/patients/:id/readings', auth, role('admin', 'doctor', 'reception'), wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.params.id);
    const { kind, context } = req.body;
    const v1 = Number(req.body.v1), v2 = req.body.v2 === '' || req.body.v2 == null ? null : Number(req.body.v2);
    if (!KINDS.includes(kind)) throw new HttpError(400, 'نوع القراءة غير صحيح');
    const ranges = { bp: [50, 260], glucose: kind === 'glucose' && context === 'hba1c' ? [3, 20] : [20, 700], weight: [0.5, 350], height: [30, 230], hc: [25, 60] };
    if (!(v1 >= ranges[kind][0] && v1 <= ranges[kind][1])) throw new HttpError(400, 'القيمة خارج المدى المعقول');
    if (kind === 'bp' && !(v2 >= 30 && v2 < v1)) throw new HttpError(400, 'اكتب الضغط الانبساطي أقل من الانقباضي');
    if (kind === 'glucose' && context && !GLUCOSE_CTX.includes(context)) throw new HttpError(400, 'نوع القياس غير صحيح');
    const at = req.body.taken_at && /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?/.test(req.body.taken_at) ? String(req.body.taken_at).slice(0, 16) : nowLocal().slice(0, 16);
    const id = db.prepare('INSERT INTO patient_readings (clinic_id,patient_id,kind,v1,v2,context,taken_at,source,user_id) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(cid, p.id, kind, v1, kind === 'bp' ? v2 : null, kind === 'glucose' ? context || 'random' : null, at, req.body.source === 'home' ? 'home' : 'clinic', req.user.id).lastInsertRowid;
    audit(req, 'create', 'reading', id);
    return { id };
  }));
  app.delete('/api/readings/:id', auth, role('admin', 'doctor'), wrap((req) => {
    const r = db.prepare('DELETE FROM patient_readings WHERE id=? AND clinic_id=?').run(req.params.id, req.user.clinic_id);
    if (!r.changes) throw new HttpError(404, 'القراءة غير موجودة');
    return { ok: true };
  }));

  app.get('/api/patients/:id/charts', auth, wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.params.id);
    const visits = db.prepare('SELECT id, created_at, bp, pulse, weight, height FROM visits WHERE patient_id=? AND clinic_id=? ORDER BY created_at').all(p.id, cid);
    const readings = db.prepare('SELECT * FROM patient_readings WHERE patient_id=? AND clinic_id=? ORDER BY taken_at').all(p.id, cid);
    const num = (s) => { const n = parseFloat(String(s || '').replace(',', '.')); return Number.isFinite(n) ? n : null; };
    const bp = [], weight = [], height = [], glucose = [], hc = [];
    for (const v of visits) {
      const at = v.created_at.slice(0, 16);
      const m = /^(\d{2,3})\s*\/\s*(\d{2,3})/.exec(v.bp || '');
      if (m) bp.push({ at, sys: +m[1], dia: +m[2], source: 'visit' });
      if (num(v.weight)) weight.push({ at, v: num(v.weight), source: 'visit' });
      if (num(v.height)) height.push({ at, v: num(v.height), source: 'visit' });
    }
    for (const r of readings) {
      const base = { id: r.id, at: r.taken_at, source: r.source };
      if (r.kind === 'bp') bp.push({ ...base, sys: r.v1, dia: r.v2 });
      if (r.kind === 'weight') weight.push({ ...base, v: r.v1 });
      if (r.kind === 'height') height.push({ ...base, v: r.v1 });
      if (r.kind === 'hc') hc.push({ ...base, v: r.v1 });
      if (r.kind === 'glucose') glucose.push({ ...base, v: r.v1, context: r.context });
    }
    const byAt = (a, b) => (a.at < b.at ? -1 : 1);
    [bp, weight, height, glucose, hc].forEach((s) => s.sort(byAt));
    const out = { patient: { name: p.name, gender: p.gender, birth_date: p.birth_date }, bp, weight, height, glucose, hc };
    // Children under five: plot against the WHO standards.
    const age = ageYears(p);
    if (age != null && age < 5.1 && (p.gender === 'ذكر' || p.gender === 'أنثى')) {
      const sex = p.gender === 'ذكر' ? 'm' : 'f';
      const months = (at) => daysBetween(p.birth_date, at.slice(0, 10)) / 30.4375;
      const zs = [-1.881, -1.036, 0, 1.036, 1.881]; // 3rd, 15th, 50th, 85th, 97th percentiles
      const curves = (key) => [...Array(61).keys()].map((m) => ({ m, v: zs.map((z) => Math.round(lmsX(z, WHO[`${key}_${sex}`][m]) * 100) / 100) }));
      const point = (key) => (x) => { const mo = months(x.at); if (mo < 0 || mo > 60) return null; const z = lmsZ(x.v, lmsAt(WHO[`${key}_${sex}`], mo)); return { at: x.at, m: Math.round(mo * 10) / 10, v: x.v, z: Math.round(z * 100) / 100, pct: Math.round(phi(z) * 1000) / 10 }; };
      out.growth = {
        sex, ageMonths: Math.round(months(today()) * 10) / 10,
        wfa: { curves: curves('wfa'), points: weight.map(point('wfa')).filter(Boolean) },
        lfa: { curves: curves('lfa'), points: height.map(point('lfa')).filter(Boolean) },
        hcfa: { curves: curves('hcfa'), points: hc.map(point('hcfa')).filter(Boolean) },
      };
    }
    const preg = db.prepare('SELECT * FROM pregnancies WHERE patient_id=? AND clinic_id=? ORDER BY id DESC').all(p.id, cid);
    out.pregnancies = preg.map((g) => pregnancyView(g));
    return out;
  }));

  /* ---------- pregnancy follow-up ---------- */
  function pregnancyView(g) {
    const t = g.status === 'active' ? today() : (g.ended_at || today()).slice(0, 10);
    const days = daysBetween(g.lmp, t);
    const visits = db.prepare('SELECT * FROM anc_visits WHERE pregnancy_id=? ORDER BY visit_date').all(g.id)
      .map((v) => ({ ...v, weeks: Math.round((daysBetween(g.lmp, v.visit_date) / 7) * 10) / 10 }));
    const bmi = g.pre_weight && g.height ? Math.round((g.pre_weight / (g.height / 100) ** 2) * 10) / 10 : null;
    const band = bmi ? gainBand(bmi) : null;
    // Recommended range for each week: 0.5 to 2 kg by week 13, then the weekly rate.
    const gainRange = band ? [...Array(41).keys()].map((w) => ({ w, lo: Math.round((w <= 13 ? (0.5 * w) / 13 : 0.5 + (w - 13) * band.rate[0]) * 10) / 10, hi: Math.round((w <= 13 ? (2 * w) / 13 : 2 + (w - 13) * band.rate[1]) * 10) / 10 })) : null;
    const weeks = days / 7;
    const plan = ANC_PLAN.map(([from, to, text]) => ({ from, to, text, state: weeks > to + 0.9 ? (visits.some((v) => v.weeks >= from - 1 && v.weeks <= to + 1) ? 'done' : 'missed') : weeks >= from - 0.5 ? 'now' : 'later' }));
    return { ...g, weeks: Math.floor(weeks), days: days % 7, trimester: weeks < 14 ? 1 : weeks < 28 ? 2 : 3, daysToEdd: daysBetween(t, g.edd), bmi, band, gainRange, visits, plan };
  }
  app.post('/api/patients/:id/pregnancy', auth, role('admin', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    const p = patientOf(cid, req.params.id);
    if (p.gender !== 'أنثى') throw new HttpError(400, 'متابعة الحمل للمريضات فقط');
    if (activePregnancy(p.id)) throw new HttpError(409, 'فيه حمل مفتوح بالفعل لهذه المريضة');
    const { lmp } = req.body;
    if (!isDate(lmp)) throw new HttpError(400, 'اكتب تاريخ أول يوم في آخر دورة');
    const ago = daysBetween(lmp, today());
    if (ago < 0 || ago > 300) throw new HttpError(400, 'تاريخ آخر دورة غير منطقي');
    const edd = isDate(req.body.edd) ? req.body.edd : addDaysTo(lmp, 280); // Naegele: LMP + 280 days
    const n = (v) => (v === '' || v == null ? null : Number(v));
    const id = db.prepare(`INSERT INTO pregnancies (clinic_id,patient_id,lmp,edd,pre_weight,height,gravida,para,risk,notes,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(cid, p.id, lmp, edd, n(req.body.pre_weight), n(req.body.height), n(req.body.gravida), n(req.body.para), req.body.risk ? String(req.body.risk).slice(0, 200) : null, req.body.notes ? String(req.body.notes).slice(0, 500) : null, nowLocal()).lastInsertRowid;
    audit(req, 'create', 'pregnancy', id);
    return pregnancyView(db.prepare('SELECT * FROM pregnancies WHERE id=?').get(id));
  }));
  const pregOf = (cid, id) => {
    const g = db.prepare('SELECT * FROM pregnancies WHERE id=? AND clinic_id=?').get(id, cid);
    if (!g) throw new HttpError(404, 'متابعة الحمل غير موجودة');
    return g;
  };
  app.post('/api/pregnancies/:id/visits', auth, role('admin', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    const g = pregOf(cid, req.params.id);
    if (g.status !== 'active') throw new HttpError(409, 'متابعة الحمل مقفولة');
    const d = isDate(req.body.visit_date) ? req.body.visit_date : today();
    const n = (v, lo, hi) => { if (v === '' || v == null) return null; const x = Number(v); if (!(x >= lo && x <= hi)) throw new HttpError(400, 'قيمة غير منطقية'); return x; };
    const sys = n(req.body.bp_sys, 60, 250), dia = n(req.body.bp_dia, 30, 160);
    const id = db.prepare('INSERT INTO anc_visits (clinic_id,pregnancy_id,visit_date,weight,bp_sys,bp_dia,fundal_cm,fhr,urine,notes) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(cid, g.id, d, n(req.body.weight, 30, 250), sys, dia, n(req.body.fundal_cm, 5, 50), n(req.body.fhr, 60, 220), req.body.urine ? String(req.body.urine).slice(0, 60) : null, req.body.notes ? String(req.body.notes).slice(0, 500) : null).lastInsertRowid;
    if (sys && dia) db.prepare("INSERT INTO patient_readings (clinic_id,patient_id,kind,v1,v2,taken_at,source,user_id) VALUES (?,?,'bp',?,?,?,'clinic',?)").run(cid, g.patient_id, sys, dia, d + ' 12:00', req.user.id);
    return pregnancyView(g);
  }));
  app.post('/api/pregnancies/:id/end', auth, role('admin', 'doctor'), wrap((req) => {
    const cid = req.user.clinic_id;
    const g = pregOf(cid, req.params.id);
    const status = req.body.status === 'delivered' ? 'delivered' : 'ended';
    db.prepare('UPDATE pregnancies SET status=?, outcome=?, ended_at=? WHERE id=?').run(status, req.body.outcome ? String(req.body.outcome).slice(0, 200) : null, nowLocal(), g.id);
    audit(req, 'end', 'pregnancy', g.id);
    return { ok: true };
  }));

  return { activePregnancy };
};
