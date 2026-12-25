// Lets an assistant such as Claude or ChatGPT read and change items with a person's own API key (Model Context Protocol, plain HTTP).
import { all, get, tx } from './db.js';
import { visibleProjects } from './access.js';
import * as items from './items.js';
import * as quality from './quality.js';
import { room } from './reports.js';
import { bad, norm, plain, textHtml } from './util.js';

const str = (description) => ({ type: 'string', description }),
  int = (description) => ({ type: 'integer', description });
const EDIT = {
  summary: str('Title'),
  description: str('Plain text. A line that starts with [ ] is a box to tick, and [x] a ticked one.'),
  assignee: str('Full name, "me", or "none"'),
  priority: { type: 'string', enum: items.PRIORITIES },
  points: { type: 'number' },
  due: str('YYYY-MM-DD'),
  start: str('YYYY-MM-DD'),
  labels: { type: 'array', items: { type: 'string' } },
  sprint: str('Sprint name, "current" or "backlog"'),
  parent: str('Key of the epic or parent item'),
};
const TOOLS = [
  {
    name: 'list_projects',
    description: 'Projects this person can see, with their statuses, types and running sprint.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'search_items',
    description:
      'Find items with the search language, for example: project = CLN AND status = "In review" ORDER BY priority DESC. Plain words also work.',
    inputSchema: { type: 'object', properties: { query: str('Search text'), limit: int('Up to 100') }, required: ['query'] },
  },
  {
    name: 'get_item',
    description: 'One item with its description, comments, links and code.',
    inputSchema: { type: 'object', properties: { key: str('For example CLN-231') }, required: ['key'] },
  },
  {
    name: 'create_item',
    description: 'Create an item.',
    inputSchema: {
      type: 'object',
      properties: { project: str('Project key'), type: str('Story, Task, Bug, Epic or Subtask'), ...EDIT },
      required: ['project', 'summary'],
    },
  },
  {
    name: 'update_item',
    description: 'Change an item, move it to another status, or both.',
    inputSchema: {
      type: 'object',
      properties: {
        key: str('Item key'),
        status: str('Name of the new status'),
        done_boxes: {
          type: 'array',
          items: { type: 'string' },
          description: 'Ticks these boxes of the description, by their words, and leaves the rest of the text as it is',
        },
        ...EDIT,
      },
      required: ['key'],
    },
  },
  {
    name: 'add_comment',
    description: 'Comment on an item.',
    inputSchema: { type: 'object', properties: { key: str('Item key'), text: str('Plain text') }, required: ['key', 'text'] },
  },
  {
    name: 'log_work',
    description: 'Record time spent, for example 1h 30m.',
    inputSchema: {
      type: 'object',
      properties: { key: str('Item key'), time: str('1h 30m'), day: str('YYYY-MM-DD, today if empty'), note: str('What was done') },
      required: ['key', 'time'],
    },
  },
  {
    name: 'sprint_status',
    description: 'How the running sprint of a project is going, and what needs a person.',
    inputSchema: { type: 'object', properties: { project: str('Project key') }, required: ['project'] },
  },
  {
    name: 'list_tests',
    description: 'The tests people do by hand in a project, or only those that cover one item, with their steps and newest result.',
    inputSchema: {
      type: 'object',
      properties: { project: str('Project key'), item: str('Only the tests of this item, for example CLN-231') },
      required: ['project'],
    },
  },
  {
    name: 'create_tests',
    description:
      'Write tests for people to do by hand, for example from the description of a story. Each step says what to do and what should be seen then. Write them in the language of the project.',
    inputSchema: {
      type: 'object',
      properties: {
        project: str('Project key'),
        tests: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: str('What is tested, in a few words'),
              folder: str('Where it belongs in the library, for example Booking/Payments'),
              ready: str('What must be there before the first step'),
              priority: { type: 'string', enum: items.PRIORITIES },
              covers: { type: 'array', items: { type: 'string' }, description: 'Keys of the items it covers' },
              steps: {
                type: 'array',
                items: { type: 'object', properties: { do: str('What to do'), see: str('What should happen') }, required: ['do'] },
              },
            },
            required: ['name', 'steps'],
          },
        },
      },
      required: ['project', 'tests'],
    },
  },
];
const proj = (u, key) => {
  const p = visibleProjects(u).find((x) => norm(x.key) === norm(key) || norm(x.name) === norm(key));
  if (!p) throw bad('no_project');
  return p;
};
const nm = (t, id) => (id ? (get(`SELECT name FROM ${t} WHERE id=?`, id)?.name ?? null) : null);
const short = (i) => ({
  key: i.key,
  type: nm('types', i.typeId),
  summary: i.summary,
  status: nm('statuses', i.statusId),
  priority: items.PRIORITIES[i.priority - 1],
  assignee: nm('users', i.assigneeId),
  points: i.points,
  sprint: nm('sprints', i.sprintId),
  due: i.due,
  labels: i.labels,
  blocked_by: i.blockedBy,
  updated: i.updatedAt,
});
function patchOf(u, a, p) {
  const o = {};
  for (const k of ['summary', 'points', 'due', 'start', 'labels']) if (a[k] !== undefined) o[k] = a[k];
  if (a.description !== undefined) o.description = textHtml(a.description);
  if (a.done_boxes?.length) o.ticks = a.done_boxes.map((text) => ({ text: String(text), on: true }));
  if (a.priority) o.priority = items.PRIORITIES.indexOf(a.priority) + 1 || 3;
  if (a.assignee !== undefined) {
    const n = norm(a.assignee);
    const l =
      n === 'me'
        ? [u]
        : n === 'none' || !n
          ? [null]
          : all('SELECT id, name FROM users WHERE active=1').filter((x) => norm(x.name) === n || norm(x.name).split(' ')[0] === n);
    if (l.length !== 1) throw bad(l.length ? 'many_people' : 'no_person');
    o.assigneeId = l[0]?.id ?? null;
  }
  if (a.sprint !== undefined) {
    const n = norm(a.sprint);
    o.sprintId =
      n === 'backlog' || !n
        ? null
        : ((n === 'current'
            ? get("SELECT id FROM sprints WHERE project_id=? AND state='active'", p.id)
            : all("SELECT id, name FROM sprints WHERE project_id=? AND state<>'closed'", p.id).find((s) => norm(s.name) === n)
          )?.id ??
          (() => {
            throw bad('no_sprint');
          })());
  }
  if (a.parent !== undefined) o.parentId = a.parent ? items.full(u, a.parent).id : null;
  return o;
}
export function call(ctx, name, a = {}) {
  const u = ctx.user,
    cx = { ...ctx, via: 'api' };
  if (name === 'list_projects')
    return visibleProjects(u).map((p) => ({
      key: p.key,
      name: p.name,
      statuses: all('SELECT name FROM statuses WHERE project_id=? ORDER BY sort', p.id).map((s) => s.name),
      types: all('SELECT name FROM types WHERE project_id=? ORDER BY sort', p.id).map((s) => s.name),
      sprint: get("SELECT name FROM sprints WHERE project_id=? AND state='active'", p.id)?.name ?? null,
    }));
  if (name === 'search_items') {
    const q = String(a.query || ''),
      jql = /[=~<>]|\b(in|is|was|changed|order\s+by)\b/i.test(q) ? q : `text ~ "${q.replace(/["\\]/g, ' ')}" ORDER BY updated DESC`;
    const r = items.search(u, jql, { limit: Math.min(100, Number(a.limit) || 25) });
    return { total: r.total, items: r.items.map(short) };
  }
  if (name === 'get_item') {
    const i = items.full(u, a.key);
    return {
      ...short(i),
      url: `${(process.env.PUBLIC_URL || '').replace(/\/$/, '')}/#/i/${i.key}`,
      description: plain(i.description),
      parent: i.parents.at(-1)?.key ?? null,
      children: i.children.map(short),
      links: i.linkList.map((l) => ({ kind: l.kind, direction: l.out ? 'out' : 'in', key: l.item.key, summary: l.item.summary })),
      comments: i.commentList.slice(-30).map((c) => ({ by: nm('users', c.userId) || c.author, at: c.at, text: plain(c.body) })),
      can_move_to: i.transitions.map((t) => nm('statuses', t.to)),
      pull_requests: i.dev.filter((d) => d.kind === 'pr').map((d) => ({ title: d.title, state: d.state, url: d.url })),
    };
  }
  if (name === 'create_item') {
    const p = proj(u, a.project),
      t = all('SELECT * FROM types WHERE project_id=?', p.id).find((x) => norm(x.name) === norm(a.type || 'Task'));
    if (a.type && !t) throw bad('no_type');
    const id = items.create({ ...cx, loose: true }, { projectId: p.id, typeId: t?.id, ...patchOf(u, a, p) });
    return short(items.byIds(u, [id])[0]);
  }
  if (name === 'update_item') {
    const i = items.full(u, a.key),
      p = get('SELECT * FROM projects WHERE id=?', i.projectId),
      o = patchOf(u, a, p);
    if (Object.keys(o).length) items.change(cx, i.id, o);
    if (a.status) {
      const s = all('SELECT * FROM statuses WHERE project_id=?', p.id).find((x) => norm(x.name) === norm(a.status));
      if (!s) throw bad('no_status');
      items.move(cx, i.id, { to: s.id });
    }
    return short(items.byIds(u, [i.id])[0]);
  }
  if (name === 'add_comment') {
    items.comment(cx, a.key, { body: textHtml(a.text) });
    return { ok: true };
  }
  if (name === 'log_work') {
    items.work(cx, a.key, { minutes: a.time, day: a.day, note: a.note });
    return { ok: true };
  }
  if (name === 'sprint_status') {
    const r = room(u, proj(u, a.project).id);
    return {
      ...r,
      sprint: r.sprint && { ...r.sprint, series: undefined },
      people: r.people.map((x) => ({ ...x, name: nm('users', x.userId) || 'Nobody' })),
    };
  }
  if (name === 'list_tests') {
    const p = proj(u, a.project),
      only = a.item && items.full(u, a.item).id;
    return quality
      .library(u, p.id)
      .tests.filter((t) => !t.archivedAt && (!only || t.items.includes(only)))
      .slice(0, 200)
      .map((t) => {
        const x = quality.one(u, p.id, t.num);
        return {
          test: `T${t.num}`,
          name: t.name,
          folder: t.folder,
          priority: items.PRIORITIES[t.priority - 1],
          last_result: t.last,
          covers: items.byIds(u, t.items).map((i) => i.key),
          ready: x.ready,
          steps: x.steps,
        };
      });
  }
  if (name === 'create_tests') {
    const p = proj(u, a.project);
    return tx(() => ({
      created: (a.tests || []).slice(0, 100).map(
        (t) =>
          `T${quality.save(cx, p.id, {
            ...t,
            priority: items.PRIORITIES.indexOf(t.priority) + 1 || 3,
            items: t.covers,
          })}`,
      ),
    }));
  }
  throw bad('no_tool');
}
export function rpc(ctx, m) {
  const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
  if (!m || m.jsonrpc !== '2.0') return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
  if (m.id === undefined) return null;
  if (m.method === 'initialize')
    return ok({
      protocolVersion: ['2025-06-18', '2025-03-26', '2024-11-05'].includes(m.params?.protocolVersion)
        ? m.params.protocolVersion
        : '2025-03-26',
      capabilities: { tools: {} },
      serverInfo: { name: 'digitell-sprint', version: '1.0.0' },
    });
  if (m.method === 'ping') return ok({});
  if (m.method === 'tools/list') return ok({ tools: TOOLS });
  if (m.method === 'tools/call') {
    try {
      return ok({ content: [{ type: 'text', text: JSON.stringify(call(ctx, m.params?.name, m.params?.arguments), null, 1) }] });
    } catch (e) {
      if (!e.code) throw e;
      return ok({ isError: true, content: [{ type: 'text', text: `${e.code}${e.extra ? ` ${JSON.stringify(e.extra)}` : ''}` }] });
    }
  }
  return { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Unknown method' } };
}
