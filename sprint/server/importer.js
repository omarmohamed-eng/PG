// Bringing work in from a spreadsheet file: Jira's CSV export, or any CSV with a title column.
import { all, get, insert, run, tx, update, val } from './db.js';
import { need } from './access.js';
import { audit } from './audit.js';
import { metaChanged } from './bus.js';
import * as items from './items.js';
import { build, createProject } from './projects.js';
import { bad, cleanHtml, esc, isDay, norm, now, startOf, uniq } from './util.js';

export function parseCsv(src) {
  const s = String(src).replace(/^\uFEFF/, '');
  const head = s.slice(0, s.indexOf('\n') + 1 || s.length);
  const sep = [',', ';', '\t'].map((c) => [head.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [],
    cell = '',
    q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.replace(/\r$/, ''));
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}
const GUESS = [
  ['key', /^(issue |work item )?key$/],
  ['summary', /^(summary|title|name|task name|task|card name|العنوان|الاسم)$/],
  ['type', /^(issue|work|work item) ?type$|^type$|^النوع$/],
  ['status', /^(status|state|section\/column|section|list|list name|الحاله)$/],
  ['category', /^status category$/],
  ['priority', /^(priority|الاولويه)$/],
  ['resolution', /^resolution$/],
  ['assignee', /^(assignee|owner|assigned to|members|المسؤول)$/],
  ['reporter', /^(reporter|creator|created by)$/],
  ['created', /^(created|created at|date created)$/],
  ['updated', /^(updated|last modified)$/],
  ['resolved', /^(resolved|resolution date|completed at)$/],
  ['due', /^(due|due date|deadline|تاريخ التسليم)$/],
  ['start', /^(start|start date|custom field \(start date\))$/],
  ['description', /^(description|notes|details|الوصف)$/],
  ['labels', /^(labels?|tags?)$/],
  ['component', /^(components?|component\/s)$/],
  ['release', /^fix versions?$|^fix version\/s$/],
  ['affects', /^affects versions?$|^affects version\/s$/],
  ['sprint', /^(sprint|custom field \(sprint\))$/],
  ['points', /^(story points?|points|estimate|custom field \((story points?|story point estimate)\))$/],
  ['estimate', /^original estimate$/],
  ['remaining', /^remaining estimate$/],
  ['spent', /^time spent$/],
  ['parent', /^(parent key|parent|epic link|custom field \(epic link\)|parent task)$/],
  ['oldId', /^(issue|work item|task) id$/],
  ['parentId', /^parent id$/],
  ['comment', /^comments?$/],
  ['blocks', /^outward (issue|work item) link \(blocks\)$/],
  ['relates', /^outward (issue|work item) link \(relates\)$/],
];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** "12/Dec/26 3:45 PM", "2026-12-12 15:45", "12/12/2026" to a moment, or null. */
export function moment(v) {
  const s = String(v || '').trim();
  if (!s) return null;
  let m, y, mo, d;
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s))) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[-/ ]([a-z]{3})[a-z]*[-/ ](\d{2,4})/i.exec(s))) {
    [, d, , y] = m;
    mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  } else if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s))) {
    [, d, mo, y] = m;
    if (Number(mo) > 12) [d, mo] = [mo, d];
  } else return null;
  y = Number(y) < 100 ? 2000 + Number(y) : Number(y);
  const day = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!isDay(day)) return null;
  const t = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i.exec(s.slice(m[0].length));
  if (/T.*Z$/.test(s)) {
    const z = Date.parse(s);
    if (!Number.isNaN(z)) return { day, at: new Date(z).toISOString() };
  }
  let h = t ? Number(t[1]) : 12;
  if (t?.[3]) h = (h % 12) + (/pm/i.test(t[3]) ? 12 : 0);
  return { day, at: new Date(Date.parse(startOf(day)) + (h * 60 + (t ? Number(t[2]) : 0)) * 6e4).toISOString() };
}
/** Jira's text marks to HTML, enough to stay readable. */
export function wiki(src) {
  if (!src) return '';
  if (/<\/(p|div|ul|li|h\d)>/i.test(src)) return cleanHtml(src);
  const code = [];
  let s = String(src)
    .replace(/\r/g, '')
    .replace(/\{(code|noformat)(?::[^}]*)?\}([\s\S]*?)\{\1\}/g, (_, k, c) => {
      code.push(c.replace(/^\n|\n$/g, ''));
      return `\n\u0000${code.length - 1}\n`;
    });
  s = esc(s);
  const inline = (t) =>
    t
      .replace(/!([^!|\s]+)(\|[^!]*)?!/g, '')
      .replace(/\[([^\]|]+)\|([^\]|]+)(\|[^\]]*)?\]/g, (_, a, u) => (/^(https?:|mailto:)/.test(u) ? `<a href="${u}">${a}</a>` : a))
      .replace(/\[(https?:[^\]]+)\]/g, '<a href="$1">$1</a>')
      .replace(/\[~([^\]]+)\]/g, '@$1')
      .replace(/\{\{(.+?)\}\}/g, '<code>$1</code>')
      .replace(/(^|[\s(])\*(\S(?:.*?\S)?)\*(?=[\s).,:;!?]|$)/g, '$1<strong>$2</strong>')
      .replace(/(^|[\s(])_(\S(?:.*?\S)?)_(?=[\s).,:;!?]|$)/g, '$1<em>$2</em>')
      .replace(/\{color[^}]*\}/g, '');
  const out = [];
  let list = null;
  const close = () => {
    if (list) {
      out.push(`<${list[0]}>${list[1].map((l) => `<li><p>${l}</p></li>`).join('')}</${list[0]}>`);
      list = null;
    }
  };
  let para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${para.join('<br>')}</p>`);
    para = [];
  };
  for (const line of s.split('\n')) {
    let m;
    if ((m = /^\u0000(\d+)$/.exec(line))) {
      flush();
      close();
      out.push(`<pre><code>${esc(code[m[1]])}</code></pre>`);
    } else if ((m = /^h([1-6])\.\s*(.*)$/.exec(line))) {
      flush();
      close();
      out.push(`<h${Math.min(4, m[1])}>${inline(m[2])}</h${Math.min(4, m[1])}>`);
    } else if ((m = /^\s*([*#-]+)\s+(.*)$/.exec(line))) {
      flush();
      const k = m[1][0] === '#' ? 'ol' : 'ul';
      if (list?.[0] !== k) {
        close();
        list = [k, []];
      }
      list[1].push(inline(m[2]));
    } else if (/^bq\.\s/.test(line)) {
      flush();
      close();
      out.push(`<blockquote><p>${inline(line.slice(4))}</p></blockquote>`);
    } else if (!line.trim()) {
      flush();
      close();
    } else {
      close();
      para.push(inline(line));
    }
  }
  flush();
  close();
  return cleanHtml(out.join(''));
}
const cols = (head, map) => {
  const m = {};
  head.forEach((h, n) => {
    const f = map ? map[n] : GUESS.find(([, r]) => r.test(norm(h)))?.[0];
    if (f) (m[f] ||= []).push(n);
  });
  return m;
};
const first = (r, c, f) => c[f]?.map((n) => r[n]).find((x) => x) ?? '';
const every = (r, c, f) => uniq((c[f] || []).map((n) => (r[n] || '').trim()).filter(Boolean));
export function preview(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw bad('empty_file');
  const [head, ...body] = rows,
    c = cols(head);
  const names = uniq(body.flatMap((r) => [first(r, c, 'assignee'), first(r, c, 'reporter')]).filter(Boolean));
  const people = all('SELECT id, name, email FROM users WHERE active=1');
  const who = (n) => people.find((p) => norm(p.name) === norm(n) || norm(p.email) === norm(n))?.id ?? null;
  const tally = (f) => {
    const m = new Map();
    for (const r of body) {
      const v = first(r, c, f);
      if (v) m.set(v, (m.get(v) || 0) + 1);
    }
    return [...m].map(([name, n]) => ({ name, n }));
  };
  return {
    rows: body.length,
    head,
    map: head.map((h) => GUESS.find(([, r]) => r.test(norm(h)))?.[0] ?? null),
    sample: body.slice(0, 5).map((r) => r.map((x) => x.slice(0, 200))),
    statuses: tally('status').map((s) => ({
      ...s,
      cat: catOf(
        s.name,
        body.find((r) => first(r, c, 'status') === s.name),
        c,
      ),
    })),
    types: tally('type'),
    people: names.map((n) => ({ name: n, userId: who(n) })),
    hasTitle: !!c.summary,
    project:
      first(
        body[0],
        cols(
          head,
          head.map((h) => (/^project name$/i.test(h) ? 'pn' : null)),
        ),
        'pn',
      ) || '',
    key: (first(body[0], c, 'key').match(/^([A-Z][A-Z0-9]+)-\d+$/) || [])[1] || '',
  };
}
const catOf = (name, r, c) => {
  const k = r && norm(first(r, c, 'category'));
  if (k === 'done') return 'done';
  if (k === 'in progress') return 'prog';
  if (k === 'to do') return 'todo';
  const n = norm(name);
  return /done|closed|resolved|complete|finished|released|live|cancel|won'?t|تم|خلص|منتهي/.test(n)
    ? 'done'
    : /progress|review|test|qa|doing|develop|blocked|wait|deploy|جاري|شغال|مراجعه/.test(n)
      ? 'prog'
      : 'todo';
};
const TYPE = [
  [/epic/, { icon: 'zap', color: '#8a4bb8', level: 1 }],
  [/sub-?task/, { icon: 'list-checks', color: '#5b6b82', level: -1 }],
  [/bug|defect|error/, { icon: 'bug', color: '#c9372c', level: 0 }],
  [/story|feature|improve/, { icon: 'bookmark', color: '#3d8b37', level: 0 }],
  [/initiative|theme/, { icon: 'flag', color: '#b8560f', level: 2 }],
  [/./, { icon: 'square-check', color: '#2f6fd0', level: 0 }],
];
/** Everything or nothing: a problem in the file leaves the project as it was. */
export function importCsv(ctx, { text, map, projectId, project: fresh, people = {}, statuses = {} }) {
  const rows = parseCsv(text);
  if (rows.length < 2) throw bad('empty_file');
  if (rows.length > 20001) throw bad('too_many_rows');
  const [head, ...body] = rows,
    c = cols(head, map);
  if (!c.summary) throw bad('title_needed');
  return tx(() => {
    const pid = projectId
      ? need(ctx.user, Number(projectId), 'manage').id
      : createProject(ctx, { ...fresh, template: fresh?.template || 'scrum' });
    const p = get('SELECT * FROM projects WHERE id=?', pid),
      empty = !val('SELECT count(*) FROM items WHERE project_id=?', pid);
    const used = uniq(body.map((r) => first(r, c, 'status')).filter(Boolean));
    if (empty && !projectId && used.length) {
      // a new project takes the statuses of the file, in a sensible order
      const order = { todo: 0, prog: 1, done: 2 };
      const list = used
        .map((n) => [
          n,
          statuses[n] ||
            catOf(
              n,
              body.find((r) => first(r, c, 'status') === n),
              c,
            ),
        ])
        .sort((a, b) => order[a[1]] - order[b[1]]);
      if (!list.some((s) => s[1] === 'done')) list.push(['Done', 'done']);
      if (!list.some((s) => s[1] === 'todo')) list.unshift(['To do', 'todo']);
      const types = all('SELECT name, icon, color, level, template FROM types WHERE project_id=? ORDER BY sort', pid);
      for (const t of ['types', 'statuses', 'workflows', 'boards']) run(`DELETE FROM ${t} WHERE project_id=?`, pid);
      build(pid, { kind: p.kind, types, statuses: list });
    }
    const st = new Map(),
      findStatus = (name) => {
        const k = norm(name);
        if (!st.has(k)) {
          const f = all('SELECT * FROM statuses WHERE project_id=?', pid);
          st.set(k, f.find((s) => norm(s.name) === k) || f.find((s) => s.cat === (statuses[name] || catOf(name))) || f[0]);
        }
        return st.get(k);
      };
    const ty = new Map(),
      findType = (name) => {
        const k = norm(name || 'task');
        if (!ty.has(k)) {
          const f = all('SELECT * FROM types WHERE project_id=?', pid),
            g = TYPE.find(([r]) => r.test(k))[1];
          let t = f.find((x) => norm(x.name) === k) || (g.level === -1 && f.find((x) => x.level === -1));
          if (!t) {
            const id = insert('types', { project_id: pid, name: String(name).slice(0, 40), ...g, sort: f.length });
            t = get('SELECT * FROM types WHERE id=?', id);
          }
          ty.set(k, t);
        }
        return ty.get(k);
      };
    const users = all('SELECT id, name, email FROM users'),
      who = (n) => {
        if (!n) return null;
        if (n in people) return people[n] || null;
        return users.find((u) => norm(u.name) === norm(n) || norm(u.email) === norm(n))?.id ?? null;
      };
    const named = (table, name, extra = {}) =>
      get(`SELECT id FROM ${table} WHERE project_id=? AND lower(name)=lower(?)`, pid, name)?.id ??
      insert(table, { project_id: pid, name: name.slice(0, 60), ...extra });
    const made = new Map(),
      later = [];
    let seq = p.seq;
    const keep = empty && !!c.key && body.every((r) => new RegExp(`^${p.key}-\\d+$`, 'i').test(first(r, c, 'key')));
    const nums = keep ? body.map((r) => Number(first(r, c, 'key').split('-')[1])) : null;
    const unknown = new Set();
    if (keep) seq = Math.max(...nums);
    body.forEach((r, n) => {
      const title = first(r, c, 'summary').replace(/\s+/g, ' ').trim().slice(0, 255);
      if (!title) return;
      const t = findType(first(r, c, 'type')),
        s = findStatus(first(r, c, 'status') || all('SELECT name FROM statuses WHERE project_id=? ORDER BY sort', pid)[0].name);
      const created = moment(first(r, c, 'created'))?.at || now(),
        done = s.cat === 'done' ? moment(first(r, c, 'resolved'))?.at || moment(first(r, c, 'updated'))?.at || now() : null;
      const pr =
        { highest: 1, blocker: 1, critical: 1, high: 2, major: 2, medium: 3, low: 4, minor: 4, lowest: 5, trivial: 5 }[
          norm(first(r, c, 'priority'))
        ] || 3;
      const num = keep ? nums[n] : ++seq;
      const sec = (f) => {
        const v = Number(first(r, c, f));
        return v > 0 ? Math.round(v / 60) : null;
      };
      for (const f of ['assignee', 'reporter']) {
        const v = first(r, c, f);
        if (v && !who(v)) unknown.add(v);
      }
      const pts = Number(first(r, c, 'points'));
      const id = insert('items', {
        project_id: pid,
        num,
        key: `${p.key}-${num}`,
        type_id: t.id,
        summary: title,
        description: wiki(first(r, c, 'description')),
        status_id: s.id,
        priority: pr,
        assignee_id: who(first(r, c, 'assignee')),
        reporter_id: who(first(r, c, 'reporter')),
        points: first(r, c, 'points') !== '' && Number.isFinite(pts) ? pts : null,
        estimate: sec('estimate'),
        remaining: sec('remaining'),
        spent: sec('spent') || 0,
        start_date: moment(first(r, c, 'start'))?.day,
        due_date: moment(first(r, c, 'due'))?.day,
        rank: (n + 1) * 1024 + (empty ? 0 : 1e7),
        resolution: done ? first(r, c, 'resolution') || 'Done' : null,
        resolved_at: done,
        color: t.level > 0 ? num % 8 : null,
        status_at: done || moment(first(r, c, 'updated'))?.at || created,
        created_at: created,
        updated_at: moment(first(r, c, 'updated'))?.at || created,
        source: 'import',
      });
      const note = (field, at, a, b, x, y) =>
        insert('history', {
          item_id: id,
          user_id: null,
          at,
          field,
          from_val: a == null ? null : String(a),
          to_val: b == null ? null : String(b),
          from_text: x,
          to_text: y,
          via: 'import',
        });
      note('created', created);
      const s0 = items.flowOf(pid, t.id).start;
      if (s.id !== s0)
        note(
          'status',
          done || moment(first(r, c, 'updated'))?.at || created,
          s0,
          s.id,
          get('SELECT name FROM statuses WHERE id=?', s0).name,
          s.name,
        );
      for (const l of every(r, c, 'labels')
        .flatMap((x) => x.split(/[\s,]+/))
        .filter(Boolean))
        run('INSERT OR IGNORE INTO item_labels VALUES (?,?)', id, l.slice(0, 60));
      for (const x of every(r, c, 'component')) run('INSERT OR IGNORE INTO item_components VALUES (?,?)', id, named('components', x));
      for (const [f, k] of [
        ['release', 'fix'],
        ['affects', 'affects'],
      ])
        for (const x of every(r, c, f)) run('INSERT OR IGNORE INTO item_versions VALUES (?,?,?)', id, named('versions', x), k);
      const sp = every(r, c, 'sprint');
      sp.forEach((x, k) => {
        const sid = named('sprints', x, { state: 'future', sort: 500 });
        run('INSERT OR IGNORE INTO item_sprints VALUES (?,?)', id, sid);
        if (k === sp.length - 1 && t.level === 0) update('items', id, { sprint_id: sid });
      });
      for (const x of every(r, c, 'comment')) {
        const m = /^([^;]{6,30});([^;]*);([\s\S]*)$/.exec(x),
          at = m && moment(m[1]);
        insert('comments', {
          item_id: id,
          user_id: m ? who(m[2]) : null,
          author: m && !who(m[2]) ? 'Imported' : null,
          body: wiki(m && at ? m[3] : x),
          created_at: at?.at || created,
        });
      }
      const key = norm(first(r, c, 'key')),
        oid = norm(first(r, c, 'oldId'));
      if (key) made.set(key, id);
      if (oid) made.set(`#${oid}`, id);
      if (!key && !oid) made.set(norm(title), id);
      later.push([id, r, t]);
    });
    update('projects', pid, { seq });
    for (const [id, r, t] of later) {
      const pk = norm(first(r, c, 'parent')),
        up = made.get(pk) ?? made.get(`#${pk}`) ?? made.get(`#${norm(first(r, c, 'parentId'))}`);
      /* the Parent column holds a key in some files and a number in others */ if (
        up &&
        up !== id &&
        val('SELECT t.level FROM items i JOIN types t ON t.id=i.type_id WHERE i.id=?', up) > t.level
      )
        update('items', id, { parent_id: up });
      else if (t.level < 0) {
        const task = all('SELECT id FROM types WHERE project_id=? AND level=0 ORDER BY name=? DESC, sort', pid, 'Task')[0];
        update('items', id, { type_id: task.id });
      }
      for (const [f, k] of [
        ['blocks', 'blocks'],
        ['relates', 'relates'],
      ])
        for (const x of every(r, c, f)) {
          const o = made.get(norm(x));
          if (o && o !== id) run('INSERT OR IGNORE INTO links (kind,from_id,to_id,created_at) VALUES (?,?,?,?)', k, id, o, now());
        }
      items.refreshSearch(id);
    }
    // A sprint whose items are all finished is over; the dates come from its items.
    for (const s of all('SELECT * FROM sprints WHERE project_id=? AND sort=500', pid)) {
      const x = get(
        "SELECT count(*) n, sum(s.cat='done') d, max(i.resolved_at) z, min(i.created_at) a FROM item_sprints x JOIN items i ON i.id=x.item_id JOIN statuses s ON s.id=i.status_id WHERE x.sprint_id=?",
        s.id,
      );
      if (x.n && x.n === x.d)
        update('sprints', s.id, {
          state: 'closed',
          started_at: x.a,
          closed_at: x.z,
          start_date: x.a.slice(0, 10),
          end_date: x.z.slice(0, 10),
        });
    }
    audit(ctx, 'project', 'imported', p.name, `${later.length}`);
    metaChanged(pid);
    return { projectId: pid, items: later.length, unknown: [...unknown] };
  });
}
