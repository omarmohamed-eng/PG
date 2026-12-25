// The list of projects, and starting a new one from a template.
import { useEffect, useMemo, useState } from 'preact/hooks';
import { L, S, ago, api, attempt, cx, finds, go, num, reboot, t, toast, use, useGet, usePhone } from './lib.js';
import { Area, Bones, Btn, Colors, Empty, Ib, Icon, Input, Menu, Oops, Person, Pick, Pill, Row, Seg, confirm, userOpt } from './ui.jsx';
import { Square, people } from './bits.jsx';
import { AccessPick } from './settings.jsx';
import { projMenu, toggleStar } from './shell.jsx';
import { errText } from './errors.js';
import { leftOf } from './zig.jsx';

export function Projects() {
  const [at, set] = useState('on'),
    [q, setQ] = useState(''),
    [n] = useGet('/projects/numbers'),
    all = use(() => [...S.projects.values()].sort((a, b) => a.name.localeCompare(b.name))),
    stars = use(() => S.me.stars.filter((s) => s.kind === 'project').map((s) => s.id));
  const by = {
      on: all.filter((p) => !p.archivedAt && !p.sandboxOf),
      box: all.filter((p) => !p.archivedAt && p.sandboxOf),
      off: all.filter((p) => p.archivedAt),
    },
    l = by[at].filter((p) => !q || finds(`${p.name} ${p.key}`, q)).sort((a, b) => stars.includes(b.id) - stars.includes(a.id));
  const tabs = [
    ['on', t('Active')],
    ...(by.box.length ? [['box', t('Sandboxes')]] : []),
    ...(by.off.length ? [['off', t('Archived')]] : []),
  ];
  return (
    <div class="page">
      <header class="phead">
        <h1>{t('Projects')}</h1>
        <span class="sp" />
        {S.me.role !== 'guest' && (
          <a class="btn hot" href="#/new">
            <Icon n="plus" s={16} />
            {t('New project')}
          </a>
        )}
      </header>
      <div class="filters">
        <label class="find box wide">
          <Icon n="search" s={16} />
          <input
            value={q}
            onInput={(e) => setQ(e.currentTarget.value)}
            placeholder={t('Search projects')}
            aria-label={t('Search projects')}
          />
        </label>
        {tabs.length > 1 && (
          <Seg
            value={at}
            onChange={set}
            label={t('Which projects')}
            options={tabs.map(([id, label]) => ({
              id,
              label: (
                <>
                  {label}
                  <span class="segn">{num(by[id].length)}</span>
                </>
              ),
            }))}
          />
        )}
      </div>
      {!l.length ? (
        <Empty icon="folder-search" title={q ? t('No project matches') : t('No projects yet')}>
          {!q && S.me.role !== 'guest' && (
            <a class="btn hot" href="#/new">
              {t('Start the first project')}
            </a>
          )}
        </Empty>
      ) : (
        <div class="tablebox">
          <table class="tbl projs">
            <thead>
              <tr>
                <th class="st">
                  <span class="vh">{t('Starred')}</span>
                </th>
                <th>{t('Name')}</th>
                <th>{t('Key')}</th>
                <th>{t('Now')}</th>
                <th class="n">{t('Open')}</th>
                <th class="n">{t('Finished in 2 weeks')}</th>
                <th>{t('Lead')}</th>
                <th>{t('Last change')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {l.map((p) => (
                <Line key={p.id} p={p} n={n?.[p.id]} star={stars.includes(p.id)} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
function Line({ p, n, star }) {
  const s = p.sprints.find((x) => x.state === 'active'),
    left = leftOf(s);
  return (
    <tr class="act" onClick={(e) => !e.target.closest('a,button') && go(`/p/${p.key}`)}>
      <td class="st">
        <Ib
          n="star"
          s={16}
          on={star}
          class={star && 'gold'}
          label={star ? t('Remove from starred') : t('Add to starred')}
          onClick={() => toggleStar('project', p.id)}
        />
      </td>
      <td class="su">
        <a href={`#/p/${p.key}`} class="person">
          <Square p={p} s={28} />
          <span class="cut">
            <b dir="auto">{p.name}</b>
            {p.description && (
              <small class="cut" dir="auto">
                {p.description}
              </small>
            )}
          </span>
        </a>
      </td>
      <td class="mut">{p.key}</td>
      <td>
        {p.archivedAt ? (
          <Pill icon="archive">{t('Archived')}</Pill>
        ) : s ? (
          <span class="nowrap">
            {s.name}
            {left && <small class={cx('under', left.late ? 'bad-ink' : 'mut')}>{left.text}</small>}
          </span>
        ) : (
          <span class="mut">{p.kind === 'scrum' ? t('No sprint is running') : t('Kanban')}</span>
        )}
      </td>
      <td class="n">{num(n?.open || 0)}</td>
      <td class="n">{num(n?.done || 0)}</td>
      <td>
        <Person id={p.leadId} size={24} none={t('Nobody')} />
      </td>
      <td class="mut nowrap">{n?.at ? ago(n.at) : ''}</td>
      <td>
        <Menu
          align="end"
          button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: p.name })} {...b} />}
          items={[
            ...projMenu(p),
            p.role === 'admin' && {
              icon: p.archivedAt ? 'archive-restore' : 'archive',
              label: p.archivedAt ? t('Bring it back') : t('Archive'),
              onClick: async () => {
                if (
                  p.archivedAt ||
                  (await confirm(
                    t('Archive {name}?', { name: p.name }),
                    t('It stays readable, and you can bring it back any time.'),
                    t('Archive'),
                  ))
                )
                  attempt(() => api.post(`/projects/${p.id}/archive`, { on: !p.archivedAt }));
              },
            },
          ]}
        />
      </td>
    </tr>
  );
}

/** A small picture of the board that a template makes. */
function Mini({ x }) {
  const cols = x.statuses.slice(0, 5),
    types = x.types.filter((y) => y.level === undefined || y.level === 0),
    base = types.filter((y) => !/epic|subtask/i.test(y.name)),
    n = [3, 2, 2, 1, 2],
    w = [82, 64, 74, 56, 70];
  let k = 0;
  return (
    <div class="mini_" aria-hidden="true">
      {cols.map((c, i) => (
        <div key={i}>
          <b class="cut" dir="auto">
            {c}
          </b>
          {Array.from({ length: n[i] }, (_, j) => {
            const y = base[k++ % Math.max(1, base.length)];
            return (
              <span key={j}>
                <i style={{ width: `${w[(i + j) % 5]}%` }} />
                <i style={{ width: `${w[(i + j + 2) % 5] - 24}%` }} />
                {y && (
                  <em style={{ background: y.color }}>
                    <Icon n={y.icon} s={9} w={3} />
                  </em>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
export function NewProject() {
  const phone = usePhone(),
    [d, err, again] = useGet('/templates'),
    [id, setId] = useState('scrum'),
    [v, set] = useState({ name: '', key: '', access: 'open', leadId: S.me.id, color: S.projects.size % 8, description: '' }),
    [own, setOwn] = useState(false),
    [bad, setBad] = useState(null),
    [busy, setBusy] = useState(false),
    put = (k) => (x) => {
      set((o) => ({ ...o, [k]: x }));
      setBad(null);
    };
  useEffect(() => {
    if (own || !v.name.trim()) return undefined;
    const tm = setTimeout(
      () =>
        api.get(`/projects/key?name=${encodeURIComponent(v.name)}`).then(
          (r) => set((o) => ({ ...o, key: r.key })),
          () => {},
        ),
      200,
    );
    return () => clearTimeout(tm);
  }, [v.name, own]);
  const x = useMemo(() => [...(d?.ready || []), ...(d?.own || [])].find((y) => y.id === id), [d, id]);
  const send = async () => {
    setBusy(true);
    try {
      const r = await api.post('/projects', { ...v, template: id, lang: L.lang });
      await reboot();
      const p = S.projects.get(r.id);
      toast(t('{name} is ready', { name: v.name }));
      go(`/p/${p.key}/${p.kind === 'scrum' ? 'backlog' : 'board'}`);
    } catch (e) {
      setBad(e);
      setBusy(false);
    }
  };
  if (S.me.role === 'guest')
    return (
      <div class="page">
        <Empty icon="lock" title={t('Guests cannot start projects')} />
      </div>
    );
  if (err)
    return (
      <div class="page">
        <Oops e={err} again={again} />
      </div>
    );
  if (!d)
    return (
      <div class="page">
        <Bones n={8} h={40} />
      </div>
    );
  const Card = ({ y, about, icon }) => (
    <button type="button" role="radio" aria-checked={y.id === id} class={cx('tcard', y.id === id && 'on')} onClick={() => setId(y.id)}>
      <span class="tile">
        <Icon n={icon} s={19} />
      </span>
      <span>
        <b>{t(y.name)}</b>
        <small>{about}</small>
      </span>
    </button>
  );
  const drop = async (y) => {
    if (
      (await confirm(t('Delete the template {name}?', { name: y.name }), t('Projects made from it stay as they are.'), t('Delete'), {
        bad: true,
      })) &&
      (await attempt(() => api.del(`/templates/${y.id}`)))
    ) {
      setId('scrum');
      again();
    }
  };
  return (
    <div class="page newproj">
      <header class="phead">
        <div>
          <h1>{t('New project')}</h1>
          <p>{t('Pick the way the team works. Everything in it can be changed later.')}</p>
        </div>
        <span class="sp" />
        {S.admin && (
          <a class="btn" href="#/admin/import">
            <Icon n="file-up" s={16} />
            {t('Bring a project from Jira')}
          </a>
        )}
      </header>
      <div class="npcols">
        <div>
          <div class="tcards" role="radiogroup" aria-label={t('Template')}>
            {d.ready.map((y) => (
              <Card key={y.id} y={y} about={t(y.about)} icon={y.icon} />
            ))}
          </div>
          {d.own.length > 0 && (
            <>
              <h3 class="seth">{t('Your templates')}</h3>
              <div class="tcards" role="radiogroup" aria-label={t('Your templates')}>
                {d.own.map((y) => (
                  <div class="ownt" key={y.id}>
                    <Card y={y} about={y.description || t('Saved from a project')} icon="layout-template" />
                    {S.admin && (
                      <Ib n="trash-2" s={15} label={t('Delete the template {name}?', { name: y.name })} onClick={() => drop(y)} />
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
          {x?.statuses && (
            <section class="tshow">
              <header>
                <b>{t(x.name)}</b>
                <span class="mut">{x.kind === 'scrum' ? t('Backlog, sprints and a board') : t('A board that never stops')}</span>
                <span class="sp" />
                {x.types.map((y) => (
                  <span key={y.name} class="ttype">
                    <i class="ty" style={{ '--c': y.color, width: 17, height: 17 }}>
                      <Icon n={y.icon} s={11} w={2.5} />
                    </i>
                    {y.name}
                  </span>
                ))}
              </header>
              <Mini x={x} />
            </section>
          )}
        </div>
        <form
          class="panel npform"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <Row label={t('Name')} need>
            <Input
              value={v.name}
              onInput={put('name')}
              autofocus={!phone}
              maxLength={80}
              placeholder={t('For example Booking app')}
              dir="auto"
            />
          </Row>
          <Row label={t('Key')} help={t('Every item starts with it, like {key}-1.', { key: v.key || 'APP' })} err={bad && errText(bad, t)}>
            <Input
              value={v.key}
              onInput={(k) => {
                setOwn(!!k);
                put('key')(
                  k
                    .toUpperCase()
                    .replace(/[^A-Z0-9]/g, '')
                    .slice(0, 10),
                );
              }}
              class="short"
              dir="ltr"
            />
          </Row>
          <Row label={t('Lead')}>
            <Pick
              search
              value={v.leadId}
              options={people()
                .filter((u) => u.role !== 'guest')
                .map((u) => userOpt(u.id))}
              onChange={put('leadId')}
            />
          </Row>
          <Row label={t('Colour')}>
            <Colors value={v.color} onChange={put('color')} />
          </Row>
          <Row label={t('Who can open it')}>
            <AccessPick value={v.access} onChange={put('access')} />
          </Row>
          <Row label={t('What it is about')}>
            <Area rows={2} value={v.description} onInput={put('description')} dir="auto" />
          </Row>
          <Btn kind="hot" type="submit" busy={busy} disabled={!v.name.trim() || !v.key}>
            {t('Create project')}
          </Btn>
        </form>
      </div>
    </div>
  );
}
