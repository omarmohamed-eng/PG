'use strict';
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path');

function open(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=NORMAL;
  CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,name TEXT NOT NULL,email TEXT NOT NULL UNIQUE COLLATE NOCASE,pass TEXT,role TEXT NOT NULL DEFAULT 'rep',color TEXT,daily INTEGER NOT NULL DEFAULT 25,start TEXT NOT NULL DEFAULT '10:00',focus TEXT NOT NULL DEFAULT '{}',target REAL NOT NULL DEFAULT 0,active INTEGER NOT NULL DEFAULT 1,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY,name TEXT NOT NULL,country TEXT,main_country TEXT,city TEXT,industry TEXT,segment TEXT,offer TEXT,tier INTEGER NOT NULL DEFAULT 3,phones TEXT NOT NULL DEFAULT '',bad_phones TEXT NOT NULL DEFAULT '',wa_phones TEXT NOT NULL DEFAULT '',email TEXT,domain TEXT,why TEXT,pitch TEXT,contact_role TEXT,first_message TEXT,evidence TEXT,egypt TEXT,egypt_note TEXT,source TEXT,map TEXT,agency TEXT,site_check TEXT,source_id TEXT,consent TEXT,notes TEXT,status TEXT NOT NULL DEFAULT 'new',reason TEXT,owner_id INTEGER REFERENCES users(id),score INTEGER NOT NULL DEFAULT 0,misses INTEGER NOT NULL DEFAULT 0,last_contact TEXT,name_key TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS c_q ON companies(status,owner_id,score DESC);
  CREATE INDEX IF NOT EXISTS c_s ON companies(score DESC,id);
  CREATE INDEX IF NOT EXISTS c_d ON companies(domain);
  CREATE INDEX IF NOT EXISTS c_n ON companies(name_key);
  CREATE TABLE IF NOT EXISTS contacts(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,name TEXT NOT NULL,role TEXT,phone TEXT,email TEXT,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS ct_c ON contacts(company_id);
  CREATE TABLE IF NOT EXISTS stages(id INTEGER PRIMARY KEY,name TEXT NOT NULL,prob INTEGER NOT NULL,color TEXT,pos INTEGER NOT NULL,kind TEXT NOT NULL DEFAULT 'open');
  CREATE TABLE IF NOT EXISTS deals(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,title TEXT NOT NULL,value REAL NOT NULL DEFAULT 0,stage_id INTEGER NOT NULL REFERENCES stages(id),owner_id INTEGER REFERENCES users(id),close_date TEXT,stage_at TEXT NOT NULL,closed_at TEXT,lost_reason TEXT,project_url TEXT,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS d_c ON deals(company_id);
  CREATE TABLE IF NOT EXISTS activities(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,deal_id INTEGER,user_id INTEGER,type TEXT NOT NULL,outcome TEXT,body TEXT,at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS a_c ON activities(company_id,at DESC);
  CREATE INDEX IF NOT EXISTS a_t ON activities(at,type);
  CREATE TABLE IF NOT EXISTS sequences(id INTEGER PRIMARY KEY,name TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,steps TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE IF NOT EXISTS enrolments(id INTEGER PRIMARY KEY,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,sequence_id INTEGER NOT NULL REFERENCES sequences(id) ON DELETE CASCADE,user_id INTEGER,step INTEGER NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'active',started_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS e_c ON enrolments(company_id,status);
  CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY,company_id INTEGER REFERENCES companies(id) ON DELETE CASCADE,deal_id INTEGER,user_id INTEGER,kind TEXT NOT NULL,title TEXT NOT NULL,due TEXT NOT NULL,done_at TEXT,enrolment_id INTEGER,template_id INTEGER,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS t_u ON tasks(user_id,done_at,due);
  CREATE INDEX IF NOT EXISTS t_c ON tasks(company_id,done_at);
  CREATE TABLE IF NOT EXISTS queue(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,day TEXT NOT NULL,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,slot TEXT NOT NULL,why TEXT,done TEXT,UNIQUE(user_id,day,company_id));
  CREATE TABLE IF NOT EXISTS templates(id INTEGER PRIMARY KEY,name TEXT NOT NULL,channel TEXT NOT NULL,lang TEXT NOT NULL DEFAULT 'ar',subject TEXT,body TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS quotes(id INTEGER PRIMARY KEY,number TEXT NOT NULL UNIQUE,company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,deal_id INTEGER,user_id INTEGER,lang TEXT NOT NULL DEFAULT 'ar',items TEXT NOT NULL,discount REAL NOT NULL DEFAULT 0,vat REAL NOT NULL DEFAULT 0,currency TEXT NOT NULL,notes TEXT,valid_until TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'draft',token TEXT NOT NULL UNIQUE,views INTEGER NOT NULL DEFAULT 0,last_view TEXT,accepted_name TEXT,accepted_at TEXT,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS rules(id INTEGER PRIMARY KEY,name TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,trigger TEXT NOT NULL,cond TEXT NOT NULL DEFAULT '{}',action TEXT NOT NULL,runs INTEGER NOT NULL DEFAULT 0,last_run TEXT);
  CREATE TABLE IF NOT EXISTS rule_hits(rule_id INTEGER NOT NULL,ref TEXT NOT NULL,PRIMARY KEY(rule_id,ref));
  CREATE TABLE IF NOT EXISTS views(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,name TEXT NOT NULL,query TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS notices(id INTEGER PRIMARY KEY,user_id INTEGER NOT NULL,text TEXT NOT NULL,link TEXT,seen INTEGER NOT NULL DEFAULT 0,at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY,user_id INTEGER,what TEXT NOT NULL,at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY,v TEXT NOT NULL);`);

  const cache = new Map();
  const st = (sql) => { let s = cache.get(sql); if (!s) { s = raw.prepare(sql); cache.set(sql, s); } return s; };
  let depth = 0;
  const db = {
    raw,
    all: (q, ...a) => st(q).all(...a),
    get: (q, ...a) => st(q).get(...a),
    run: (q, ...a) => st(q).run(...a),
    insert(table, o) {
      const k = Object.keys(o);
      return Number(raw.prepare(`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`).run(...k.map((x) => o[x] ?? null)).lastInsertRowid);
    },
    update(table, id, o) {
      const k = Object.keys(o); if (!k.length) return;
      raw.prepare(`UPDATE ${table} SET ${k.map((x) => x + '=?').join(',')} WHERE id=?`).run(...k.map((x) => o[x] ?? null), id);
    },
    tx(fn) {
      if (depth) return fn();
      depth++; raw.exec('BEGIN IMMEDIATE');
      try { const r = fn(); raw.exec('COMMIT'); return r; } catch (e) { raw.exec('ROLLBACK'); throw e; } finally { depth--; }
    },
    setting(k, d) { const r = st('SELECT v FROM settings WHERE k=?').get(k); return r ? JSON.parse(r.v) : d; },
    set(k, v) { st('INSERT INTO settings VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, JSON.stringify(v)); },
  };
  seed(db);
  require('./lib/schema').upgrade(db);
  return db;
}

function seed(db) {
  if (db.get('SELECT 1 x FROM stages')) return;
  db.tx(() => {
    [['اتكلمنا', 10, '#5b6bd6', 'open'], ['ميعاد متحدد', 30, '#a2489a', 'open'], ['عرض سعر', 60, '#c26a10', 'open'], ['بنتفاوض', 80, '#8a6d1f', 'open'], ['اتفقنا', 100, '#157f5b', 'won'], ['مكملناش', 0, '#7b6b63', 'lost']]
      .forEach(([name, prob, color, kind], pos) => db.insert('stages', { name, prob, color, kind, pos }));
    const T = [
      ['أول رسالة (من ملف الشركة)', 'whatsapp', 'ar', null, '{message}'],
      ['متابعة قصيرة', 'whatsapp', 'ar', null, 'السلام عليكم، معاكم {me} من DigiTell. بعت لكم من كام يوم عن {pitch}. لو الموضوع يهمكم، يناسبكم اتصال 10 دقايق الأسبوع ده؟'],
      ['آخر رسالة', 'whatsapp', 'ar', null, 'السلام عليكم، معاكم {me} من DigiTell. مش هزعجكم أكتر من كده. لو احتجتم في أي وقت مساعدة في {pitch}، رقمي معاكم وأنا في الخدمة.'],
      ['بعد مكالمة من غير رد', 'whatsapp', 'ar', null, 'السلام عليكم، معاكم {me} من DigiTell. حاولت أكلمكم النهارده بخصوص {pitch}. إيه أنسب وقت أتصل فيه؟'],
      ['إيميل تعريفي', 'email', 'ar', 'فكرة لـ {company}', '{message}\n\n{me}\nDigiTell'],
      ['First message', 'whatsapp', 'en', null, 'Hello, this is {me} from DigiTell. We are an Arabic and English team that runs customer messaging for companies in the Gulf: repeat orders, reminders and win-back, with a clear weekly report. Would a 20-minute call next week suit you at {company}?'],
      ['Introduction email', 'email', 'en', 'An idea for {company}', 'Hello,\n\nThis is {me} from DigiTell. We run customer messaging in Arabic and English for companies in the Gulf: repeat orders, reminders and win-back, with a clear weekly report.\n\nWould a 20-minute call next week suit you?\n\n{me}\nDigiTell'],
    ].map(([name, channel, lang, subject, body]) => db.insert('templates', { name, channel, lang, subject, body }));
    db.insert('sequences', { name: 'أول تواصل', steps: JSON.stringify([{ day: 0, kind: 'call', title: 'أول مكالمة' }, { day: 1, kind: 'whatsapp', title: 'رسالة تعريف', template: T[0] }, { day: 4, kind: 'call', title: 'مكالمة متابعة' }, { day: 8, kind: 'email', title: 'إيميل تعريفي', template: T[4] }, { day: 15, kind: 'whatsapp', title: 'آخر رسالة', template: T[2] }]) });
    db.insert('sequences', { name: 'بعد عرض السعر', steps: JSON.stringify([{ day: 2, kind: 'call', title: 'رأيهم في العرض' }, { day: 5, kind: 'whatsapp', title: 'تذكير بالعرض', template: T[1] }, { day: 9, kind: 'call', title: 'قرارهم في العرض' }]) });
    [
      ['العميل فتح عرض السعر: كلمه في نفس اليوم', 'quote_viewed', {}, { type: 'task', kind: 'call', title: 'فتحوا عرض السعر، كلمهم', days: 0 }],
      ['صفقة واقفة 7 أيام: فكر المسؤول', 'deal_stuck', { days: 7 }, { type: 'task', kind: 'call', title: 'الصفقة واقفة، حركها', days: 0 }],
      ['العميل وافق على العرض: الصفقة اتقفلت', 'quote_accepted', {}, { type: 'stage', stage: 5 }],
      ['مهتم ومحدش كلمه 5 أيام: فكر المسؤول', 'quiet', { days: 5 }, { type: 'notify', text: 'مهتمين ومحدش كلمهم من 5 أيام' }],
    ].forEach(([name, trigger, cond, action]) => db.insert('rules', { name, trigger, cond: JSON.stringify(cond), action: JSON.stringify(action) }));
    db.set('company', { name: 'DigiTell', currency: 'SAR', vat: 0, target: 0, quoteDays: 14, quoteNote: '' });
    db.set('score', { tier1: 50, tier2: 30, tier3: 15, tier4: 0, mobile: 12, phone: 8, email: 5, egyptSure: 20, egyptHint: 8, agency: 15, tool: 15, big: 8, mid: 5, chain: 10, siteCheck: -8 });
  });
}
module.exports = { open };
