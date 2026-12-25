// Plans: one timeline over several projects. Changes stay in a scenario until somebody writes them to the items.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  ago,
  api,
  attempt,
  cat,
  commas,
  cx,
  dots,
  fmtDay,
  fmtRange,
  go,
  num,
  openItem,
  plural,
  projects,
  reboot,
  t,
  team,
  toast,
  today,
  ty,
  use,
  useChanges,
  useGet,
  useLocal,
  usePhone,
  usePref,
  user,
} from './lib.js';
import {
  Bar,
  Bones,
  Btn,
  Check,
  DatePick,
  Dialog,
  Empty,
  Ib,
  Icon,
  Input,
  Menu,
  Oops,
  Person,
  Pick,
  Pill,
  Row,
  Seg,
  Switch,
  confirm,
  hue,
  prompt,
  show,
} from './ui.jsx';
import { Key, PointsBox, Square, Status, TeamDot, TypeIcon, matches, projectOpts, userOpts } from './bits.jsx';
import { Drop } from './ui.jsx';
import { Gantt, ZOOMS, datesOf, toToday, treeRows } from './gantt.jsx';
import { linkUp } from './timeline.jsx';
import { drag } from './dnd.js';
import { JqlBox } from './search.jsx';
import { toggleStar } from './shell.jsx';
import { Stat } from './charts.jsx';
import { Against, PromiseMenu, Slip, keepPromise, slipTip, usePromise } from './promises.jsx';
import { DEFAULT_POINTS, blocks, capacity, clashes, schedule } from '../shared/plan.js';
import { addDays, daysBetween } from '../shared/dates.js';

const off = () => S.settings.weekend || [5, 6];
const teamOpts = (list = S.teams, none = true) => [
  ...(none ? [{ id: null, label: t('No team'), node: <Icon n="users-round" s={17} /> }] : []),
  ...list.map((x) => ({ id: x.id, label: x.name, node: <TeamDot x={x} s={20} /> })),
];
const lv = (i) => ty(i.typeId)?.level ?? 0;

export function Plans({ id, tab }) {
  return id ? <Plan key={id} id={Number(id)} tab={tab || 'timeline'} /> : <All />;
}
function All() {
  const l = use(() => S.plans),
    stars = use(() => S.me.stars);
  return (
    <div class="page mid">
      <header class="phead">
        <div>
          <h1>{t('Plans')}</h1>
          <p>
            {t(
              'Put several projects on one timeline, see whether each team has room for it, and try other dates without touching the real items.',
            )}
          </p>
        </div>
        <span class="sp" />
        {S.me.role !== 'guest' && (
          <Btn kind="hot" icon="plus" onClick={() => edit()}>
            {t('Create a plan')}
          </Btn>
        )}
      </header>
      {!l.length ? (
        <Empty
          icon="map"
          title={t('No plans yet')}
          text={t('A plan reads the items of the projects you choose. It is the place to answer: can we finish all of this by that date?')}
        >
          <Btn kind="hot" onClick={() => edit()}>
            {t('Create a plan')}
          </Btn>
        </Empty>
      ) : (
        <div class="cards">
          {l.map((p) => {
            const on = stars.some((s) => s.kind === 'plan' && s.id === p.id);
            return (
              <a class="pcard" key={p.id} href={`#/plans/${p.id}`}>
                <header>
                  <span class="tile">
                    <Icon n="map" s={18} />
                  </span>
                  <b class="cut">{p.name}</b>
                  {p.access === 'private' && <Icon n="lock" s={14} />}
                  <Ib
                    n="star"
                    s={16}
                    on={on}
                    class={on && 'gold'}
                    label={on ? t('Remove from starred') : t('Add to starred')}
                    onClick={(e) => {
                      e.preventDefault();
                      toggleStar('plan', p.id);
                    }}
                  />
                </header>
                <div class="flex">
                  {p.config.projects
                    .map((x) => S.projects.get(x))
                    .filter(Boolean)
                    .slice(0, 6)
                    .map((x) => (
                      <Square key={x.id} p={x} s={24} />
                    ))}
                </div>
                <small class="mut">{t('Changed {when}', { when: ago(p.updatedAt) })}</small>
              </a>
            );
          })}
        </div>
      )}
    </div>
  );
}
const edit = async (p) => {
  const id = await show((done) => <PlanForm p={p} done={done} />);
  if (id && !p) go(`/plans/${id}`);
  return id;
};
function PlanForm({ p, done }) {
  const [v, set] = useState({
      name: p?.name || '',
      access: p?.access || 'open',
      ...(p?.config || {
        projects: [],
        jql: '',
        teams: S.teams.map((x) => x.id),
        people: [],
        teamEdits: true,
        blockDays: 14,
        blockFrom: null,
        doneDays: 30,
      }),
    }),
    put = (x) => set({ ...v, ...x }),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const { name, access, ...config } = v;
    const r = await attempt(() =>
      p ? api.patch(`/plans/${p.id}`, { name, access, config }) : api.post('/plans', { name, access, config }),
    );
    setBusy(false);
    if (r) {
      await reboot();
      done(p ? p.id : r.id);
    }
  };
  return (
    <Dialog
      title={p ? t('Settings of the plan') : t('Create a plan')}
      onClose={() => done()}
      width={600}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} disabled={!v.name.trim() || !v.projects.length} onClick={save}>
            {p ? t('Save') : t('Create')}
          </Btn>
        </>
      }
    >
      <Row label={t('Name')} need>
        <Input autofocus value={v.name} onInput={(name) => put({ name })} placeholder={t('First quarter')} />
      </Row>
      <Row label={t('Projects')} need help={t('Everything in them shows in the plan.')}>
        <Pick
          multi
          value={v.projects}
          options={projectOpts(projects())}
          onChange={(x) => put({ projects: x })}
          placeholder={t('Choose projects')}
          search
        />
      </Row>
      <Row label={t('Only some items')} help={t('A search, if you do not want everything. Leave it empty for all.')}>
        <JqlBox value={v.jql} onChange={(jql) => put({ jql })} />
      </Row>
      <Row label={t('Teams')} help={t('Their capacity is set on the page of each team.')}>
        <Pick
          multi
          value={v.teams}
          options={teamOpts(S.teams, false)}
          onChange={(x) => put({ teams: x })}
          placeholder={t('Choose teams')}
        />
      </Row>
      <div class="three">
        <Row label={t('Length of a block')}>
          <Pick
            value={v.blockDays}
            options={[7, 14, 21, 28].map((n) => ({ id: n, label: plural(n / 7, 'week', 'weeks') }))}
            onChange={(x) => put({ blockDays: x })}
          />
        </Row>
        <Row label={t('First block starts')}>
          <DatePick value={v.blockFrom} placeholder={t('This week')} onChange={(x) => put({ blockFrom: x })} />
        </Row>
        <Row label={t('Finished items')}>
          <Pick
            value={v.doneDays}
            options={[
              [0, t('Hide')],
              [14, t('Last 2 weeks')],
              [30, t('Last month')],
              [90, t('Last 3 months')],
            ].map(([id, label]) => ({ id, label }))}
            onChange={(x) => put({ doneDays: x })}
          />
        </Row>
      </div>
      {(!p || p.mine) && (
        <>
          <Row label={t('Who can open it')}>
            <Seg
              value={v.access}
              options={[
                { id: 'open', label: t('The whole company'), icon: 'building-2' },
                { id: 'private', label: t('Only chosen people'), icon: 'lock' },
              ]}
              onChange={(access) => put({ access })}
            />
          </Row>
          {v.access === 'private' && (
            <Row>
              <Pick
                multi
                value={v.people}
                options={userOpts(null, false)}
                onChange={(people) => put({ people })}
                placeholder={t('Choose people')}
              />
            </Row>
          )}
          <Switch
            on={v.teamEdits}
            onChange={(teamEdits) => put({ teamEdits })}
            label={t('They can change it too')}
            about={t('Otherwise only you and the admins can.')}
          />
        </>
      )}
    </Dialog>
  );
}

const TABS = [
  ['timeline', T('Timeline'), 'chart-gantt'],
  ['board', T('Program board'), 'layout-grid'],
  ['links', T('Dependencies'), 'git-branch'],
  ['summary', T('Summary'), 'gauge'],
];
function Plan({ id, tab }) {
  const [d, e, again] = useGet(`/plans/${id}`),
    tm = useRef(),
    [sid, setSid] = useLocal(`scen.${id}`, null),
    [ch, setCh] = useState({});
  useChanges(
    () => true,
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(again, 900);
    },
  );
  const sc = d && (d.scenarios.find((s) => s.id === sid) || d.scenarios[0]);
  useEffect(() => {
    if (sc) setCh(sc.changes);
  }, [d, sc?.id]);
  const items = useMemo(() => (d?.items || []).map((i) => (ch[i.id] ? { ...i, ...ch[i.id] } : i)), [d, ch]),
    pro = usePromise(id, d, items);
  const facts = useMemo(() => {
    if (!d) return null;
    const teams = d.config.teams.map(team).filter(Boolean),
      flat = items.map((i) => ({
        id: i.id,
        parentId: i.parentId,
        start: i.start,
        due: i.due,
        points: i.points,
        teamId: i.teamId,
        done: cat(i) === 'done',
        prog: cat(i) === 'prog',
        level: lv(i),
        order: i.priority * 1e9 + i.rank,
        blocks: i.blocks,
      }));
    const spans = blocks(
      d.config.blockFrom || addDays(today(), -((new Date(`${today()}T00:00Z`).getUTCDay() - (S.settings.weekStart ?? 0) + 7) % 7)),
      Math.ceil(210 / d.config.blockDays),
      d.config.blockDays,
    );
    return { teams, flat, spans, cap: capacity(flat, teams, spans, { off: off(), blockDays: d.config.blockDays }), bad: clashes(flat) };
  }, [d, items]);
  if (e)
    return (
      <div class="page">
        <Oops e={e} again={again} />
      </div>
    );
  if (!d || !facts)
    return (
      <div class="page">
        <Bones n={9} h={32} />
      </div>
    );
  const stage = async (c, said) => {
    const before = ch,
      keep = Object.fromEntries(Object.keys(c).map((k) => [k, ch[k] ? null : null]));
    setCh((o) => {
      const n = { ...o };
      for (const [k, v] of Object.entries(c)) n[k] = v === null ? undefined : { ...n[k], ...v };
      for (const k of Object.keys(n)) if (!n[k]) delete n[k];
      return n;
    });
    const r = await attempt(() => api.post(`/plans/${id}/scenarios/${sc.id}/stage`, { changes: c }));
    if (!r) {
      setCh(before);
      return;
    }
    setCh(r);
    sc.changes = r;
    if (said)
      toast(said, {
        undo: async () => {
          await api.post(`/plans/${id}/scenarios/${sc.id}/stage`, { changes: keep });
          const back = Object.fromEntries(
            Object.keys(c)
              .filter((k) => before[k])
              .map((k) => [k, before[k]]),
          );
          const z = await api.post(`/plans/${id}/scenarios/${sc.id}/stage`, { changes: back });
          setCh(z);
          sc.changes = z;
        },
      });
  };
  const n = Object.keys(ch).length,
    edit_ = d.canEdit,
    props = { d, items, facts, stage: edit_ ? stage : null, ch, pro, again };
  const Body = { timeline: Lines, board: Program, links: Links, summary: Facts }[tab] || Lines,
    over = facts.cap.reduce((a, r) => a + r.load.filter((x) => x > r.capacity * 1.02).length, 0);
  return (
    <div class={cx('page project', tab === 'timeline' && 'fill')}>
      <header class="projhead">
        <nav class="bc" aria-label={t('Where you are')}>
          <a href="#/plans">{t('Plans')}</a>
        </nav>
        <div class="h">
          <span class="tile">
            <Icon n="map" s={18} />
          </span>
          <h1 class="cut">{d.name}</h1>
          {d.access === 'private' && <Icon n="lock" s={16} />}
          <span class="sp" />
          {tab === 'timeline' && <PromiseMenu d={d} pro={pro} may={edit_} changes={n} again={again} />}
          <Scenarios d={d} sc={sc} again={again} pick={setSid} can={edit_} />
          {n > 0 && (
            <Btn
              kind="hot"
              class="keep"
              onClick={() =>
                show((done) => (
                  <Review
                    d={d}
                    sc={sc}
                    ch={ch}
                    done={(r) => {
                      done();
                      if (r) {
                        setCh(r);
                        again();
                      }
                    }}
                  />
                ))
              }
            >
              {t('Review {n}', { n: plural(n, 'change', 'changes') })}
            </Btn>
          )}
          {edit_ && (
            <Menu
              align="end"
              button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
              items={[
                { icon: 'settings-2', label: t('Settings of the plan'), onClick: () => edit(d).then((r) => r && again()) },
                {
                  icon: 'handshake',
                  label: t("Save today's dates as promised"),
                  about: t('To see later what moved'),
                  onClick: async () => {
                    const r = await keepPromise(d, n);
                    if (r) {
                      await again();
                      pro.choose(r);
                    }
                  },
                },
                n > 0 && {
                  icon: 'undo-2',
                  label: t('Throw away all changes'),
                  onClick: async () => {
                    if (
                      await confirm(
                        t('Throw away {n}?', { n: plural(n, 'change', 'changes') }),
                        t('This scenario goes back to the dates of the real items.'),
                        t('Throw away'),
                        { bad: true },
                      )
                    )
                      stage(Object.fromEntries(Object.keys(ch).map((k) => [k, null])));
                  },
                },
                d.mine && '-',
                d.mine && {
                  icon: 'trash-2',
                  bad: true,
                  label: t('Delete the plan'),
                  onClick: async () => {
                    if (
                      (await confirm(
                        t('Delete the plan "{name}"?', { name: d.name }),
                        t('The items stay. Only the plan and its scenarios go.'),
                        t('Delete'),
                        { bad: true },
                      )) &&
                      (await attempt(() => api.del(`/plans/${id}`)))
                    ) {
                      await reboot();
                      go('/plans');
                    }
                  },
                },
              ]}
            />
          )}
        </div>
        <nav class="tabs">
          {TABS.map(([k, l, icon]) => (
            <a key={k} href={`#/plans/${id}/${k}`} class={k === tab ? 'on' : ''}>
              <Icon n={icon} s={15} />
              {t(l)}
              {k === 'links' && facts.bad.length > 0 && <em class="hot">{facts.bad.length}</em>}
            </a>
          ))}
        </nav>
      </header>
      <Body {...props} over={over} />
    </div>
  );
}

function Scenarios({ d, sc, again, pick, can: may }) {
  const name = (s) => s.name || t('Main');
  const make = async (from) => {
    const n = await prompt(from ? t('Copy of "{name}"', { name: name(sc) }) : t('New scenario'), {
      placeholder: t('One more developer'),
      yes: t('Create'),
      text: t('Try other dates and teams in it. The real items do not change.'),
    });
    if (!n) return;
    const r = await attempt(() =>
      api.post(`/plans/${d.id}/scenarios`, { name: n, color: d.scenarios.length % 8, from: from ? sc.id : undefined }),
    );
    if (r) {
      await again();
      pick(r.id);
    }
  };
  return (
    <Menu
      align="end"
      button={(b) => (
        <Btn end="chevron-down" {...b}>
          <i class="dot" style={{ background: hue(sc.color) }} />
          {name(sc)}
        </Btn>
      )}
      items={[
        { head: t('Scenarios') },
        ...d.scenarios.map((s) => ({
          pic: <i class="dot" style={{ background: hue(s.color) }} />,
          label: name(s),
          on: s.id === sc.id,
          hint: Object.keys(s.changes).length ? num(Object.keys(s.changes).length) : undefined,
          onClick: () => pick(s.id),
        })),
        ...(may
          ? [
              '-',
              { icon: 'plus', label: t('New scenario'), onClick: () => make(false) },
              { icon: 'copy', label: t('Copy this one'), onClick: () => make(true) },
              {
                icon: 'pencil',
                label: t('Rename'),
                onClick: async () => {
                  const n = await prompt(t('Rename'), { value: name(sc) });
                  if (n && (await attempt(() => api.patch(`/plans/${d.id}/scenarios/${sc.id}`, { name: n })))) again();
                },
              },
              d.scenarios.length > 1 && {
                icon: 'trash-2',
                bad: true,
                label: t('Delete this scenario'),
                onClick: async () => {
                  if (
                    (await confirm(
                      t('Delete the scenario "{name}"?', { name: name(sc) }),
                      t('Its changes go with it. The real items stay as they are.'),
                      t('Delete'),
                      { bad: true },
                    )) &&
                    (await attempt(() => api.del(`/plans/${d.id}/scenarios/${sc.id}`)))
                  ) {
                    pick(null);
                    again();
                  }
                },
              },
            ]
          : []),
      ]}
    />
  );
}
const FIELD = {
  start: T('Start date'),
  due: T('Due date'),
  teamId: T('Team'),
  points: T('Story points'),
  assigneeId: T('Assignee'),
  sprintId: T('Sprint'),
  parentId: T('Under'),
  priority: T('Priority'),
};
const word = (k, v) =>
  v == null
    ? t('None')
    : k === 'start' || k === 'due'
      ? fmtDay(v)
      : k === 'teamId'
        ? team(v)?.name
        : k === 'assigneeId'
          ? user(v)?.name
          : k === 'sprintId'
            ? S.idx.sprints.get(v)?.name
            : String(v);
/** What a scenario changes, one line for each, before it is written to the real items. */
function Review({ d, sc, ch, done }) {
  const rows = Object.entries(ch)
      .map(([id, c]) => ({ i: d.items.find((x) => x.id === Number(id)), c }))
      .filter((r) => r.i),
    [on, setOn] = useState(rows.map((r) => r.i.id)),
    [busy, setBusy] = useState(false);
  const all = on.length === rows.length;
  const run = async () => {
    setBusy(true);
    const r = await attempt(() => api.post(`/plans/${d.id}/scenarios/${sc.id}/commit`, { ids: on }));
    setBusy(false);
    if (r) {
      if (r.failed.length)
        toast(
          t('{n} changed. {bad} could not be changed: {keys}', {
            n: r.ok.length,
            bad: r.failed.length,
            keys: commas(r.failed.map((f) => f.key)),
          }),
          { bad: true },
        );
      else toast(t('{n} written to the real items', { n: plural(r.ok.length, 'change', 'changes') }));
      done(r.changes);
    }
  };
  return (
    <Dialog
      title={t('Changes of this scenario')}
      width={760}
      onClose={() => done()}
      foot={
        <>
          <span class="mut">{t('The chosen changes are written to the real items, and their people are told.')}</span>
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} disabled={!on.length} onClick={run}>
            {t('Write {n} to the items', { n: num(on.length) })}
          </Btn>
        </>
      }
    >
      <table class="tbl">
        <thead>
          <tr>
            <th style={{ width: 34 }}>
              <Check on={all} some={on.length > 0} onChange={(v) => setOn(v ? rows.map((r) => r.i.id) : [])} aria-label={t('Select all')} />
            </th>
            <th>{t('Item')}</th>
            <th>{t('What changes')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ i, c }) => (
            <tr key={i.id}>
              <td>
                <Check
                  on={on.includes(i.id)}
                  onChange={() => setOn(on.includes(i.id) ? on.filter((x) => x !== i.id) : [...on, i.id])}
                  aria-label={i.key}
                />
              </td>
              <td class="su">
                <span class="rowkey" style={{ maxWidth: '100%' }}>
                  <TypeIcon id={i.typeId} />
                  <Key i={i} />
                  <span class="cut" dir="auto">
                    {i.summary}
                  </span>
                </span>
              </td>
              <td>
                {Object.entries(c).map(([k, v]) => (
                  <div key={k} class="was">
                    <span>{t(FIELD[k])}</span>
                    <s>{word(k, i[k])}</s>
                    <Icon n="arrow-right" s={13} />
                    <b>{word(k, v)}</b>
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}

// ---- the timeline of a plan
function Lines({ d, items, facts, stage, ch, over, pro }) {
  const [zoom, setZoom] = usePref('zoom', 'months'),
    [group, setGroup] = useLocal(`plan.group.${d.id}`, 'project'),
    [open, setOpen] = useLocal(`plan.open.${d.id}`, {}),
    [cap, setCap] = usePref('plancap', true),
    [q, setQ_] = useState(''),
    [who, setWho] = useState([]),
    [only, setOnly] = useState(null),
    phone = usePhone();
  const real = useMemo(() => new Map(d.items.map((i) => [i.id, i])), [d]);
  const wrong = useMemo(() => new Set(facts.bad.flatMap((b) => [b.from, b.to])), [facts]);
  const keep = (i) =>
    (!q || matches(i, q)) &&
    (!who.length || who.includes(i.teamId ?? 0)) &&
    (!only ||
      (only === 'changed'
        ? !!ch[i.id]
        : only === 'clash'
          ? wrong.has(i.id)
          : only === 'later'
            ? pro.at?.items.get(i.id)?.state === 'later'
            : !i.start || !i.due));
  const hot = !!q || who.length > 0 || !!only;
  const rows = useMemo(() => {
    const opts = {
      open: (i) => open[i.id] ?? (hot || lv(i) > 1),
      keep: (i) => (hot ? keep(i) : true),
      extra: (i) => {
        const r = real.get(i.id),
          c = ch[i.id],
          x = pro.on && pro.at.items.get(i.id),
          w = x?.was && pro.p.dates[i.id];
        if (w)
          return {
            changed: !!c,
            note: slipTip(x),
            base: x.by ? { start: w[0], due: w[1], tip: slipTip(x), slip: x.state === 'later' ? x.end : null } : null,
          };
        return { changed: !!c, base: c && ('start' in c || 'due' in c) && r.start && r.due ? { start: r.start, due: r.due } : null };
      },
    };
    const part = (l, key, head) => {
      const { epics, loose } = treeRows(l, opts);
      const all = [...epics, ...loose];
      if (!all.length) return [];
      const o = open[key] ?? true;
      return [{ head, key, n: l.length, open: o }, ...(o ? all.map((r) => ({ ...r, deep: r.deep })) : [])];
    };
    if (group === 'project')
      return d.config.projects.flatMap((id) => {
        const p = S.projects.get(id);
        return p
          ? part(
              items.filter((i) => i.projectId === id),
              `p${id}`,
              <>
                <Square p={p} s={20} />
                {p.name}
              </>,
            )
          : [];
      });
    if (group === 'team')
      return [...facts.teams, null].flatMap((x) =>
        part(
          items.filter((i) => lv(i) === 0 && (i.teamId ?? null) === (x?.id ?? null)),
          `t${x?.id ?? 0}`,
          x ? (
            <>
              <TeamDot x={x} s={20} />
              {x.name}
            </>
          ) : (
            <>
              <Icon n="users-round" s={17} />
              {t('No team')}
            </>
          ),
        ),
      );
    const { epics, loose } = treeRows(items, opts);
    return [...epics, ...loose];
  }, [items, group, open, q, who, only, ch, d, facts, pro.on, pro.at]);
  const toggle = (k) => {
    const r = rows.find((y) => (y.head ? y.key : y.i.id) === k);
    setOpen({ ...open, [k]: !r?.open });
  };
  const flags = useMemo(
    () =>
      d.config.projects
        .map((x) => S.projects.get(x))
        .filter(Boolean)
        .flatMap((p) =>
          p.releases
            .filter((r) => r.date && r.status === 'open' && r.date >= today())
            .map((r) => ({
              day: r.date,
              label: d.config.projects.length > 1 ? `${p.key} ${r.name}` : r.name,
              state: 'open',
              on: () => go(`/p/${p.key}/reports/release?release=${r.id}`),
            })),
        )
        .slice(0, 10),
    [d],
  );
  const cells = [
    {
      id: 'team',
      w: 112,
      wide: true,
      head: t('Team'),
      cell: ({ i }) =>
        stage ? (
          <Pick
            plain
            small
            value={i.teamId}
            options={teamOpts()}
            onChange={(v) => stage({ [i.id]: { teamId: v } })}
            show={(c) => <span class="cut">{c?.id ? c.label : <span class="mut">–</span>}</span>}
            label={t('Team')}
          />
        ) : (
          <span class="cut">{team(i.teamId)?.name}</span>
        ),
    },
    {
      id: 'pts',
      w: 62,
      head: t('Points'),
      cell: ({ i }) =>
        lv(i) > 0 ? (
          <span class="mut num">{i.kids?.points ? num(i.kids.points) : ''}</span>
        ) : stage ? (
          <Drop
            width={236}
            button={(b) => (
              <button
                type="button"
                class={cx('pts', i.points == null && 'empty')}
                aria-label={`${t('Story points')}: ${i.points ?? t('None')}`}
                {...b}
              >
                {i.points == null ? '–' : num(i.points)}
              </button>
            )}
          >
            {(close) => (
              <PointsBox
                value={i.points}
                onPick={(v) => {
                  close();
                  stage({ [i.id]: { points: v } });
                }}
              />
            )}
          </Drop>
        ) : (
          <span class="pts">{num(i.points)}</span>
        ),
    },
  ];
  if (pro.on) cells.push({ id: 'moved', w: 88, head: t('Moved'), cell: ({ i }) => <Slip x={pro.at.items.get(i.id)} /> });
  const extra =
    cap && facts.teams.length
      ? [
          {
            key: 'h',
            c: 'title',
            h: 30,
            left: (
              <>
                <Icon n="gauge" s={16} />
                {t('Room in each team, in points')}
              </>
            ),
            right: () => null,
          },
          ...facts.cap.map((r) => ({
            key: r.team.id,
            h: 34,
            left: (
              <>
                <TeamDot x={r.team} s={20} />
                <span class="cut grow">{r.team.name}</span>
                {!phone && <small class="mut">{t('{n} each block', { n: num(r.capacity) })}</small>}
              </>
            ),
            right: (x, px) =>
              facts.spans.map((s, k) => {
                const n = r.load[k],
                  full = r.capacity ? n / r.capacity : n ? 9 : 0;
                return (
                  <span
                    key={s.from}
                    class={cx('capcell', full > 1.02 ? 'over' : full > 0.85 && 'full')}
                    style={{ left: x(s.from) + 1, width: d.config.blockDays * px - 2 }}
                    data-tip={`${r.team.name}, ${fmtRange(s.from, s.to)}\n${t('{a} of {b} points', { a: num(n), b: num(r.capacity) })}${full > 1.02 ? `\n${t('{n} more than it can take', { n: num(n - r.capacity) })}` : ''}`}
                  >
                    <i style={{ width: `${Math.min(100, full * 100)}%` }} />
                    {d.config.blockDays * px > 44 && n > 0 && (
                      <span>
                        {num(n, 0)}
                        {d.config.blockDays * px > 74 && ` / ${num(r.capacity, 0)}`}
                      </span>
                    )}
                  </span>
                );
              }),
          })),
        ]
      : [];
  const plan = async (what) => {
    const out = schedule(
        facts.flat,
        facts.teams.map((x) => ({ id: x.id, capacity: x.capacity, size: x.members.length })),
        { from: today(), what, off: off() },
      ),
      n = Object.keys(out).length;
    if (!n) return toast(t('Nothing had to move'));
    return stage(out, t('{n} have new dates in this scenario', { n: plural(n, 'item', 'items') }));
  };
  return (
    <>
      <div class="filters">
        <label class="find box">
          <Icon n="search" s={15} />
          <input
            data-find
            value={q}
            placeholder={t('Search the plan')}
            aria-label={t('Search the plan')}
            onInput={(e) => setQ_(e.currentTarget.value)}
          />
        </label>
        <Pick
          value={group}
          options={[
            { id: 'project', label: t('By project') },
            { id: 'team', label: t('By team') },
            { id: 'tree', label: t('All together') },
          ]}
          onChange={setGroup}
          label={t('Group')}
        />
        <Pick
          multi
          value={who}
          options={teamOpts(facts.teams).map((o) => ({ ...o, id: o.id ?? 0 }))}
          onChange={setWho}
          placeholder={t('All teams')}
          clear
          label={t('Team')}
        />
        <Pick
          value={only}
          placeholder={t('All items')}
          options={[
            { id: null, label: t('All items') },
            { id: 'changed', label: t('Changed here') },
            { id: 'clash', label: t('Dates that clash') },
            { id: 'empty', label: t('Without dates') },
            pro.on && { id: 'later', label: t('Later than promised') },
          ].filter(Boolean)}
          onChange={setOnly}
          label={t('Show only')}
        />
        <span class="sp" />
        {stage && (
          <Menu
            align="end"
            button={(b) => (
              <Btn icon="wand-sparkles" {...b}>
                {t('Find dates')}
              </Btn>
            )}
            items={[
              {
                icon: 'calendar-plus',
                label: t('For items without dates'),
                about: t('Fits them after what they wait for, where their team has room'),
                onClick: () => plan('empty'),
              },
              {
                icon: 'calendar-sync',
                label: t('For everything not finished'),
                about: t('Moves all of it, by priority. Only in this scenario'),
                onClick: () => plan('all'),
              },
            ]}
          />
        )}
        {facts.teams.length > 0 && (
          <Btn icon="gauge" on={cap} onClick={() => setCap(!cap)}>
            {t('Room')}
            {over > 0 && <b class="cnt bad">{over}</b>}
          </Btn>
        )}
        <Btn onClick={toToday}>{t('Today')}</Btn>
        <Seg value={zoom} options={ZOOMS()} onChange={setZoom} label={t('Zoom')} />
      </div>
      {!rows.length ? (
        <Empty icon="search-x" title={hot ? t('Nothing matches the filters') : t('The projects of this plan have no items yet')} />
      ) : (
        <Gantt
          rows={rows}
          zoom={zoom}
          toggle={toggle}
          cells={cells}
          flags={flags}
          title={t('Work')}
          width={330}
          canEdit={() => !!stage}
          onDates={(i, x) => stage({ [i.id]: x })}
          onLink={(a, b) => linkUp(a, b)}
          extra={phone ? [] : extra}
        />
      )}
    </>
  );
}

// ---- the program board: teams against blocks of time
function Program({ d, items, facts, stage }) {
  const [from, setFrom] = useState(0),
    spans = facts.spans.slice(from, from + 5),
    wrong = useMemo(() => new Map(facts.bad.map((b) => [b.to, b.from])), [facts]),
    by = new Map(items.map((i) => [i.id, i]));
  const leaf = items.filter((i) => lv(i) === 0 && cat(i) !== 'done'),
    rows = [...facts.teams, null];
  const inCell = (x, s) =>
    leaf
      .filter((i) => (i.teamId ?? null) === (x?.id ?? null) && i.due && i.due >= s.from && i.due <= s.to)
      .sort((a, b) => (a.due < b.due ? -1 : 1));
  const later = leaf.filter((i) => !i.due || i.due < spans[0].from);
  const lift = (e, i) =>
    stage &&
    drag(e, {
      ids: [i.id],
      zone: '.pbcell',
      item: '.pbi',
      loose: true,
      drop: (z) => {
        const tm = z.dataset.team ? Number(z.dataset.team) : null,
          s = facts.spans[Number(z.dataset.k)],
          len = i.start && i.due ? daysBetween(i.start, i.due) : Math.max(1, Math.round((i.points ?? DEFAULT_POINTS) * 0.8));
        if ((i.teamId ?? null) === tm && i.due >= s.from && i.due <= s.to) return;
        let due = i.due && i.due >= s.from && i.due <= s.to ? i.due : addDays(s.to, -2);
        if (due < today()) due = s.to;
        stage({ [i.id]: { teamId: tm, due, start: addDays(due, -len) } }, t('{key} moved in this scenario', { key: i.key }));
      },
    });
  const Card = ({ i }) => {
    const a = wrong.get(i.id),
      p = S.projects.get(i.projectId);
    return (
      <div
        class={cx('pbi', a && 'bad')}
        data-id={i.id}
        onPointerDown={(e) => lift(e, i)}
        onClick={() => openItem(i.key)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && openItem(i.key)}
        style={{ '--c': hue(p?.color) }}
      >
        <div class="rowkey">
          <TypeIcon id={i.typeId} s={15} />
          <span class="key">{i.key}</span>
          <span class="sp" />
          {i.points != null && <span class="pts">{num(i.points)}</span>}
        </div>
        <p dir="auto">{i.summary}</p>
        {a ? (
          <small class="bad-ink">
            <Icon n="ban" s={13} />
            {t('starts before {key} ends', { key: by.get(a)?.key })}
          </small>
        ) : (
          <small class="mut">{fmtDay(i.due)}</small>
        )}
      </div>
    );
  };
  if (!facts.teams.length)
    return (
      <Empty
        icon="users"
        title={t('Choose teams for this plan')}
        text={t('The board shows what each team finishes in each block of time.')}
      />
    );
  return (
    <>
      <div class="filters">
        <Ib n="chevron-left" label={t('Earlier')} disabled={!from} onClick={() => setFrom(Math.max(0, from - 1))} />
        <Ib n="chevron-right" label={t('Later')} disabled={from + 5 >= facts.spans.length} onClick={() => setFrom(from + 1)} />
        <span class="mut">{stage ? t('Drag an item to another team or another time. It changes in this scenario only.') : ''}</span>
      </div>
      <div class="pboard" style={{ '--n': spans.length }}>
        <div class="pbh" />
        <>
          {spans.map((s) => (
            <div class="pbh" key={s.from}>
              <b>{fmtRange(s.from, s.to)}</b>
            </div>
          ))}
        </>
        {rows.map((x) => (
          <>
            {x || leaf.some((i) => !i.teamId) ? (
              <>
                <div class="pbt" key={`h${x?.id}`}>
                  {x ? <TeamDot x={x} s={26} /> : <Icon n="users-round" s={20} />}
                  <b>{x?.name || t('No team')}</b>
                </div>
                {spans.map((s, k) => {
                  const l = inCell(x, s),
                    load = x && facts.cap.find((r) => r.team.id === x.id),
                    n = load?.load[from + k] || 0;
                  return (
                    <div class="pbcell" key={`${x?.id}-${s.from}`} data-team={x?.id ?? ''} data-k={from + k}>
                      {x && (
                        <span class={cx('pbl', n > load.capacity * 1.02 && 'bad-ink')}>
                          {num(n, 0)} / {num(load.capacity, 0)}
                        </span>
                      )}
                      {l.map((i) => (
                        <Card key={i.id} i={i} />
                      ))}
                    </div>
                  );
                })}
              </>
            ) : null}
          </>
        ))}
      </div>
      {later.length > 0 && (
        <section class="panel mt">
          <h3>{t('Without a due date, or already late')}</h3>
          <div class="pblate">
            {later.slice(0, 40).map((i) => (
              <Card key={i.id} i={i} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

// ---- what waits for what
function Links({ d, items, facts }) {
  const by = new Map(items.map((i) => [i.id, i])),
    bad = new Set(facts.bad.map((b) => `${b.from}-${b.to}`)),
    [only, setOnly] = useState('open');
  const l = items
    .flatMap((a) => (a.blocks || []).map((id) => ({ a, b: by.get(id) })).filter((x) => x.b))
    .map((x) => ({
      ...x,
      wrong: bad.has(`${x.a.id}-${x.b.id}`),
      done: cat(x.a) === 'done',
      far: x.a.projectId !== x.b.projectId || (x.a.teamId && x.b.teamId && x.a.teamId !== x.b.teamId),
    }));
  const rows = l
    .filter((x) => (only === 'all' ? true : only === 'bad' ? x.wrong : only === 'far' ? x.far && !x.done : !x.done))
    .sort((x, y) => y.wrong - x.wrong || (x.a.due || '9').localeCompare(y.a.due || '9'));
  const Side = ({ i }) => (
    <button type="button" class="dep" onClick={() => openItem(i.key)}>
      <span class="rowkey">
        <TypeIcon id={i.typeId} s={16} />
        <b class="key">{i.key}</b>
        <Status id={i.statusId} />
      </span>
      <span class="cut" dir="auto">
        {i.summary}
      </span>
      <small class="mut">
        {dots(S.projects.get(i.projectId)?.name, team(i.teamId)?.name, i.start && i.due ? fmtRange(i.start, i.due) : t('No dates'))}
      </small>
    </button>
  );
  return (
    <div class="mt">
      <div class="filters">
        <Seg
          value={only}
          options={[
            { id: 'open', label: t('Open') },
            { id: 'bad', label: `${t('Clashing')} ${l.filter((x) => x.wrong).length || ''}` },
            { id: 'far', label: t('Between teams or projects') },
            { id: 'all', label: t('All') },
          ]}
          onChange={setOnly}
        />
      </div>
      {!rows.length ? (
        <Empty
          icon="git-branch"
          title={only === 'bad' ? t('No dates clash') : t('Nothing waits for anything here')}
          text={t('On the timeline, drag the small circle at the end of a bar to the item that waits for it.')}
        />
      ) : (
        <div class="deps">
          {rows.map((x) => (
            <div key={`${x.a.id}-${x.b.id}`} class={cx('deprow', x.wrong && 'bad')}>
              <Side i={x.a} />
              <span class="mid_">
                <Icon n="arrow-right" s={18} />
                <small>{x.done ? t('finished') : x.wrong ? t('clash') : t('blocks')}</small>
              </span>
              <Side i={x.b} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- the plan in numbers
function Facts({ d, items, facts, over, stage, ch, pro, again }) {
  const leaf = items.filter((i) => lv(i) === 0),
    done = leaf.filter((i) => cat(i) === 'done').length,
    late = leaf.filter((i) => i.due && i.due < today() && cat(i) !== 'done').length,
    none = leaf.filter((i) => cat(i) !== 'done' && (!i.start || !i.due)).length;
  const under = (id) => items.filter((k) => k.parentId === id),
    wrong = new Set(facts.bad.map((b) => b.to));
  const eps = items
    .filter((i) => lv(i) > 0 && cat(i) !== 'done')
    .map((i) => {
      const k = under(i.id),
        at = datesOf(
          i,
          k.map((x) => datesOf(x)),
        ),
        out = k.filter((x) => x.due && at && !at.soft && x.due > at.due && cat(x) !== 'done'),
        cl = k.filter((x) => wrong.has(x.id)),
        lateK = k.filter((x) => x.due && x.due < today() && cat(x) !== 'done');
      return {
        i,
        at,
        why: [
          out.length && t('{n} end after it', { n: num(out.length) }),
          cl.length && t('{n} with clashing dates', { n: num(cl.length) }),
          lateK.length && t('{n} late', { n: num(lateK.length) }),
          !at && t('No dates'),
        ].filter(Boolean),
      };
    })
    .sort((a, b) => b.why.length - a.why.length || (a.at?.due || '9').localeCompare(b.at?.due || '9'));
  return (
    <div class="room">
      <section class="panel">
        <div class="stats">
          <Stat
            label={t('Finished')}
            value={`${leaf.length ? Math.round((done / leaf.length) * 100) : 0}%`}
            note={t('{done} of {n} done', { done: num(done), n: num(leaf.length) })}
          />
          <Stat label={t('Late')} value={num(late)} tone={late ? 'bad' : undefined} icon={late ? 'triangle-alert' : undefined} />
          <Stat
            label={t('Dates that clash')}
            value={num(facts.bad.length)}
            tone={facts.bad.length ? 'bad' : undefined}
            icon={facts.bad.length ? 'ban' : undefined}
          />
          <Stat
            label={t('Blocks with too much work')}
            value={num(over)}
            tone={over ? 'warn' : undefined}
            icon={over ? 'gauge' : undefined}
          />
          <Stat label={t('Without dates')} value={num(none)} />
        </div>
      </section>
      <Against d={d} pro={pro} may={!!stage} ch={ch} again={again} />
      <section class="panel">
        <h3>{t('The big goals')}</h3>
        {!eps.length ? (
          <Empty small icon="zap" title={t('No epics are open')} />
        ) : (
          <div style={{ overflow: 'auto' }}>
            <table class="tbl folds">
              <thead>
                <tr>
                  <th>{t('Epic')}</th>
                  <th>{t('Project')}</th>
                  <th>{t('Lead')}</th>
                  <th style={{ width: 150 }}>{t('Progress')}</th>
                  <th>{t('Due date')}</th>
                  <th>{t('State')}</th>
                </tr>
              </thead>
              <tbody>
                {eps.map(({ i, at, why }) => (
                  <tr key={i.id} class="act" onClick={() => openItem(i.key)}>
                    <td class="su">
                      <span class="cut">
                        <i class="dot" style={{ background: hue(i.color), marginInlineEnd: 9 }} />
                        {i.summary}
                      </span>
                    </td>
                    <td class="nowrap">{S.projects.get(i.projectId)?.name}</td>
                    <td class="nowrap">
                      <Person id={i.assigneeId} />
                    </td>
                    <td>
                      <Bar done={i.kids?.done} prog={i.kids?.prog} n={i.kids?.n} h={7} />
                    </td>
                    <td class="nowrap">{at ? fmtDay(at.due) : '–'}</td>
                    <td>
                      {why.length ? (
                        <Pill tone="warn" icon="triangle-alert">
                          {commas(why)}
                        </Pill>
                      ) : (
                        <Pill tone="done" icon="check">
                          {t('On its way')}
                        </Pill>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
