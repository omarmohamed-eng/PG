// The promised dates of a plan: keeping them, and how things stand against them today.
import { useEffect, useMemo, useState } from 'preact/hooks';
import {
  S,
  api,
  attempt,
  cat,
  commas,
  cx,
  dayOfIso,
  dots,
  fmtDay,
  num,
  openItem,
  plural,
  release,
  sprint,
  t,
  toast,
  today,
  ty,
  useGet,
  useLocal,
  user,
} from './lib.js';
import { Btn, Dialog, Empty, Icon, Input, Menu, Note, Person, Pick, Row, confirm, copy, prompt, show } from './ui.jsx';
import { TypeIcon } from './bits.jsx';
import { Stat } from './charts.jsx';
import { barsOf, standing } from '../shared/plan.js';

const look = { big: (i) => ty(i.typeId)?.level > 0, sprint },
  DROPPED = ["Won't do", 'Duplicate'];
const over = (i) => cat(i) === 'done';

/** How every item and release of a plan stands against a promise: Map(id → { state, by, was, end, open, i, own }). */
function against(d, items, p) {
  const bars = barsOf(items, look),
    now = new Map();
  const put = (i, at, dropped) =>
    now.set(i.id, {
      i,
      own: at?.soft !== 'kids',
      due: at && at.soft !== 'due' ? at.due : null,
      done: over(i) ? dayOfIso(i.resolvedAt) : null,
      dropped,
    });
  for (const i of items) put(i, bars.get(i.id), over(i) && DROPPED.includes(i.resolution));
  for (const i of p.rest) if (!now.has(i.id)) put(i, null, i.out || DROPPED.includes(i.resolution));
  const rel = new Map(
    d.config.projects
      .flatMap((id) => S.projects.get(id)?.releases || [])
      .map((r) => [
        r.id,
        { r, due: r.date, done: r.status === 'released' ? dayOfIso(r.releasedAt) : null, dropped: r.status === 'archived' },
      ]),
  );
  const when = { today: today(), since: dayOfIso(p.at) };
  const out = new Map(
    [...standing(p.dates, now, when)].filter(([id]) => now.has(id)).map(([id, x]) => [id, { ...x, ...pickOf(now, id, p) }]),
  );
  const dated = Object.fromEntries(Object.entries(p.releases).map(([id, day]) => [id, [null, day]]));
  const releases = [...standing(dated, rel, when)].map(([id, x]) => ({ ...x, r: release(id) })).filter((x) => x.r);
  return { items: out, releases };
}
const pickOf = (now, id, p) => ({ i: now.get(id).i, own: p.dates[id] ? !p.dates[id][2] : now.get(id).own });

/** The promise that the pages of a plan compare with. 0 as the choice hides it on the timeline. */
export function usePromise(id, d, items) {
  const [want, choose] = useLocal(`promise.${id}`, null),
    list = d?.promises || [],
    cur = list.find((p) => p.id === want) || list[0],
    [data, , again] = useGet(cur ? `/plans/${id}/promises/${cur.id}` : null);
  useEffect(() => {
    if (cur && data) again();
  }, [d]);
  const p = data?.id === cur?.id ? data : null,
    at = useMemo(() => p && d && against(d, items, p), [items, p]);
  return { list, cur, p, at, on: want !== 0 && !!at, choose };
}

/** In words, how far something is from what was promised. */
export const slipText = (x) =>
  x.state === 'later'
    ? t('{n} later', { n: plural(x.by, 'day', 'days') })
    : x.state === 'early'
      ? t('{n} earlier', { n: plural(-x.by, 'day', 'days') })
      : { same: t('As promised'), none: t('No date now'), out: t('Left the plan'), new: t('Not in the promise') }[x.state];
export const slipTip = (x) =>
  [x.was ? t('Promised for {day}', { day: fmtDay(x.was) }) : null, slipText(x) + (x.open ? `, ${t('not finished yet')}` : '')]
    .filter(Boolean)
    .join('\n');
/** The same in a narrow column: +5 days, -2 days, or a check mark when nothing moved. */
export function Slip({ x }) {
  if (!x) return null;
  const far = x.state === 'later' || x.state === 'early';
  return (
    <span class={cx('slipx', x.state)} data-tip={slipTip(x)}>
      {far ? (
        <>
          <bdi dir="ltr">
            {x.by > 0 ? '+' : '−'}
            {num(Math.abs(x.by))}
          </bdi>{' '}
          {plural(Math.abs(x.by), 'day', 'days').replace(/^[\d.,٠-٩]+\s*/, '')}
        </>
      ) : x.state === 'same' ? (
        <Icon n="check" s={15} />
      ) : (
        { none: t('No date'), out: '–', new: t('New') }[x.state]
      )}
    </span>
  );
}

export const keepPromise = (d, changes) => show((done) => <Keep d={d} changes={changes} done={done} />);
function Keep({ d, changes, done }) {
  const [name, setName] = useState(() => t('Promise of {day}', { day: fmtDay(today()) })),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const r = await attempt(() => api.post(`/plans/${d.id}/promises`, { name }), t('Promised dates saved'));
    setBusy(false);
    if (r) done(r.id);
  };
  return (
    <Dialog
      title={t('Save the promised dates')}
      width={480}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" busy={busy} disabled={!name.trim()} onClick={save}>
            {t('Save')}
          </Btn>
        </>
      }
    >
      <p class="say">
        {t('Keeps the dates of all open work and releases as they are today. Later you see what moved, how far, and who moved it.')}
      </p>
      <Row label={t('Name')}>
        <Input autofocus value={name} onInput={setName} dir="auto" />
      </Row>
      {changes > 0 && (
        <Note tone="warn">
          {t('The changes of this scenario are not in it. Write them to the items first if they are part of what you promise.')}
        </Note>
      )}
    </Dialog>
  );
}

/** Which promise the timeline compares with, and looking after them. */
export function PromiseMenu({ d, pro, may, changes, again }) {
  if (!pro.list.length) return null;
  const { cur } = pro;
  return (
    <Menu
      align="end"
      button={(b) => (
        <Btn icon="handshake" on={pro.on} {...b}>
          {t('Promised dates')}
        </Btn>
      )}
      items={[
        { head: t('Compare with') },
        ...pro.list.map((p) => ({
          icon: 'calendar-check',
          label: p.name,
          about: dots(user(p.byId)?.name, fmtDay(dayOfIso(p.at))),
          on: pro.on && p.id === cur.id,
          onClick: () => pro.choose(p.id),
        })),
        { icon: 'eye-off', label: t('Do not compare'), on: !pro.on, onClick: () => pro.choose(0) },
        ...(may
          ? [
              '-',
              {
                icon: 'plus',
                label: t("Save today's dates"),
                onClick: async () => {
                  const id = await keepPromise(d, changes);
                  if (id) {
                    await again();
                    pro.choose(id);
                  }
                },
              },
              pro.on && {
                icon: 'pencil',
                label: t('Rename "{name}"', { name: cur.name }),
                onClick: async () => {
                  const name = await prompt(t('Rename'), { value: cur.name });
                  if (name && (await attempt(() => api.patch(`/plans/${d.id}/promises/${cur.id}`, { name })))) again();
                },
              },
              pro.on && {
                icon: 'trash-2',
                bad: true,
                label: t('Delete "{name}"', { name: cur.name }),
                onClick: async () => {
                  if (
                    (await confirm(
                      t('Delete "{name}"?', { name: cur.name }),
                      t('You can no longer compare with these dates. The items stay as they are.'),
                      t('Delete'),
                      { bad: true },
                    )) &&
                    (await attempt(() => api.del(`/plans/${d.id}/promises/${cur.id}`)))
                  )
                    again();
                },
              },
            ]
          : []),
      ]}
    />
  );
}

const ORDER = { later: 0, none: 1, out: 2, early: 3 };
const SHOWN = 10;
/** The part of a plan's summary that says whether its promise holds. */
export function Against({ d, pro, may, ch, again }) {
  const [whole, setWhole] = useState(false),
    changes = Object.keys(ch).length;
  if (!pro.list.length)
    return !may ? null : (
      <section class="panel">
        <h3>{t('Promised dates')}</h3>
        <Empty
          small
          icon="handshake"
          title={t('No promised dates yet')}
          text={t('Save the dates you agreed on with the client or the team. Later you see here what moved, how far, and who moved it.')}
        >
          <Btn onClick={async () => (await keepPromise(d, changes)) && again()}>{t("Save today's dates")}</Btn>
        </Empty>
      </section>
    );
  if (!pro.at) return null;
  const { p, at, cur } = pro,
    list = [...at.items.values()],
    count = [...at.releases, ...list.filter((x) => x.own)],
    n = (...s) => count.filter((x) => s.includes(x.state)).length;
  const kept = n('same', 'early'),
    held = kept + n('later', 'none'),
    far = Math.max(0, ...count.map((x) => (x.state === 'later' ? x.by : 0)));
  const sorted = (l) =>
    l.filter((x) => x.state in ORDER).sort((a, b) => ORDER[a.state] - ORDER[b.state] || Math.abs(b.by || 0) - Math.abs(a.by || 0));
  const rows = [...sorted(at.releases), ...sorted(list)],
    some = whole ? rows : rows.slice(0, SHOWN);
  const nameOf = (x) => (x.r ? t('Release {name}', { name: x.r.name }) : x.i.summary);
  const text = () =>
    [
      t('{plan}, against the dates of {day}', { plan: d.name, day: fmtDay(dayOfIso(p.at)) }),
      ...rows.map(
        (x) =>
          `- ${t('{name}: promised {was}, now {now} ({slip})', { name: nameOf(x), was: fmtDay(x.was), now: x.end ? fmtDay(x.end) : t('no date'), slip: slipText(x) })}`,
      ),
    ].join('\n');
  return (
    <section class="panel">
      <header>
        <h3>{t('Against the promised dates')}</h3>
        <span class="sp" />
        {pro.list.length > 1 && (
          <Pick
            small
            value={cur.id}
            options={pro.list.map((x) => ({ id: x.id, label: x.name, hint: fmtDay(dayOfIso(x.at)) }))}
            onChange={pro.choose}
            label={t('Compare with')}
          />
        )}
        {rows.length > 0 && (
          <Btn small icon="copy" onClick={() => copy(text()).then(() => toast(t('Copied')))}>
            {t('Copy as text')}
          </Btn>
        )}
      </header>
      <p class="mut mb">
        {t('{name}, saved by {who} on {day}', { name: cur.name, who: user(p.byId)?.name || t('Nobody'), day: fmtDay(dayOfIso(p.at)) })}
      </p>
      <div class="stats">
        <Stat
          label={t('On time')}
          value={`${held ? Math.round((kept / held) * 100) : 100}%`}
          note={t('{done} of {n}', { done: num(kept), n: num(held) })}
        />
        <Stat
          label={t('Later than promised')}
          value={num(n('later'))}
          tone={n('later') ? 'bad' : undefined}
          note={far ? t('up to {n}', { n: plural(far, 'day', 'days') }) : undefined}
        />
        {n('none') > 0 && <Stat label={t('No date now')} value={num(n('none'))} tone="warn" />}
        {n('out') > 0 && <Stat label={t('Left the plan')} value={num(n('out'))} />}
        <Stat label={t('Not in the promise')} value={num(n('new'))} note={n('new') ? t('came or got a date since') : undefined} />
      </div>
      {!rows.length ? (
        <p class="mut mt">{t('Nothing moved. Everything is where it was promised.')}</p>
      ) : (
        <div class="mt" style={{ overflow: 'auto' }}>
          <table class="tbl folds">
            <thead>
              <tr>
                <th>{t('What moved')}</th>
                <th class="nowrap">{t('Promised, and now')}</th>
                <th>{t('Difference')}</th>
                <th>{t('Moved last by')}</th>
              </tr>
            </thead>
            <tbody>
              {some.map((x) => {
                const m = x.i && p.moves[x.i.id],
                  c = x.i && ch[x.i.id],
                  tried = c && ('due' in c || 'sprintId' in c);
                return (
                  <tr
                    key={x.r ? `r${x.r.id}` : x.i.id}
                    class="act"
                    onClick={() =>
                      x.r ? (location.hash = `#/p/${S.projects.get(x.r.projectId).key}/releases/${x.r.id}`) : openItem(x.i.key)
                    }
                  >
                    <td class="su">
                      <span class="rowkey" style={{ maxWidth: '100%' }}>
                        {x.r ? <Icon n="rocket" s={16} /> : <TypeIcon id={x.i.typeId} />}
                        <span class="cut" dir="auto">
                          {nameOf(x)}
                        </span>
                      </span>
                    </td>
                    <td class="nowrap">
                      <span class="was one_">
                        <s>{fmtDay(x.was)}</s>
                        <Icon n="arrow-right" s={13} />
                        <b>{x.end ? fmtDay(x.end) : '–'}</b>
                      </span>
                    </td>
                    <td class="nowrap">
                      <span class={cx('slipx', x.state)}>{slipText(x)}</span>
                      {x.open && <small class="mut"> {t('not finished yet')}</small>}
                    </td>
                    <td class="nowrap">
                      {tried ? (
                        <span class="mut">{t('Only in this scenario')}</span>
                      ) : m ? (
                        <span class="rowkey">
                          {m.byId ? <Person id={m.byId} /> : <span class="mut">{t('A rule')}</span>}
                          <small class="mut">
                            {commas([fmtDay(dayOfIso(m.at)), m.n > 1 && plural(m.n, 'time', 'times')].filter(Boolean))}
                          </small>
                        </span>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length > SHOWN && (
            <button type="button" class="link mt" onClick={() => setWhole(!whole)}>
              {whole ? t('Show less') : t('Show all {n}', { n: num(rows.length) })}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
