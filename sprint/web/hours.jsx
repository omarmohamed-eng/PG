// Hours: a week of work written in a table. One person's week can be filled in, a team's can be read.
import { useState } from 'preact/hooks';
import {
  S,
  api,
  attempt,
  cx,
  fmtDay,
  fmtMin,
  fmtWeekday,
  num,
  oops,
  openItem,
  projects,
  setQ,
  t,
  toast,
  today,
  uniq,
  use,
  useChanges,
  useGet,
  usePhone,
  user,
} from './lib.js';
import { Avatar, Bones, Btn, Drop, Empty, Ib, Icon, Input, Oops, Person, Pick, Seg } from './ui.jsx';
import { TypeIcon, projectOpts, userOpts } from './bits.jsx';
import { FindItem } from './find.jsx';
import { addDays, dow, range } from '../shared/dates.js';

const off = (d) => (S.settings.weekend || [5, 6]).includes(dow(d));
const sum = (l) => l.reduce((a, r) => a + r.minutes, 0);
export const weekOf = (d) => addDays(d, -((dow(d) - (S.settings.weekStart ?? 0) + 7) % 7));
const short = (m) => (m ? num(m / 60, 2) : '');
const ItemName = ({ r }) => (
  <span class="rowkey">
    <TypeIcon id={r.typeId} />
    <a
      class="key"
      href={`#/i/${r.key}`}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) return;
        e.preventDefault();
        openItem(r.key);
      }}
    >
      {r.key}
    </a>
    <span class="cut" dir="auto">
      {r.summary}
    </span>
  </span>
);

/** rows of time against days. cell(row, day, logs) may draw its own cell. */
export function Sheet({ rows, days, by = 'person', cell, extra = [], foot }) {
  const phone = usePhone(),
    long = days.length > 9,
    first = phone ? 128 : long ? 170 : 240,
    each = long ? 60 : phone ? 64 : 86;
  const kinds =
    by === 'person'
      ? uniq(rows.map((r) => r.userId)).map((id) => ({ id, name: <Person id={id} />, sort: user(id)?.name || '' }))
      : [...new Map([...rows, ...extra].map((r) => [r.itemId, r])).values()].map((r) => ({
          id: r.itemId,
          name: <ItemName r={r} />,
          sort: r.key,
          r,
        }));
  const of = (k) => rows.filter((r) => (by === 'person' ? r.userId : r.itemId) === k);
  kinds.sort((a, b) => sum(of(b.id)) - sum(of(a.id)) || (a.sort < b.sort ? -1 : 1));
  const now = today();
  return (
    <div class="sheetbox">
      <table class="hours" style={{ minWidth: first + days.length * each + 76 }}>
        <colgroup>
          <col style={{ width: long || phone ? first : 'auto' }} />
          {days.map((d) => (
            <col key={d} style={{ width: long ? undefined : each }} />
          ))}
          <col style={{ width: 76 }} />
        </colgroup>
        <thead>
          <tr>
            <th>{by === 'person' ? t('Person') : t('Item')}</th>
            {days.map((d) => (
              <th key={d} class={cx(off(d) && 'off', d === now && 'now')}>
                {fmtWeekday(d)}
                <b>{fmtDay(d)}</b>
              </th>
            ))}
            <th class="tot">{t('Total')}</th>
          </tr>
        </thead>
        <tbody>
          {kinds.map((k) => {
            const l = of(k.id);
            return (
              <tr key={k.id}>
                <th>{k.name}</th>
                {days.map((d) => {
                  const x = l.filter((r) => r.day === d);
                  return (
                    <td key={d} class={cx(off(d) && 'off')}>
                      {cell ? cell(k, d, x) : short(sum(x))}
                    </td>
                  );
                })}
                <td class="tot">{short(sum(l.filter((r) => days.includes(r.day))))}</td>
              </tr>
            );
          })}
          {foot}
        </tbody>
        <tfoot>
          <tr>
            <th>{t('Total')}</th>
            {days.map((d) => (
              <td key={d}>{short(sum(rows.filter((r) => r.day === d)))}</td>
            ))}
            <td>{short(sum(rows.filter((r) => days.includes(r.day))))}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** The logs of one item on one day, and a line to add more. */
function LogBox({ item, day, logs, close, done }) {
  const [v, set] = useState(''),
    [note, setNote] = useState(''),
    [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault();
    if (!v.trim()) return;
    setBusy(true);
    try {
      await api.post(`/items/${item.key}/work`, {
        minutes: /^\d+([.,]\d+)?$/.test(v.trim()) ? `${v.trim().replace(',', '.')}h` : v,
        day,
        note,
      });
      done();
      close();
    } catch (x) {
      oops(x);
      setBusy(false);
    }
  };
  return (
    <div class="logpop">
      <b>
        {item.key} · {fmtWeekday(day, 'long')} {fmtDay(day)}
      </b>
      {logs.length > 0 && (
        <ul>
          {logs.map((l) => (
            <li key={l.id}>
              <b>{fmtMin(l.minutes)}</b>
              <span class="grow" dir="auto">
                {l.note || <i class="mut">{t('No note')}</i>}
              </span>
              <Ib
                n="trash-2"
                s={15}
                label={t('Delete')}
                bad
                onClick={() => attempt(() => api.del(`/work/${l.id}`)).then((r) => r && done())}
              />
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} class="stack">
        <Input autofocus value={v} onInput={set} placeholder={t('Hours, like 1.5 or 1h 30m')} aria-label={t('Hours, like 1.5 or 1h 30m')} />
        <Input
          value={note}
          onInput={setNote}
          placeholder={t('What was done (optional)')}
          aria-label={t('What was done (optional)')}
          dir="auto"
        />
        <Btn kind="hot" busy={busy} type="submit">
          {t('Add time')}
        </Btn>
      </form>
    </div>
  );
}

export function Hours() {
  const q = use(() => S.route.q),
    week = weekOf(q.week || today()),
    days = range(week, addDays(week, 6)),
    who = q.who || 'me',
    team = S.teams.find((x) => `t${x.id}` === who),
    pid = Number(q.project) || null,
    one = who === 'me' ? S.me.id : /^\d+$/.test(who) ? Number(who) : null;
  const [by, setBy] = useState('person'),
    [added, setAdded] = useState([]);
  const url = `/reports/time?from=${week}&to=${addDays(week, 6)}${one ? `&userId=${one}` : ''}${team ? `&teamId=${team.id}` : ''}${pid ? `&projectId=${pid}` : ''}`,
    [d, e, again] = useGet(url),
    [open] = useGet(
      who === 'me'
        ? '/search?limit=30&jql=' + encodeURIComponent('assignee = currentUser() AND statusCategory = "In Progress" ORDER BY updated DESC')
        : null,
    );
  useChanges(() => true, again);
  const guess = who === 'me' && week === weekOf(today()) ? (open?.items || []).filter((i) => !pid || i.projectId === pid).slice(0, 8) : [],
    extra = [...guess, ...added].map((i) => ({ itemId: i.id, key: i.key, summary: i.summary, typeId: i.typeId, projectId: i.projectId }));
  const total = d ? sum(d.rows) : 0,
    need = days.filter((x) => !off(x)).length * 480;
  const move = (n) => setQ({ week: addDays(week, n * 7) });
  const people = [
    { id: 'me', label: t('My week'), node: <Avatar id={S.me.id} size={22} tip={false} /> },
    { id: 'all', label: t('Everyone'), node: <Icon n="users" s={17} /> },
    ...S.teams.map((x) => ({ id: `t${x.id}`, label: x.name, group: t('Teams'), node: <Icon n="users-round" s={17} /> })),
    ...userOpts(null, false)
      .filter((u) => u.id !== S.me.id)
      .map((u) => ({ ...u, id: String(u.id), group: t('People') })),
  ];
  const cell =
    who !== 'me'
      ? null
      : (k, day, logs) => (
          <Drop
            width={332}
            button={(b) => (
              <button
                type="button"
                class={logs.length ? 'has' : ''}
                aria-label={`${k.r.key} ${fmtDay(day)}: ${short(sum(logs)) || t('nothing')}`}
                {...b}
              >
                {short(sum(logs)) || '+'}
              </button>
            )}
          >
            {(close) => (
              <LogBox
                item={k.r}
                day={day}
                logs={logs}
                close={close}
                done={() => {
                  again();
                  toast(t('Saved'));
                }}
              />
            )}
          </Drop>
        );
  return (
    <div class="page mid">
      <header class="phead">
        <div>
          <h1>{t('Timesheet')}</h1>
          <p>{t('The time written on items, week by week.')}</p>
        </div>
        <span class="sp" />
        <Btn icon="download" onClick={() => csv(d, days)} disabled={!total}>
          {t('Export')}
        </Btn>
      </header>
      <div class="filters">
        <Ib n="chevron-left" label={t('Week before')} onClick={() => move(-1)} />
        <b class="nowrap">
          {fmtDay(week)} – {fmtDay(addDays(week, 6))}
        </b>
        <Ib n="chevron-right" label={t('Week after')} onClick={() => move(1)} />
        {week !== weekOf(today()) && (
          <Btn small onClick={() => setQ({ week: null })}>
            {t('This week')}
          </Btn>
        )}
        <Pick value={who} options={people} onChange={(v) => setQ({ who: v === 'me' ? null : v })} label={t('Whose time')} />
        <Pick
          value={pid}
          options={[{ id: null, label: t('All projects') }, ...projectOpts(projects())]}
          placeholder={t('All projects')}
          onChange={(v) => setQ({ project: v })}
          label={t('Project')}
        />
        {who !== 'me' && !one && (
          <Seg
            value={by}
            options={[
              { id: 'person', label: t('People') },
              { id: 'item', label: t('Items') },
            ]}
            onChange={setBy}
          />
        )}
        <span class="sp" />
        {one && d && <span class="mut">{t('{a} of {b} hours this week', { a: num(total / 60, 2), b: num(need / 60) })}</span>}
      </div>
      {e ? (
        <Oops e={e} again={again} />
      ) : !d ? (
        <Bones n={6} h={36} />
      ) : !d.rows.length && !extra.length ? (
        <Empty
          icon="clock"
          title={t('No time was written in this week')}
          text={who === 'me' ? t('Add an item, then click a day to write the hours you spent on it.') : undefined}
        />
      ) : (
        <Sheet rows={d.rows} days={days} by={one ? 'item' : by} cell={cell} extra={extra} />
      )}
      {who === 'me' && (
        <div class={cx('mt flex', d && !d.rows.length && !extra.length && 'mid-x')}>
          <FindItem
            skip={[...(d?.rows.map((r) => r.itemId) || []), ...extra.map((r) => r.itemId)]}
            onPick={(i) => setAdded([...added, i])}
            button={(b) => (
              <Btn icon="plus" {...b}>
                {t('Add another item')}
              </Btn>
            )}
          />
          {(d?.rows.length || extra.length) > 0 && <span class="mut">{t('Click a cell to write time in it. The numbers are hours.')}</span>}
        </div>
      )}
    </div>
  );
}
/** The sheet as a file for Excel. */
function csv(d, days) {
  const esc = (s) => {
    const x = String(s ?? '');
    const y = /^[=+\-@\t]/.test(x) ? `'${x}` : x;
    return /[",\n]/.test(y) ? `"${y.replace(/"/g, '""')}"` : y;
  };
  const rows = [
    [t('Day'), t('Person'), t('Project'), t('Key'), t('Title'), t('Hours'), t('Note')],
    ...d.rows.map((r) => [
      r.day,
      user(r.userId)?.name,
      S.projects.get(r.projectId)?.name,
      r.key,
      r.summary,
      num(r.minutes / 60, 2),
      r.note,
    ]),
  ];
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `time-${days[0]}.csv`;
  a.click();
  api.post('/time/saved', { from: days[0], to: days.at(-1) }).catch(() => {});
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
