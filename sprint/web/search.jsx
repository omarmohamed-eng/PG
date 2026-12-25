// Finding items: with pickers, or in the search language with help while typing. Also saved filters and a project's List tab.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  PRI,
  S,
  api,
  attempt,
  cx,
  go,
  guest,
  loadParents,
  num,
  projects,
  putItems,
  setQ,
  st,
  t,
  toast,
  ty,
  uniq,
  use,
  useChanges,
  useLocal,
  usePhone,
  usePref,
  useProjectItems,
  user,
} from './lib.js';
import {
  Avatar,
  Bones,
  Btn,
  Check,
  Dialog,
  Drop,
  Empty,
  Head,
  Ib,
  Icon,
  Input,
  Menu,
  Oops,
  Pick,
  PickList,
  Row,
  Seg,
  confirm,
  copy,
  show,
} from './ui.jsx';
import { Status, TypeIcon, Pri, epicOf, labelOpts, projectOpts, userOpts } from './bits.jsx';
import { BulkBar, clearSel } from './bulk.jsx';
import { FilterBar, useFilter } from './filter.jsx';
import { QuickAdd } from './create.jsx';
import { ColumnPick, FIRST, Table, colName, sorted } from './table.jsx';
import { liveLink } from './live.jsx';
import { ItemPage } from './item.jsx';
import { starred, toggleStar } from './shell.jsx';
import { errText } from './errors.js';

const quote = (v) =>
  /^[A-Za-z0-9_-]+$/.test(v) && !/^(and|or|not|empty|in|is|was)$/i.test(v)
    ? v
    : `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const every = (k) => uniq(projects(true).flatMap((p) => p[k].map((x) => x.name)));
/** The pickers of the simple search: [field, title, options, nobody's name]. */
const PICKS = () => [
  ['project', t('Project'), projectOpts().map((o) => ({ ...o, id: S.projects.get(o.id).key }))],
  [
    'type',
    t('Type'),
    uniq(
      projects()
        .flatMap((p) => p.types)
        .map((x) => x.name),
    ).map((n) => ({
      id: n,
      label: n,
      node: (
        <TypeIcon
          x={projects()
            .flatMap((p) => p.types)
            .find((x) => x.name === n)}
          tip={false}
        />
      ),
    })),
  ],
  [
    'status',
    t('Status'),
    uniq(projects().flatMap((p) => p.statuses.map((s) => s.name))).map((n) => {
      const s = projects()
        .flatMap((p) => p.statuses)
        .find((x) => x.name === n);
      return { id: n, label: n, node: <span class={cx('pill dotpill', s.cat)} /> };
    }),
  ],
  [
    'assignee',
    t('Assignee'),
    [
      { id: 'currentUser()', label: t('Me'), node: <Avatar u={S.me} size={22} tip={false} /> },
      { id: 'EMPTY', label: t('Nobody'), node: <Avatar size={22} tip={false} /> },
      ...userOpts(null, false)
        .filter((o) => o.id !== S.me.id)
        .map((o) => ({ ...o, id: o.label })),
    ],
  ],
  ['priority', t('Priority'), PRI.map((n, k) => ({ id: n, label: t(n), node: <Pri p={k + 1} /> }))],
  [
    'category',
    t('Stage'),
    [
      ['To Do', t('To do')],
      ['In Progress', t('In progress')],
      ['Done', t('Done')],
    ].map(([id, label]) => ({ id, label })),
  ],
  ['reporter', t('Reporter'), userOpts(null, false).map((o) => ({ ...o, id: o.label }))],
  ['labels', t('Labels'), labelOpts()],
  [
    'sprint',
    t('Sprint'),
    [
      { id: 'openSprints()', label: t('Running sprints') },
      { id: 'EMPTY', label: t('Backlog') },
      ...every('sprints')
        .reverse()
        .map((n) => ({ id: n, label: n })),
    ],
  ],
  [
    'release',
    t('Release'),
    [{ id: 'unreleasedVersions()', label: t('Not released yet') }, ...every('releases').map((n) => ({ id: n, label: n }))],
  ],
  ['component', t('Components'), every('components').map((n) => ({ id: n, label: n }))],
  ['team', t('Team'), S.teams.map((x) => ({ id: x.name, label: x.name }))],
];
const MAIN = ['project', 'type', 'status', 'assignee'];
const lit = (v) => (/\(\)$/.test(v) || v === 'EMPTY' ? v : quote(v));
export function fromBasic({ text, sets, order }) {
  const l = Object.entries(sets)
    .filter(([, v]) => v.length)
    .map(([k, v]) => {
      const f = k === 'category' ? 'statusCategory' : k,
        real = v.filter((x) => x !== 'EMPTY'),
        none = v.includes('EMPTY') ? `${f} is EMPTY` : '',
        has = real.length ? (real.length === 1 ? `${f} = ${lit(real[0])}` : `${f} in (${real.map(lit).join(', ')})`) : '';
      return none && has ? `(${has} OR ${none})` : none || has;
    });
  if (text.trim()) l.push(`text ~ ${quote(text.trim())}`);
  return `${l.join(' AND ')}${order ? ` ORDER BY ${order}` : ''}`.trim();
}
/** Reads a query back into the pickers. null when it says more than they can show. */
export function toBasic(jql) {
  const m = /^([\s\S]*?)(?:\s*\bORDER BY\b([\s\S]*))?$/i.exec(jql.trim()),
    out = { text: '', sets: {}, order: (m[2] || '').trim() };
  let s = m[1].trim();
  if (!s) return out;
  const val = '(?:"(?:[^"\\\\]|\\\\.)*"|[\\w\\u0600-\\u06FF-]+\\(\\)|[\\w\\u0600-\\u06FF.-]+)',
    un = (v) => (v[0] === '"' ? v.slice(1, -1).replace(/\\(.)/g, '$1') : v);
  const name = (f) =>
      ({ statuscategory: 'category', issuetype: 'type', component: 'component', fixversion: 'release' })[f.toLowerCase()] ||
      f.toLowerCase(),
    known = new Set([
      'project',
      'type',
      'status',
      'assignee',
      'priority',
      'category',
      'reporter',
      'labels',
      'sprint',
      'release',
      'component',
      'team',
    ]);
  const one = new RegExp(`^(\\w+)\\s*(?:=\\s*(${val})|in\\s*\\(\\s*(${val}(?:\\s*,\\s*${val})*)\\s*\\)|is\\s+(EMPTY))`, 'i'),
    txt = new RegExp(`^text\\s*~\\s*(${val})`, 'i'),
    eat = () => {
      s = s.replace(/^\s*(AND\b)?\s*/i, '');
    };
  while (s) {
    let x;
    if ((x = txt.exec(s))) {
      out.text = un(x[1]);
      s = s.slice(x[0].length);
    } else {
      const br = /^\(/.test(s);
      if (br) s = s.slice(1).trim();
      const got = [];
      let f;
      for (;;) {
        x = one.exec(s);
        if (!x) return null;
        const k = name(x[1]);
        if (!known.has(k) || (f && f !== k)) return null;
        f = k;
        got.push(...(x[4] ? ['EMPTY'] : x[2] ? [un(x[2])] : x[3].match(new RegExp(val, 'g')).map(un)));
        s = s.slice(x[0].length).trim();
        if (br && /^OR\b/i.test(s)) {
          s = s.slice(2).trim();
          continue;
        }
        break;
      }
      if (br) {
        if (s[0] !== ')') return null;
        s = s.slice(1);
      }
      if (out.sets[f]) return null;
      out.sets[f] = got;
    }
    if (s && !/^\s*AND\b/i.test(s)) return null;
    eat();
  }
  return out;
}

// ---- the search language box
const OPS = {
  text: ['~', '!~'],
  number: ['=', '!=', '>', '>=', '<', '<=', 'is EMPTY'],
  day: ['=', '>=', '<=', '>', '<', 'is EMPTY', 'is not EMPTY'],
  time: ['>=', '<=', '>', '<', '='],
  minutes: ['>', '<', '=', 'is EMPTY'],
  yes: ['= yes', '= no'],
  priority: ['=', '!=', 'in', '>', '<'],
  tests: ['=', '!=', 'in', 'is EMPTY', 'is not EMPTY'],
  checklist: ['=', '!=', 'in', 'is EMPTY', 'is not EMPTY'],
};
const SETOPS = ['=', '!=', 'in', 'not in', 'is EMPTY', 'is not EMPTY', 'was', 'changed'];
const NICE = {
  category: 'statusCategory',
  statuschanged: 'statusChanged',
  lastviewed: 'lastViewed',
  updatedby: 'updatedBy',
  workdate: 'workDate',
  workauthor: 'workAuthor',
};
/** What could come next at the caret: { from, list:[{label, hint, put}] }. */
function hints(q, at) {
  const left = q.slice(0, at),
    w = /(?:"([^"]*)|([\w\u0600-\u06FF.()-]*))$/.exec(left),
    word = (w[1] ?? w[2] ?? '').toLowerCase(),
    from = at - w[0].length,
    before = left.slice(0, from).trimEnd(),
    kinds = S.jql.fields,
    custom = [...S.idx.fields.values()];
  const pick = (l) => ({
    from,
    list: l
      .filter((x) => x.label.toLowerCase().includes(word))
      .sort((a, b) => b.label.toLowerCase().startsWith(word) - a.label.toLowerCase().startsWith(word))
      .slice(0, 9),
  });
  const fields = () => [
    ...Object.keys(kinds)
      .filter((k) => k !== 'rank')
      .map((k) => ({ label: NICE[k] || k })),
    ...custom.map((f) => ({ label: f.name, put: quote(f.name), hint: t('Your field') })),
  ];
  const kindOf = (n) => {
    const k = n.replace(/"/g, '').toLowerCase(),
      f = custom.find((x) => x.name.toLowerCase() === k);
    return f
      ? { select: 'opts', multi: 'opts', number: 'number', date: 'day', user: 'person', yes: 'yes' }[f.kind] || 'text'
      : { issuetype: 'type', statuscategory: 'category', fixversion: 'version', epic: 'item' }[k] || kinds[k];
  };
  if (/\bORDER BY\s+(?:[\w"]+(?:\s+(?:ASC|DESC))?\s*,\s*)*$/i.test(`${before} `)) return pick(fields());
  if (/\bORDER BY\b.*[\w"]$/i.test(before) && !word.includes(',')) return pick([{ label: 'ASC' }, { label: 'DESC' }]);
  const F = '("[^"]+"|[\\w\\u0600-\\u06FF]+)',
    v = new RegExp(
      `${F}\\s*(=|!=|>=|<=|>|<|~|!~|\\bnot in\\s*\\((?:[^()]|\\(\\))*|\\bin\\s*\\((?:[^()]|\\(\\))*|\\bwas(?:\\s+not)?(?:\\s+in\\s*\\((?:[^()]|\\(\\))*)?)$`,
      'i',
    ).exec(before);
  if (v && !/\bin\s*\((?:[^()]|\(\))*["\w)]$/i.test(before.replace(/,\s*$/, ',,'))) {
    const k = kindOf(v[1]),
      fn = (l) => l.map((x) => ({ label: x, hint: t('Always up to date') })),
      nm = (l, extra) => uniq(l).map((x) => ({ label: x, put: quote(x), hint: extra }));
    const vals = {
      project: () => projects(true).map((p) => ({ label: p.key, hint: p.name })),
      type: () => nm(projects(true).flatMap((p) => p.types.map((x) => x.name))),
      status: () => nm(every('statuses')),
      category: () => nm(['To Do', 'In Progress', 'Done']),
      priority: () => nm(PRI),
      person: () => [
        ...fn(['currentUser()']),
        ...S.teams.map((x) => ({ label: `membersOf("${x.name}")` })),
        ...nm([...S.users.values()].map((u) => u.name)),
      ],
      sprint: () => [...fn(['openSprints()', 'futureSprints()', 'closedSprints()']), ...nm(every('sprints').reverse())],
      version: () => [...fn(['unreleasedVersions()', 'releasedVersions()', 'latestReleasedVersion()']), ...nm(every('releases'))],
      component: () => nm(every('components')),
      label: () => nm(labelOpts().map((o) => o.id)),
      team: () => nm(S.teams.map((x) => x.name)),
      resolution: () => nm(['Done', "Won't do", 'Duplicate', 'Cannot reproduce', 'Unresolved']),
      day: () => fn(['startOfDay()', 'endOfWeek()', 'startOfMonth()', 'endOfMonth()', '-7d', '7d']),
      time: () => fn(['startOfDay()', 'startOfWeek()', 'startOfMonth()', '-1d', '-7d', '-30d']),
      yes: () => [{ label: 'yes' }, { label: 'no' }],
      approval: () => nm(['pending', 'approved', 'declined']),
      pr: () => nm(['open', 'draft', 'merged', 'closed']),
      tests: () => nm(['none', 'waiting', 'failing', 'passing']),
      checklist: () => nm(['none', 'open', 'done']),
      item: () =>
        [...S.items.values()]
          .filter((i) => ty(i.typeId)?.level > 0)
          .slice(0, 60)
          .map((i) => ({ label: i.key, hint: i.summary })),
      opts: () => nm(custom.find((f) => f.name.toLowerCase() === v[1].replace(/"/g, '').toLowerCase())?.options || []),
    }[k];
    return vals ? pick(vals()) : { from, list: [] };
  }
  const f = new RegExp(`(?:^|\\bAND\\b|\\bOR\\b|\\bNOT\\b|\\()\\s*${F}$`, 'i').exec(before);
  if (f && !/^(and|or|not|order)$/i.test(f[1]) && kindOf(f[1])) return pick((OPS[kindOf(f[1])] || SETOPS).map((x) => ({ label: x })));
  if (!before || /(\bAND|\bOR|\bNOT|\()$/i.test(before)) return pick(fields());
  return pick([{ label: 'AND' }, { label: 'OR' }, { label: 'ORDER BY' }]);
}
export function JqlBox({ value, onRun, onChange, error, autofocus }) {
  const [v, set] = useState(value),
    [h, setH] = useState(null),
    [cur, setCur] = useState(0),
    box = useRef();
  useEffect(() => {
    set(value);
  }, [value]);
  useLayoutEffect(() => {
    const x = box.current.style;
    x.height = 'auto';
    x.height = `${box.current.scrollHeight}px`;
  }, [v]);
  const look = (q, at) => {
    const x = hints(q, at);
    setH(x.list.length ? x : null);
    setCur(0);
  };
  const put = (o) => {
    const at = box.current.selectionStart,
      s = o.put || o.label,
      next = `${v.slice(0, h.from)}${s} ${v
        .slice(at)
        .replace(/^[\w"]+/, '')
        .replace(/^ /, '')}`;
    set(next);
    onChange?.(next);
    const p = h.from + s.length + 1;
    setTimeout(() => {
      box.current.focus();
      box.current.setSelectionRange(p, p);
      look(next, p);
    });
  };
  const run = () => {
    setH(null);
    onRun(v.trim());
  };
  return (
    <div class="jql">
      <div class={cx('jqlbox', error && 'bad')}>
        <Icon n={error ? 'circle-alert' : 'terminal'} s={16} />
        <textarea
          ref={box}
          rows={1}
          spellcheck={false}
          dir="ltr"
          data-find
          autofocus={autofocus}
          value={v}
          aria-label={t('Search language')}
          placeholder="project = CLN AND status != Done ORDER BY priority DESC"
          onInput={(e) => {
            const x = e.currentTarget.value.replace(/\n/g, ' ');
            set(x);
            onChange?.(x);
            look(x, e.currentTarget.selectionStart);
          }}
          onClick={(e) => look(v, e.currentTarget.selectionStart)}
          onBlur={() => setTimeout(() => setH(null), 160)}
          onKeyDown={(e) => {
            if (e.isComposing) return;
            if (h && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setCur((cur + (e.key === 'ArrowDown' ? 1 : h.list.length - 1)) % h.list.length);
            } else if (h && (e.key === 'Tab' || (e.key === 'Enter' && v.slice(h.from, e.currentTarget.selectionStart)))) {
              e.preventDefault();
              put(h.list[cur]);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run();
            } else if (e.key === 'Escape' && h) {
              e.stopPropagation();
              setH(null);
            }
          }}
        />
        <Btn small kind="hot" onClick={run}>
          {t('Search')}
        </Btn>
      </div>
      {h && (
        <div class="pop jqlhints">
          <div class="opts">
            {h.list.map((o, n) => (
              <button
                type="button"
                key={o.label}
                class={cx(n === cur && 'cur')}
                onPointerDown={(e) => {
                  e.preventDefault();
                  put(o);
                }}
              >
                <span class="lb mono" dir="ltr">
                  {o.label}
                </span>
                {o.hint && <span class="hint cut">{o.hint}</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {error && <p class="err">{error}</p>}
    </div>
  );
}
/** Results of a query, fresh when something changes. */
export function useSearch(jql, limit = 100) {
  const [d, set] = useState(null),
    n = useRef(0),
    tm = useRef();
  const load = () => {
    const k = ++n.current;
    api.get(`/search?limit=${limit}&jql=${encodeURIComponent(jql)}`).then(
      (r) => {
        if (k !== n.current) return;
        putItems(r.items);
        loadParents(r.items);
        set({ jql, total: r.total, ids: r.items.map((i) => i.id) });
      },
      (e) => k === n.current && set({ jql, e, ids: [], total: 0 }),
    );
  };
  useEffect(() => {
    load();
  }, [jql, limit]);
  useChanges(
    () => true,
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(load, 700);
    },
  );
  const items = use(() => (d?.ids || []).map((i) => S.items.get(i)).filter(Boolean));
  return { d, items, load, wait: !d || d.jql !== jql };
}

export function Search() {
  const q = use(() => S.route.q),
    f = use(() => S.filters.find((x) => x.id === Number(q.filter))),
    jql =
      q.jql ??
      (q.text ? `text ~ ${quote(q.text)}` : (f?.jql ?? 'assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC'));
  const basic = useMemo(() => toBasic(jql), [jql]),
    [mode, setMode] = useLocal('searchmode', 'basic'),
    [viewAs, setViewAs] = useLocal('searchview', 'table'),
    [limit, setLimit] = useState(100),
    { d, items, wait } = useSearch(jql, limit),
    [own, setOwn] = usePref('columns', FIRST),
    cols = q.cols ? q.cols.split(',') : f?.columns || own,
    [w, setW] = useLocal('colw', {}),
    [open, setOpen] = useState(null),
    phone = usePhone();
  const star = starred('filter', f?.id);
  useEffect(() => {
    clearSel();
    setLimit(100);
    setOpen(null);
  }, [jql]);
  const run = (x) => setQ({ jql: x, text: null, filter: f?.id }, false);
  const order = /\bORDER BY\s+("[^"]+"|\w+)(?:\s+(ASC|DESC))?\s*$/i.exec(jql);
  const sort =
    order && !order[0].includes(',')
      ? (() => {
          const id = [...FIRST, ...cols].find((c) => colName(c).toLowerCase() === order[1].toLowerCase());
          return id && (/desc/i.test(order[2] || '') ? `-${id}` : id);
        })()
      : '';
  const setSort = (s) =>
    run(
      `${jql.replace(/\s*\bORDER BY\b[\s\S]*$/i, '')}${s ? ` ORDER BY ${colName(s.replace('-', ''))}${s[0] === '-' ? ' DESC' : ''}` : ''}`.trim(),
    );
  const setCols = (c) => {
    const l = ['type', 'key', 'summary']
      .filter((x) => c.includes(x) || x === 'summary')
      .concat(c.filter((x) => !['type', 'key', 'summary'].includes(x)));
    if (f && f.ownerId === S.me.id) attempt(() => api.patch(`/filters/${f.id}`, { columns: l }));
    else setOwn(l);
  };
  const dirty = f && q.jql != null && q.jql !== f.jql,
    mine = f && (f.ownerId === S.me.id || S.admin);
  const keep = () =>
    show((done) => (
      <SaveFilter
        jql={jql}
        cols={cols}
        done={(x) => {
          done(x);
          if (x?.id) go(`/search?filter=${x.id}`);
        }}
      />
    ));
  const split = viewAs === 'split' && !phone,
    at = open && items.some((i) => i.key === open) ? open : items[0]?.key;
  return (
    <div class={cx('page searchpage', split && 'fill')}>
      <Head title={f ? f.name : t('Search')} back={f && '#/filters'} about={f?.description}>
        {f && (
          <Ib
            n="star"
            s={17}
            on={star}
            class={star && 'gold'}
            label={star ? t('Remove from starred') : t('Add to starred')}
            onClick={() => toggleStar('filter', f.id)}
          />
        )}
        {dirty && mine && (
          <Btn
            onClick={async () => {
              if (await attempt(() => api.patch(`/filters/${f.id}`, { jql }), t('Saved'))) setQ({ jql: null });
            }}
          >
            {t('Save changes')}
          </Btn>
        )}
        <Btn icon={f && !dirty ? 'copy' : 'bookmark-plus'} onClick={keep}>
          {f ? t('Save as new') : t('Save as a filter')}
        </Btn>
        <Menu
          align="end"
          button={(b) => <Btn icon="ellipsis" label={t('More actions')} {...b} />}
          items={[
            { icon: 'link', label: t('Copy link'), onClick: () => copy(location.href).then(() => toast(t('Link copied'))) },
            {
              icon: 'download',
              label: t('Export to Excel (CSV)'),
              onClick: () => {
                location.href = `/api/export.csv?cols=${cols.join(',')}&jql=${encodeURIComponent(jql)}`;
              },
            },
            S.settings.live &&
              !guest() && {
                icon: 'file-spreadsheet',
                label: t('Live link for Google Sheets and Excel'),
                onClick: () => liveLink({ name: f?.name || t('Items'), jql, filterId: f && !dirty ? f.id : null, cols }),
              },
            { icon: 'chart-column', label: t('Chart these results'), onClick: () => go(`/dashboards?chart=${encodeURIComponent(jql)}`) },
          ]}
        />
      </Head>
      <div class="searchbar">
        {mode === 'jql' || !basic ? (
          <JqlBox value={jql} onRun={run} error={d?.e?.code === 'bad_query' ? errText(d.e, t) : null} />
        ) : (
          <Basic b={basic} run={(x) => run(fromBasic(x))} />
        )}
        <Seg
          value={!basic ? 'jql' : mode}
          onChange={(m) => {
            if (m === 'basic' && !basic) toast(t('This search says more than the simple search can show.'), { bad: true });
            else setMode(m);
          }}
          label={t('Search')}
          options={[
            { id: 'basic', label: t('Simple') },
            { id: 'jql', label: 'JQL', tip: t('The search language') },
          ]}
        />
      </div>
      {d?.e && d.e.code !== 'bad_query' ? (
        <Oops e={d.e} />
      ) : (
        <>
          <div class="found">
            <span aria-live="polite">{wait ? t('Searching') : d.total === 1 ? t('1 item') : t('{n} items', { n: num(d.total) })}</span>
            <span class="sp" />
            {!phone && (
              <Seg
                value={viewAs}
                onChange={setViewAs}
                label={t('Show as')}
                options={[
                  { id: 'table', icon: 'table-properties', tip: t('Table') },
                  { id: 'split', icon: 'panel-right', tip: t('List and details') },
                ]}
              />
            )}
            <ColumnPick cols={cols} setCols={setCols} fields={[...S.idx.fields.values()]} />
          </div>
          {!d ? (
            <Bones n={9} h={32} />
          ) : !items.length ? (
            <Empty
              icon="search-x"
              title={d.e ? t('The search has a mistake') : t('Nothing matches')}
              text={d.e ? undefined : t('Take away a condition, or search for fewer words.')}
            />
          ) : split ? (
            <div class="split2">
              <div class="slist">
                {items.map((i) => (
                  <button type="button" key={i.id} class={cx(i.key === at && 'on')} onClick={() => setOpen(i.key)}>
                    <span class="cut" dir="auto">
                      {i.summary}
                    </span>
                    <span>
                      <TypeIcon id={i.typeId} s={15} />
                      <span class="key">{i.key}</span>
                      <span class="sp" />
                      <Status id={i.statusId} />
                      <Avatar id={i.assigneeId} size={20} />
                    </span>
                  </button>
                ))}
              </div>
              <div class="sitem">
                <ItemPage key={at} k={at} inside />
              </div>
            </div>
          ) : (
            <Table rows={items} cols={cols} sort={sort} setSort={setSort} widths={w} setWidths={setW} />
          )}
          {d && d.total > items.length && (
            <div class="center mt">
              <Btn onClick={() => setLimit(limit + 200)}>{t('Show {n} more', { n: Math.min(200, d.total - items.length) })}</Btn>
            </div>
          )}
        </>
      )}
      <BulkBar />
    </div>
  );
}
function Basic({ b, run }) {
  const [q, setText] = useState(b.text),
    [more, setMore] = useState([]),
    tm = useRef();
  useEffect(() => {
    setText(b.text);
  }, [b.text]);
  const all = PICKS(),
    shown = all.filter(([k]) => MAIN.includes(k) || b.sets[k]?.length || more.includes(k)),
    rest = all.filter((x) => !shown.includes(x) && x[2].length);
  const set = (k, v) => run({ ...b, text: q, sets: { ...b.sets, [k]: v } });
  return (
    <div class="basic">
      <label class="find box wide">
        <Icon n="search" s={15} />
        <input
          data-find
          value={q}
          placeholder={t('Words in the title, text or key')}
          aria-label={t('Words in the title, text or key')}
          onInput={(e) => {
            const x = e.currentTarget.value;
            setText(x);
            clearTimeout(tm.current);
            tm.current = setTimeout(() => run({ ...b, text: x }), 380);
          }}
        />
      </label>
      {shown.map(([k, label, options]) => (
        <Pick
          key={k}
          multi
          clear
          search={options.length > 7}
          value={b.sets[k] || []}
          options={options}
          class={cx('epicpick', b.sets[k]?.length && 'on')}
          onChange={(v) => set(k, v)}
          show={(c) => (
            <span class="cut">
              {b.sets[k]?.length ? `${label}: ${c.length > 1 ? `${c[0].label} +${c.length - 1}` : (c[0]?.label ?? b.sets[k][0])}` : label}
            </span>
          )}
        />
      ))}
      {rest.length > 0 && (
        <Drop
          button={(p) => (
            <Btn icon="plus" kind="quiet" {...p}>
              {t('More')}
            </Btn>
          )}
        >
          {(close) => (
            <PickList options={rest.map(([id, label]) => ({ id, label }))} close={close} onChange={(k) => setMore([...more, k])} />
          )}
        </Drop>
      )}
      {(b.text || Object.values(b.sets).some((v) => v.length)) && (
        <button
          type="button"
          class="link"
          onClick={() => {
            setMore([]);
            run({ text: '', sets: {}, order: b.order });
          }}
        >
          {t('Clear')}
        </button>
      )}
    </div>
  );
}
function SaveFilter({ jql, cols, f, done }) {
  const [v, set] = useState({ name: f?.name || '', description: f?.description || '', shared: f ? f.shared : true });
  const go_ = async () => {
    const r = await attempt(() => (f ? api.patch(`/filters/${f.id}`, v) : api.post('/filters', { ...v, jql, columns: cols })), t('Saved'));
    if (r) done(r);
  };
  return (
    <Dialog
      title={f ? t('Edit filter') : t('Save as a filter')}
      width={460}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim()} onClick={go_}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')}>
        <Input
          autofocus
          value={v.name}
          onInput={(x) => set({ ...v, name: x })}
          onKeyDown={(e) => e.key === 'Enter' && v.name.trim() && go_()}
        />
      </Row>
      <Row label={t('What it is for')}>
        <Input value={v.description} onInput={(x) => set({ ...v, description: x })} />
      </Row>
      <Check
        on={v.shared}
        onChange={(x) => set({ ...v, shared: x })}
        label={t('Everyone can use it. Each person still sees only the items they may see.')}
      />
    </Dialog>
  );
}
export function Filters() {
  const list = use(() => S.filters),
    stars = use(() => S.me.stars.filter((s) => s.kind === 'filter').map((s) => s.id)),
    [q, setQ_] = useState('');
  const l = list
    .filter((f) => f.name.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => stars.includes(b.id) - stars.includes(a.id) || a.name.localeCompare(b.name));
  return (
    <div class="page mid">
      <Head title={t('Filters')} about={t('Searches worth keeping. Use them in boards, dashboards and automation.')}>
        <Btn kind="hot" icon="search" onClick={() => go('/search')}>
          {t('New search')}
        </Btn>
      </Head>
      {list.length > 8 && (
        <div class="filters">
          <label class="find box">
            <Icon n="search" s={15} />
            <input data-find value={q} onInput={(e) => setQ_(e.currentTarget.value)} placeholder={t('Search')} />
          </label>
        </div>
      )}
      {!l.length ? (
        <Empty icon="filter" title={t('No filters yet')} text={t('Search for something, then save it with a name.')} />
      ) : (
        <table class="tbl flt">
          <thead>
            <tr>
              <th style={{ width: 40 }} />
              <th>{t('Name')}</th>
              <th>{t('Search')}</th>
              <th>{t('Owner')}</th>
              <th>{t('Who sees it')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {l.map((f) => {
              const on = stars.includes(f.id),
                mine = f.ownerId === S.me.id || S.admin;
              return (
                <tr key={f.id}>
                  <td>
                    <Ib
                      n="star"
                      s={16}
                      on={on}
                      class={on && 'gold'}
                      label={on ? t('Remove from starred') : t('Add to starred')}
                      onClick={() => toggleStar('filter', f.id)}
                    />
                  </td>
                  <td>
                    <a href={`#/search?filter=${f.id}`}>
                      <b style={{ fontWeight: 600 }}>{f.name}</b>
                    </a>
                    {f.description && <small class="mut db">{f.description}</small>}
                  </td>
                  <td class="mono mut cut" dir="ltr">
                    {f.jql}
                  </td>
                  <td>
                    <span class="person">
                      <Avatar id={f.ownerId} size={22} tip={false} />
                      <span class="cut">{user(f.ownerId)?.name}</span>
                    </span>
                  </td>
                  <td class="mut">{f.shared ? t('Everyone') : t('Only me')}</td>
                  <td>
                    <Menu
                      align="end"
                      button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
                      items={[
                        mine && { icon: 'pencil', label: t('Edit'), onClick: () => show((done) => <SaveFilter f={f} done={done} />) },
                        {
                          icon: 'link',
                          label: t('Copy link'),
                          onClick: () => copy(`${location.origin}/#/search?filter=${f.id}`).then(() => toast(t('Link copied'))),
                        },
                        mine && {
                          icon: 'trash-2',
                          label: t('Delete'),
                          bad: true,
                          onClick: async () => {
                            if (
                              await confirm(
                                t('Delete {name}?', { name: f.name }),
                                t('Boards and dashboards that copied its search keep working.'),
                                t('Delete'),
                                { bad: true },
                              )
                            )
                              attempt(() => api.del(`/filters/${f.id}`));
                          },
                        },
                      ]}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---- a project's List tab
const GROUPS = () =>
  [
    ['tree', t('Epics and what is in them')],
    ['none', t('None')],
    ['status', t('Status')],
    ['assignee', t('Assignee')],
    ['sprint', t('Sprint')],
    ['priority', t('Priority')],
    ['release', t('Release')],
  ].map(([id, label]) => ({ id, label }));
export function ProjectList({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    x = useFilter(`t${p.id}`, p, null),
    [group, setGroup] = usePref(`listgroup.${p.id}`, 'tree'),
    [cols, setCols] = usePref(`cols.${p.id}`, FIRST),
    [w, setW] = useLocal('colw', {}),
    [sort, setSort] = useLocal(`sort.${p.id}`, ''),
    [open, setOpen] = useState({}),
    [doneToo, setDone] = usePref('listdone', false),
    [limit, setLimit] = useState(200),
    [add, setAdd] = useState(false);
  useEffect(() => () => clearSel(), []);
  const rows = useMemo(() => {
    const ok = (i) => doneToo || st(i.statusId)?.cat !== 'done';
    const base = items.filter((i) => ty(i.typeId)?.level === 0 && ok(i) && x.test(i)).sort((a, b) => a.rank - b.rank);
    const kidsOf = (id) =>
      sorted(
        items.filter((k) => k.parentId === id && ty(k.typeId)?.level < 0).sort((a, b) => a.rank - b.rank),
        sort,
      );
    const leaf = (i, deep) => {
      const k = kidsOf(i.id),
        o = !!open[i.id];
      return [{ i, deep, kids: k.length > 0, open: o }, ...(o ? k.map((c) => ({ i: c, deep: deep + 1, kids: false })) : [])];
    };
    if (group === 'tree') {
      const epics = items.filter((i) => ty(i.typeId)?.level > 0 && (x.on ? base.some((b) => epicOf(b)?.id === i.id) : ok(i)));
      const top = sorted(
        epics.sort((a, b) => a.rank - b.rank),
        sort,
      );
      const loose = sorted(
        base.filter((i) => !epicOf(i)),
        sort,
      );
      return [
        ...top.flatMap((e) => {
          const k = base.filter((i) => epicOf(i)?.id === e.id),
            o = open[e.id] ?? true;
          return [{ i: e, deep: 0, kids: k.length > 0, open: o }, ...(o ? sorted(k, sort).flatMap((i) => leaf(i, 1)) : [])];
        }),
        ...loose.flatMap((i) => leaf(i, 0)),
      ];
    }
    if (group === 'none') return sorted(base, sort).flatMap((i) => leaf(i, 0));
    const key = {
      status: (i) => i.statusId,
      assignee: (i) => i.assigneeId || 0,
      sprint: (i) => i.sprintId || 0,
      priority: (i) => i.priority,
      release: (i) => i.releases[0] || 0,
    }[group];
    const head = {
      status: (k) => <Status id={k} />,
      assignee: (k) => (
        <>
          <Avatar id={k || null} size={22} tip={false} />
          {user(k)?.name || t('Nobody')}
        </>
      ),
      sprint: (k) => S.idx.sprints.get(k)?.name || t('Backlog'),
      priority: (k) => <Pri p={k} name />,
      release: (k) => S.idx.releases.get(k)?.name || t('No release'),
    }[group];
    const rank = {
      status: (k) => p.statuses.findIndex((s) => s.id === k),
      assignee: (k) => user(k)?.name || '\uffff',
      sprint: (k) => k || 1e9,
      priority: (k) => k,
      release: (k) => k || 1e9,
    }[group];
    const m = new Map();
    for (const i of base) {
      const k = key(i);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(i);
    }
    return [...m]
      .sort((a, b) => {
        const y = rank(a[0]),
          z = rank(b[0]);
        return y < z ? -1 : y > z ? 1 : 0;
      })
      .flatMap(([k, l]) => {
        const o = open[`g${k}`] ?? true;
        return [{ head: head(k), key: `g${k}`, n: l.length, open: o }, ...(o ? sorted(l, sort).flatMap((i) => leaf(i, 0)) : [])];
      });
  }, [items, x.test, group, sort, open, doneToo]);
  if (err) return <Oops e={err} />;
  const tg = (id) => {
    const r = rows.find((y) => (y.head ? y.key : y.i.id) === id);
    setOpen({ ...open, [id]: !r?.open });
  };
  const n = rows.filter((r) => !r.head).length,
    folded = rows.some((r) => (r.kids || r.head) && !r.open);
  return (
    <>
      <FilterBar p={p} x={x} placeholder={t('Search list')}>
        <Check on={doneToo} onChange={setDone} label={t('Show finished')} />
        <Pick
          value={group}
          options={GROUPS()}
          onChange={(v) => {
            setGroup(v);
            setOpen({});
          }}
          show={(c) => <span class="cut">{t('Group: {name}', { name: c?.label })}</span>}
        />
        <Btn
          icon={folded ? 'chevrons-up-down' : 'chevrons-down-up'}
          label={folded ? t('Unfold all') : t('Fold all')}
          onClick={() =>
            setOpen(
              Object.fromEntries(
                items
                  .filter((i) => i.kids?.n || ty(i.typeId)?.level > 0)
                  .map((i) => [i.id, folded])
                  .concat(rows.filter((r) => r.head).map((r) => [r.key, folded])),
              ),
            )
          }
        />
        <ColumnPick
          cols={cols}
          setCols={(c) =>
            setCols([
              ...['type', 'key', 'summary'].filter((y) => c.includes(y) || y === 'summary'),
              ...c.filter((y) => !['type', 'key', 'summary'].includes(y)),
            ])
          }
          fields={[...S.fields, ...p.fields]}
        />
      </FilterBar>
      {!ready ? (
        <Bones n={12} h={32} />
      ) : !rows.length && x.on ? (
        <Empty icon="search-x" title={t('Nothing matches the filters')}>
          <Btn onClick={x.clear}>{t('Clear filters')}</Btn>
        </Empty>
      ) : (
        <Table
          rows={rows.slice(0, limit)}
          cols={cols}
          sort={sort}
          setSort={setSort}
          widths={w}
          setWidths={setW}
          toggle={tg}
          foot={
            p.can.create && (
              <div class="zonefoot">
                {add ? (
                  <QuickAdd p={p} start="line" onClose={() => setAdd(false)} />
                ) : (
                  <button type="button" class="addcard" onClick={() => setAdd(true)}>
                    <Icon n="plus" s={16} />
                    {t('Create')}
                  </button>
                )}
              </div>
            )
          }
        />
      )}
      {rows.length > limit && (
        <div class="center mt">
          <Btn onClick={() => setLimit(limit + 300)}>{t('Show {n} more', { n: rows.length - limit })}</Btn>
        </div>
      )}
      <p class="mut foundn">{t('{n} rows', { n: num(n) })}</p>
      <BulkBar />
    </>
  );
}
