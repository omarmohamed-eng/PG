// Making new items: the full dialog, and one line at the bottom of a list. Both understand shorthand like "@nour !high 3pt tomorrow".
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  L,
  S,
  api,
  fmtDay,
  fmtMin,
  fmtSize,
  norm,
  num,
  oops,
  pref,
  project,
  projects,
  putItems,
  setPref,
  t,
  toast,
  today,
  ty,
  use,
  usePref,
} from './lib.js';
import { Btn, Check, DatePick, Dialog, Ib, Icon, Input, Note, Pick, Row, chooseFiles, show } from './ui.jsx';
import {
  FieldInput,
  Line,
  Pri,
  TypeIcon,
  UserPick,
  epicOpts,
  labelOpts,
  people,
  priOpts,
  projectOpts,
  releaseOpts,
  sprintOpts,
  typeOpts,
  unitOf,
} from './bits.jsx';
import { Editor } from './lazy.jsx';
import { addDays, dow } from '../shared/dates.js';
import { whoIs } from '../shared/names.js';

const DAYS = [
  ['sunday', 'sun', 'الاحد', 'الحد'],
  ['monday', 'mon', 'الاثنين', 'الاتنين'],
  ['tuesday', 'tue', 'الثلاثاء', 'التلات'],
  ['wednesday', 'wed', 'الاربعاء', 'الاربع'],
  ['thursday', 'thu', 'الخميس'],
  ['friday', 'fri', 'الجمعه'],
  ['saturday', 'sat', 'السبت'],
];
const PRIS = {
  1: ['highest', 'urgent', 'عاجل', 'عاجله', 'اعلي'],
  2: ['high', 'مهم', 'مهمه', 'عالي', 'عاليه'],
  3: ['medium', 'متوسط', 'متوسطه', 'عادي', 'عاديه'],
  4: ['low', 'منخفض', 'منخفضه'],
  5: ['lowest', 'ادني', 'الادني'],
};
const TYPES = { bug: ['خطا', 'باج'], story: ['قصه', 'ستوري'], task: ['مهمه', 'تاسك'] };
/** Reads shorthand inside a title. What it understood comes back in `set`, the rest stays as the title. */
export function shorthand(text, p) {
  const set = {},
    said = [];
  const all = people(p.id);
  let s = ` ${text} `;
  s = s.replace(/\s@([\p{L}\d._-]{2,})/gu, (m, w) => {
    const u = whoIs(all, w.replace(/[._-]/g, ' '));
    if (!u) return m;
    set.assigneeId = u.id;
    said.push(['user', u.name]);
    return ' ';
  });
  s = s.replace(/\s!([\p{L}]+|[1-5])(?=\s)/gu, (m, w) => {
    const k = Number(w) || Number(Object.keys(PRIS).find((x) => PRIS[x].includes(norm(w))));
    if (!k) return m;
    set.priority = k;
    said.push(['pri', k]);
    return ' ';
  });
  s = s.replace(/\s#([\p{L}\d][\p{L}\d_-]*)/gu, (m, w) => {
    const x = p.types.find((y) => y.level >= 0 && (norm(y.name) === norm(w) || TYPES[norm(y.name)]?.includes(norm(w))));
    if (x) {
      set.typeId = x.id;
      said.push(['type', x.id]);
    } else {
      set.labels = [...(set.labels || []), w];
      said.push(['label', w]);
    }
    return ' ';
  });
  if (unitOf(p) === 'points')
    s = s.replace(/\s(\d+(?:\.\d+)?)\s?(?:pts?|points?|نقط[هة]?|نقاط)(?=\s)/iu, (m, n) => {
      set.points = Number(n);
      said.push(['points', Number(n)]);
      return ' ';
    });
  else
    s = s.replace(/\s~(\d+(?:\.\d+)?[hdmسيد](?:\s?\d+[hmسد])?)(?=\s)/i, (m, x) => {
      set.estimate = x;
      said.push(['time', x]);
      return ' ';
    });
  const due = (d) => {
    set.due = d;
    said.push(['due', d]);
    return ' ';
  };
  s = s.replace(
    /\s(?:by |due |on |قبل |يوم )?(today|tomorrow|بعد بكر[هة]|بعد غد|النهارد[هة]|[اإ]نهارد[هة]|اليوم|بكر[هة]|غد\u064B?ا\u064B?)(?=\s)/iu,
    (m, w) => due(addDays(today(), /^بعد/.test(w) ? 2 : /^(today|النهار|[اإ]نهار|اليوم)/i.test(w) ? 0 : 1)),
  );
  if (!set.due)
    s = s.replace(/\s(?:by |due |on |قبل |يوم )([\p{L}]+)(?=\s)/iu, (m, w) => {
      const k = DAYS.findIndex((x) => x.includes(norm(w)));
      return k < 0 ? m : due(addDays(today(), (k - dow(today()) + 7) % 7 || 7));
    });
  return { summary: s.replace(/\s+/g, ' ').trim(), set, said };
}
export const Said = ({ said, onDrop }) =>
  said.length > 0 && (
    <div class="chips said">
      {said.map(([k, v], n) => (
        <span key={n} class="chip">
          {k === 'user' ? (
            <>
              <Icon n="user" s={13} />
              {v}
            </>
          ) : k === 'pri' ? (
            <Pri p={v} s={14} name />
          ) : k === 'type' ? (
            <>
              <TypeIcon id={v} s={14} />
              {ty(v).name}
            </>
          ) : k === 'label' ? (
            <>
              <Icon n="tag" s={13} />
              {v}
            </>
          ) : k === 'points' ? (
            <>
              {num(v)} {t('points')}
            </>
          ) : k === 'time' ? (
            <>
              <Icon n="timer" s={13} />
              {v}
            </>
          ) : (
            <>
              <Icon n="calendar" s={13} />
              {fmtDay(v)}
            </>
          )}
        </span>
      ))}
      {onDrop && (
        <button type="button" class="link" onClick={onDrop}>
          {t('Keep as plain text')}
        </button>
      )}
    </div>
  );

/** The one-line maker inside boards and lists. base holds what the place already decides, such as the status or the sprint. */
export function QuickAdd({ p, base = {}, onDone, onClose, level = 0, placeholder, start }) {
  const types = p.types.filter((x) => x.level === level),
    [type, setType] = useState(
      types.find((x) => x.id === pref('lastType')?.[p.id])?.id || types.find((x) => x.icon !== 'bug')?.id || types[0]?.id,
    ),
    [v, set] = useState(''),
    [busy, setBusy] = useState(false),
    box = useRef();
  const read = useMemo(() => shorthand(v, p), [v, p]);
  useEffect(() => {
    box.current?.focus();
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  const go = async () => {
    if (!read.summary || busy) return;
    setBusy(true);
    try {
      const i = await api.post('/items', { projectId: p.id, typeId: type, ...base, ...read.set, summary: read.summary });
      putItems([i]);
      onDone?.(i);
      set('');
      toast(t('{key} was made', { key: i.key }), { link: { href: `#/i/${i.key}`, label: t('Open@do') } });
    } catch (e) {
      if (e.code === 'field_needed') create({ projectId: p.id, typeId: type, ...base, ...read.set, summary: read.summary });
      else oops(e);
    }
    setBusy(false);
    setTimeout(() => box.current?.focus(), 0);
  };
  return (
    <div
      class="quickadd"
      onBlur={(e) => {
        if (!v.trim() && !e.currentTarget.contains(e.relatedTarget) && !document.querySelector('.pop')) onClose?.();
      }}
    >
      <textarea
        ref={box}
        data-esc
        rows={start === 'line' ? 1 : 2}
        value={v}
        disabled={busy}
        placeholder={placeholder || t('What needs to be done?')}
        aria-label={t('Title')}
        onInput={(e) => set(e.currentTarget.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            go();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            onClose?.();
          }
        }}
      />
      <Said said={read.said} />
      <footer>
        {types.length > 1 ? (
          <Pick
            plain
            small
            value={read.set.typeId || type}
            options={typeOpts(p, level)}
            onChange={(x) => {
              setType(x);
              setPref('lastType', { ...pref('lastType', {}), [p.id]: x });
              box.current?.focus();
            }}
            label={t('Type')}
            show={(c) => <TypeIcon x={types.find((y) => y.id === c?.id)} />}
          />
        ) : (
          <TypeIcon x={types[0]} />
        )}
        <span class="mut hintline">{t('Try @name !high #bug 3 points tomorrow')}</span>
        <span class="sp" />
        <Btn small kind="hot" icon="corner-down-left" busy={busy} disabled={!read.summary} label={t('Create')} onClick={go} />
      </footer>
    </div>
  );
}

export const create = (from = {}) => show((done) => <Create from={from} done={done} />);
const DRAFT = 'sprint.draft';
const saved = () => {
  try {
    return JSON.parse(localStorage.getItem(DRAFT));
  } catch {
    return null;
  }
};
function Create({ from, done }) {
  const here =
    project(S.route.parts[0] === 'p' ? S.route.parts[1] : '') || project((S.route.q.item || S.route.parts[1] || '').split('-')[0]);
  const mine = projects().filter((x) => x.can.create);
  const first =
    S.projects.get(from.projectId) ||
    (here?.can.create && !here.archivedAt ? here : null) ||
    S.projects.get(pref('lastProject')) ||
    mine[0];
  const [pid, setPid] = useState(first?.id),
    p = S.projects.get(pid),
    old = useMemo(() => (Object.keys(from).length ? null : saved()), []),
    [again, setAgain] = usePref('createAnother', false),
    [more, setMore] = useState(false),
    [busy, setBusy] = useState(false),
    [draft, setDraft] = useState(!!old?.summary);
  const typeFor = (q) =>
    q.types.find((x) => x.id === from.typeId) ||
    q.types.find((x) => x.id === pref('lastType')?.[q.id]) ||
    q.types.find((x) => x.level === 0 && x.icon !== 'bug') ||
    q.types.find((x) => x.level >= 0);
  const blank = (q) => ({
    typeId: typeFor(q)?.id,
    summary: '',
    description: '',
    assigneeId: null,
    priority: 3,
    points: '',
    estimate: '',
    due: null,
    start: null,
    sprintId: null,
    parentId: null,
    labels: [],
    components: [],
    releases: [],
    fields: {},
    teamId: null,
    ...from,
  });
  const [v, set] = useState(() => ({ ...blank(p || { types: [] }), ...(old && S.projects.get(old.projectId) ? old : {}) })),
    put = (x) => set((o) => ({ ...o, ...x })),
    [files, setFiles] = useState([]),
    [plain, setPlain] = useState(false),
    ed = useRef();
  useEffect(() => {
    if (old && S.projects.get(old.projectId)?.can.create) setPid(old.projectId);
  }, []);
  const type = p?.types.find((x) => x.id === v.typeId) || (p && typeFor(p)),
    read = useMemo(() => (p && !plain ? shorthand(v.summary, p) : { summary: v.summary.trim(), set: {}, said: [] }), [v.summary, p, plain]);
  const defs = p ? [...S.fields, ...p.fields].filter((f) => !f.types.length || f.types.includes(type?.id)) : [],
    need = defs.filter((f) => f.required),
    rest = defs.filter((f) => !f.required);
  const [alike, setAlike] = useState(null);
  useEffect(() => {
    setAlike(null);
    if (!p || read.summary.length < 8) return undefined;
    const tm = setTimeout(() => api.get(`/projects/${p.id}/alike?title=${encodeURIComponent(read.summary)}`).then(setAlike, () => {}), 420);
    return () => clearTimeout(tm);
  }, [read.summary, p?.id]);
  useEffect(() => {
    if (!Object.keys(from).length)
      try {
        if (v.summary || v.description)
          localStorage.setItem(DRAFT, JSON.stringify({ projectId: pid, typeId: v.typeId, summary: v.summary, description: v.description }));
        else localStorage.removeItem(DRAFT);
      } catch {
        /* full */
      }
  }, [v.summary, v.description, v.typeId, pid]);
  if (!p)
    return (
      <Dialog title={t('Create')} onClose={() => done()}>
        <Note>{t('There is no project you can add to yet. Make one first, or ask to be added to one.')}</Note>
      </Dialog>
    );
  const swap = (id) => {
    const q = S.projects.get(id);
    setPid(id);
    put({
      typeId: (q.types.find((x) => x.name === type?.name) || typeFor(q))?.id,
      sprintId: null,
      parentId: null,
      components: [],
      releases: [],
      fields: Object.fromEntries(Object.entries(v.fields).filter(([k]) => S.fields.some((f) => f.id === Number(k)))),
    });
  };
  const lv = type?.level ?? 0;
  const desc = v.description || (type?.template && !v.touched ? type.template : '');
  const f = (x) => put({ fields: { ...v.fields, ...x } });
  const go = async () => {
    if (!read.summary) return toast(t('Give it a title first.'), { bad: true });
    setBusy(true);
    const x = read.set;
    const body = {
      projectId: p.id,
      typeId: x.typeId || type.id,
      summary: read.summary,
      description: ed.current?.html() ?? desc,
      assigneeId: x.assigneeId ?? v.assigneeId,
      priority: x.priority ?? v.priority,
      due: x.due ?? v.due,
      start: v.start,
      labels: [...v.labels, ...(x.labels || [])],
      components: v.components,
      releases: v.releases,
      parentId: v.parentId,
      teamId: v.teamId,
      fields: Object.fromEntries(Object.entries(v.fields).filter(([, y]) => y != null && y !== '')),
      ...(lv === 0 ? { sprintId: v.sprintId } : {}),
      ...((x.points ?? v.points) !== '' ? { points: Number(x.points ?? v.points) } : {}),
      ...((x.estimate ?? v.estimate) ? { estimate: x.estimate ?? v.estimate } : {}),
      ...(v.statusId ? { statusId: v.statusId } : {}),
    };
    try {
      const i = await api.post('/items', body);
      putItems([i]);
      for (const g of files)
        await fetch(`/api/items/${i.key}/files?name=${encodeURIComponent(g.name)}`, {
          method: 'POST',
          headers: { 'x-sprint': '1', 'content-type': g.type || 'application/octet-stream' },
          body: g,
        }).then(async (r) => {
          if (!r.ok) oops({ code: (await r.json()).error });
        });
      setPref('lastProject', p.id);
      setPref('lastType', { ...pref('lastType', {}), [p.id]: body.typeId });
      localStorage.removeItem(DRAFT);
      toast(t('{key} was made', { key: i.key }), { link: { href: `#/i/${i.key}`, label: t('Open@do') } });
      if (again) {
        setBusy(false);
        setFiles([]);
        ed.current?.clear();
        set((o) => ({
          ...blank(p),
          typeId: body.typeId,
          sprintId: o.sprintId,
          parentId: o.parentId,
          assigneeId: o.assigneeId,
          touched: false,
        }));
      } else done(i);
    } catch (e) {
      oops(e);
      setBusy(false);
    }
    return undefined;
  };
  const parents = lv > 0 ? p.types.some((x) => x.level > lv) : true;
  const drop = (l) => setFiles((o) => [...o, ...l].slice(0, 20));
  return (
    <Dialog
      title={t('Create')}
      width={760}
      class="create"
      onClose={() => done()}
      foot={
        <>
          <Check on={again} onChange={setAgain} label={t('Create another')} />
          <span class="sp" />
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} onClick={go}>
            {t('Create')}
          </Btn>
        </>
      }
    >
      <div
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            go();
          }
        }}
        onPaste={(e) => {
          const l = [...e.clipboardData.files];
          if (l.length && !e.target.closest('.ProseMirror')) {
            e.preventDefault();
            drop(l);
          }
        }}
      >
        {draft && (
          <Note
            end={
              <button
                type="button"
                class="link"
                onClick={() => {
                  set(blank(p));
                  ed.current?.clear();
                  setDraft(false);
                }}
              >
                {t('Start fresh')}
              </button>
            }
          >
            {t('This is what you were writing last time.')}
          </Note>
        )}
        <div class="two">
          <Row label={t('Project')}>
            <Pick value={p.id} options={projectOpts(mine)} onChange={swap} />
          </Row>
          <Row label={t('Type')}>
            <Pick value={type?.id} options={typeOpts(p, (l) => l >= 0 || from.parentId)} onChange={(x) => put({ typeId: x })} />
          </Row>
        </div>
        <Row label={t('Title')} need id="new-title">
          <div class="titlebox">
            <input
              id="new-title"
              autofocus
              class="inp big"
              value={v.summary}
              dir="auto"
              maxLength={255}
              placeholder={t('What needs to be done?')}
              onInput={(e) => put({ summary: e.currentTarget.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.isComposing && !(e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  go();
                }
              }}
            />
            <Speak onText={(s) => put({ summary: `${v.summary} ${s}`.trim() })} />
          </div>
          <Said said={read.said} onDrop={() => setPlain(true)} />
        </Row>
        {alike?.items?.length > 0 && (
          <div class="alike">
            <h4>{t('Already here?')}</h4>
            {alike.items.slice(0, 3).map((i) => (
              <Line key={i.id} i={i} onClick={() => window.open(`#/i/${i.key}`, '_blank')} face={false} />
            ))}
          </div>
        )}
        <Row label={t('Description')}>
          <Editor
            key={`${p.id}-${type?.id}-${v.touched ? 1 : type?.id}`}
            api={ed}
            value={desc}
            projectId={p.id}
            onChange={(h) => put({ description: h, touched: true })}
            placeholder={t('Add the details. Type / for headings, lists and tables, @ to mention someone.')}
            min={92}
          />
        </Row>
        <div class="two">
          <Row label={t('Assignee')}>
            <UserPick value={read.set.assigneeId ?? v.assigneeId} projectId={p.id} onChange={(x) => put({ assigneeId: x })} />
          </Row>
          <Row label={t('Priority')}>
            <Pick value={read.set.priority ?? v.priority} options={priOpts()} onChange={(x) => put({ priority: x })} />
          </Row>
          {lv === 0 && p.kind === 'scrum' && (
            <Row label={t('Sprint')}>
              <Pick value={v.sprintId} options={sprintOpts(p)} onChange={(x) => put({ sprintId: x })} />
            </Row>
          )}
          {parents && (
            <Row label={lv === 0 ? t('Epic') : t('Under')}>
              <Parent p={p} lv={lv} value={v.parentId} onChange={(x) => put({ parentId: x })} />
            </Row>
          )}
          {unitOf(p) === 'points' && lv <= 0 && (
            <Row
              label={t('Story points')}
              help={
                alike?.points && v.points === '' && read.set.points == null ? (
                  <button type="button" class="link" onClick={() => put({ points: alike.points.points })}>
                    {t('Similar items took {n}. Use it', { n: num(alike.points.points) })}
                  </button>
                ) : undefined
              }
            >
              <Input type="number" min="0" step="any" value={read.set.points ?? v.points} onInput={(x) => put({ points: x })} />
            </Row>
          )}
          {unitOf(p) === 'time' && lv <= 0 && (
            <Row label={t('Time estimate')}>
              <Input placeholder={fmtMin(720)} value={read.set.estimate ?? v.estimate} onInput={(x) => put({ estimate: x })} />
            </Row>
          )}
          <Row label={t('Due date')}>
            <DatePick value={read.set.due ?? v.due} onChange={(x) => put({ due: x })} />
          </Row>
          {need.map((x) => (
            <Row key={x.id} label={x.name} need help={x.help} wide={x.kind === 'long'}>
              <FieldInput f={x} value={v.fields[x.id]} projectId={p.id} onChange={(y) => f({ [x.id]: y })} />
            </Row>
          ))}
          {more && (
            <>
              <Row label={t('Start date')}>
                <DatePick value={v.start} onChange={(x) => put({ start: x })} />
              </Row>
              <Row label={t('Labels')}>
                <Pick
                  multi
                  value={v.labels}
                  options={labelOpts(v.labels)}
                  create={(x) => put({ labels: [...v.labels, x.replace(/\s+/g, '-')] })}
                  onChange={(x) => put({ labels: x })}
                />
              </Row>
              {p.components.length > 0 && (
                <Row label={t('Components')}>
                  <Pick
                    multi
                    value={v.components}
                    options={p.components.map((c) => ({ id: c.id, label: c.name }))}
                    onChange={(x) => put({ components: x })}
                  />
                </Row>
              )}
              {p.releases.length > 0 && (
                <Row label={t('Release')}>
                  <Pick multi value={v.releases} options={releaseOpts(p)} onChange={(x) => put({ releases: x })} />
                </Row>
              )}
              {S.teams.length > 0 && (
                <Row label={t('Team')}>
                  <Pick
                    value={v.teamId}
                    options={[{ id: null, label: t('None') }, ...S.teams.map((x) => ({ id: x.id, label: x.name }))]}
                    onChange={(x) => put({ teamId: x })}
                  />
                </Row>
              )}
              {rest.map((x) => (
                <Row key={x.id} label={x.name} help={x.help} wide={x.kind === 'long'}>
                  <FieldInput f={x} value={v.fields[x.id]} projectId={p.id} onChange={(y) => f({ [x.id]: y })} />
                </Row>
              ))}
            </>
          )}
        </div>
        <div class="chips filesrow">
          {files.map((g, n) => (
            <span class="chip" key={n}>
              <Icon n="paperclip" s={13} />
              <span class="cut">{g.name}</span>
              <small class="mut">{fmtSize(g.size)}</small>
              <button type="button" aria-label={t('Remove')} onClick={() => setFiles(files.filter((_, k) => k !== n))}>
                <Icon n="x" s={13} />
              </button>
            </span>
          ))}
          <Btn small kind="quiet" icon="paperclip" onClick={async () => drop(await chooseFiles())}>
            {t('Attach files')}
          </Btn>
          {!more && (
            <Btn small kind="quiet" icon="sliders-horizontal" onClick={() => setMore(true)}>
              {t('More fields')}
            </Btn>
          )}
        </div>
      </div>
    </Dialog>
  );
}
/** Picks what an item sits under. Epics come from memory, other parents by searching. */
export function Parent({ p, lv, value, onChange, ...rest }) {
  const it = use(() => S.items.get(value));
  const opts = () =>
    lv === 0
      ? [
          { id: null, label: t('No epic') },
          ...epicOpts(p).filter((o) => ty(S.items.get(o.id).typeId).level === 1 || p.types.every((x) => x.level <= 1)),
        ]
      : [
          ...(lv < 0 ? [] : [{ id: null, label: t('None') }]),
          ...[...S.items.values()]
            .filter((i) => i.projectId === p.id && !i.archivedAt && ty(i.typeId)?.level > lv && (lv >= 0 || ty(i.typeId).level === 0))
            .sort((a, b) => b.num - a.num)
            .map((i) => ({
              id: i.id,
              label: i.summary,
              hint: i.key,
              node: <TypeIcon id={i.typeId} tip={false} />,
              words: `${i.key} ${i.summary}`,
            })),
        ];
  return (
    <Pick
      value={value ?? null}
      options={() => {
        const o = opts();
        return it && !o.some((x) => x.id === it.id) ? [{ id: it.id, label: it.summary, hint: it.key }, ...o] : o;
      }}
      onChange={onChange}
      search
      {...rest}
    />
  );
}
/** Speaking instead of typing, where the browser can do it. */
export function Speak({ onText }) {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition,
    [on, set] = useState(false),
    rec = useRef();
  useEffect(() => () => rec.current?.abort(), []);
  if (!R) return null;
  return (
    <Ib
      n={on ? 'square' : 'mic'}
      s={17}
      on={on}
      label={on ? t('Stop') : t('Say it')}
      onClick={() => {
        if (on) return rec.current?.stop();
        const r = new R();
        rec.current = r;
        r.lang = L.lang === 'ar' ? 'ar-EG' : 'en-US';
        r.onresult = (e) => onText([...e.results].map((x) => x[0].transcript).join(' '));
        r.onend = () => set(false);
        r.onerror = (e) => {
          set(false);
          if (e.error === 'not-allowed') toast(t('The browser is not allowed to use the microphone.'), { bad: true });
        };
        r.start();
        set(true);
        return undefined;
      }}
    />
  );
}
