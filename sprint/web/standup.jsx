// The daily stand-up on the board: one person at a time, with their cards, their clock, and what they got done since the last working day.
import { useEffect, useRef, useState } from 'preact/hooks';
import {
  S,
  cx,
  fmtDay,
  fmtMin,
  fmtWeekday,
  isDone,
  isRtl,
  openItem,
  plural,
  st,
  t,
  toast,
  today,
  uniq,
  use,
  useGet,
  usePref,
  user,
} from './lib.js';
import { Avatar, Btn, Dialog, Ib, Icon, Menu, Oops, PickList, copy, layered, show, userOpt } from './ui.jsx';
import { TypeIcon, lateItem } from './bits.jsx';
import { daysBetween } from '../shared/dates.js';
import { firstName } from '../shared/names.js';

const box = (p) => `sprint.standup.${p.id}`;
/** A stand-up that was running when the page was loaded again, if it is from today. */
export function savedRound(p) {
  try {
    const r = JSON.parse(sessionStorage.getItem(box(p)));
    return r?.day === today() ? r : null;
  } catch {
    return null;
  }
}
export function keepRound(p, r) {
  try {
    if (r) sessionStorage.setItem(box(p), JSON.stringify(r));
    else sessionStorage.removeItem(box(p));
  } catch {
    /* private window */
  }
}
export const newRound = () => ({ day: today(), order: null, at: 0, spent: {}, notes: {}, away: [], run: null });

/** Everyone who opens the stand-up today gets the same order, and tomorrow somebody else begins. */
const mixed = (ids, seed) => {
  const mark = (s) => {
    let x = 2166136261;
    for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619);
    x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
    return (x ^ (x >>> 16)) >>> 0;
  };
  return ids
    .map((id) => [mark(`${seed}|${id}`), id])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
};
const secs = (r, id = r.order?.[r.at]) => (r.spent[id] || 0) + (r.run && id === r.order?.[r.at] ? (Date.now() - r.run) / 1000 : 0);
const stopped = (r) => (r.run ? { ...r, spent: { ...r.spent, [r.order[r.at]]: secs(r) }, run: null } : r);
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const stuck = (i) => i.blockedBy.length > 0 || i.flagged;
/** The days a card has stood in its column. */
const still = (i) => daysBetween(i.statusAt.slice(0, 10), today());
const called = (id) => (id ? user(id)?.name || '' : t('Cards nobody owns'));

function Clock({ round, max, onPause, children }) {
  const [, draw] = useState(0);
  useEffect(() => {
    const n = setInterval(() => draw((x) => x + 1), 500);
    return () => clearInterval(n);
  }, []);
  const s = secs(round),
    part = Math.min(1, s / max),
    state = s > max ? 'over' : s > max * 0.8 ? 'soon' : '',
    id = round.order[round.at],
    C = 2 * Math.PI * 29;
  return (
    <div class={cx('suclock', state, !round.run && 'paused')}>
      <span class="suface">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="29" />
          <circle cx="32" cy="32" r="29" class="on" stroke-dasharray={`${part * C} ${C}`} />
        </svg>
        <Avatar id={id || null} size={48} tip={false} />
      </span>
      {children}
      <button
        type="button"
        class="sutime"
        onClick={onPause}
        aria-label={round.run ? t('Stop the clock') : t('Start the clock')}
        data-tip={round.run ? t('Stop the clock') : t('Start the clock')}
      >
        <Icon n={round.run ? 'pause' : 'play'} s={17} />
        <span>
          <b>{mmss(s)}</b>
          <small>{round.run ? t('of {time}', { time: mmss(max) }) : t('Paused')}</small>
        </span>
      </button>
    </div>
  );
}
export const Mini = ({ i, children }) => (
  <button type="button" class="ichip" data-tip={i.summary} onClick={() => openItem(i.key)}>
    <TypeIcon id={i.typeId} />
    <b>{i.key}</b>
    <span class="cut" dir="auto">
      {i.summary}
    </span>
    {children}
  </button>
);
function Group({ icon, tone, label, list, children }) {
  const [all, setAll] = useState(false),
    shown = all ? list : list.slice(0, 3);
  if (!list.length) return null;
  return (
    <div class="sugroup">
      <h4 class={tone}>
        <Icon n={icon} s={15} w={2.1} />
        {label}
      </h4>
      <div>
        {shown.map((i) => (
          <Mini key={i.id} i={i}>
            {children?.(i)}
          </Mini>
        ))}
        {list.length > shown.length && (
          <button type="button" class="link" onClick={() => setAll(true)}>
            {t('{n} more', { n: list.length - shown.length })}
          </button>
        )}
      </div>
    </div>
  );
}
const why = (i) => (i.blockedBy.length ? t('waits for {key}', { key: i.blockedBy.join(', ') }) : t('flagged'));

export function StandUp({ p, cards, round, set }) {
  use(() => S.items); // a card that changes during the meeting shows here too
  const [d, e, again] = useGet(`/projects/${p.id}/standup`),
    [min, setMin] = usePref('standup', 2),
    open = cards.filter((i) => !isDone(i));
  useEffect(() => {
    if (!d || round.order) return;
    const ids = uniq([...open.map((i) => i.assigneeId), ...Object.keys(d.people).map(Number)]).filter((id) => {
      const u = user(id);
      return u && u.active !== false && u.role !== 'guest';
    });
    set({
      ...round,
      order: [...mixed(ids.length ? ids : [S.me.id], `${today()}|${p.id}`), ...(open.some((i) => !i.assigneeId) ? [0] : [])],
      run: Date.now(),
    });
  }, [d, round.order]);
  const { order, at, away } = round,
    left = order ? order.findIndex((id, n) => n > at && !away.includes(id)) : -1,
    before = order ? order.findLastIndex((id, n) => n < at && !away.includes(id)) : -1;
  const turn = (n) => set({ ...stopped(round), at: n, run: Date.now() });
  const end = async () => {
    const r = stopped(round);
    set(null);
    if (await show((done) => <Recap p={p} r={r} d={d} cards={cards} done={done} />)) set({ ...r, run: Date.now() });
  };
  const next = () => (left < 0 ? end() : turn(left));
  const pause = () => set(round.run ? stopped(round) : { ...round, run: Date.now() });
  const keys = useRef();
  keys.current = { next, back: () => before >= 0 && turn(before), pause };
  useEffect(() => {
    const on = (x) => {
      if (x.ctrlKey || x.metaKey || x.altKey || layered() || x.target.closest?.('input,textarea,select,[contenteditable=true]')) return;
      const act = {
        [isRtl() ? 'ArrowLeft' : 'ArrowRight']: 'next',
        [isRtl() ? 'ArrowRight' : 'ArrowLeft']: 'back',
        ' ': !x.target.closest?.('button,a,[tabindex="0"]') && 'pause',
      }[x.key];
      if (!act) return;
      x.preventDefault();
      keys.current[act]();
    };
    const leave = () => keys.current.save?.();
    addEventListener('keydown', on);
    addEventListener('pagehide', leave);
    return () => {
      removeEventListener('keydown', on);
      removeEventListener('pagehide', leave);
    };
  }, []);
  keys.current.save = () => order && keepRound(p, { ...stopped(round), run: round.run && Date.now() });
  if (e) return <Oops e={e} again={again} />;
  if (!order) return <div class="standup" aria-busy="true" />;

  const id = order[at],
    x = d?.people[id] || { done: [], moved: [], comments: 0, minutes: 0 },
    mine = open.filter((i) => (i.assigneeId ?? 0) === id),
    quiet = mine.filter((i) => st(i.statusId)?.cat === 'prog' && !stuck(i) && still(i) > 3),
    news = x.done.length + x.moved.length + x.comments + x.minutes > 0,
    since = d && (daysBetween(d.since, today()) === 1 ? t('since yesterday') : t('since {day}', { day: fmtWeekday(d.since, 'long') }));
  const others = [...S.users.values()].filter((u) => u.active !== false && u.role !== 'guest' && !order.includes(u.id));
  return (
    <section class="standup" aria-label={t('Stand-up')}>
      <div class="sutop">
        <Clock round={round} max={min * 60} onPause={pause}>
          <div class="suname">
            <h2 dir="auto">{called(id)}</h2>
            <small>
              {t('{n} of {max}', { n: at + 1, max: order.length })}
              {t(', ')}
              {plural(mine.length, 'open item', 'open items')}
            </small>
          </div>
        </Clock>
        <div class="sufaces" role="group" aria-label={t('Whose turn')}>
          {order.map((k, n) => (
            <button
              type="button"
              key={k}
              class={cx(n === at && 'now', away.includes(k) && 'away', n !== at && round.spent[k] > 0 && 'had')}
              aria-current={n === at ? 'step' : undefined}
              aria-label={away.includes(k) ? t('{name}, not here today', { name: called(k) }) : called(k)}
              onClick={() => turn(n)}
            >
              <Avatar id={k || null} size={30} tip={false} />
              {n !== at && round.spent[k] > 0 && <Icon n="check" s={11} w={3.4} />}
            </button>
          ))}
        </div>
        <div class="suends">
          <Ib n="chevron-left" label={t('Back to the one before')} disabled={before < 0} onClick={() => turn(before)} />
          <Btn kind="hot" end={left < 0 ? undefined : 'chevron-right'} onClick={next}>
            {left < 0 ? t('Finish@do') : t('Next: {name}', { name: order[left] ? firstName(called(order[left])) : called(0) })}
          </Btn>
          <Menu
            align="end"
            button={(b) => <Btn icon="ellipsis" label={t('More actions')} {...b} />}
            items={[
              id !== 0 && {
                icon: 'user-x',
                label: t('Not here today'),
                onClick: () => {
                  const r = { ...round, away: [...away, id], spent: { ...round.spent, [id]: 0 } };
                  if (left < 0) set({ ...r, run: null });
                  else set({ ...r, at: left, run: Date.now() });
                },
              },
              others.length > 0 && {
                icon: 'user-plus',
                label: t('Add someone'),
                sub: (close) => (
                  <PickList
                    search
                    options={others.map((u) => userOpt(u.id))}
                    onChange={(k) => set({ ...round, order: [...order.slice(0, at + 1), k, ...order.slice(at + 1)] })}
                    close={close}
                  />
                ),
              },
              {
                icon: 'shuffle',
                label: t('Mix the order of the rest'),
                off: order.length - at < 3,
                onClick: () => {
                  const rest = order.slice(at + 1);
                  set({
                    ...round,
                    order: [
                      ...order.slice(0, at + 1),
                      ...mixed(
                        rest.filter((k) => k),
                        String(Date.now()),
                      ),
                      ...rest.filter((k) => !k),
                    ],
                  });
                },
              },
              { head: t('Time for each person') },
              ...[1, 2, 3, 5].map((n) => ({
                icon: 'timer',
                label: plural(n, 'minute', 'minutes'),
                on: n === min,
                onClick: () => setMin(n),
              })),
              '-',
              { icon: 'square', label: t('End the stand-up'), onClick: end },
            ]}
          />
        </div>
      </div>
      <div class="surow">
        <div class="sudid">
          <Group key={`d${id}`} icon="check" tone="okink" label={t('Finished {since}', { since })} list={x.done} />
          <Group key={`m${id}`} icon="arrow-right" label={t('Moved {since}', { since })} list={x.moved}>
            {(i) => <i class={cx('pill', st(i.to)?.cat)}>{st(i.to)?.name}</i>}
          </Group>
          <Group key={`s${id}`} icon="ban" tone="bad-ink" label={t('Stuck now')} list={mine.filter(stuck)}>
            {(i) => <em>{why(i)}</em>}
          </Group>
          <Group key={`l${id}`} icon="calendar" tone="bad-ink" label={t('Late')} list={mine.filter((i) => lateItem(i) && !stuck(i))}>
            {(i) => <em>{fmtDay(i.due)}</em>}
          </Group>
          <Group key={`q${id}`} icon="hourglass" label={t('Has not moved')} list={quiet.filter((i) => !lateItem(i))}>
            {(i) => <em>{t('for {n}', { n: plural(still(i), 'day', 'days') })}</em>}
          </Group>
          {id > 0 && !news && <p class="mut">{t('Nothing changed {since}.', { since })}</p>}
          {(x.comments > 0 || x.minutes > 0) && (
            <p class="mut">
              {[
                x.comments > 0 && plural(x.comments, 'comment', 'comments'),
                x.minutes > 0 && t('{time} logged', { time: fmtMin(x.minutes) }),
              ]
                .filter(Boolean)
                .join(t(', '))}
            </p>
          )}
        </div>
        <label class="sunote inp">
          <Icon n="pencil" s={15} />
          <input
            key={id}
            value={round.notes[id] || ''}
            maxLength={300}
            dir="auto"
            placeholder={t('A note: what is in the way, or what was agreed')}
            onInput={(y) => set({ ...round, notes: { ...round.notes, [id]: y.currentTarget.value } })}
          />
        </label>
      </div>
    </section>
  );
}

/** What was said, to read once more and to paste where the team talks. */
function Recap({ p, r, d, cards, done }) {
  const here = r.order.filter((id) => !r.away.includes(id) && (r.spent[id] > 0 || r.notes[id])),
    all = here.reduce((n, id) => n + (r.spent[id] || 0), 0),
    of = (id) => {
      const mine = cards.filter((i) => (i.assigneeId ?? 0) === id && !isDone(i));
      return [
        [t('Finished'), d?.people[id]?.done || []],
        [t('Working on'), mine.filter((i) => st(i.statusId)?.cat === 'prog' && !stuck(i))],
        [t('Stuck now'), mine.filter(stuck), why],
      ].filter((x) => x[1].length);
    };
  const head = [
      t('Stand-up'),
      `${fmtWeekday(r.day, 'long')} ${fmtDay(r.day, true)}`,
      p.name,
      t('{people} in {time}', {
        people: plural(here.filter(Boolean).length, 'person', 'people'),
        time: plural(Math.max(1, Math.round(all / 60)), 'minute', 'minutes'),
      }),
    ],
    line = (i, f) => `${i.key} ${i.summary}${f ? ` (${f(i)})` : ''}`;
  const text = [
    head.join(t(', ')),
    ...here.map((id) =>
      [
        `\n${called(id)}`,
        ...of(id).map(([l, list, f]) => `- ${l}: ${list.map((i) => line(i, f)).join(t(', '))}`),
        r.notes[id]?.trim() && `- ${t('Note')}: ${r.notes[id].trim()}`,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    r.away.length > 0 && `\n${t('Not here today')}: ${r.away.map(called).join(t(', '))}`,
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <Dialog
      title={t('The stand-up is done')}
      width={640}
      onClose={() => done(false)}
      foot={
        <>
          <Btn kind="quiet" onClick={() => done(true)}>
            {t('Go back to it')}
          </Btn>
          <span class="sp" />
          <Btn onClick={() => done(false)}>{t('Close')}</Btn>
          <Btn kind="hot" icon="copy" onClick={() => copy(text).then(() => toast(t('Copied. Paste it in the chat of the team.')))}>
            {t('Copy the summary')}
          </Btn>
        </>
      }
    >
      <p class="mut">{head.slice(1).join(t(', '))}</p>
      <div class="surecap">
        {here.map((id) => (
          <section key={id}>
            <Avatar id={id || null} size={32} tip={false} />
            <div>
              <h4 dir="auto">
                {called(id)}
                <small>{mmss(r.spent[id] || 0)}</small>
              </h4>
              {of(id).map(([l, list, f]) => (
                <p key={l}>
                  <span class="mut">{l}</span>{' '}
                  {list.map((i, n) => (
                    <span key={i.id}>
                      {n > 0 && t(', ')}
                      <a href={`#/i/${i.key}`} onClick={() => done(false)}>
                        {i.key}
                      </a>{' '}
                      <bdi>{i.summary}</bdi>
                      {f && <em> {f(i)}</em>}
                    </span>
                  ))}
                </p>
              ))}
              {r.notes[id]?.trim() && (
                <p class="said" dir="auto">
                  {r.notes[id]}
                </p>
              )}
            </div>
          </section>
        ))}
        {r.away.length > 0 && (
          <p class="mut">
            {t('Not here today')}: {r.away.map(called).join(t(', '))}
          </p>
        )}
      </div>
    </Dialog>
  );
}
