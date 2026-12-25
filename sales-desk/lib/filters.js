'use strict';
const U = require('./util');
const { bad } = U;
/** Fields people can filter, colour, score or automate on. Values reach SQL only as parameters. */
const COL = {
  name: ['name', 'text'], country: ['main_country', 'list'], city: ['city', 'text'], industry: ['industry', 'list'], segment: ['segment', 'list'], offer: ['offer', 'text'], tier: ['tier', 'list'], status: ['status', 'list'], score: ['score', 'number'], owner: ['owner_id', 'list'],
  phones: ['phones', 'text'], email: ['email', 'text'], domain: ['domain', 'text'], agency: ['agency', 'text'], egypt: ['egypt', 'text'], source: ['source', 'text'], why: ['why', 'text'], notes: ['notes', 'text'], reason: ['reason', 'list'], misses: ['misses', 'number'], branches: ['branches', 'number'], tool: ['tool', 'text'], platform: ['platform', 'text'], created: ['created_at', 'date'], last: ['last_contact', 'date'],
  tag: ['tags', 'tag'],
  calls: ["(SELECT COUNT(*) FROM activities z WHERE z.company_id=companies.id AND z.type='call')", 'number'],
  open: ["(SELECT COUNT(*) FROM deals z JOIN stages y ON y.id=z.stage_id WHERE z.company_id=companies.id AND y.kind='open')", 'number'],
  value: ['value', 'number'],
  tasks: ['(SELECT COUNT(*) FROM tasks z WHERE z.company_id=companies.id AND z.done_at IS NULL)', 'number'],
};
const VALUE = (sql) => `(SELECT COALESCE(SUM(${sql}),0) FROM deals z JOIN stages y ON y.id=z.stage_id WHERE z.company_id=companies.id AND y.kind='open')`;
const like = (v) => `%${String(v).replace(/[%_\\]/g, '\\$&')}%`;

module.exports = (db, markets) => function build(spec, user) {
  const rules = Array.isArray(spec?.r) ? spec.r.slice(0, 20) : [], out = [], args = [];
  for (const r of rules) {
    let [col, type] = COL[r.f] || [];
    if (r.f === 'value') col = VALUE(markets.sql('z.value', 'z.currency'));
    if (!col) {
      const f = /^x\d+$/.test(r.f || '') && db.get("SELECT * FROM fields WHERE id=? AND entity='company'", Number(r.f.slice(1)));
      if (!f) continue; // The field was deleted after the list was saved.
      col = `json_extract(x,'$.f${f.id}')`; type = { number: 'number', date: 'day', select: 'list', multi: 'text', check: 'list' }[f.type] || 'text';
    }
    const v = r.v, list = (Array.isArray(v) ? v : [v]).filter((x) => x !== '' && x != null).slice(0, 60).map((x) => (x === 'me' && r.f === 'owner' ? user?.id ?? 0 : ['tier', 'owner'].includes(r.f) ? Number(x) : x));
    const n = Number(v), blank = type === 'tag' ? "tags IN('','|')" : `(${col} IS NULL OR ${col}='')`;
    if (r.o === 'empty') { out.push(blank); continue; }
    if (r.o === 'filled') { out.push(`NOT ${blank}`); continue; }
    if (type === 'tag') { if (!list.length) continue; const s = list.map(() => 'tags LIKE ?').join(' OR '); out.push(r.o === 'not' ? `NOT (${s})` : `(${s})`); args.push(...list.map((x) => `%|${Number(x)}|%`)); } else if (r.o === 'is' || r.o === 'not') {
      if (!list.length) continue;
      const q = list.map(() => '?').join(',');
      out.push(r.o === 'is' ? `${col} IN(${q})` : `(${col} IS NULL OR ${col} NOT IN(${q}))`); args.push(...list.map((x) => (type === 'number' ? Number(x) : x)));
    } else if (r.o === 'has' || r.o === 'nothas') { if (!String(v || '').trim()) continue; out.push(r.o === 'has' ? `${col} LIKE ? ESCAPE '\\'` : `(${col} IS NULL OR ${col} NOT LIKE ? ESCAPE '\\')`); args.push(like(String(v).trim())); } else if (r.o === 'gt' || r.o === 'lt') { if (!Number.isFinite(n)) continue; out.push(`CAST(${col} AS REAL)${r.o === 'gt' ? '>' : '<'}?`); args.push(n); } else if (r.o === 'within' || r.o === 'older') {
      if (!(n >= 0)) continue; const cut = type === 'day' ? U.addDays(U.day(), -n) : new Date(Date.now() - n * 864e5).toISOString();
      out.push(r.o === 'within' ? `${col}>=?${type === 'day' ? " AND " + col + "<=date('now','+1 day')" : ''}` : `(${col} IS NULL OR ${col}='' OR ${col}<?)`); args.push(cut);
    } else if (r.o === 'next') { if (!(n >= 0)) continue; out.push(`${col} BETWEEN ? AND ?`); args.push(U.day(), U.addDays(U.day(), n)); } else throw bad('الشرط مش مفهوم');
  }
  return { sql: out.length ? '(' + out.join(spec.m === 'any' ? ' OR ' : ' AND ') + ')' : '', args };
};
