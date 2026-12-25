'use strict';
/** Second version of the database. Only adds tables and columns, so an older file opens with all its data. */
const TABLES = `
CREATE TABLE IF NOT EXISTS fields(id INTEGER PRIMARY KEY,entity TEXT NOT NULL,label TEXT NOT NULL,type TEXT NOT NULL,options TEXT NOT NULL DEFAULT '[]',pos INTEGER NOT NULL DEFAULT 0,required INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tags(id INTEGER PRIMARY KEY,name TEXT NOT NULL UNIQUE,color TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pipelines(id INTEGER PRIMARY KEY,name TEXT NOT NULL,pos INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stage_log(id INTEGER PRIMARY KEY,deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,stage_id INTEGER NOT NULL,at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sl_d ON stage_log(deal_id);
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY,name TEXT NOT NULL,descr TEXT,price REAL NOT NULL DEFAULT 0,period TEXT NOT NULL DEFAULT 'once',active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS scripts(id INTEGER PRIMARY KEY,name TEXT NOT NULL,offer TEXT,steps TEXT NOT NULL DEFAULT '[]',objections TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS files(id INTEGER PRIMARY KEY,company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,deal_id INTEGER,user_id INTEGER,name TEXT NOT NULL,size INTEGER NOT NULL,path TEXT NOT NULL,at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS f_c ON files(company_id);
CREATE TABLE IF NOT EXISTS docs(id INTEGER PRIMARY KEY,name TEXT NOT NULL,file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS doc_links(id INTEGER PRIMARY KEY,doc_id INTEGER NOT NULL REFERENCES docs(id) ON DELETE CASCADE,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,user_id INTEGER,token TEXT NOT NULL UNIQUE,views INTEGER NOT NULL DEFAULT 0,last_view TEXT,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS contracts(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,deal_id INTEGER,user_id INTEGER,title TEXT NOT NULL,value REAL NOT NULL,currency TEXT NOT NULL,period TEXT NOT NULL,start TEXT NOT NULL,ends TEXT,remind INTEGER NOT NULL DEFAULT 30,status TEXT NOT NULL DEFAULT 'active',note TEXT,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,contract_id INTEGER,deal_id INTEGER,title TEXT NOT NULL,amount REAL NOT NULL,currency TEXT NOT NULL,due TEXT NOT NULL,paid_at TEXT,at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS p_d ON payments(paid_at,due);
CREATE TABLE IF NOT EXISTS forms(id INTEGER PRIMARY KEY,name TEXT NOT NULL,token TEXT NOT NULL UNIQUE,config TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,opens INTEGER NOT NULL DEFAULT 0,sent INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS dashboards(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,name TEXT NOT NULL,shared INTEGER NOT NULL DEFAULT 0,widgets TEXT NOT NULL DEFAULT '[]');
CREATE TABLE IF NOT EXISTS stars(user_id INTEGER NOT NULL,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,PRIMARY KEY(user_id,company_id));
CREATE TABLE IF NOT EXISTS trash(id INTEGER PRIMARY KEY,kind TEXT NOT NULL,title TEXT NOT NULL,data TEXT NOT NULL,user_id INTEGER,at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS imports(id INTEGER PRIMARY KEY,user_id INTEGER,name TEXT,added INTEGER NOT NULL,merged INTEGER NOT NULL,at TEXT NOT NULL,undone INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS tokens(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,name TEXT NOT NULL,hash TEXT NOT NULL UNIQUE,last_used TEXT,at TEXT NOT NULL);`;
const COLS = {
  users: { prefs: "TEXT NOT NULL DEFAULT '{}'", goals: "TEXT NOT NULL DEFAULT '{}'", ics: 'TEXT' },
  companies: { social: 'TEXT', branches: 'INTEGER', tool: 'TEXT', platform: 'TEXT', site_note: 'TEXT', x: "TEXT NOT NULL DEFAULT '{}'", tags: "TEXT NOT NULL DEFAULT ''", parent_id: 'INTEGER', import_id: 'INTEGER' },
  contacts: { x: "TEXT NOT NULL DEFAULT '{}'" },
  deals: { x: "TEXT NOT NULL DEFAULT '{}'", items: "TEXT NOT NULL DEFAULT '[]'", checks: "TEXT NOT NULL DEFAULT '[]'", prob: 'INTEGER', notes: 'TEXT', currency: 'TEXT' },
  products: { prices: "TEXT NOT NULL DEFAULT '{}'" },
  stages: { pipeline_id: 'INTEGER NOT NULL DEFAULT 1', checklist: "TEXT NOT NULL DEFAULT '[]'" },
  activities: { secs: 'INTEGER', template_id: 'INTEGER', pinned: 'INTEGER NOT NULL DEFAULT 0' },
  views: { shared: 'INTEGER NOT NULL DEFAULT 0' },
  quotes: { approval: 'INTEGER NOT NULL DEFAULT 0' },
};
const OUTCOMES = [
  { key: 'meeting', label: 'ميعاد', done: 'حددنا ميعاد', icon: 'calendar-check', base: 'meeting', big: 1 },
  { key: 'interested', label: 'مهتم', done: 'مهتمين', icon: 'thumbs-up', base: 'interested', big: 1 },
  { key: 'no_answer', label: 'مردش', done: 'مردوش', icon: 'phone-x', base: 'no_answer', big: 1 },
  { key: 'not_fit', label: 'مش مناسب', done: 'مش مناسبين', icon: 'prohibit', base: 'not_fit', big: 1 },
  { key: 'later', label: 'نكلمهم وقت تاني', done: 'نكلمهم وقت تاني', icon: 'clock', base: 'later' },
  { key: 'wrong_number', label: 'الرقم غلط', done: 'الرقم غلط', icon: 'phone-x', base: 'wrong_number' },
];
const LISTS = {
  reject: ['مش محتاجين الخدمة', 'عندهم حد بيعملها', 'السعر', 'الشركة قفلت', 'مش هي الشركة المقصودة', 'طلبوا محدش يكلمهم'],
  lost: ['السعر', 'اختاروا شركة تانية', 'أجلوا الموضوع', 'مردوش بعد العرض', 'مش محتاجين دلوقتي'],
};
const STATUSES = { new: ['لسه محدش كلمهم', '#6f5f57'], working: ['بنكلمهم', '#a63d10'], interested: ['مهتمين', '#1d7a4c'], customer: ['عملاء', '#125a38'], resting: ['مردوش', '#6f5f57'], rejected: ['مش مناسبين', '#6f5f57'], dnc: ['ممنوع نكلمهم', '#b3261e'] };
const QUEUE = { gap: 15, end: '18:00', sameDay: true, retry: [{ d: 1, t: '10:00' }, { d: 2, t: '13:00' }, { d: 4, t: '11:00' }], rest: 60, minScore: 0 };
const PERMS = { see_all: 'يشوف شركات باقي الفريق', edit: 'يسجل ويعدل', deals: 'يفتح ويحرك صفقات', quotes: 'يعمل عروض أسعار', approve: 'يوافق على الخصم الكبير', money: 'العقود والدفعات', reports: 'التقارير', team: 'مهام الفريق', assign: 'يوزع الشركات', import: 'يحمل ملفات', export: 'ينزل ملفات', delete: 'يمسح', settings: 'الإعدادات' };
const ROLES = [
  { key: 'rep', name: 'مبيعات', perms: ['see_all', 'edit', 'deals', 'quotes', 'reports'] },
  { key: 'lead', name: 'قائد فريق', perms: ['see_all', 'edit', 'deals', 'quotes', 'approve', 'money', 'reports', 'team', 'assign', 'import'] },
  { key: 'viewer', name: 'مشاهدة بس', perms: ['see_all', 'reports'] },
];

function upgrade(db) {
  const { raw } = db;
  raw.exec(TABLES);
  for (const t in COLS) { const have = new Set(raw.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)); for (const c in COLS[t]) if (!have.has(c)) raw.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${COLS[t][c]}`); }
  if (db.setting('schema', 1) >= 2) return twoCountries(db);
  db.tx(() => {
    if (!db.get('SELECT 1 x FROM pipelines')) db.insert('pipelines', { id: 1, name: 'خدمات DigiTell', pos: 0 });
    raw.exec('INSERT INTO stage_log(deal_id,stage_id,at) SELECT id,stage_id,stage_at FROM deals');
    if (!db.get('SELECT 1 x FROM tags')) [['عميل مهم', '#c26a10'], ['محتاج متابعة', '#5b6bd6'], ['صاحب القرار معانا', '#157f5b']].forEach(([name, color]) => db.insert('tags', { name, color }));
    db.insert('scripts', { name: 'مكالمة خدمات DigiTell', offer: '', steps: JSON.stringify(['عرف نفسك واسأل: وقتك يسمح بدقيقتين؟', 'مين المسؤول عن رسايل العملاء والعروض عندكم؟', 'بتبعتوا إيه للعميل بعد أول طلب؟', 'قول له مثال واحد يناسب مجاله، من غير تفاصيل كتير', 'اطلب ميعاد 20 دقيقة، واقترح يومين']), objections: JSON.stringify([{ q: 'عندنا فريق بيعمل ده', a: 'ممتاز. إحنا بنشتغل جنب الفريق على جزء واحد، ونقيس النتيجة شهر، وهو يقرر يكمل ولا لأ.' }, { q: 'السعر غالي', a: 'نبدأ بأصغر جزء بيرجع فلوس، زي العملاء اللي بطلوا يطلبوا، ونكبر بعد ما تشوف رقم.' }, { q: 'ابعت إيميل وخلاص', a: 'هبعته حالا. عشان أبعت حاجة تفيدك: أهم عندك عميل جديد، ولا عميل يرجع تاني؟' }, { q: 'مش وقته', a: 'مفهوم. أكلمك أول الشهر ولا بعد الموسم؟' }]) });
    const sc = db.setting('score', null); if (sc && sc.chain === undefined) db.set('score', { ...sc, chain: 10 });
    db.set('schema', 2);
  });
  twoCountries(db);
}
/** Third version: a currency on each deal, and saved numbers get their country code. */
function twoCountries(db) {
  if (db.setting('schema', 1) >= 3) return;
  const U = require('./util');
  db.tx(() => {
    db.run('UPDATE deals SET currency=? WHERE currency IS NULL', db.setting('company', {}).currency || 'SAR');
    const some = db.raw.prepare('SELECT id,phones,bad_phones,wa_phones,main_country FROM companies WHERE id>? ORDER BY id LIMIT 2000');
    for (let last = 0, part; (part = some.all(last)).length; last = part.at(-1).id) for (const c of part) {
      const ch = {}; for (const k of ['phones', 'bad_phones', 'wa_phones']) if (c[k]) { const v = U.splitPhones(c[k], c.main_country).join(' / '); if (v && v !== c[k]) ch[k] = v; }
      if (Object.keys(ch).length) db.update('companies', c.id, ch);
    }
    db.set('schema', 3);
  });
}
module.exports = { upgrade, OUTCOMES, LISTS, STATUSES, QUEUE, PERMS, ROLES };
