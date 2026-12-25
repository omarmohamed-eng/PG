// The calendar of a project: what is due on which day, with the sprints and the releases around it.
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  cat,
  cx,
  fmtDay,
  fmtMonth,
  fmtRange,
  fmtWeekday,
  go,
  num,
  openItem,
  t,
  toast,
  today,
  ty,
  useLocal,
  usePhone,
  usePref,
  useProjectItems,
} from './lib.js';
import { Avatar, Bones, Btn, Drop, Empty, Ib, Icon, Menu, Oops, Seg, hue } from './ui.jsx';
import { Line, TypeIcon, can, epicOf, lateItem, save } from './bits.jsx';
import { FilterBar, useFilter } from './filter.jsx';
import { create } from './create.jsx';
import { drag } from './dnd.js';
import { addDays, daysBetween, dow } from '../shared/dates.js';

const LINE = 27,
  HEAD = 32;
const weekStart = (d) => addDays(d, -((dow(d) - (S.settings.weekStart ?? 0) + 7) % 7));
/** Puts things that last several days on lines of one week, so that none lies over another. */
function lay(days, events) {
  const a = days[0],
    z = days[6],
    lines = [];
  return events
    .filter((e) => e.from <= z && e.to >= a)
    .map((e) => {
      const c0 = Math.max(0, daysBetween(a, e.from)),
        c1 = Math.min(6, daysBetween(a, e.to));
      let n = lines.findIndex((l) => l.every(([p, q]) => q < c0 || p > c1));
      if (n < 0) n = lines.push([]) - 1;
      lines[n].push([c0, c1]);
      return { ...e, c0, c1, n, starts: e.from >= a, ends: e.to <= z };
    });
}
export function Calendar({ p }) {
  const { items, ready, err } = useProjectItems(p.id),
    x = useFilter(`cal${p.id}`, p, null),
    [mode, setMode] = usePref('calmode', 'month'),
    [spans, setSpans] = usePref('calspans', false),
    [side, setSide] = useLocal('calside', false),
    [at, setAt] = useState(today()),
    [h, setH] = useState(700),
    box = useRef(),
    phone = usePhone();
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return undefined;
    const f = () => setH(el.clientHeight);
    f();
    const o = new ResizeObserver(f);
    o.observe(el);
    return () => o.disconnect();
  }, [ready, phone]);
  const list = useMemo(() => items.filter((i) => (ty(i.typeId)?.level ?? 0) >= 0 && x.test(i)), [items, x.test]),
    dated = list.filter((i) => i.due),
    free = list.filter((i) => !i.due && cat(i) !== 'done' && ty(i.typeId)?.level === 0);
  const days = useMemo(() => {
    if (mode === 'week') {
      const a = weekStart(at);
      return Array.from({ length: 7 }, (_, k) => addDays(a, k));
    }
    const first = `${at.slice(0, 7)}-01`,
      a = weekStart(first),
      n = Math.ceil((daysBetween(a, first) + new Date(Date.UTC(+at.slice(0, 4), +at.slice(5, 7), 0)).getUTCDate()) / 7) * 7;
    return Array.from({ length: n }, (_, k) => addDays(a, k));
  }, [mode, at.slice(0, 7), mode === 'week' ? at : 0]);
  const events = useMemo(
    () => [
      ...p.sprints.filter((s) => s.start && s.end).map((s) => ({ key: `s${s.id}`, kind: 'sprint', from: s.start, to: s.end, s })),
      ...p.releases
        .filter((r) => r.date && r.status !== 'archived')
        .map((r) => ({ key: `r${r.id}`, kind: 'release', from: r.date, to: r.date, r })),
      ...dated
        .map((i) => ({ key: i.id, kind: 'item', from: spans && i.start && i.start <= i.due ? i.start : i.due, to: i.due, i }))
        .sort(
          (a, b) =>
            (spans ? daysBetween(b.from, b.to) - daysBetween(a.from, a.to) : 0) ||
            (cat(a.i) === 'done') - (cat(b.i) === 'done') ||
            a.i.priority - b.i.priority ||
            a.i.rank - b.i.rank,
        ),
    ],
    [p, dated, spans],
  );
  if (err) return <Oops e={err} />;
  const move = (n) => {
    if (mode === 'week') return setAt(addDays(at, 7 * n));
    const d = new Date(Date.UTC(+at.slice(0, 4), +at.slice(5, 7) - 1 + n, 1));
    return setAt(d.toISOString().slice(0, 10));
  };
  const off = S.settings.weekend || [5, 6],
    now = today();
  const put = (i, day, from) => {
    const n = from ? daysBetween(from, day) : 0,
      due = from ? addDays(i.due, n) : day;
    if (due === i.due) return;
    const was = { due: i.due, start: i.start },
      d = { due, ...(i.start && i.due ? { start: addDays(i.start, daysBetween(i.due, due)) } : {}) };
    save(i, d).then((r) => r && toast(t('{key} is due on {day}', { key: i.key, day: fmtDay(due) }), { undo: () => save(r, was) }));
  };
  const lift = (e, i, el) =>
    can(i, 'edit') &&
    drag(e, {
      el,
      ids: [i.id],
      zone: '.cday',
      item: '.none',
      loose: true,
      handle: true,
      drop: (z) => {
        const from = i.due && document.elementsFromPoint(e.clientX, e.clientY).find((y) => y.classList?.contains('cday'))?.dataset.day;
        put(i, z.dataset.day, from);
      },
    });
  const Chip = ({ e, big }) => {
    const i = e.i,
      ep = epicOf(i);
    return (
      <button
        type="button"
        class={cx('cchip', cat(i) === 'done' && 'x', lateItem(i) && 'late', !e.starts && 'more-l', !e.ends && 'more-r')}
        style={{ '--c': ep ? hue(ep.color) : ty(i.typeId)?.color }}
        onPointerDown={(v) => lift(v, i, v.currentTarget)}
        onClick={() => openItem(i.key)}
        data-id={i.id}
        data-tip={`${i.key} ${i.summary}`}
      >
        <TypeIcon id={i.typeId} s={15} tip={false} />
        {big && <b>{i.key}</b>}
        <span class="cut" dir="auto">
          {i.summary}
        </span>
        {(big || !phone) && i.assigneeId && <Avatar id={i.assigneeId} size={18} tip={false} />}
      </button>
    );
  };
  const Ev = ({ e, big }) =>
    e.kind === 'sprint' ? (
      <button
        type="button"
        class={cx('csprint', e.s.state, !e.starts && 'more-l', !e.ends && 'more-r')}
        onClick={() => go(e.s.state === 'future' ? `/p/${p.key}/backlog` : `/p/${p.key}/reports/sprint?s=${e.s.id}`)}
      >
        <Icon n="repeat" s={13} />
        <span class="cut">{e.s.name}</span>
      </button>
    ) : e.kind === 'release' ? (
      <button type="button" class={cx('crel', e.r.status)} onClick={() => go(`/p/${p.key}/reports/release?release=${e.r.id}`)}>
        <Icon n="package" s={14} />
        <span class="cut">{e.r.name}</span>
      </button>
    ) : (
      <Chip e={e} big={big} />
    );
  const Full = ({ day }) => (
    <div class="cfull">
      <h4>
        {fmtWeekday(day, 'long')} {fmtDay(day)}
      </h4>
      {events
        .filter((e) => e.from <= day && e.to >= day)
        .map((e) => (
          <Ev key={e.key} e={{ ...e, starts: true, ends: true }} big />
        ))}
    </div>
  );
  const title = mode === 'week' ? fmtRange(days[0], days[6]) : fmtMonth(`${at.slice(0, 7)}-01`),
    add = (day) => create({ projectId: p.id, due: day }),
    weeks = Array.from({ length: days.length / 7 }, (_, k) => days.slice(k * 7, k * 7 + 7)),
    room = Math.max(2, Math.floor((h / weeks.length - HEAD - 4) / LINE));
  const nav = (
    <>
      <Btn onClick={() => setAt(now)}>{t('Today')}</Btn>
      <span class="calnav">
        <Ib n="chevron-left" label={mode === 'week' ? t('Week before') : t('Month before')} onClick={() => move(-1)} />
        <b>{title}</b>
        <Ib n="chevron-right" label={mode === 'week' ? t('Week after') : t('Month after')} onClick={() => move(1)} />
      </span>
    </>
  );
  return (
    <>
      <FilterBar p={p} x={x} placeholder={t('Search calendar')}>
        {nav}
        <Seg
          value={mode}
          options={[
            { id: 'month', label: t('Month') },
            { id: 'week', label: t('Week') },
          ]}
          onChange={setMode}
          label={t('Show')}
        />
        <Menu
          align="end"
          button={(b) => <Ib n="sliders-horizontal" label={t('What it shows')} {...b} />}
          items={[
            { label: t('Only the due date'), on: !spans, onClick: () => setSpans(false) },
            { label: t('From the start date to the due date'), on: spans, onClick: () => setSpans(true) },
          ]}
        />
        {!phone && (
          <Btn icon="calendar-off" on={side} aria-label={t('Without a date')} data-tip={t('Without a date')} onClick={() => setSide(!side)}>
            {num(free.length)}
          </Btn>
        )}
      </FilterBar>
      {!ready ? (
        <Bones n={8} h={60} />
      ) : phone ? (
        <Phone {...{ days, at, setAt, events, now, off, add, p, Ev }} />
      ) : (
        <div class="calwrap">
          <div class={cx('cal', `by-${mode}`)}>
            <div class="cheads">
              {days.slice(0, 7).map((d) => (
                <div key={d} class={cx(mode === 'week' && d === now && 'now')}>
                  {fmtWeekday(d, 'short')}
                  {mode === 'week' && <b>{Number(d.slice(8))}</b>}
                </div>
              ))}
            </div>
            <div class="cweeks" ref={box}>
              {weeks.map((w) => {
                const l = lay(w, events),
                  all = Math.max(0, ...l.map((e) => e.n + 1)),
                  max = mode === 'week' ? 99 : all <= room ? all : room - 1;
                return (
                  <div
                    class="cweek"
                    key={w[0]}
                    style={{
                      gridTemplateRows: `${mode === 'week' ? 8 : HEAD}px repeat(${Math.max(1, mode === 'week' ? all : room)},${LINE}px) 1fr`,
                    }}
                  >
                    {w.map((d, k) => (
                      <div
                        key={d}
                        data-day={d}
                        class={cx(
                          'cday',
                          off.includes(dow(d)) && 'off',
                          d === now && 'now',
                          mode === 'month' && d.slice(0, 7) !== at.slice(0, 7) && 'out',
                        )}
                        style={{ gridColumn: k + 1 }}
                        onDblClick={() => p.can.create && add(d)}
                      >
                        {mode === 'month' && (
                          <span class="cn">{d.endsWith('-01') ? fmtDay(d).replace(/ \d{4}$/, '') : Number(d.slice(8))}</span>
                        )}
                        {p.can.create && (
                          <button
                            type="button"
                            class="cadd"
                            aria-label={t('Create an item due on {day}', { day: fmtDay(d) })}
                            data-tip={t('Create')}
                            onClick={() => add(d)}
                          >
                            <Icon n="plus" s={15} w={2.2} />
                          </button>
                        )}
                      </div>
                    ))}
                    {l
                      .filter((e) => e.n < max)
                      .map((e) => (
                        <div key={`${e.key}`} class="cev" style={{ gridColumn: `${e.c0 + 1} / ${e.c1 + 2}`, gridRow: e.n + 2 }}>
                          <Ev e={e} big={mode === 'week'} />
                        </div>
                      ))}
                    {all > max &&
                      w.map((d, k) => {
                        const n = l.filter((e) => e.n >= max && e.c0 <= k && e.c1 >= k).length;
                        return (
                          n > 0 && (
                            <div key={`m${d}`} class="cev" style={{ gridColumn: k + 1, gridRow: max + 2 }}>
                              <Drop
                                width={320}
                                button={(b) => (
                                  <button type="button" class="cmore" {...b}>
                                    {t('{n} more', { n })}
                                  </button>
                                )}
                              >
                                <Full day={d} />
                              </Drop>
                            </div>
                          )
                        );
                      })}
                  </div>
                );
              })}
            </div>
          </div>
          {side && (
            <aside class="cside">
              <header>
                <h3>{t('Without a date')}</h3>
                <Ib n="x" s={16} label={t('Close')} onClick={() => setSide(false)} />
              </header>
              <p class="mut">{t('Drag one to the day it should be finished.')}</p>
              <div class="csidel">
                {free.slice(0, 120).map((i) => (
                  <Chip key={i.id} e={{ i, starts: true, ends: true }} big />
                ))}
                {!free.length && <Empty small icon="calendar-check" title={t('Everything open has a date')} />}
              </div>
            </aside>
          )}
        </div>
      )}
    </>
  );
}
/** On a phone: a small month with marks, and the chosen day as a list under it. */
function Phone({ days, at, setAt, events, now, off, add, p, Ev }) {
  const mine = events.filter((e) => e.from <= at && e.to >= at),
    its = mine.filter((e) => e.i);
  return (
    <div class="calphone">
      <div class="month">
        <div class="grid">
          {days.slice(0, 7).map((d) => (
            <span class="wd" key={d}>
              {fmtWeekday(d, 'narrow')}
            </span>
          ))}
          {days.map((d) => {
            const l = events.filter((e) => e.i && e.from <= d && e.to >= d),
              rel = events.some((e) => e.r && e.from === d);
            return (
              <button
                type="button"
                key={d}
                class={cx(
                  d === at && 'on',
                  d === now && 'now',
                  off.includes(dow(d)) && 'off',
                  d.slice(0, 7) !== at.slice(0, 7) && days.length > 7 && 'out',
                )}
                aria-pressed={d === at}
                aria-label={`${fmtDay(d, true)}: ${l.length}`}
                onClick={() => setAt(d)}
              >
                {Number(d.slice(8))}
                <span class="marks">
                  {rel && <i class="r" />}
                  {l.slice(0, 3).map((e) => (
                    <i key={e.key} class={cat(e.i) === 'done' ? 'd' : ''} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <header class="cpday">
        <h3>
          {fmtWeekday(at, 'long')} {fmtDay(at)}
        </h3>
        <span class="sp" />
        {p.can.create && (
          <Btn small icon="plus" onClick={() => add(at)}>
            {t('Create')}
          </Btn>
        )}
      </header>
      {mine
        .filter((e) => !e.i)
        .map((e) => (
          <Ev key={e.key} e={{ ...e, starts: true, ends: true }} />
        ))}
      {its.length ? (
        <div class="lines">
          {its.map((e) => (
            <Line key={e.key} i={e.i} />
          ))}
        </div>
      ) : (
        <p class="mut center dayfree">{t('Nothing is due on this day.')}</p>
      )}
    </div>
  );
}
