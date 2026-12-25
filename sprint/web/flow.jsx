// The workflow editor: statuses as boxes, steps as arrows. Changes stay a draft until they are published.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  api,
  attempt,
  commas,
  cx,
  num,
  plural,
  reboot,
  setQ,
  st,
  t,
  toast,
  use,
  useLocal,
  usePhone,
  useProjectItems,
} from './lib.js';
import { Btn, Dialog, Ib, Icon, Input, Menu, Note, Pick, Pill, Row, Seg, Switch, confirm, prompt, show } from './ui.jsx';
import { RES, priOpts, typeOpts, userOpts } from './bits.jsx';
import { drag } from './dnd.js';
import { useWidth } from './charts.jsx';
import { BOX, placeFlow } from '../shared/flow.js';

const { w: W, h: H } = BOX,
  CATS = () => [
    { id: 'todo', label: t('To do') },
    { id: 'prog', label: t('In progress') },
    { id: 'done', label: t('Finished') },
  ];
export const REQ = {
  assignee: T('Someone assigned'),
  points: T('Story points'),
  time: T('A time estimate'),
  worklog: T('Logged time'),
  due: T('A due date'),
  release: T('A release'),
  component: T('A component'),
  description: T('A description'),
  comment: T('A comment'),
  resolution: T('How it ended'),
  children: T('Everything under it finished'),
  unblocked: T('Nothing blocking it'),
  merged: T('Its pull requests merged'),
  boxes: T('Its check list finished'),
  tests: T('Its tests passed'),
};
const SETS = {
  assignee: T('Assignee'),
  priority: T('Priority'),
  flagged: T('Flag'),
  remaining: T('Time left'),
  resolution: T('How it ended'),
  comment: T('Comment'),
};
const uid = () => `t${Math.random().toString(36).slice(2, 8)}`;

/** Where a straight line from the middle of a box leaves that box. */
const edge = (cx_, cy, tx, ty_) => {
  const dx = tx - cx_,
    dy = ty_ - cy;
  if (!dx && !dy) return [cx_, cy];
  const k = Math.min((W / 2 + 3) / Math.abs(dx || 1e-6), (H / 2 + 3) / Math.abs(dy || 1e-6));
  return [cx_ + dx * k, cy + dy * k];
};
function arrows(doc) {
  const pos = new Map(doc.statuses.map((s) => [s.id, [s.x + W / 2, s.y + H / 2]])),
    seen = new Map(),
    out = [];
  for (const x of doc.transitions)
    for (const f of x.from || []) {
      const a = pos.get(f),
        b = pos.get(x.to);
      if (!a || !b || f === x.to) continue;
      const pair = [f, x.to].sort((m, n) => m - n).join('|'),
        n = seen.get(pair) || 0;
      seen.set(pair, n + 1);
      out.push({ x, f, a, b, pair, n });
    }
  return out.map((e) => {
    const all = seen.get(e.pair),
      dx = e.b[0] - e.a[0],
      dy = e.b[1] - e.a[1],
      len = Math.hypot(dx, dy) || 1,
      side = e.f < e.x.to ? 1 : -1,
      off = all === 1 ? (Math.abs(dy) < 30 && len > W * 2.1 ? 104 * (dx > 0 ? -1 : 1) : 0) : (e.n - (all - 1) / 2) * 52 * side;
    const px = -dy / len,
      py = dx / len,
      c = [(e.a[0] + e.b[0]) / 2 + px * off, (e.a[1] + e.b[1]) / 2 + py * off],
      p = edge(...e.a, ...c),
      q = edge(...e.b, ...c);
    return {
      ...e,
      d: `M${p[0].toFixed(1)} ${p[1].toFixed(1)} Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${q[0].toFixed(1)} ${q[1].toFixed(1)}`,
      mid: [(p[0] + 2 * c[0] + q[0]) / 4, (p[1] + 2 * c[1] + q[1]) / 4],
    };
  });
}
/** Puts the boxes in order: first what is to do, then in progress, then finished, and each by how many steps it is from the start. */
export function tidy(doc, catOf) {
  const far = new Map([[doc.start, 0]]),
    order = ['todo', 'prog', 'done'];
  for (let grew = true, n = 0; grew && n < 40; n++) {
    grew = false;
    for (const x of doc.transitions)
      for (const f of x.from || [])
        if (far.has(f) && !far.has(x.to)) {
          far.set(x.to, far.get(f) + 1);
          grew = true;
        }
  }
  const list = doc.statuses
      .map((s, n) => [s, n])
      .sort(
        ([a, m], [b, n]) =>
          order.indexOf(catOf(a.id)) - order.indexOf(catOf(b.id)) || (far.get(a.id) ?? 99) - (far.get(b.id) ?? 99) || m - n,
      )
      .map(([s]) => s),
    at = placeFlow(
      list.length,
      doc.transitions.some((x) => x.from?.length),
    );
  return { ...doc, statuses: list.map((s, n) => ({ ...s, ...at[n] })) };
}

/** The first empty place for a new box. */
function free(doc) {
  for (let y = 96; ; y += 132)
    for (let x = 42; x < 800; x += 186)
      if (!doc.statuses.some((s) => Math.abs(s.x - x) < W + 14 && Math.abs(s.y - y) < H + 34)) return { x, y };
}

export function Flow({ p }) {
  const q = use(() => Number(S.route.q.w)),
    w = p.workflows.find((x) => x.id === q) || p.workflows[0];
  return <Edit key={w.id} p={p} w={w} />;
}
function Edit({ p, w }) {
  const { items } = useProjectItems(p.id),
    [doc, set0] = useState(() => w.draft || w.doc),
    [sel, setSel] = useState(null),
    [past, setPast] = useState([]),
    [look, setLook] = useLocal('flowlook', 'picture'),
    [wire, setWire] = useState(null),
    [busy, setBusy] = useState(false),
    tm = useRef(),
    phone = usePhone(),
    live = JSON.stringify(w.doc),
    dirty = JSON.stringify(doc) !== live,
    box = useRef(),
    pic = !phone && look === 'picture',
    [all, room] = useWidth();
  const info = (id) => {
    const s = doc.statuses.find((x) => x.id === id),
      r = st(id);
    return { name: s?.name ?? r?.name ?? '?', cat: s?.cat ?? r?.cat ?? 'todo' };
  };
  useEffect(() => () => clearTimeout(tm.current), []);
  useEffect(() => {
    if (sel) box.current?.querySelector('.fnode.on,.flab.on,.fany.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [sel?.id]);
  const keep = (d) => {
    clearTimeout(tm.current);
    tm.current = setTimeout(
      () =>
        api
          .patch(`/projects/${p.id}/workflows/${w.id}`, JSON.stringify(d) === live ? { draft: 'drop' } : { doc: d, draft: true })
          .catch(() => {}),
      700,
    );
  };
  const change = (f, quiet) =>
    set0((d) => {
      const n = f(d);
      if (!quiet) setPast((l) => [...l.slice(-40), d]);
      keep(n);
      return n;
    });
  const undo = () => {
    const d = past.at(-1);
    if (!d) return;
    setPast(past.slice(0, -1));
    set0(d);
    keep(d);
  };
  const one = (id, x) => change((d) => ({ ...d, statuses: d.statuses.map((s) => (s.id === id ? { ...s, ...x } : s)) })),
    step = (id, x) => change((d) => ({ ...d, transitions: d.transitions.map((s) => (s.id === id ? { ...s, ...x } : s)) }));
  const addStatus = async () => {
    const have = doc.statuses.map((s) => info(s.id).name.toLowerCase());
    const name = await prompt(t('Add a status'), { placeholder: t('Waiting for the client'), yes: t('Add') });
    if (!name) return undefined;
    if (have.includes(name.toLowerCase())) return toast(t('Two statuses have the same name.'), { bad: true });
    const old = p.statuses.find((s) => s.name.toLowerCase() === name.toLowerCase()),
      id = old?.id ?? Math.min(0, ...doc.statuses.map((s) => s.id)) - 1;
    const at = free(doc);
    change((d) => ({ ...d, statuses: [...d.statuses, { id, ...at, ...(old ? {} : { name, cat: 'prog' }) }] }));
    return setSel({ k: 's', id });
  };
  const addStep = (from, to) => {
    if (from === to) return;
    const same = doc.transitions.find((x) => x.to === to && x.from?.includes(from));
    if (same) return setSel({ k: 't', id: same.id });
    const id = uid();
    change((d) => ({ ...d, transitions: [...d.transitions, { id, name: info(to).name, from: from == null ? null : [from], to }] }));
    return setSel({ k: 't', id });
  };
  const dropStatus = (id) => {
    if (doc.statuses.length < 2) return toast(t('A workflow needs at least one status.'), { bad: true });
    change((d) => {
      const left = d.statuses
        .filter((s) => s.id !== id)
        .map((s) => (s.approval && (s.approval.yes === id || s.approval.no === id) ? { ...s, approval: undefined } : s));
      return {
        ...d,
        start: d.start === id ? left[0].id : d.start,
        statuses: left,
        transitions: d.transitions
          .filter((x) => x.to !== id)
          .map((x) => (x.from ? { ...x, from: x.from.filter((f) => f !== id) } : x))
          .filter((x) => !x.from || x.from.length),
      };
    });
    return setSel(null);
  };
  const dropStep = (id) => {
    change((d) => ({ ...d, transitions: d.transitions.filter((x) => x.id !== id) }));
    setSel(null);
  };
  const mine = useMemo(() => {
      const only = new Set(
        w.types.length
          ? w.types
          : p.types.filter((x) => !p.workflows.some((o) => o.id !== w.id && o.types.includes(x.id))).map((x) => x.id),
      );
      return items.filter((i) => only.has(i.typeId));
    }, [items, w, p]),
    count = (id) => mine.filter((i) => i.statusId === id).length;
  const publish = async () => {
    const now = new Set(doc.statuses.map((s) => s.id)),
      gone = w.doc.statuses.filter((s) => !now.has(s.id) && count(s.id) > 0);
    let replace = {};
    if (gone.length) {
      replace = await show((done) => <Replace gone={gone.map((s) => ({ ...s, n: count(s.id) }))} doc={doc} info={info} done={done} />);
      if (!replace) return;
    }
    setBusy(true);
    clearTimeout(tm.current);
    const statuses = doc.statuses.filter((s) => s.name !== undefined || s.cat !== undefined).map((s) => ({ id: s.id, ...info(s.id) }));
    const clean = { ...doc, statuses: doc.statuses.map(({ name, cat, ...s }) => s) };
    const r = await attempt(() => api.patch(`/projects/${p.id}/workflows/${w.id}`, { doc: clean, statuses, replace }));
    setBusy(false);
    if (r) {
      await reboot();
      const f = S.projects.get(p.id).workflows.find((x) => x.id === w.id);
      set0(f.doc);
      setPast([]);
      setSel(null);
      toast(t('The new workflow is live'));
    }
  };
  const live_ = useRef(1);
  const lift = (e, s) => {
    const x0 = s.x,
      y0 = s.y,
      before = doc,
      z = live_.current;
    let last = null;
    drag(e, {
      free: true,
      handle: true,
      slop: 3,
      move: (_x, _y, dx, dy) => {
        last = { x: Math.max(12, Math.round((x0 + dx / z) / 6) * 6), y: Math.max(48, Math.round((y0 + dy / z) / 6) * 6) };
        set0((d) => ({ ...d, statuses: d.statuses.map((y) => (y.id === s.id ? { ...y, ...last } : y)) }));
      },
      drop: () => {
        setPast((l) => [...l, before]);
        set0((d) => {
          keep(d);
          return d;
        });
      },
      end: () => {},
    });
  };
  const pull = (e, s) => {
    e.stopPropagation();
    const r = box.current.getBoundingClientRect(),
      z = live_.current,
      at = (x, y) => [(x - r.left + box.current.scrollLeft) / z, (y - r.top + box.current.scrollTop) / z];
    drag(e, {
      free: true,
      handle: true,
      slop: 2,
      move: (x, y) => setWire({ a: [s.x + W, s.y + H / 2], b: at(x, y) }),
      drop: ({ x, y }) => {
        const to = document.elementFromPoint(x, y)?.closest('.fnode');
        if (to) addStep(s.id, Number(to.dataset.id));
      },
      end: () => setWire(null),
    });
  };
  const cur =
      sel?.k === 's' ? doc.statuses.find((s) => s.id === sel.id) : sel?.k === 't' ? doc.transitions.find((x) => x.id === sel.id) : null,
    form =
      cur &&
      (sel.k === 's' ? (
        <StatusForm key={cur.id} s={cur} {...{ doc, info, one, change, dropStatus, setSel, addStep, n: count(cur.id) }} />
      ) : (
        <StepForm key={cur.id} x={cur} {...{ doc, info, step, dropStep, p }} />
      )),
    title = cur && (sel.k === 's' ? t('Status') : t('Step'));
  const lines = pic ? arrows(doc) : [],
    wide = Math.max(...doc.statuses.map((s) => s.x + W + 44)),
    tall = Math.max(...doc.statuses.map((s) => s.y + H + 60)),
    zoom = room ? Math.max(0.68, Math.min(1, (room - 4) / wide)) : 1;
  live_.current = zoom;
  const key = (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel && !e.target.closest('input,textarea')) {
      e.preventDefault();
      sel.k === 's' ? dropStatus(sel.id) : dropStep(sel.id);
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      undo();
    }
  };
  return (
    <section class="flow" onKeyDown={key}>
      <header class="phead">
        <div>
          <h2>{t('Workflow')}</h2>
          <p>{t('The statuses an item goes through, and the steps between them.')}</p>
        </div>
      </header>
      <div class="flex mb">
        {p.workflows.length > 1 && (
          <Pick value={w.id} options={p.workflows.map((x) => ({ id: x.id, label: x.name }))} onChange={(id) => setQ({ w: id })} />
        )}
        <Pick
          multi
          value={w.types}
          placeholder={p.workflows.length > 1 ? t('All other types') : t('All types')}
          options={typeOpts(p)}
          onChange={async (types) => {
            if (await attempt(() => api.patch(`/projects/${p.id}/workflows/${w.id}`, { doc: w.doc, types }), t('Saved'))) reboot();
          }}
          show={(c) => (
            <span class="cut">
              {t('For: {types}', {
                types: c.length ? commas(c.map((x) => x.label)) : p.workflows.length > 1 ? t('All other types') : t('All types'),
              })}
            </span>
          )}
        />
        <Menu
          button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
          items={[
            {
              icon: 'plus',
              label: t('Another workflow'),
              about: t('For types that go through other steps, like bugs'),
              onClick: async () => {
                const name = await prompt(t('Another workflow'), {
                  placeholder: t('Bug workflow'),
                  yes: t('Create'),
                  text: t('It starts as a copy of this one. Then choose the types it is for.'),
                });
                if (!name) return;
                const r = await attempt(() => api.post(`/projects/${p.id}/workflows`, { name, types: [], doc: w.doc }));
                if (r) {
                  await reboot();
                  setQ({ w: r.id });
                }
              },
            },
            {
              icon: 'pencil',
              label: t('Rename'),
              onClick: async () => {
                const name = await prompt(t('Rename'), { value: w.name });
                if (name && (await attempt(() => api.patch(`/projects/${p.id}/workflows/${w.id}`, { doc: w.doc, name })))) reboot();
              },
            },
            p.workflows.length > 1 && {
              icon: 'trash-2',
              bad: true,
              label: t('Delete this workflow'),
              onClick: async () => {
                if (
                  (await confirm(
                    t('Delete the workflow "{name}"?', { name: w.name }),
                    t('Its types go back to the other workflow.'),
                    t('Delete'),
                    { bad: true },
                  )) &&
                  (await attempt(() => api.del(`/projects/${p.id}/workflows/${w.id}`)))
                ) {
                  await reboot();
                  setQ({ w: null });
                }
              },
            },
          ]}
        />
        <span class="sp" />
        {past.length > 0 && <Btn icon="undo-2" label={t('Undo')} onClick={undo} />}
        {pic && (
          <Btn icon="layout-dashboard" onClick={() => change((d) => tidy(d, (id) => info(id).cat))}>
            {t('Tidy up')}
          </Btn>
        )}
        {!phone && (
          <Seg
            value={look}
            options={[
              { id: 'picture', label: t('Picture') },
              { id: 'list', label: t('List') },
            ]}
            onChange={setLook}
          />
        )}
        <Btn icon="plus" onClick={addStatus}>
          {t('Add a status')}
        </Btn>
        {dirty && (
          <>
            <Btn
              onClick={async () => {
                if (
                  await confirm(t('Throw away the draft?'), t('The workflow goes back to what the team uses now.'), t('Throw away'), {
                    bad: true,
                  })
                ) {
                  set0(w.doc);
                  setPast([]);
                  setSel(null);
                  keep(w.doc);
                }
              }}
            >
              {t('Throw away')}
            </Btn>
            <Btn kind="hot" busy={busy} onClick={publish}>
              {t('Publish')}
            </Btn>
          </>
        )}
      </div>
      {dirty && <Note icon="pencil-ruler">{t('This is a draft. The team keeps working with the old one until you publish.')}</Note>}
      <div ref={all} class={cx('flowcols', cur && !phone && 'two_')}>
        {pic ? (
          <div
            class="fcan"
            ref={box}
            dir="ltr"
            onPointerDown={(e) => {
              if (!e.target.closest('.fnode,.flab,.fany')) setSel(null);
            }}
          >
            <div style={{ width: wide * zoom, height: tall * zoom }}>
              <div class="fin" style={{ width: wide, height: tall, transform: zoom < 1 ? `scale(${zoom})` : undefined }}>
                <svg class="wires" width={wide} height={tall} aria-hidden="true">
                  <defs>
                    {['a', 'b'].map((k) => (
                      <marker
                        key={k}
                        id={`arr${k}`}
                        class={k}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="7.5"
                        markerHeight="7.5"
                        orient="auto-start-reverse"
                      >
                        <path d="M1 1 9 5 1 9z" />
                      </marker>
                    ))}
                  </defs>
                  {lines.map((l) => {
                    const on = sel?.k === 't' ? sel.id === l.x.id : sel?.k === 's' && (l.f === sel.id || l.x.to === sel.id);
                    return (
                      <g key={`${l.x.id}-${l.f}`} class={cx('fline', on && 'on')} onClick={() => setSel({ k: 't', id: l.x.id })}>
                        <path class="hit" d={l.d} />
                        <path d={l.d} marker-end={`url(#arr${on ? 'b' : 'a'})`} />
                      </g>
                    );
                  })}
                  {wire && <path class="fwire" d={`M${wire.a.join(' ')} L${wire.b.join(' ')}`} />}
                  {doc.transitions
                    .filter((x) => !x.from)
                    .map((x) => {
                      const s = doc.statuses.find((y) => y.id === x.to);
                      return s && <path key={x.id} class="fstub" d={`M${s.x + W / 2} ${s.y - 14}V${s.y - 3}`} marker-end="url(#arra)" />;
                    })}
                </svg>
                {lines.map((l) => (
                  <button
                    type="button"
                    key={`${l.x.id}-${l.f}`}
                    class={cx('flab', sel?.k === 't' && sel.id === l.x.id && 'on')}
                    style={{ left: l.mid[0], top: l.mid[1] }}
                    onClick={() => setSel({ k: 't', id: l.x.id })}
                  >
                    {Rule(l.x) && <Icon n="shield-check" s={12} />}
                    <span class="cut">{l.x.name}</span>
                  </button>
                ))}
                {doc.transitions
                  .filter((x) => !x.from)
                  .map((x) => {
                    const s = doc.statuses.find((y) => y.id === x.to);
                    return (
                      s && (
                        <button
                          type="button"
                          key={x.id}
                          class={cx('fany', sel?.k === 't' && sel.id === x.id && 'on')}
                          style={{ left: s.x + W / 2, top: s.y - 25 }}
                          onClick={() => setSel({ k: 't', id: x.id })}
                        >
                          {Rule(x) && <Icon n="shield-check" s={12} />}
                          {t('From any status')}
                        </button>
                      )
                    );
                  })}
                {doc.statuses.map((s) => {
                  const i = info(s.id);
                  return (
                    <div
                      key={s.id}
                      data-id={s.id}
                      role="button"
                      tabIndex={0}
                      class={cx('fnode', i.cat, sel?.k === 's' && sel.id === s.id && 'on')}
                      style={{ left: s.x, top: s.y, width: W, height: H }}
                      onPointerDown={(e) => {
                        if (!e.target.closest('.fdot')) lift(e, s);
                      }}
                      onClick={() => setSel({ k: 's', id: s.id })}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') setSel({ k: 's', id: s.id });
                      }}
                    >
                      {doc.start === s.id && (
                        <span class="fstart" data-tip={t('New items start here')}>
                          <Icon n="play" s={11} w={2.6} />
                        </span>
                      )}
                      <span class="cut" dir="auto">
                        {i.name}
                      </span>
                      {s.approval && <Icon n="stamp" s={15} />}
                      <i class="fdot" data-tip={t('Drag to another status to add a step')} onPointerDown={(e) => pull(e, s)} />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div class="flist">
            {doc.statuses.map((s) => {
              const i = info(s.id),
                outs = doc.transitions.filter((x) => (x.from ? x.from.includes(s.id) : x.to !== s.id));
              return (
                <div class={cx('flrow', sel?.k === 's' && sel.id === s.id && 'on')} key={s.id}>
                  <button type="button" class="flname" onClick={() => setSel({ k: 's', id: s.id })}>
                    <Pill tone={i.cat}>{i.name}</Pill>
                    {doc.start === s.id && <small class="mut">{t('New items start here')}</small>}
                    {s.approval && (
                      <small class="mut flex">
                        <Icon n="stamp" s={14} />
                        {t('Needs approval')}
                      </small>
                    )}
                    <span class="sp" />
                    <small class="mut">{plural(count(s.id), 'item', 'items')}</small>
                  </button>
                  <div class="chips">
                    {outs.map((x) => (
                      <button type="button" key={x.id} class="chip" onClick={() => setSel({ k: 't', id: x.id })}>
                        {Rule(x) && <Icon n="shield-check" s={13} />}
                        {x.name !== info(x.to).name && x.name}
                        <Icon n="arrow-right" s={13} />
                        {info(x.to).name}
                      </button>
                    ))}
                    <Pick
                      small
                      value={null}
                      placeholder={t('Add a step')}
                      icon="plus"
                      options={doc.statuses
                        .filter((y) => y.id !== s.id && !outs.some((x) => x.to === y.id))
                        .map((y) => ({ id: y.id, label: info(y.id).name }))}
                      onChange={(to) => addStep(s.id, to)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {form &&
          (phone ? (
            <Dialog
              title={title}
              onClose={() => setSel(null)}
              foot={
                <Btn kind="hot" onClick={() => setSel(null)}>
                  {t('Done@do')}
                </Btn>
              }
            >
              {form}
            </Dialog>
          ) : (
            <aside class="rside">
              <h3>
                {title}
                <span class="sp" />
                <Ib n="x" s={16} label={t('Close')} onClick={() => setSel(null)} />
              </h3>
              {form}
            </aside>
          ))}
      </div>
      {pic && !cur && (
        <p class="help">
          {t('Drag a box to move it. Drag its small circle to another box to add a step. Click a box or an arrow to change it.')}
        </p>
      )}
    </section>
  );
}
const Rule = (x) => {
  const w = x.rules?.who;
  return !!(x.rules?.require?.length || x.rules?.set?.length || w?.roles?.length || w?.users?.length || w?.assignee || w?.reporter);
};
function StatusForm({ s, doc, info, one, change, dropStatus, setSel, addStep, n }) {
  const i = info(s.id),
    a = s.approval,
    ap = (x) => one(s.id, { approval: { ...a, ...x } }),
    others = doc.statuses.filter((y) => y.id !== s.id).map((y) => ({ id: y.id, label: info(y.id).name })),
    out = doc.transitions.filter((x) => x.from?.includes(s.id)),
    into = doc.transitions.filter((x) => x.to === s.id);
  const who = a
    ? [...(a.lead ? ['lead'] : []), ...(a.reporter ? ['reporter'] : []), ...(a.teams || []).map((x) => `team:${x}`), ...(a.users || [])]
    : [];
  return (
    <>
      <Row label={t('Name')}>
        <Input value={i.name} onInput={(name) => one(s.id, { name })} dir="auto" />
      </Row>
      <Row label={t('Group')} help={t('Reports, sprints and boards count by it.')}>
        <Seg value={i.cat} options={CATS()} onChange={(c) => one(s.id, { cat: c })} />
      </Row>
      <Row>
        <Switch
          on={doc.start === s.id}
          disabled={doc.start === s.id}
          label={t('New items start here')}
          onChange={() => change((d) => ({ ...d, start: s.id }))}
        />
      </Row>
      <Row>
        <Switch
          on={!!a}
          disabled={!others.length}
          label={t('Needs approval here')}
          about={t('The item waits in this status until the people you name answer.')}
          onChange={(on) =>
            one(s.id, {
              approval: on
                ? {
                    lead: true,
                    users: [],
                    teams: [],
                    need: 0,
                    yes: others.find((o) => info(o.id).cat !== 'todo')?.id ?? others[0].id,
                    no: others.find((o) => info(o.id).cat === 'todo')?.id ?? others[0].id,
                  }
                : undefined,
            })
          }
        />
      </Row>
      {a && (
        <div class="nestbox">
          <Row label={t('Who approves')}>
            <Pick
              multi
              search
              value={who}
              placeholder={t('Choose who')}
              options={[
                { id: 'lead', label: t('Project lead') },
                { id: 'reporter', label: t('Reporter') },
                ...S.teams.map((x) => ({ id: `team:${x.id}`, label: t('Team {name}', { name: x.name }) })),
                ...userOpts(null, false),
              ]}
              onChange={(l) =>
                ap({
                  lead: l.includes('lead'),
                  reporter: l.includes('reporter'),
                  teams: l.filter((x) => String(x).startsWith('team:')).map((x) => Number(x.slice(5))),
                  users: l.filter((x) => typeof x === 'number'),
                })
              }
            />
          </Row>
          <Row label={t('How many have to say yes')}>
            <Pick
              value={a.need || 0}
              options={[{ id: 0, label: t('All of them') }, ...[1, 2, 3, 4, 5].map((k) => ({ id: k, label: num(k) }))]}
              onChange={(need) => ap({ need })}
            />
          </Row>
          <div class="two">
            <Row label={t('When approved')}>
              <Pick value={a.yes} options={others} onChange={(yes) => ap({ yes })} />
            </Row>
            <Row label={t('When declined')}>
              <Pick value={a.no} options={others} onChange={(no) => ap({ no })} />
            </Row>
          </div>
        </div>
      )}
      {(out.length > 0 || into.length > 0) && (
        <Row label={t('Steps')}>
          <div class="chips">
            {[...into.map((x) => [x, 'in']), ...out.map((x) => [x, 'out'])].map(([x, k]) => (
              <button type="button" class="chip" key={`${x.id}${k}`} onClick={() => setSel({ k: 't', id: x.id })}>
                {k === 'in' ? (
                  <>
                    <Icon n="arrow-right" s={13} />
                    {x.name}
                  </>
                ) : (
                  <>
                    {x.name}
                    <Icon n="arrow-right" s={13} />
                    {info(x.to).name}
                  </>
                )}
              </button>
            ))}
          </div>
        </Row>
      )}
      <Row label={t('Add a step to')}>
        <Pick value={null} placeholder={t('Choose a status')} options={others} onChange={(to) => addStep(s.id, to)} />
      </Row>
      <p class="help">{n ? t('{n} are in this status now.', { n: plural(n, 'item', 'items') }) : t('Nothing is in this status now.')}</p>
      <Btn small kind="bad" icon="trash-2" onClick={() => dropStatus(s.id)}>
        {t('Remove the status')}
      </Btn>
    </>
  );
}
function StepForm({ x, doc, info, step, dropStep, p }) {
  const r = x.rules || {},
    rules = (y) => {
      const n = { ...r, ...y };
      for (const k of Object.keys(n)) if (!n[k] || (Array.isArray(n[k]) && !n[k].length)) delete n[k];
      step(x.id, { rules: Object.keys(n).length ? n : undefined });
    };
  const list = doc.statuses.map((s) => ({ id: s.id, label: info(s.id).name })),
    w = r.who || {},
    who = [
      ...(w.roles || []).map((k) => `role:${k}`),
      ...(w.assignee ? ['assignee'] : []),
      ...(w.reporter ? ['reporter'] : []),
      ...(w.users || []),
    ],
    defs = [...S.fields, ...p.fields];
  const val = (y, n) => {
    const put = (value) => rules({ set: r.set.map((z, k) => (k === n ? { ...z, value } : z)) });
    switch (y.field) {
      case 'assignee':
        return (
          <Pick
            search
            value={typeof y.value === 'number' ? y.value : y.value}
            options={[
              { id: 'me', label: t('Whoever takes the step') },
              { id: 'reporter', label: t('Reporter') },
              { id: 'lead', label: t('Project lead') },
              { id: 'none', label: t('Nobody') },
              ...userOpts(p.id, false),
            ]}
            onChange={put}
          />
        );
      case 'priority':
        return <Pick value={Number(y.value)} options={priOpts()} onChange={put} />;
      case 'flagged':
        return (
          <Pick
            value={!!y.value}
            options={[
              { id: true, label: t('Flag it') },
              { id: false, label: t('Remove the flag') },
            ]}
            onChange={put}
          />
        );
      case 'remaining':
        return <span class="mut">{t('Becomes 0')}</span>;
      case 'resolution':
        return <Pick value={y.value} options={RES.map((z) => ({ id: z, label: t(z) }))} onChange={put} />;
      default:
        return <Input value={y.value} onInput={put} dir="auto" />;
    }
  };
  const first = { assignee: 'me', priority: 2, flagged: false, remaining: 0, resolution: 'Done', comment: '' };
  return (
    <>
      <Row label={t('Name of the step')} help={t('People see it on the button.')}>
        <Input value={x.name} onInput={(name) => step(x.id, { name })} dir="auto" />
      </Row>
      <Row label={t('From')}>
        <Pick
          multi
          value={x.from || []}
          placeholder={t('Any status')}
          options={list.filter((o) => o.id !== x.to)}
          onChange={(from) => step(x.id, { from: from.length ? from : null })}
          clear={t('From any status')}
        />
      </Row>
      <Row label={t('To')}>
        <Pick value={x.to} options={list} onChange={(to) => step(x.id, { to, from: x.from ? x.from.filter((f) => f !== to) : null })} />
      </Row>
      <Row label={t('Who can take it')}>
        <Pick
          multi
          search
          value={who}
          placeholder={t('Anyone who can move items')}
          options={[
            { id: 'assignee', label: t('Assignee') },
            { id: 'reporter', label: t('Reporter') },
            { id: 'role:admin', label: t('Project admins') },
            { id: 'role:member', label: t('Members') },
            ...userOpts(p.id, false),
          ]}
          onChange={(l) =>
            rules({
              who: l.length
                ? {
                    roles: l.filter((k) => String(k).startsWith('role:')).map((k) => k.slice(5)),
                    assignee: l.includes('assignee'),
                    reporter: l.includes('reporter'),
                    users: l.filter((k) => typeof k === 'number'),
                  }
                : undefined,
            })
          }
        />
      </Row>
      <Row label={t('What it needs first')} help={t('If something is missing, the person is asked for it during the step.')}>
        <Pick
          multi
          value={r.require || []}
          placeholder={t('Nothing')}
          options={[
            ...Object.entries(REQ).map(([id, l]) => ({ id, label: t(l) })),
            ...defs.map((f) => ({ id: `field:${f.id}`, label: f.name })),
          ]}
          onChange={(require) => rules({ require })}
        />
      </Row>
      <Row label={t('What changes by itself')}>
        {(r.set || []).map((y, n) => (
          <div class="setline" key={n}>
            <Pick
              value={y.field}
              options={Object.entries(SETS).map(([id, l]) => ({ id, label: t(l) }))}
              onChange={(f) => rules({ set: r.set.map((z, k) => (k === n ? { field: f, value: first[f] } : z)) })}
            />
            {val(y, n)}
            <Ib n="x" s={15} label={t('Remove')} onClick={() => rules({ set: r.set.filter((_, k) => k !== n) })} />
          </div>
        ))}
        <Btn small icon="plus" onClick={() => rules({ set: [...(r.set || []), { field: 'assignee', value: 'me' }] })}>
          {t('Add a change')}
        </Btn>
      </Row>
      <Btn small kind="bad" icon="trash-2" onClick={() => dropStep(x.id)}>
        {t('Remove the step')}
      </Btn>
    </>
  );
}
function Replace({ gone, doc, info, done }) {
  const opts = doc.statuses.map((s) => ({ id: s.id, label: info(s.id).name })),
    near = (id) => doc.statuses.find((s) => info(s.id).cat === st(id)?.cat)?.id ?? doc.start,
    [v, set] = useState(Object.fromEntries(gone.map((g) => [g.id, near(g.id)])));
  return (
    <Dialog
      title={t('Some items need a new status')}
      width={520}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind="hot" onClick={() => done(v)}>
            {t('Publish')}
          </Btn>
        </>
      }
    >
      <p class="say">{t('These statuses are not in the new workflow. Choose where their items go.')}</p>
      {gone.map((g) => (
        <Row key={g.id} label={t('{n} in {status}', { n: plural(g.n, 'item', 'items'), status: st(g.id)?.name })}>
          <Pick value={v[g.id]} options={opts} onChange={(x) => set({ ...v, [g.id]: x })} />
        </Row>
      ))}
    </Dialog>
  );
}
