// Tests that people do by hand: a library of them, rounds in which they are done, and what the newest result says about the items they cover.
import { all, get, insert, J, run, tx, update, val } from './db.js';
import { can, need, project, seeItem, visibleSql } from './access.js';
import { audit } from './audit.js';
import { emit, online, tell, touched } from './bus.js';
import * as items from './items.js';
import { bad, csvCell, denied, line, missing, now, uniq } from './util.js';
import { decide, inOrder, share } from '../shared/round.js';

export const RESULTS = ['pass', 'fail', 'blocked', 'skip'];
const AT_ONCE = 1000; // tests that come in from one sheet
const inIds = (col) => `${col} IN (SELECT value FROM json_each(?))`;
const numbers = (l) => uniq([].concat(l ?? []).map(Number)).filter(Number.isInteger);

// ---- cleaning what people write
const text = (v, max) =>
  String(v ?? '')
    .replace(/[\u2066-\u2069]/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .slice(0, max);
/** " Booking / Phone /" is the folder Booking/Phone. Folders are only the paths of the tests in them, so there is no empty one. */
const folderOf = (v) =>
  String(v ?? '')
    .split('/')
    .map((x) => line(x, 60))
    .filter(Boolean)
    .slice(0, 5)
    .join('/');
const stepsOf = (l) =>
  (Array.isArray(l) ? l : [])
    .slice(0, 100)
    .map((s) => ({ do: text(s?.do, 2000), see: text(s?.see, 2000) }))
    .filter((s) => s.do || s.see);
const priorityOf = (v) => {
  if (!items.PRIORITIES[Number(v) - 1]) throw bad('bad_priority');
  return Number(v);
};

// ---- finding
const own = (p, num) => {
  const t = get('SELECT * FROM tests WHERE project_id=? AND num=?', p.id, Number(num) || 0);
  if (!t) throw missing('no_test');
  return t;
};
const ownRound = (p, id, open) => {
  const o = get('SELECT * FROM rounds WHERE project_id=? AND id=?', p.id, Number(id) || 0);
  if (!o) throw missing('no_round');
  if (open && o.closed_at) throw bad('round_closed');
  return o;
};
/** Which of the covered items this person sees: test id -> rows. */
function covered(u, where, ...a) {
  const by = new Map();
  for (const r of all(
    `SELECT x.test_id, i.id, i.sprint_id, (SELECT json_group_array(v.version_id) FROM item_versions v WHERE v.item_id=i.id AND v.kind='fix') releases
    FROM test_items x JOIN items i ON i.id=x.item_id JOIN tests t ON t.id=x.test_id WHERE ${where} AND i.archived_at IS NULL AND ${visibleSql(u)} ORDER BY i.num`,
    ...a,
  )) {
    if (!by.has(r.test_id)) by.set(r.test_id, []);
    by.get(r.test_id).push(r);
  }
  return by;
}
/** The bugs found by these results, as far as this person sees them: id of the result -> items. */
function bugsOf(u, runs) {
  const rows = all(`SELECT run_id, item_id FROM round_bugs WHERE ${inIds('run_id')}`, JSON.stringify(runs)),
    seen = new Map(
      items
        .byIds(
          u,
          rows.map((r) => r.item_id),
        )
        .map((i) => [i.id, i]),
    ),
    by = new Map(runs.map((id) => [id, []]));
  for (const r of rows) if (seen.has(r.item_id)) by.get(r.run_id).push(seen.get(r.item_id));
  return by;
}
const TALLY = `count(r.id) n, COALESCE(sum(r.result='pass'),0) pass, COALESCE(sum(r.result='fail'),0) fail, COALESCE(sum(r.result='blocked'),0) blocked, COALESCE(sum(r.result='skip'),0) skip`;
const roundOut = (o) => ({
  id: o.id,
  projectId: o.project_id,
  name: o.name,
  note: o.note,
  place: o.place,
  releaseId: o.version_id,
  sprintId: o.sprint_id,
  createdBy: o.created_by,
  createdAt: o.created_at,
  closedBy: o.closed_by,
  closedAt: o.closed_at,
  n: o.n,
  pass: o.pass,
  fail: o.fail,
  blocked: o.blocked,
  skip: o.skip,
  mine: o.mine,
});
const tallied = (u, where, ...a) =>
  all(
    `SELECT o.*, ${TALLY}, COALESCE(sum(r.result IS NULL AND r.user_id=${u.id}),0) mine FROM rounds o LEFT JOIN round_tests r ON r.round_id=o.id WHERE ${where} GROUP BY o.id ORDER BY o.closed_at IS NOT NULL, o.id DESC`,
    ...a,
  ).map(roundOut);

// ---- telling
/** Open pages of this project's tests read them again. */
const say = (p) =>
  tell(
    online().filter((id) => {
      const u = get('SELECT * FROM users WHERE id=? AND active=1', id);
      return u && can(u, p, 'view');
    }),
    { kind: 'tests', projectId: p.id },
  );
const itemsOf = (tests) =>
  all(`SELECT DISTINCT item_id FROM checked WHERE ${inIds('test_id')}`, JSON.stringify(tests)).map((r) => r.item_id);
/** Keeps the newest result on the test itself, because every list of items asks for it. A skipped test says nothing. */
function newest(tests) {
  for (const id of tests) {
    const r = get(
      "SELECT result, at FROM round_tests WHERE test_id=? AND result IN ('pass','fail','blocked') ORDER BY at DESC, id DESC LIMIT 1",
      id,
    );
    run('UPDATE tests SET last=?, last_at=? WHERE id=?', r?.result ?? null, r?.at ?? null, id);
  }
  touched(itemsOf(tests));
}

// ---- the library
export function library(u, pid) {
  const p = need(u, Number(pid), 'view'),
    by = covered(u, 't.project_id=?', p.id),
    bugs = new Map(
      all(
        `SELECT r.test_id, json_group_array(DISTINCT i.id) l FROM round_bugs b JOIN round_tests r ON r.id=b.run_id JOIN rounds o ON o.id=r.round_id JOIN items i ON i.id=b.item_id
        WHERE o.project_id=? AND i.project_id=o.project_id AND i.archived_at IS NULL AND ${visibleSql(u)} GROUP BY r.test_id`,
        p.id,
      ).map((r) => [r.test_id, J(r.l, []).sort((a, b) => a - b)]),
    );
  return {
    tests: all('SELECT * FROM tests WHERE project_id=? ORDER BY num', p.id).map((t) => {
      const l = by.get(t.id) || [];
      return {
        num: t.num,
        name: t.name,
        folder: t.folder,
        priority: t.priority,
        steps: J(t.steps, []).length,
        last: t.last,
        lastAt: t.last_at,
        updatedAt: t.updated_at,
        archivedAt: t.archived_at,
        items: l.map((i) => i.id),
        bugs: bugs.get(t.id) || [],
        sprints: uniq(l.map((i) => i.sprint_id).filter(Boolean)),
        releases: uniq(l.flatMap((i) => J(i.releases, []))),
      };
    }),
    rounds: tallied(u, 'o.project_id=?', p.id),
  };
}
/** The library as a sheet, a row for each step. The same sheet can be brought in again. */
export function asCsv(ctx, pid) {
  const u = ctx.user,
    p = need(u, Number(pid), 'view'),
    keys = new Map(all('SELECT id, key FROM items WHERE project_id=?', p.id).map((i) => [i.id, i.key])),
    by = covered(u, 't.project_id=?', p.id),
    rows = all('SELECT * FROM tests WHERE project_id=? AND archived_at IS NULL', p.id)
      .sort(inOrder)
      .flatMap((t) => {
        const [first = { do: '', see: '' }, ...rest] = J(t.steps, []),
          about = [t.name, t.folder, t.ready, items.PRIORITIES[t.priority - 1]],
          last = [(by.get(t.id) || []).map((i) => keys.get(i.id)).join(', '), t.last ?? ''];
        return [[...about, first.do, first.see, ...last], ...rest.map((s) => ['', '', '', '', s.do, s.see, '', ''])];
      });
  audit(ctx, 'export', 'tests exported', p.name);
  return `\uFEFF${[['Name', 'Folder', 'Before', 'Priority', 'Step', 'Expected', 'Covers', 'Newest result'], ...rows]
    .map((r) => r.map(csvCell).join(','))
    .join('\r\n')}`;
}
export function one(u, pid, num) {
  const p = need(u, Number(pid), 'view'),
    t = own(p, num),
    runs = all(
      'SELECT r.id, r.result, r.note, r.by_id, r.at, o.id round_id, o.name, o.place FROM round_tests r JOIN rounds o ON o.id=r.round_id WHERE r.test_id=? AND r.result IS NOT NULL ORDER BY r.at DESC, r.id DESC LIMIT 50',
      t.id,
    ),
    bugs = bugsOf(
      u,
      runs.map((r) => r.id),
    );
  return {
    num: t.num,
    projectId: p.id,
    name: t.name,
    folder: t.folder,
    ready: t.ready,
    steps: J(t.steps, []),
    priority: t.priority,
    last: t.last,
    lastAt: t.last_at,
    createdBy: t.created_by,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
    archivedAt: t.archived_at,
    items: (covered(u, 't.id=?', t.id).get(t.id) || []).map((i) => i.id),
    runs: runs.map((r) => ({
      roundId: r.round_id,
      round: r.name,
      place: r.place,
      result: r.result,
      note: r.note,
      byId: r.by_id,
      at: r.at,
      bugs: bugs.get(r.id),
    })),
  };
}
/** What a test covers. An item this person does not see stays on it. */
function setItems(ctx, p, t, list) {
  const want = uniq(
      [].concat(list ?? []).map((x) => {
        const i = seeItem(ctx.user, x);
        if (i.project_id !== p.id) throw bad('other_project');
        return i.id;
      }),
    ),
    was = all('SELECT item_id FROM test_items WHERE test_id=?', t).map((r) => r.item_id),
    shown = new Set((covered(ctx.user, 't.id=?', t).get(t) || []).map((i) => i.id)),
    gone = was.filter((id) => shown.has(id) && !want.includes(id));
  for (const id of gone) run('DELETE FROM test_items WHERE test_id=? AND item_id=?', t, id);
  for (const id of want) run('INSERT OR IGNORE INTO test_items VALUES (?,?)', t, id);
  touched(uniq([...gone, ...want]));
}
const rowOf = (b, fresh) => {
  const row = {};
  if (b.name !== undefined || fresh) {
    row.name = line(b.name, 200);
    if (!row.name) throw bad('name_needed');
  }
  if (b.folder !== undefined) row.folder = folderOf(b.folder);
  if (b.ready !== undefined) row.ready = text(b.ready, 4000);
  if (b.steps !== undefined) row.steps = stepsOf(b.steps);
  if (b.priority !== undefined) row.priority = priorityOf(b.priority);
  if (b.archived !== undefined) row.archived_at = b.archived ? now() : null;
  return row;
};
function add(ctx, p, b) {
  const num = val('SELECT test_seq FROM projects WHERE id=?', p.id) + 1,
    at = ctx.at || now(),
    id = insert('tests', { ...rowOf(b, true), project_id: p.id, num, created_by: ctx.user.id, created_at: at, updated_at: at });
  run('UPDATE projects SET test_seq=? WHERE id=?', num, p.id);
  if (b.items?.length) setItems(ctx, p, id, b.items);
  return num;
}
/** Makes a test, or changes the one with this number. Gives its number back. */
export function save(ctx, pid, b, num) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit');
    if (!num) num = add(ctx, p, b);
    else {
      const t = own(p, num);
      update('tests', t.id, { ...rowOf(b), updated_at: now() });
      if (b.items !== undefined) setItems(ctx, p, t.id, b.items);
      if (b.archived !== undefined) touched(itemsOf([t.id]));
    }
    say(p);
    return Number(num);
  });
}
/** The same change for several tests, or for everything in the folder "from". */
export function many(ctx, pid, b) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), b.remove ? 'remove' : 'edit'),
      from = b.from === undefined ? null : folderOf(b.from),
      rows =
        from === null
          ? all(`SELECT * FROM tests WHERE project_id=? AND ${inIds('num')}`, p.id, JSON.stringify(numbers(b.nums)))
          : all('SELECT * FROM tests WHERE project_id=?', p.id).filter(
              (t) => t.folder === from || (from && t.folder.startsWith(`${from}/`)),
            ),
      ids = rows.map((t) => t.id);
    if (b.remove) {
      const l = itemsOf(ids);
      for (const id of ids) run('DELETE FROM tests WHERE id=?', id);
      touched(l);
    } else {
      const row = rowOf({ priority: b.priority, archived: b.archived }),
        to = b.folder === undefined ? null : folderOf(b.folder);
      for (const t of rows)
        update('tests', t.id, {
          ...row,
          folder: to === null ? undefined : from === null ? to : folderOf(`${to}/${t.folder.slice(from.length)}`),
          updated_at: now(),
        });
      if (b.item) {
        const i = seeItem(ctx.user, b.item);
        if (i.project_id !== p.id) throw bad('other_project');
        for (const id of ids) run('INSERT OR IGNORE INTO test_items VALUES (?,?)', id, i.id);
      }
      touched(itemsOf(ids));
    }
    say(p);
    return { n: rows.length };
  });
}
/** Tests that come from a sheet. A row without a name is left out. */
export function bring(ctx, pid, { tests }) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit'),
      l = (Array.isArray(tests) ? tests : []).slice(0, AT_ONCE),
      good = l.filter((t) => line(t?.name, 200));
    if (!good.length) throw bad('nothing_to_add');
    for (const t of good) add(ctx, p, t);
    say(p);
    return { n: good.length, left: l.length - good.length };
  });
}
export const drop = (ctx, pid, num) => {
  own(need(ctx.user, Number(pid), 'remove'), num);
  many(ctx, pid, { nums: [num], remove: true });
};
/** From the page of an item: it takes a test, a new one or one that is there, or gives it back. */
export function cover(ctx, key, b) {
  return tx(() => {
    const i = seeItem(ctx.user, key),
      p = need(ctx.user, i.project_id, 'edit');
    if (!b.num) return save(ctx, p.id, { ...b, items: [i.id] });
    const t = own(p, b.num);
    run(
      b.on === false ? 'DELETE FROM test_items WHERE test_id=? AND item_id=?' : 'INSERT OR IGNORE INTO test_items VALUES (?,?)',
      t.id,
      i.id,
    );
    touched([i.id]);
    say(p);
    return t.num;
  });
}

// ---- rounds
const RUN =
  'SELECT r.*, t.num, t.name, t.folder, t.ready, t.steps, t.priority FROM round_tests r JOIN tests t ON t.id=r.test_id WHERE r.round_id=?';
const asNow = (r) => ({ name: r.name, ready: r.ready, steps: J(r.steps, []) });
function runsOut(u, rows) {
  const by = covered(u, inIds('t.id'), JSON.stringify(rows.map((r) => r.test_id))),
    bugs = bugsOf(
      u,
      rows.map((r) => r.id),
    );
  return rows.map((r) => {
    const said = J(r.said, null),
      l = bugs.get(r.id);
    return {
      num: r.num,
      folder: r.folder,
      priority: r.priority,
      ...(said || asNow(r)),
      changed: !!said && JSON.stringify(said) !== JSON.stringify(asNow(r)),
      items: (by.get(r.test_id) || []).map((i) => i.id),
      userId: r.user_id,
      result: r.result,
      marks: J(r.marks, []),
      note: r.note,
      byId: r.by_id,
      at: r.at,
      bugs: l,
      again: ['fail', 'blocked'].includes(r.result) && l.length > 0 && l.every((i) => i.resolvedAt),
    };
  });
}
export function round(u, pid, id) {
  const p = need(u, Number(pid), 'view'),
    o = ownRound(p, id);
  return { ...tallied(u, 'o.id=?', o.id)[0], tests: runsOut(u, all(`${RUN} ORDER BY r.sort, r.id`, o.id)) };
}
const chosen = (p, nums) =>
  all(`SELECT * FROM tests WHERE project_id=? AND archived_at IS NULL AND ${inIds('num')}`, p.id, JSON.stringify(numbers(nums))).sort(
    inOrder,
  );
const tester = (p, id) => {
  const u = get('SELECT * FROM users WHERE id=? AND active=1', Number(id) || 0);
  if (!u || !can(u, p, 'edit')) throw bad('no_person');
  return u.id;
};
const call = (ctx, o, who) => {
  for (const id of uniq(who.filter(Boolean)))
    items.notify(ctx, [id], 'round', null, {
      projectId: o.project_id,
      roundId: o.id,
      name: o.name,
      n: who.filter((x) => x === id).length,
    });
};
const about = (p, b) => {
  const row = {},
    inside = (table, id, code) => {
      if (id && !get(`SELECT 1 FROM ${table} WHERE id=? AND project_id=?`, Number(id), p.id)) throw bad(code);
      return id ? Number(id) : null;
    };
  if (b.name !== undefined) {
    row.name = line(b.name, 120);
    if (!row.name) throw bad('name_needed');
  }
  if (b.note !== undefined) row.note = text(b.note, 4000);
  if (b.place !== undefined) row.place = line(b.place, 120);
  if (b.releaseId !== undefined) row.version_id = inside('versions', b.releaseId, 'no_release');
  if (b.sprintId !== undefined) row.sprint_id = inside('sprints', b.sprintId, 'no_sprint');
  return row;
};
export function start(ctx, pid, b) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit'),
      row = about(p, { ...b, name: b.name ?? '' }),
      rows = chosen(p, b.tests);
    if (!rows.length) throw bad('no_tests');
    const who = share(
        rows.map((t) => J(t.steps, []).length),
        numbers(b.people).map((id) => tester(p, id)),
      ),
      id = insert('rounds', { ...row, project_id: p.id, created_by: ctx.user.id, created_at: ctx.at || now() });
    rows.forEach((t, n) => insert('round_tests', { round_id: id, test_id: t.id, user_id: who[n], sort: n }));
    call(ctx, { ...row, id, project_id: p.id }, who);
    say(p);
    return id;
  });
}
export function result(ctx, pid, id, b) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit'),
      o = ownRound(p, id, true),
      r = get(`${RUN} AND t.num=?`, o.id, Number(b.num) || 0);
    if (!r) throw missing('no_test');
    const said = J(r.said, null) || asNow(r),
      ok = (x) => {
        if (x != null && !RESULTS.includes(x)) throw bad('bad_result');
        return x ?? null;
      };
    let marks = b.steps === undefined ? J(r.marks, []) : said.steps.map((_, n) => ok(b.steps?.[n])),
      res = r.result;
    if (b.result !== undefined) {
      res = ok(b.result);
      marks = res === 'pass' ? said.steps.map(() => 'pass') : res ? marks : [];
    } else if (b.steps !== undefined) res = decide(marks);
    const begun = res !== null || marks.some(Boolean),
      row = { note: b.note === undefined ? undefined : text(b.note, 4000) };
    if (res !== r.result || JSON.stringify(marks) !== r.marks)
      Object.assign(row, {
        result: res,
        marks,
        said: begun ? said : null,
        by_id: begun ? ctx.user.id : null,
        at: begun ? ctx.at || now() : null,
      });
    if (begun && !r.user_id) row.user_id = ctx.user.id;
    update('round_tests', r.id, row);
    newest([r.test_id]);
    say(p);
    if (res === 'fail' && r.result !== 'fail') {
      const l = itemsOf([r.test_id]);
      for (const itemId of l.length ? l : [null])
        happened(ctx, p, o, 'test.failed', { itemId, test: { num: r.num, name: r.name, note: row.note ?? r.note } });
    }
    return runsOut(ctx.user, [get(`${RUN} AND t.num=?`, o.id, r.num)])[0];
  });
}
const happened = (ctx, p, o, type, more) =>
  emit({ type, projectId: p.id, userId: ctx.user.id, via: ctx.via || 'user', chain: ctx.chain || [], roundId: o.id, ...more });
export function change(ctx, pid, id, b) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit'),
      o = ownRound(p, id, b.add || b.drop || b.give),
      row = about(p, b),
      ends = b.closed !== undefined && !!b.closed !== !!o.closed_at;
    if (ends) Object.assign(row, { closed_at: b.closed ? ctx.at || now() : null, closed_by: b.closed ? ctx.user.id : null });
    update('rounds', o.id, row);
    if (b.drop) {
      const l = all(`${RUN} AND ${inIds('t.num')}`, o.id, JSON.stringify(numbers(b.drop)));
      for (const r of l) run('DELETE FROM round_tests WHERE id=?', r.id);
      newest(l.map((r) => r.test_id));
    }
    if (b.add) {
      for (const t of chosen(p, b.add)) run('INSERT OR IGNORE INTO round_tests (round_id, test_id) VALUES (?,?)', o.id, t.id);
      all(RUN, o.id)
        .sort(inOrder)
        .forEach((r, n) => run('UPDATE round_tests SET sort=? WHERE id=?', n, r.id));
    }
    if (b.give) {
      const who = b.give.userId ? tester(p, b.give.userId) : null,
        l = all(`${RUN} AND ${inIds('t.num')}`, o.id, JSON.stringify(numbers(b.give.nums))).filter((r) => r.user_id !== who);
      for (const r of l) run('UPDATE round_tests SET user_id=? WHERE id=?', who, r.id);
      call(
        ctx,
        { ...o, name: row.name ?? o.name },
        l.map(() => who),
      );
    }
    if (ends && b.closed) happened(ctx, p, o, 'round.closed');
    say(p);
    return o.id;
  });
}
/** Results go with it, so only project admins may. A round nothing was done in yet may also be dropped by whoever began it. */
export function dropRound(ctx, pid, id) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'view'),
      o = ownRound(p, id),
      fresh =
        o.created_by === ctx.user.id &&
        can(ctx.user, p, 'edit') &&
        !get('SELECT 1 FROM round_tests WHERE round_id=? AND at IS NOT NULL', o.id);
    if (!fresh && !can(ctx.user, p, 'remove')) throw denied(p.archived_at ? 'archived' : 'no_permission');
    const l = all('SELECT test_id FROM round_tests WHERE round_id=?', o.id).map((r) => r.test_id);
    run('DELETE FROM rounds WHERE id=?', o.id);
    newest(l);
    say(p);
  });
}
/** A bug that came out of a result. It is also linked with the items the test covers. */
export function bug(ctx, pid, id, b) {
  return tx(() => {
    const p = need(ctx.user, Number(pid), 'edit'),
      o = ownRound(p, id),
      r = get(`${RUN} AND t.num=?`, o.id, Number(b.num) || 0),
      i = seeItem(ctx.user, b.item);
    if (!r) throw missing('no_test');
    if (b.on === false) run('DELETE FROM round_bugs WHERE run_id=? AND item_id=?', r.id, i.id);
    else {
      run('INSERT OR IGNORE INTO round_bugs VALUES (?,?)', r.id, i.id);
      if (can(ctx.user, project(i.project_id), 'edit'))
        for (const c of covered(ctx.user, 't.id=?', r.test_id).get(r.test_id) || [])
          if (c.id !== i.id) items.link(ctx, i.id, { kind: 'relates to', to: c.id });
    }
    touched([i.id]);
    say(p);
    return runsOut(ctx.user, [r])[0];
  });
}
/** How a round went, for rules: {{round.name}}, {{round.fail}} */
export function roundScope(id) {
  const o = get(`SELECT o.*, ${TALLY} FROM rounds o LEFT JOIN round_tests r ON r.round_id=o.id WHERE o.id=?`, id);
  return o?.id
    ? {
        name: o.name,
        place: o.place,
        n: o.n,
        pass: o.pass,
        fail: o.fail,
        blocked: o.blocked,
        skip: o.skip,
        left: o.n - o.pass - o.fail - o.blocked - o.skip,
        toString: () => o.name,
      }
    : {};
}
