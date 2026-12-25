// Estimating together: the same item in front of everybody, a hand of cards for each, and one number they agree on.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  api,
  attempt,
  commas,
  cx,
  fmtMin,
  go,
  isDone,
  num,
  openItem,
  plural,
  t,
  tables,
  ty,
  useChanges,
  useGet,
  useProjectItems,
  user,
} from './lib.js';
import { Avatar, Bar, Bones, Btn, Dialog, Drop, Empty, Ib, Icon, Input, Menu, Oops, Switch, copy, show } from './ui.jsx';
import { Epic, Key, PointsBox, Pri, TypeIcon, epicOf, noSize, unitOf } from './bits.jsx';
import { Html } from './item.jsx';
import { Mini } from './standup.jsx';
import { firstName } from '../shared/names.js';

const TITLE = T('Estimate together');
/** One size in words: 5, ½ or 1d 4h. */
const size = (v, unit) => (unit === 'time' ? fmtMin(v) || '0' : v === 0.5 ? '½' : num(v, 2));
const names = (ids) => commas(ids.map((id) => (id === S.me.id ? t('you') : firstName(user(id)?.name)) || t('Someone')));

function Face({ card, unit }) {
  if (card === 'break') return <Icon n="coffee" s={22} />;
  return <span class={cx(String(size(card, unit)).length > 4 && 'long')}>{card === '?' ? '?' : size(card, unit)}</span>;
}
const spoken = (card, unit) => (card === 'break' ? t('I need a break') : card === '?' ? t('I cannot tell') : size(card, unit));

/** The item everybody looks at. */
function Subject({ i, d, ready }) {
  const [x, , load] = useGet(`/items/${i.key}`),
    [all, setAll] = useState(false),
    [long, setLong] = useState(false),
    box = useRef(),
    e = epicOf(i),
    was = d.unit === 'time' ? i.estimate : i.points;
  useChanges((id) => id === i.id, load);
  useEffect(() => {
    if (x) ready();
  }, [!!x]);
  useEffect(() => {
    const el = box.current;
    if (el && !all) setLong(el.scrollHeight > el.clientHeight + 4);
  }, [x?.description, all]);
  return (
    <section class="estitem">
      <header>
        <TypeIcon id={i.typeId} />
        <Key i={i} />
        {e && <Epic e={e} />}
        <Pri p={i.priority} name={false} />
        <span class="sp" />
        {was != null && <span class="mut">{t('It has {n} now', { n: size(was, d.unit) })}</span>}
        <Ib n="maximize-2" s={16} label={t('Open the item')} onClick={() => openItem(i.key)} />
      </header>
      <h2 dir="auto">{i.summary}</h2>
      {x?.description ? (
        <>
          <div ref={box} class={cx('estabout', !all && 'part', long && !all && 'more')}>
            <Html html={x.description} />
          </div>
          {(long || all) && (
            <button type="button" class="link" onClick={() => setAll(!all)}>
              {all ? t('Show less') : t('Show all of it')}
            </button>
          )}
        </>
      ) : (
        x && <p class="mut">{t('No description')}</p>
      )}
      {d.near.length > 0 && (
        <div class="sugroup estnear">
          <h4>{t('To compare with')}</h4>
          <div>
            {d.near.map((n) => (
              <Mini key={n.id} i={n}>
                <span class="pts">{size(d.unit === 'time' ? n.estimate : n.points, d.unit)}</span>
              </Mini>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Everybody's card, face down until they are all turned over. */
function Cards({ d }) {
  const { sum, unit } = d,
    apart = d.shown && sum.low !== null && sum.low !== sum.high;
  return (
    <ul class="estcards">
      {d.people
        .filter((x) => x.chooses || x.chose)
        .map((x, n) => {
          const edge = apart && (x.card === sum.low ? 'low' : x.card === sum.high ? 'high' : null);
          return (
            <li key={x.id} class={cx(!x.here && 'left')}>
              <span
                class={cx('ecard', d.shown ? (x.chose ? 'open' : 'none') : x.chose ? 'down' : 'none', edge)}
                style={{ '--n': n }}
                role="img"
                aria-label={d.shown ? (x.chose ? spoken(x.card, unit) : t('No card')) : x.chose ? t('Has chosen') : t('Has not chosen yet')}
              >
                {d.shown ? x.chose && <Face card={x.card} unit={unit} /> : x.chose && <Icon n="check" s={22} w={2.4} />}
              </span>
              <span class="who">
                <Avatar id={x.id} size={20} tip={false} />
                <b class="cut" dir="auto">
                  {x.id === S.me.id ? t('You') : firstName(user(x.id)?.name) || t('Someone')}
                </b>
              </span>
              {edge && <small>{edge === 'low' ? t('Lowest@card') : t('Highest@card')}</small>}
            </li>
          );
        })}
    </ul>
  );
}

/** What the cards say, in one line and one hint. */
function said(d) {
  const { sum, unit } = d,
    who = d.people.filter((x) => x.chooses || x.chose),
    n = who.filter((x) => x.chose).length;
  if (!d.shown)
    return !n
      ? [t('Choose your card. Nobody sees it before all are shown.')]
      : [n === who.length ? t('Everyone has chosen') : t('{n} of {max} have chosen', { n, max: who.length })];
  if (sum.value === null) return [t('Nobody chose a size'), t('Talk about what is not clear, then choose again.')];
  if (sum.same) return [t('Everyone chose {n}', { n: size(sum.low, unit) })];
  if (sum.low === sum.high) return [t('The answer is {n}', { n: size(sum.low, unit) })];
  const at = (v) =>
      names(
        who
          .filter((x) => x.card === v)
          .slice(0, 3)
          .map((x) => x.id),
      ),
    gap = d.cards.indexOf(sum.high) - d.cards.indexOf(sum.low);
  return [
    t('From {low} to {high}', { low: size(sum.low, unit), high: size(sum.high, unit) }),
    gap > 1
      ? t('Lowest: {a}. Highest: {b}. Let them say why, then choose again or agree on a number.', { a: at(sum.low), b: at(sum.high) })
      : t('Close to each other. Agree on one of them.'),
  ];
}

/** The leader writes down what they agreed on. The card the numbers point to is chosen already. */
function Agree({ d, act, busy }) {
  const all = d.cards.filter((c) => typeof c === 'number'),
    { low, high, value } = d.sum,
    [v, set] = useState(value),
    [text, setText] = useState('');
  useEffect(() => set(value), [d.at, value]);
  const a = low === null ? 0 : Math.max(0, all.indexOf(low) - (low === high ? 1 : 0)),
    b = low === null ? all.length : all.indexOf(high) + (low === high ? 2 : 1),
    near = all.slice(a, b),
    list = v === null || near.includes(v) ? near : [...near, v].sort((x, y) => x - y),
    last = d.items.filter((i) => i.agreed === undefined && i.id !== d.at).length === 0;
  return (
    <div class="estagree">
      <div class="estsizes" role="group" aria-label={t('The number you agreed on')}>
        {list.map((c) => (
          <button type="button" key={c} class={cx(c === v && 'on')} aria-pressed={c === v} onClick={() => set(c)}>
            {size(c, d.unit)}
          </button>
        ))}
        <Drop
          width={236}
          button={(p) => (
            <button type="button" class="other" {...p}>
              {t('Other@size')}
            </button>
          )}
        >
          {(close) =>
            d.unit === 'time' ? (
              <form
                class="ptsbox"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const r = await attempt(() => api.get(`/minutes?v=${encodeURIComponent(text)}`));
                  if (!r || r.minutes == null) return;
                  close();
                  set(r.minutes);
                }}
              >
                <Input autofocus value={text} onInput={setText} placeholder={t('Time, like 1d 4h')} aria-label={t('Time, like 1d 4h')} />
              </form>
            ) : (
              <PointsBox
                value={v}
                onPick={(x) => {
                  close();
                  set(x);
                }}
              />
            )
          }
        </Drop>
      </div>
      <Btn icon="rotate-ccw" disabled={busy} onClick={() => act('again', { item: d.at })}>
        {t('Choose again')}
      </Btn>
      <Btn kind="hot" icon="check" disabled={busy || v === null} onClick={() => act('save', { item: d.at, value: v })}>
        {v === null
          ? t('Save')
          : last
            ? t('Save {n} and finish', { n: size(v, d.unit) })
            : t('Save {n}, next item', { n: size(v, d.unit) })}
      </Btn>
    </div>
  );
}

/** My own cards. */
function Hand({ d, vote, act }) {
  if (!d.can)
    return (
      <p class="esthand mut">
        <Icon n="eye" s={17} />
        {t('You can watch here. People who may change items choose the cards.')}
      </p>
    );
  if (d.watching)
    return (
      <p class="esthand mut">
        <Icon n="eye" s={17} />
        {t('You are only watching.')}
        <button type="button" class="link" onClick={() => act('watch', { on: false })}>
          {t('Take part')}
        </button>
      </p>
    );
  return (
    <div class="esthand">
      <div role="group" aria-label={t('Your card')}>
        {d.cards.map((c) => (
          <button
            type="button"
            key={c}
            class={cx('ecard', c === d.mine && 'on')}
            disabled={d.shown || !d.at}
            aria-pressed={c === d.mine}
            aria-label={spoken(c, d.unit)}
            data-tip={typeof c === 'number' ? undefined : spoken(c, d.unit)}
            onClick={() => vote(c === d.mine ? null : c)}
          >
            <Face card={c} unit={d.unit} />
          </button>
        ))}
      </div>
    </div>
  );
}

const total = (items) => items.reduce((a, i) => a + (i.agreed || 0), 0);
const totalText = (items, unit) => (unit === 'time' ? fmtMin(total(items)) || '0' : plural(total(items), 'point', 'points'));
function Side({ d, p, page, act, end }) {
  const done = d.items.filter((i) => i.agreed !== undefined);
  return (
    <aside class="estside">
      <header>
        <h3>{t('{n} of {max} estimated', { n: done.length, max: d.items.length })}</h3>
        {done.length > 0 && <span class="mut">{totalText(done, d.unit)}</span>}
      </header>
      <Bar done={done.length} n={d.items.length} label="" />
      <ol>
        {d.items.map((i) => (
          <li key={i.id}>
            <button
              type="button"
              class={cx(i.id === d.at && 'now', i.agreed !== undefined && 'had')}
              aria-current={i.id === d.at ? 'step' : undefined}
              onClick={() => (d.lead && i.id !== d.at ? act('go', { item: i.id }) : openItem(i.key))}
            >
              <TypeIcon id={i.typeId} />
              <span dir="auto">{i.summary}</span>
              <b class={cx('pts', i.agreed === undefined && 'empty')}>{i.agreed === undefined ? '–' : size(i.agreed, d.unit)}</b>
            </button>
          </li>
        ))}
      </ol>
      {d.hidden > 0 && <p class="mut">{t('And {n} you cannot see', { n: plural(d.hidden, 'item', 'items') })}</p>}
      {(d.can || d.lead) && (
        <footer>
          {d.can && (
            <Btn small icon="plus" onClick={() => show((done_) => <More p={p} d={d} page={page} done={done_} />)}>
              {t('Add items')}
            </Btn>
          )}
          {d.lead && (
            <Btn small onClick={end}>
              {t('Finish@do')}
            </Btn>
          )}
        </footer>
      )}
    </aside>
  );
}

// ---- choosing what to estimate
const MOST = 60;
function useOpen(p, skip = []) {
  const { items, ready, err } = useProjectItems(p.id),
    unit = unitOf(p);
  return useMemo(() => {
    const open = items
        .filter((i) => ty(i.typeId)?.level === 0 && !isDone(i) && !skip.includes(i.id))
        .sort((a, b) => a.rank - b.rank || a.id - b.id),
      sprints = p.sprints
        .filter((s) => s.state !== 'closed')
        .sort((a, b) => (b.state === 'active') - (a.state === 'active') || a.id - b.id);
    const groups = [
      ...sprints.map((s) => ({ id: s.id, name: s.name, on: s.state === 'active', list: open.filter((i) => i.sprintId === s.id) })),
      { id: 0, name: p.kind === 'scrum' ? t('Backlog') : t('Open items'), list: open.filter((i) => !i.sprintId || p.kind !== 'scrum') },
    ];
    return { ready, err, groups, bare: (i) => noSize(i, unit), any: open.some((i) => noSize(i, unit)) };
  }, [items, ready, err, p, skip.length]);
}
function Chooser({ x, unit, value, set }) {
  const [only, setOnly] = useState(true),
    [long, setLong] = useState({}),
    hide = only && x.any,
    shown = (g) => (hide ? g.list.filter((i) => x.bare(i) || value.includes(i.id)) : g.list),
    flip = (ids, on) => set(on ? [...new Set([...value, ...ids])].slice(0, MOST) : value.filter((k) => !ids.includes(k)));
  return (
    <div class="estpick">
      {x.any && <Switch on={only} onChange={setOnly} label={t('Only items without an estimate')} />}
      {x.groups
        .map((g) => ({ ...g, list: shown(g) }))
        .filter((g) => g.list.length)
        .map((g) => {
          const ids = g.list.map((i) => i.id),
            n = ids.filter((k) => value.includes(k)).length,
            max = long[g.id] || 12;
          return (
            <section key={g.id}>
              <label class="esthead">
                <input
                  type="checkbox"
                  class="box"
                  checked={n === ids.length}
                  ref={(el) => {
                    if (el) el.indeterminate = n > 0 && n < ids.length;
                  }}
                  onChange={(e) => flip(ids, e.currentTarget.checked)}
                />
                <b dir="auto">{g.name}</b>
                <span class="mut">{plural(ids.length, 'item', 'items')}</span>
              </label>
              {g.list.slice(0, max).map((i) => (
                <label key={i.id} class="estrow">
                  <input
                    type="checkbox"
                    class="box"
                    checked={value.includes(i.id)}
                    onChange={(e) => flip([i.id], e.currentTarget.checked)}
                  />
                  <TypeIcon id={i.typeId} />
                  <span class="key">{i.key}</span>
                  <span class="cut" dir="auto">
                    {i.summary}
                  </span>
                  <b class={cx('pts', x.bare(i) && 'empty')}>{x.bare(i) ? '–' : size(unit === 'time' ? i.estimate : i.points, unit)}</b>
                </label>
              ))}
              {g.list.length > max && (
                <button type="button" class="link" onClick={() => setLong({ ...long, [g.id]: max + 50 })}>
                  {t('Show {n} more', { n: g.list.length - max })}
                </button>
              )}
            </section>
          );
        })}
    </div>
  );
}
function More({ p, d, page, done }) {
  const x = useOpen(
      p,
      d.items.map((i) => i.id),
    ),
    [value, set] = useState([]);
  return (
    <Dialog
      title={t('Add items')}
      width={640}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn
            kind="hot"
            disabled={!value.length}
            onClick={async () => {
              if (await attempt(() => api.post(`/projects/${p.id}/estimate`, { items: value, page }))) done();
            }}
          >
            {value.length ? t('Add {n}', { n: plural(value.length, 'item', 'items') }) : t('Add')}
          </Btn>
        </>
      }
    >
      {x.groups.some((g) => g.list.length) ? (
        <Chooser x={x} unit={d.unit} value={value} set={set} />
      ) : (
        <p class="say">{t('Every open item is here already.')}</p>
      )}
    </Dialog>
  );
}
function Begin({ p, page, take }) {
  const x = useOpen(p),
    unit = unitOf(p),
    asked = S.route.q.items,
    [value, set] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!x.ready || value) return;
    const all = x.groups.flatMap((g) => g.list),
      given = new Set(
        String(asked || '')
          .split(',')
          .map(Number),
      ),
      next = x.groups.find((g) => g.id && !g.on && g.list.some(x.bare)) || x.groups.find((g) => g.list.some(x.bare));
    // what was chosen on the page before, or else what the coming sprint still has without an estimate
    set((asked ? all.filter((i) => given.has(i.id)) : (next?.list || []).filter(x.bare).slice(0, 12)).map((i) => i.id));
  }, [x.ready]);
  if (!p.can.edit)
    return <Empty icon="square-stack" title={t('Nobody is estimating now')} text={t('When someone begins, you can watch it here.')} />;
  if (x.err) return <Oops e={x.err} />;
  if (!x.ready || !value) return <Bones n={8} h={30} />;
  if (!x.groups.some((g) => g.list.length))
    return <Empty icon="square-stack" title={t('There is nothing to estimate')} text={t('Items you add to this project show here.')} />;
  const order = x.groups.flatMap((g) => g.list.map((i) => i.id));
  return (
    <div class="estbegin">
      <header>
        <Icon n="square-stack" s={26} w={1.6} />
        <div>
          <h2>{t(TITLE)}</h2>
          <p class="mut">
            {t(
              'Everyone chooses a card for the same item, and nobody sees a card before all are shown. Those far apart say why, and you agree on one number.',
            )}
          </p>
        </div>
      </header>
      <Chooser x={x} unit={unit} value={value} set={set} />
      <footer>
        <span class="mut">{value.length ? t('The team gets a message to join.') : t('Choose the items first.')}</span>
        <Btn
          kind="hot"
          busy={busy}
          disabled={!value.length}
          onClick={async () => {
            setBusy(true);
            const r = await attempt(() => api.post(`/projects/${p.id}/estimate`, { items: order.filter((k) => value.includes(k)), page }));
            setBusy(false);
            if (!r) return;
            if (asked) go(`/p/${p.key}/estimate`, true);
            take(r);
          }}
        >
          {value.length ? t('Begin with {n}', { n: plural(value.length, 'item', 'items') }) : t('Begin')}
        </Btn>
      </footer>
    </div>
  );
}
/** What was agreed on, for the people who were there. */
function Result({ p, last, again }) {
  const done = last.items.filter((i) => i.agreed !== undefined),
    left = last.items.length - done.length;
  return (
    <div class="estbegin">
      <header>
        <Icon n="circle-check" s={26} w={1.6} />
        <div>
          <h2>{done.length ? t('{n} estimated together', { n: plural(done.length, 'item', 'items') }) : t('Nothing was estimated')}</h2>
          <p class="mut">
            {done.length > 0 && t('{total} in all.', { total: totalText(done, last.unit) })}
            {left > 0 && ` ${t('{n} without an answer.', { n: plural(left, 'item', 'items') })}`}
          </p>
        </div>
      </header>
      <div class="estpick">
        <section>
          {last.items.map((i) => (
            <button type="button" key={i.id} class="estrow" onClick={() => openItem(i.key)}>
              <TypeIcon id={i.typeId} />
              <span class="key">{i.key}</span>
              <span class="cut" dir="auto">
                {i.summary}
              </span>
              <b class={cx('pts', i.agreed === undefined && 'empty')}>{i.agreed === undefined ? '–' : size(i.agreed, last.unit)}</b>
            </button>
          ))}
        </section>
      </div>
      <footer>
        {p.can.edit && <Btn onClick={again}>{t('Estimate more')}</Btn>}
        <a class="btn hot" href={`#/p/${p.key}/${p.tabs.includes('backlog') ? 'backlog' : 'board'}`}>
          {p.tabs.includes('backlog') ? t('To the backlog') : t('To the board')}
        </a>
      </footer>
    </div>
  );
}

export function Estimate({ p }) {
  const url = `/projects/${p.id}/estimate`,
    [d, setD] = useState(null),
    [err, setErr] = useState(null),
    [busy, setBusy] = useState(false),
    [fresh, setFresh] = useState(false), // begin another one after the last
    sat = useRef(null),
    page = useRef(Math.random().toString(36).slice(2)), // one person may have this open twice
    top = useRef();
  const take = (x) => {
    setErr(null);
    if (x.on) {
      sat.current = x.id;
      setFresh(false);
    }
    setD((old) => (x.on && old?.on && x.id === old.id && x.rev < old.rev ? old : x)); // an answer that came late
  };
  const say = (body) => ({ ...body, page: page.current });
  const beat = useRef();
  useEffect(() => {
    let here = true;
    const get = (x) => here && take(x);
    beat.current = () => api.post(`${url}/here`, say()).then(get, (e) => here && setErr(e));
    const leave = () =>
        fetch(`/api${url}/here`, {
          method: 'POST',
          keepalive: true,
          headers: { 'x-sprint': '1', 'content-type': 'application/json' },
          body: JSON.stringify(say({ on: false })),
        }).catch(() => {}),
      hear = (id, again) => id === p.id && (again ? beat.current() : api.get(url).then(get, () => {})),
      back = () => !document.hidden && beat.current();
    beat.current();
    const n = setInterval(() => beat.current(), 25000);
    tables.add(hear);
    addEventListener('pagehide', leave);
    addEventListener('pageshow', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      here = false;
      clearInterval(n);
      tables.delete(hear);
      removeEventListener('pagehide', leave);
      removeEventListener('pageshow', back);
      document.removeEventListener('visibilitychange', back);
      leave();
    };
  }, [p.id]);
  const running = useRef(p.estimating?.id);
  useEffect(() => {
    if (running.current === p.estimating?.id) return;
    running.current = p.estimating?.id;
    beat.current(); // someone else began while this page was open
  }, [p.estimating?.id]);
  useProjectItems(p.id); // the names of the epics
  const toTop = () => top.current?.scrollIntoView({ block: 'start' }); // every item starts at its title
  useEffect(() => {
    if (d?.at) toTop();
  }, [d?.at]);
  const act = async (name, body) => {
    setBusy(true);
    const r = await attempt(() => api.post(`${url}/${name}`, say(body)));
    setBusy(false);
    if (r) take(r);
  };
  const vote = (card) => {
    setD((x) => ({ ...x, mine: card ?? undefined, people: x.people.map((y) => (y.id === S.me.id ? { ...y, chose: card !== null } : y)) }));
    act('vote', { item: d.at, card });
  };
  const end = async () => {
    const r = await attempt(() => api.del(url));
    if (r) take(r);
  };
  if (err) return <Oops e={err} again={() => api.get(url).then(take, setErr)} />;
  if (!d) return <Bones n={8} h={30} />;
  if (!d.on) {
    if (d.last && d.last.id === sat.current && !fresh) return <Result p={p} last={d.last} again={() => setFresh(true)} />;
    return <Begin key={fresh} p={p} page={page.current} take={take} />;
  }
  const at = d.items.find((i) => i.id === d.at),
    [line, hint] = said(d),
    who = d.people.filter((x) => x.chooses),
    all = who.length > 0 && who.every((x) => x.chose),
    leader = d.people.find((x) => x.id === d.leadId),
    watch = d.people.filter((x) => x.here && !x.chooses && !x.chose);
  return (
    <div class={cx('est', d.shown && 'shown')}>
      <div class="estmain">
        <header class="esttop" ref={top}>
          <Icon n="square-stack" s={18} />
          <h2>{t(TITLE)}</h2>
          <span class="mut" dir="auto">
            {d.lead ? t('You lead') : t('{name} leads', { name: firstName(user(d.leadId)?.name) })}
          </span>
          <span class="sp" />
          <Menu
            align="end"
            button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
            items={[
              { icon: 'link', label: t('Copy the link to join'), onClick: () => copy(`${location.origin}/#/p/${p.key}/estimate`) },
              d.can && {
                icon: d.watching ? 'hand' : 'eye',
                label: d.watching ? t('Take part') : t('Only watch'),
                onClick: () => act('watch', { on: !d.watching }),
              },
              d.mayLead && { icon: 'crown', label: t('Lead it myself'), onClick: () => act('lead') },
              d.lead && '-',
              d.lead && { icon: 'square', label: t('End it for everyone'), onClick: end },
            ]}
          />
        </header>
        {at ? (
          <Subject key={at.id} i={at} d={d} ready={toTop} />
        ) : (
          <section class="estitem">
            <p class="mut">{d.hidden ? t('This item is hidden from you.') : t('This item is not here any more.')}</p>
          </section>
        )}
        <section class="esttable">
          <Cards d={d} />
          <div class="estsay">
            <p role="status">
              <b>{line}</b>
              {hint && <span>{hint}</span>}
            </p>
            {d.lead ? (
              d.shown ? (
                <Agree d={d} act={act} busy={busy} />
              ) : (
                <Btn
                  kind={all ? 'hot' : ''}
                  icon="eye"
                  disabled={busy || !d.people.some((x) => x.chose)}
                  onClick={() => act('show', { item: d.at })}
                >
                  {t('Show the cards')}
                </Btn>
              )
            ) : d.can && !leader?.here ? (
              <span class="estgone">
                <span class="mut">{t('{name} has left', { name: firstName(user(d.leadId)?.name) })}</span>
                <Btn disabled={busy} onClick={() => act('lead')}>
                  {t('Go on without them')}
                </Btn>
              </span>
            ) : (
              <span class="mut">
                {d.shown
                  ? t('{name} writes down the number', { name: firstName(user(d.leadId)?.name) })
                  : t('{name} shows the cards when you are ready', { name: firstName(user(d.leadId)?.name) })}
              </span>
            )}
          </div>
          {watch.length > 0 && (
            <p class="estwatch mut">
              <Icon n="eye" s={15} />
              {t('Watching: {names}', { names: names(watch.map((x) => x.id)) })}
            </p>
          )}
          {S.demo && <p class="estwatch mut">{t('This is the try-out site, so the others choose by themselves.')}</p>}
        </section>
        <Hand d={d} vote={vote} act={act} />
      </div>
      <Side d={d} p={p} page={page.current} act={act} end={end} />
    </div>
  );
}
