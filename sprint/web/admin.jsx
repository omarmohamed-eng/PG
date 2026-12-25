// The admin pages: people, the company, security, code, bringing data in, and looking after the system.
import { useMemo, useRef, useState } from 'preact/hooks';
import {
  S,
  T,
  ago,
  api,
  attempt,
  cx,
  finds,
  fmtDay,
  fmtFull,
  fmtSize,
  go,
  num,
  plural,
  reboot,
  req,
  setQ,
  t,
  toast,
  use,
  useGet,
  user,
} from './lib.js';
import {
  Area,
  Avatar,
  Bones,
  Btn,
  Check,
  Copy,
  Dialog,
  Empty,
  Ib,
  Icon,
  Input,
  Menu,
  Note,
  Oops,
  Pick,
  Pill,
  Row,
  Seg,
  Switch,
  chooseFiles,
  confirm,
  copy,
  prompt,
  show,
} from './ui.jsx';
import { FieldList, Head, SaveBar } from './settings.jsx';
import { Sections } from './sections.jsx';
import { EveryLive } from './live.jsx';
import { Columns, Figure, Stat } from './charts.jsx';
import { errText } from './errors.js';
import { roleName } from './teams.jsx';
import { Accent } from './me.jsx';
import { Logo } from './shell.jsx';

const TABS = [
  ['overview', T('Overview'), 'gauge', T('The company')],
  ['people', T('People'), 'users', T('The company')],
  ['company', T('Company'), 'building-2', T('The company')],
  ['fields', T('Shared fields'), 'text-cursor-input', T('How work is done')],
  ['repos', T('GitHub'), 'git-branch', T('How work is done')],
  ['import', T('Bring data in'), 'file-up', T('How work is done')],
  ['security', T('Security'), 'shield', T('Looking after it')],
  ['audit', T('Audit log'), 'scroll-text', T('Looking after it')],
  ['backups', T('Backups'), 'database-backup', T('Looking after it')],
];
export function Admin({ tab }) {
  if (!S.admin)
    return (
      <div class="page">
        <Empty icon="lock" title={t('Only admins can open this page')}>
          <a class="btn" href="#/">
            {t('Go to the start')}
          </a>
        </Empty>
      </div>
    );
  const at = TABS.some((x) => x[0] === tab) ? tab : 'overview',
    Body = {
      overview: Overview,
      people: People,
      company: Company,
      fields: Fields,
      repos: Repos,
      import: Import,
      security: Security,
      audit: Audit,
      backups: Backups,
    }[at];
  return (
    <Sections base="/admin" title={t('Admin')} list={TABS} at={at} wide={['people', 'audit', 'overview', 'import'].includes(at)}>
      <Body />
    </Sections>
  );
}
const Loading = ({ e, again, n = 6 }) => (e ? <Oops e={e} again={again} /> : <Bones n={n} h={34} />);

// ---- overview
const TIP = {
  quiet_people: [
    (n) => t('{n} have not signed in for 60 days', { n: plural(n, 'person', 'people') }),
    'user-round-x',
    () => '/admin/people',
  ],
  unused_fields: [
    (n) => t('{n} hold no answer in any item', { n: plural(n, 'field', 'fields') }),
    'text-cursor-input',
    () => '/admin/fields',
  ],
  idle_projects: [(n) => t('{n} had no change for 90 days', { n: plural(n, 'project', 'projects') }), 'folder-clock', () => '/projects'],
  stale_items: [
    (n) => t('{n} waited untouched for 4 months', { n: plural(n, 'item', 'items') }),
    'hourglass',
    () => `/search?jql=${encodeURIComponent('statusCategory = "To Do" AND updated < -120d ORDER BY updated')}`,
  ],
  failing_rules: [(n) => t('{n} stopped with an error', { n: plural(n, 'rule', 'rules') }), 'zap-off', () => '/rules'],
  no_lead: [(n) => t('{n} have nobody who leads them', { n: plural(n, 'project', 'projects') }), 'crown', () => '/projects'],
  old_sandboxes: [(n) => t('{n} are older than a month', { n: plural(n, 'sandbox', 'sandboxes') }), 'flask-conical', () => '/projects'],
};
function Overview() {
  const [d, e, again] = useGet('/admin/insights');
  if (!d) return <Loading e={e} again={again} />;
  const s1 = [{ name: t('People who changed something'), color: 'var(--c1)' }],
    s2 = [
      { name: t('Created'), color: 'var(--c2)' },
      { name: t('Finished'), color: 'var(--c1)' },
    ],
    weeks = d.weeks.map((w) => ({ key: w.week, label: fmtDay(w.week) }));
  return (
    <div class="stackwide">
      <section class="panel">
        <div class="stats">
          <Stat label={t('People')} value={num(d.people.total)} note={t('{n} active this week', { n: num(d.people.week) })} />
          <Stat label={t('Projects')} value={num(d.projects)} />
          <Stat label={t('Items')} value={num(d.items.total)} note={t('{n} open', { n: num(d.items.open) })} />
          <Stat
            label={t('Rules')}
            value={num(d.rules.total)}
            note={
              d.rules.failed
                ? t('{a} of {b} runs failed in 30 days', { a: num(d.rules.failed), b: num(d.rules.runs) })
                : t('{n} runs in 30 days', { n: num(d.rules.runs) })
            }
          />
          <Stat label={t('Space used')} value={fmtSize(d.storage.db + d.storage.files)} note={plural(d.storage.count, 'file', 'files')} />
        </div>
      </section>
      <section class="panel">
        <h3>{t('Worth a look')}</h3>
        {d.tips.length ? (
          <div class="tips_">
            {d.tips.map((x) => {
              const y = TIP[x.kind];
              return (
                y && (
                  <a key={x.kind} href={`#${y[2](x)}`}>
                    <span class="tile warn">
                      <Icon n={y[1]} s={18} />
                    </span>
                    <span class="grow">
                      <b>{y[0](x.n)}</b>
                      <small class="mut cut">{x.list.map((l) => l.name).join(t(', '))}</small>
                    </span>
                    <Icon n="chevron-right" s={16} />
                  </a>
                )
              );
            })}
          </div>
        ) : (
          <p class="mut">{t('Everything is tidy.')}</p>
        )}
      </section>
      <div class="roomcols even">
        <section class="panel">
          <Figure
            title={t('People at work, week by week')}
            series={s1}
            table={{ head: [t('Week of'), s1[0].name], rows: d.weeks.map((w) => [fmtDay(w.week), num(w.people)]) }}
          >
            <Columns
              rows={weeks.map((w, i) => ({ ...w, vs: [d.weeks[i].people] }))}
              series={s1}
              h={210}
              label={t('People at work, week by week')}
            />
          </Figure>
        </section>
        <section class="panel">
          <Figure
            title={t('Created and finished')}
            series={s2}
            table={{
              head: [t('Week of'), ...s2.map((x) => x.name)],
              rows: d.weeks.map((w) => [fmtDay(w.week), num(w.created), num(w.done)]),
            }}
          >
            <Columns
              rows={weeks.map((w, i) => ({ ...w, vs: [d.weeks[i].created, d.weeks[i].done] }))}
              series={s2}
              h={210}
              label={t('Created and finished')}
            />
          </Figure>
        </section>
      </div>
      {d.storage.biggest.length > 0 && (
        <section class="panel">
          <h3>{t('Biggest files')}</h3>
          <div class="gitems">
            {d.storage.biggest.map((f) => (
              <div key={f.id}>
                <Icon n="file" s={16} />
                <a class="cut" href={`/api/files/${f.id}/${encodeURIComponent(f.name)}`} target="_blank" rel="noreferrer" dir="auto">
                  {f.name}
                </a>
                {f.key && (
                  <a class="key" href={`#/i/${f.key}`}>
                    {f.key}
                  </a>
                )}
                <span class="mut nowrap">{fmtSize(f.size)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ---- people
const ROLES = [
  ['owner', T('Can do everything, and names other owners')],
  ['admin', T('Manages people, settings and every project')],
  ['member', T('Works in the projects that are open to them')],
  ['guest', T('Sees only the projects they are added to')],
];
const roleOpts = () =>
  ROLES.filter(([id]) => id !== 'owner' || S.me.role === 'owner').map(([id, about]) => ({ id, label: roleName(id), about: t(about) }));
const linkOf = (l) => `${location.origin}${l}`;
const showLink = (name, link) =>
  show((done) => (
    <Dialog
      title={t('A link for {name}', { name })}
      width={540}
      onClose={() => done()}
      foot={
        <Btn kind="hot" onClick={() => done()}>
          {t('Done@do')}
        </Btn>
      }
    >
      <p class="say">{t('Send it to them. They choose a password and they are in. It works once, for 14 days.')}</p>
      <div class="copyrow">
        <input class="inp" readOnly value={linkOf(link)} dir="ltr" aria-label={t('Link')} onFocus={(e) => e.currentTarget.select()} />
        <Btn icon="copy" onClick={() => copy(linkOf(link)).then(() => toast(t('Link copied')))}>
          {t('Copy')}
        </Btn>
      </div>
    </Dialog>
  ));
function People() {
  const [d, e, again] = useGet('/admin/people'),
    [s, setS] = useState(''),
    [who, setWho] = useState('on'),
    users = use(() => S.users),
    teams = use(() => S.teams),
    only = use(() => Number(S.route.q.u));
  if (!d) return <Loading e={e} again={again} />;
  const all = d.map((x) => ({ ...users.get(x.id), ...x })).sort((a, b) => a.name.localeCompare(b.name)),
    on = all.filter((u) => u.active),
    off = all.filter((u) => !u.active),
    l = (who === 'on' ? on : off).filter((u) => (!only || u.id === only) && (!s || finds(`${u.name} ${u.email} ${u.title || ''}`, s)));
  const put = (u, row, said) =>
    attempt(async () => {
      await api.patch(`/admin/people/${u.id}`, row);
      await reboot();
      again();
    }, said);
  const add = () =>
      show((done) => (
        <PersonForm
          done={(r) => {
            done();
            if (r) {
              reboot().then(again);
              if (r.link) showLink(r.name, r.link);
            }
          }}
        />
      )),
    many = () =>
      show((done) => (
        <Many
          done={(r) => {
            done();
            if (r) reboot().then(again);
          }}
        />
      )),
    link = async (u) => {
      const r = await attempt(() => api.post(`/admin/people/${u.id}/link`));
      if (r) showLink(u.name, r.link);
    };
  const menu = (u) =>
    [
      { icon: 'circle-user-round', label: t('Open the profile'), onClick: () => go(`/people/${u.id}`) },
      {
        icon: 'pencil',
        label: t('Edit'),
        onClick: () =>
          show((done) => (
            <PersonForm
              u={u}
              done={(r) => {
                done();
                if (r) reboot().then(again);
              }}
            />
          )),
      },
      u.active && { icon: 'link', label: u.pw ? t('Make a new password link') : t('Make a sign-in link'), onClick: () => link(u) },
      u.active &&
        u.id !== S.me.id && {
          icon: 'log-out',
          label: t('Sign out everywhere'),
          about: t('For a lost phone or a shared computer'),
          onClick: () =>
            attempt(() => api.post('/admin/signout', { userId: u.id }), t('{name} was signed out everywhere', { name: u.name })),
        },
      u.id !== S.me.id &&
        (u.active
          ? {
              icon: 'user-round-x',
              label: t('Turn off the account'),
              bad: true,
              onClick: async () => {
                if (
                  await confirm(
                    t('Turn off the account of {name}?', { name: u.name }),
                    t('They are signed out everywhere. Their items, comments and history stay.'),
                    t('Turn off'),
                    { bad: true },
                  )
                )
                  put(u, { active: false }, t('The account is off'));
              },
            }
          : { icon: 'user-round-check', label: t('Turn it on again'), onClick: () => put(u, { active: true }, t('The account is on')) }),
    ].filter(Boolean);
  return (
    <>
      <Head
        title={t('People')}
        about={
          S.settings.digitell
            ? t('Everyone signs in with their DigiTell account. Add someone here to choose their role first.')
            : t('Add people, choose what they can do, and turn off who left.')
        }
      >
        <Btn icon="list-plus" onClick={many}>
          {t('Add many')}
        </Btn>
        <Btn kind="hot" icon="user-round-plus" onClick={add}>
          {t('Add a person')}
        </Btn>
      </Head>
      <div class="filters">
        <label class="find box wide">
          <Icon n="search" s={16} />
          <input
            value={s}
            onInput={(x) => setS(x.currentTarget.value)}
            placeholder={t('Search by name or email')}
            aria-label={t('Search by name or email')}
          />
        </label>
        {off.length > 0 && (
          <Seg
            value={who}
            onChange={setWho}
            label={t('Which accounts')}
            options={[
              ['on', t('Active'), on],
              ['off', t('Turned off'), off],
            ].map(([id, label, x]) => ({
              id,
              label: (
                <>
                  {label}
                  <span class="segn">{num(x.length)}</span>
                </>
              ),
            }))}
          />
        )}
        {only > 0 && (
          <Btn small icon="x" onClick={() => setQ({ u: null })}>
            {t('Show everyone')}
          </Btn>
        )}
      </div>
      <div class="tablebox">
        <table class="tbl projs adm">
          <thead>
            <tr>
              <th>{t('Name')}</th>
              <th>{t('Role')}</th>
              <th>{t('Teams')}</th>
              <th>{t('Last here')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {l.map((u) => (
              <tr key={u.id}>
                <td class="su">
                  <span class="person">
                    <Avatar u={u} size={32} tip={false} />
                    <span class="cut">
                      <b>{u.name}</b>
                      <small dir="ltr">{u.email}</small>
                    </span>
                  </span>
                </td>
                <td>
                  <Pick
                    small
                    value={u.role}
                    disabled={u.role === 'owner' && S.me.role !== 'owner'}
                    options={u.role === 'owner' && S.me.role !== 'owner' ? [{ id: 'owner', label: roleName('owner') }] : roleOpts()}
                    width={330}
                    label={t('Role')}
                    onChange={(role) => put(u, { role }, t('Saved'))}
                  />
                </td>
                <td>
                  <Pick
                    multi
                    small
                    clear
                    value={teams.filter((x) => x.members.includes(u.id)).map((x) => x.id)}
                    options={teams.map((x) => ({ id: x.id, label: x.name }))}
                    placeholder={t('No team')}
                    label={t('Teams')}
                    onChange={(x) => put(u, { teams: x || [] })}
                  />
                </td>
                <td class="mut nowrap">{u.seen ? ago(u.seen) : <Pill tone="warn">{t('Never')}</Pill>}</td>
                <td>
                  <Menu
                    align="end"
                    button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: u.name })} {...b} />}
                    items={menu(u)}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!l.length && <Empty small icon="user-round-search" title={t('Nobody matches')} />}
    </>
  );
}
function PersonForm({ u, done }) {
  const [v, set] = useState({
      name: '',
      email: '',
      title: '',
      role: 'member',
      teams: [],
      ...(u
        ? {
            name: u.name,
            email: u.email,
            title: u.title || '',
            role: u.role,
            teams: S.teams.filter((x) => x.members.includes(u.id)).map((x) => x.id),
          }
        : {}),
    }),
    [err, setErr] = useState(null),
    [inv, setInv] = useState(!S.settings.digitell),
    put = (k) => (x) => {
      set((o) => ({ ...o, [k]: x }));
      setErr(null);
    };
  const send = async (e) => {
    e?.preventDefault();
    try {
      const r = u ? await api.patch(`/admin/people/${u.id}`, v) : await api.post('/admin/people', { ...v, invite: inv });
      toast(u ? t('Saved') : t('{name} was added', { name: v.name }));
      done({ ...r, name: v.name });
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <Dialog
      title={u ? t('Edit {name}', { name: u.name }) : t('Add a person')}
      width={500}
      onClose={() => done()}
      foot={
        <>
          <Btn onClick={() => done()}>{t('Cancel')}</Btn>
          <Btn kind="hot" disabled={!v.name.trim() || !v.email.trim()} onClick={send}>
            {u ? t('Save') : t('Add')}
          </Btn>
        </>
      }
    >
      <form onSubmit={send}>
        <Row label={t('Name')} need>
          <Input autofocus value={v.name} onInput={put('name')} maxLength={80} dir="auto" />
        </Row>
        <Row label={t('Email')} need err={err && errText(err, t)}>
          <Input type="email" value={v.email} onInput={put('email')} dir="ltr" />
        </Row>
        <Row label={t('What they do')}>
          <Input value={v.title} onInput={put('title')} maxLength={80} dir="auto" />
        </Row>
        <div class="two">
          <Row label={t('Role')}>
            <Pick value={v.role} options={roleOpts()} onChange={put('role')} width={330} />
          </Row>
          <Row label={t('Teams')}>
            <Pick
              multi
              value={v.teams}
              options={S.teams.map((x) => ({ id: x.id, label: x.name }))}
              onChange={put('teams')}
              placeholder={t('No team')}
            />
          </Row>
        </div>
        {!u && <Check on={inv} onChange={setInv} label={t('Give me a link to send them')} />}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
function Many({ done }) {
  const [text, set] = useState(''),
    [r, setR] = useState(null),
    n = text.split('\n').filter((x) => x.trim()).length;
  const send = async () => setR(await attempt(() => api.post('/admin/people/many', { text })));
  return (
    <Dialog
      title={t('Add many people')}
      width={560}
      onClose={() => done(r)}
      foot={
        r ? (
          <Btn kind="hot" onClick={() => done(r)}>
            {t('Done@do')}
          </Btn>
        ) : (
          <>
            <Btn onClick={() => done()}>{t('Cancel')}</Btn>
            <Btn kind="hot" disabled={!n} onClick={send}>
              {t('Add {n}', { n: plural(n, 'person', 'people') })}
            </Btn>
          </>
        )
      }
    >
      {r ? (
        <>
          <p class="say">{t('{n} added.', { n: plural(r.added, 'person was', 'people were') })}</p>
          {r.skipped.length > 0 && (
            <Note tone="warn">
              {t('These were left out:')}
              <ul>
                {r.skipped.map((x, i) => (
                  <li key={i}>
                    <span dir="ltr">{x.line}</span>: {errText({ code: x.code }, t)}
                  </li>
                ))}
              </ul>
            </Note>
          )}
        </>
      ) : (
        <>
          <p class="say">{t('One person on each line: name, email, team, role. The team and the role can be left out.')}</p>
          <Area
            rows={8}
            value={text}
            onInput={set}
            autofocus
            dir="ltr"
            placeholder={'Laila Mansour, laila@example.com, Mobile\nKarim Adel, karim@example.com, Backend, admin'}
            aria-label={t('Add many people')}
          />
        </>
      )}
    </Dialog>
  );
}

// ---- company
const DAYS = [
  [0, T('Sunday')],
  [1, T('Monday')],
  [2, T('Tuesday')],
  [3, T('Wednesday')],
  [4, T('Thursday')],
  [5, T('Friday')],
  [6, T('Saturday')],
];
/** A logo no larger than it is ever shown, so pages stay quick. Any picture the browser can draw will do. */
async function small(file) {
  const i = new Image();
  i.src = URL.createObjectURL(file);
  await i.decode();
  const w = i.naturalWidth || 600,
    h = i.naturalHeight || 180,
    k = Math.min(1, 600 / w, 180 / h),
    c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
  URL.revokeObjectURL(i.src);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
}
function LogoField({ value, onChange }) {
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const [f] = await chooseFiles('image/*', false);
    if (!f) return;
    setBusy(true);
    await attempt(async () => {
      let b;
      try {
        b = await small(f);
      } catch {
        toast(t('This picture could not be read. Try a JPG or PNG.'), { bad: true });
        return;
      }
      const r = await req('POST', '/files?name=logo.png', b, { raw: true, type: 'image/png' });
      onChange(r.id, URL.createObjectURL(b));
    });
    setBusy(false);
  };
  return (
    <div class="logofield">
      <div class="logoshow">{value ? <img src={value} alt="" /> : <Logo h={30} />}</div>
      <Btn icon="image-up" busy={busy} onClick={pick}>
        {value ? t('Change the logo') : t('Use our own logo')}
      </Btn>
      {value && (
        <Btn kind="quiet" onClick={() => onChange(null, null)}>
          {t('Remove')}
        </Btn>
      )}
    </div>
  );
}
function Company() {
  const [d, e, again] = useGet('/admin/settings'),
    [v, set] = useState(null),
    zones = useMemo(() => {
      try {
        return Intl.supportedValuesOf('timeZone');
      } catch {
        return ['Africa/Cairo', 'Asia/Riyadh', 'UTC'];
      }
    }, []);
  if (!d) return <Loading e={e} again={again} />;
  const x = { ...d, ...v },
    put = (k) => (y) => set((o) => ({ ...o, [k]: y })),
    w = x.welcome || { title: '', body: '' },
    look = { look: 'classic', theme: 'light', accent: '', lang: '', ...x.defaults },
    putLook = (k) => (y) => put('defaults')({ ...look, [k]: y });
  const save = () =>
    attempt(async () => {
      await api.patch('/admin/settings', {
        ...v,
        logo: undefined,
        ...(v.welcome ? { welcome: v.welcome.title || v.welcome.body ? v.welcome : null } : {}),
      });
      set(null);
      again();
      await reboot();
    }, t('Saved'));
  return (
    <>
      <Head title={t('Company')} />
      <div class="setform">
        <div class="two">
          <Row label={t('Name of the company')} help={t('Clients see it on forms and progress pages.')}>
            <Input value={x.company} onInput={put('company')} maxLength={80} dir="auto" />
          </Row>
          <Row label={t('Name of this program')} help={t('It stands beside the logo.')}>
            <Input value={x.app} onInput={put('app')} maxLength={30} dir="auto" />
          </Row>
        </div>
        <Row label={t('Logo')} help={t('A PNG without a background looks best. Clients see it on forms and progress pages too.')}>
          <LogoField value={x.logo} onChange={(logoId, logo) => set((o) => ({ ...o, logoId, logo }))} />
        </Row>
        <Row label={t('Time zone')} help={t('Due dates, daily rules and reports follow it.')}>
          <Pick search value={x.tz} options={zones.map((z) => ({ id: z, label: z.replace(/_/g, ' ') }))} onChange={put('tz')} />
        </Row>
        <div class="two">
          <Row label={t('The week starts on')}>
            <Pick
              value={x.weekStart}
              options={DAYS.filter(([k]) => [0, 1, 6].includes(k)).map(([id, l]) => ({ id, label: t(l) }))}
              onChange={put('weekStart')}
            />
          </Row>
          <Row label={t('Days off')} help={t('Sprints and forecasts skip them.')}>
            <Pick
              multi
              value={x.weekend}
              options={DAYS.map(([id, l]) => ({ id, label: t(l) }))}
              onChange={(l) => put('weekend')(l.slice(0, 3))}
            />
          </Row>
        </div>
        <h3 class="seth">{t('How it looks for someone new')}</h3>
        <p class="mut mb">{t('Everyone can change it later for themselves, under Look and language.')}</p>
        <div class="two">
          <Row label={t('Look')}>
            <Pick
              value={look.look}
              onChange={putLook('look')}
              options={[
                { id: 'classic', label: t('Classic') },
                { id: 'digitell', label: 'DigiTell' },
              ]}
            />
          </Row>
          <Row label={t('Language')}>
            <Pick
              value={look.lang}
              onChange={putLook('lang')}
              options={[
                { id: '', label: t('Same as device') },
                { id: 'ar', label: 'العربية' },
                { id: 'en', label: 'English' },
              ]}
            />
          </Row>
        </div>
        <div class="two">
          <Row label={t('Colours')}>
            <Seg
              value={look.theme}
              onChange={putLook('theme')}
              label={t('Colours')}
              options={[
                { id: 'light', label: t('Light') },
                { id: 'dark', label: t('Dark') },
                { id: 'auto', label: t('Same as device') },
              ]}
            />
          </Row>
          <Row label={t('Main colour')}>
            <Accent value={look.accent} onChange={putLook('accent')} />
          </Row>
        </div>
        <h3 class="seth">{t('A message on the first page')}</h3>
        <Row label={t('Title')}>
          <Input value={w.title} onInput={(title) => put('welcome')({ ...w, title })} maxLength={120} dir="auto" />
        </Row>
        <Row label={t('Text')} help={t('Everyone sees it on the first page. Empty it to take it away.')}>
          <Area rows={3} value={w.body} onInput={(body) => put('welcome')({ ...w, body })} dir="auto" />
        </Row>
        <h3 class="seth">{t('Switches')}</h3>
        {d.digitell && (
          <Switch
            on={x.autoJoin}
            onChange={put('autoJoin')}
            label={t('Anyone with a DigiTell account can come in')}
            about={t('Off means only people you added.')}
          />
        )}
        <Switch
          on={x.rulesPaused}
          onChange={put('rulesPaused')}
          label={t('Pause every rule')}
          about={t('For a big import or a clean-up. Nothing runs until you turn it off again.')}
        />
      </div>
      <SaveBar on={!!v} onSave={save} onDrop={() => set(null)} />
    </>
  );
}
const Fields = () => {
  const f = use(() => S.fields);
  return (
    <FieldList
      fields={f}
      title={t('Shared fields')}
      about={t('Every project can use them, so reports can compare projects. A field of one project is made in its own settings.')}
    />
  );
};

// ---- code
function Repos() {
  const [l, e, again] = useGet('/admin/repos'),
    [open, setOpen] = useState(null);
  if (!l) return <Loading e={e} again={again} />;
  const add = async () => {
    const name = await prompt(t('Connect a repository'), {
      text: t('Write its name on GitHub, or paste its address.'),
      placeholder: 'digitell/clinics-app',
      yes: t('Connect'),
    });
    if (!name) return;
    const r = await attempt(() => api.post('/admin/repos', { name }));
    if (r) {
      setOpen(r.id);
      again();
    }
  };
  const drop = async (r) => {
    if (
      await confirm(
        t('Disconnect {name}?', { name: r.name }),
        t('Its branches, pull requests and deployments go away from the items.'),
        t('Disconnect'),
        { bad: true },
      )
    ) {
      await attempt(() => api.del(`/admin/repos/${r.id}`));
      again();
    }
  };
  return (
    <>
      <Head
        title={t('GitHub')}
        about={t(
          'Write the key of an item in a branch, commit or pull request, and the item shows it, moves by your rules, and counts in the reports.',
        )}
      >
        <Btn kind="hot" icon="plus" onClick={add}>
          {t('Connect a repository')}
        </Btn>
      </Head>
      {!l.length ? (
        <Empty
          icon="git-branch"
          title={t('No repository is connected')}
          text={t('It takes two minutes: GitHub sends the news here, and no code is ever copied.')}
        >
          <Btn kind="hot" onClick={add}>
            {t('Connect a repository')}
          </Btn>
        </Empty>
      ) : (
        <div class="rlist">
          {l.map((r) => (
            <div key={r.id} class="repo">
              <div class="rrow">
                <span class="tile">
                  <Icon n="git-branch" s={18} />
                </span>
                <span class="rmain">
                  <b dir="ltr">{r.name}</b>
                  <small class="mut">
                    {r.lastEventAt ? t('Last news {when}', { when: ago(r.lastEventAt) }) : t('Nothing has arrived yet')}
                  </small>
                </span>
                {r.lastEventAt ? (
                  <Pill tone="done" icon="circle-check">
                    {t('Working')}
                  </Pill>
                ) : (
                  <Pill tone="warn" icon="hourglass">
                    {t('Waiting')}
                  </Pill>
                )}
                <Btn small onClick={() => setOpen(open === r.id ? null : r.id)}>
                  {open === r.id ? t('Hide the steps') : t('How to connect')}
                </Btn>
                <Menu
                  align="end"
                  button={(b) => <Ib n="ellipsis" label={t('More for {name}', { name: r.name })} {...b} />}
                  items={[{ icon: 'unplug', label: t('Disconnect'), bad: true, onClick: () => drop(r) }]}
                />
              </div>
              {open === r.id && <Steps r={r} />}
            </div>
          ))}
        </div>
      )}
      <h3 class="seth">{t('What you can write in a commit')}</h3>
      <div class="rlist codes_">
        {[
          ['CLN-12 Fix the calendar', t('shows the commit in the item')],
          ['CLN-12 #done', t('moves the item to Done')],
          ['CLN-12 #time 1h 30m Fixed the calendar', t('logs an hour and a half')],
          ['CLN-12 #comment Please test on Android', t('writes a comment')],
        ].map(([c, x]) => (
          <div class="rrow" key={c}>
            <code dir="ltr">{c}</code>
            <span class="mut">{x}</span>
          </div>
        ))}
      </div>
    </>
  );
}
const Steps = ({ r }) => (
  <ol class="stepsl in_">
    <li>
      <p>
        {t('On GitHub, open the repository, then Settings, Webhooks, Add webhook.')}{' '}
        <a href={`https://github.com/${r.name}/settings/hooks/new`} target="_blank" rel="noreferrer">
          {t('Open that page')}
        </a>
      </p>
    </li>
    <li>
      <p>{t('Payload URL')}</p>
      <CopyLine v={`${location.origin}${r.hook}`} />
    </li>
    <li>
      <p>{t('Content type: application/json. Secret:')}</p>
      <CopyLine v={r.secret} />
    </li>
    <li>
      <p>{t('Choose "Send me everything", then Add webhook. The first news turns this line green.')}</p>
    </li>
  </ol>
);
const CopyLine = ({ v }) => (
  <div class="copyrow">
    <input class="inp" readOnly value={v} dir="ltr" aria-label={t('Copy')} onFocus={(e) => e.currentTarget.select()} />
    <Copy text={v} small={false} />
  </div>
);

// ---- bringing data in
const FIELDS = [
  ['summary', T('Title')],
  ['key', T('Key')],
  ['type', T('Type')],
  ['status', T('Status')],
  ['category', T('Kind of status')],
  ['priority', T('Priority')],
  ['assignee', T('Assignee')],
  ['reporter', T('Reporter')],
  ['description', T('Description')],
  ['labels', T('Labels')],
  ['sprint', T('Sprint')],
  ['points', T('Points')],
  ['parent', T('Parent or epic')],
  ['parentId', T('Number of the parent')],
  ['oldId', T('Number in Jira')],
  ['due', T('Due')],
  ['start', T('Start')],
  ['created', T('Created')],
  ['updated', T('Updated')],
  ['resolved', T('Resolved')],
  ['resolution', T('Resolution')],
  ['component', T('Component')],
  ['release', T('Release')],
  ['affects', T('Affects release')],
  ['estimate', T('First estimate (seconds)')],
  ['remaining', T('Time left (seconds)')],
  ['spent', T('Time spent (seconds)')],
  ['comment', T('Comment')],
  ['blocks', T('Blocks')],
  ['relates', T('Relates to')],
];
function Import() {
  const [f, setF] = useState(null),
    [d, setD] = useState(null),
    [v, set] = useState(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(null),
    [over, setOver] = useState(false),
    box = useRef();
  const read = async (file) => {
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      const text = await file.text(),
        r = await api.post('/import/preview', { text });
      setF({ name: file.name, text });
      setD(r);
      set({
        map: r.map,
        to: 'new',
        name: r.project || file.name.replace(/\.\w+$/, ''),
        key: r.key || '',
        people: Object.fromEntries(r.people.map((p) => [p.name, p.userId])),
        statuses: Object.fromEntries(r.statuses.map((s) => [s.name, s.cat])),
      });
      if (!r.key)
        api
          .get(`/projects/key?name=${encodeURIComponent(r.project || file.name)}`)
          .then((k) => set((o) => ({ ...o, key: o.key || k.key })));
    } catch (e) {
      setErr(e);
    }
    setBusy(false);
  };
  const send = async () => {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.post('/import', {
        text: f.text,
        map: v.map,
        people: v.people,
        statuses: v.statuses,
        ...(v.to === 'new' ? { project: { name: v.name, key: v.key } } : { projectId: v.to }),
      });
      await reboot();
      const p = S.projects.get(r.projectId);
      setD({ made: r, p });
    } catch (e) {
      setErr(e);
    }
    setBusy(false);
  };
  if (d?.made)
    return (
      <div class="sheet_ center">
        <Icon n="circle-check" s={44} w={1.5} c="okink" />
        <h2>{t('{n} are in {name}', { n: plural(d.made.items, 'item', 'items'), name: d.p?.name })}</h2>
        {d.made.unknown.length > 0 && (
          <p class="intro">
            {t('These people have no account here, so their items have no assignee: {list}', { list: d.made.unknown.join(t(', ')) })}
          </p>
        )}
        <div class="flex">
          <a class="btn hot" href={`#/p/${d.p?.key}`}>
            {t('Open the project')}
          </a>
          <Btn
            onClick={() => {
              setD(null);
              setF(null);
            }}
          >
            {t('Bring another file')}
          </Btn>
        </div>
      </div>
    );
  if (!d)
    return (
      <>
        <Head
          title={t('Bring data in')}
          about={t('From Jira, Asana, Trello or any program that saves a CSV file. Nothing changes until you confirm.')}
        />
        <button
          type="button"
          class={cx('bigdrop', over && 'over')}
          ref={box}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            read(e.dataTransfer.files[0]);
          }}
          onClick={async () => read((await chooseFiles('.csv,text/csv', false))[0])}
        >
          <Icon n={busy ? 'loader-circle' : 'file-up'} s={34} w={1.5} c={busy ? 'spin' : ''} />
          <b>{busy ? t('Reading the file') : t('Choose a CSV file, or drop it here')}</b>
          <small class="mut">{t('Up to 20,000 rows')}</small>
        </button>
        {err && <Note tone="bad">{errText(err, t)}</Note>}
        <h3 class="seth">{t('How to get it out of Jira')}</h3>
        <ol class="stepsl plain_">
          <li>
            <p>{t('In Jira, search for the items of the project.')}</p>
          </li>
          <li>
            <p>{t('Open the Export menu and choose CSV with all fields.')}</p>
          </li>
          <li>
            <p>{t('Drop the file here. Types, statuses, sprints, releases, epics, subtasks, comments, links and hours come with it.')}</p>
          </li>
        </ol>
      </>
    );
  const put = (k, x) => set((o) => ({ ...o, [k]: x })),
    used = v.map.filter(Boolean),
    okay = used.includes('summary') && (v.to !== 'new' || (v.name.trim() && v.key));
  const cats = [
    ['todo', t('To do')],
    ['prog', t('In progress')],
    ['done', t('Done')],
  ].map(([id, label]) => ({ id, label }));
  return (
    <>
      <Head title={t('Check before it goes in')} about={t('{file}: {n}', { file: f.name, n: plural(d.rows, 'row', 'rows') })}>
        <Btn
          onClick={() => {
            setD(null);
            setF(null);
            setErr(null);
          }}
        >
          {t('Another file')}
        </Btn>
        <Btn kind="hot" busy={busy} disabled={!okay} onClick={send}>
          {t('Bring in {n}', { n: plural(d.rows, 'item', 'items') })}
        </Btn>
      </Head>
      {err && <Note tone="bad">{errText(err, t)}</Note>}
      <section class="panel">
        <h3>{t('Where it goes')}</h3>
        <div class="three">
          <Row label={t('Project')}>
            <Pick
              search
              value={v.to}
              onChange={(x) => put('to', x)}
              options={[
                { id: 'new', label: t('A new project') },
                ...[...S.projects.values()]
                  .filter((p) => !p.archivedAt && p.can.manage)
                  .map((p) => ({ id: p.id, label: p.name, hint: p.key })),
              ]}
            />
          </Row>
          {v.to === 'new' && (
            <>
              <Row label={t('Name')}>
                <Input value={v.name} onInput={(x) => put('name', x)} dir="auto" />
              </Row>
              <Row label={t('Key')}>
                <Input
                  value={v.key}
                  onInput={(x) =>
                    put(
                      'key',
                      x
                        .toUpperCase()
                        .replace(/[^A-Z0-9]/g, '')
                        .slice(0, 10),
                    )
                  }
                  dir="ltr"
                />
              </Row>
            </>
          )}
        </div>
      </section>
      <section class="panel mt">
        <h3>{t('Columns')}</h3>
        <p class="mut mb">{t('We guessed what each column is. Correct the ones that are wrong, or skip a column.')}</p>
        <div class="tablebox imap">
          <table class="tbl">
            <thead>
              <tr>
                <th>{t('Column in the file')}</th>
                <th>{t('An example from it')}</th>
                <th>{t('Goes to')}</th>
              </tr>
            </thead>
            <tbody>
              {d.head.map((h, i) => {
                const x = d.sample.map((r) => r[i]).find((y) => y);
                return (
                  <tr key={i} class={cx(!v.map[i] && 'dim')}>
                    <td dir="auto">
                      <b>{h || t('No title')}</b>
                    </td>
                    <td class="su">
                      <span class="cut mut" dir="auto">
                        {x || ''}
                      </span>
                    </td>
                    <td>
                      <Pick
                        small
                        search
                        clear
                        value={v.map[i]}
                        options={FIELDS.map(([id, l]) => ({ id, label: t(l) }))}
                        placeholder={t('Skip it')}
                        label={t('Goes to')}
                        onChange={(y) =>
                          put(
                            'map',
                            v.map.map((o, k) => (k === i ? y || null : o)),
                          )
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!used.includes('summary') && <p class="err">{t('One column has to be the title.')}</p>}
      </section>
      <div class="roomcols even mt">
        {d.statuses.length > 0 && (
          <section class="panel">
            <h3>{t('Statuses')}</h3>
            <div class="gitems">
              {d.statuses.map((s) => (
                <div key={s.name}>
                  <span class="cut" dir="auto">
                    {s.name}
                  </span>
                  <small class="mut">{num(s.n)}</small>
                  <Pick
                    small
                    value={v.statuses[s.name]}
                    options={cats}
                    label={s.name}
                    onChange={(x) => put('statuses', { ...v.statuses, [s.name]: x })}
                  />
                </div>
              ))}
            </div>
          </section>
        )}
        {d.people.length > 0 && (
          <section class="panel">
            <h3>{t('People')}</h3>
            <div class="gitems">
              {d.people.map((p) => (
                <div key={p.name}>
                  <span class="cut" dir="auto">
                    {p.name}
                  </span>
                  <Pick
                    small
                    search
                    clear
                    value={v.people[p.name]}
                    options={[...S.users.values()].filter((u) => u.active).map((u) => ({ id: u.id, label: u.name }))}
                    placeholder={t('Nobody here')}
                    label={p.name}
                    onChange={(x) => put('people', { ...v.people, [p.name]: x || null })}
                  />
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}

// ---- security, log, backups
const lengths = () => [
  { id: 1, label: plural(1, 'hour', 'hours') },
  { id: 8, label: plural(8, 'hour', 'hours') },
  { id: 24, label: plural(1, 'day', 'days') },
  { id: 168, label: plural(1, 'week', 'weeks') },
  { id: 336, label: plural(2, 'week', 'weeks') },
  { id: 720, label: plural(30, 'day', 'days') },
  { id: 2160, label: plural(90, 'day', 'days') },
];
function Security() {
  const [d, e, again] = useGet('/admin/settings'),
    [v, set] = useState(null),
    [err, setErr] = useState(null);
  if (!d) return <Loading e={e} again={again} />;
  const text = v ?? d.ipAllow.join('\n'),
    send = async () => {
      try {
        await api.post('/admin/ips', { list: text.split(/[\s,]+/).filter(Boolean) });
        set(null);
        setErr(null);
        again();
        toast(t('Saved'));
      } catch (x) {
        setErr(x);
      }
    };
  return (
    <>
      <Head title={t('Security')} />
      <h3 class="seth">{t('How long a sign-in lasts')}</h3>
      <p class="mut mb">
        {t('Someone who does not use the program for this long signs in again. A page that is only left open does not count as use.')}
      </p>
      <div class="signs">
        <Pick
          value={d.sessionHours}
          options={lengths()}
          search={false}
          label={t('How long a sign-in lasts')}
          onChange={async (sessionHours) => {
            await attempt(() => api.patch('/admin/settings', { sessionHours }), t('Saved'));
            again();
          }}
        />
        <Btn
          icon="log-out"
          onClick={async () => {
            if (
              await confirm(
                t('Sign everyone out?'),
                t(
                  'Every phone and computer goes back to the sign-in, except this one. Nothing is lost, and keys for other programs keep working.',
                ),
                t('Sign everyone out'),
                { bad: true },
              )
            )
              attempt(() => api.post('/admin/signout', { everyone: true }), t('Everyone else was signed out'));
          }}
        >
          {t('Sign everyone out')}
        </Btn>
      </div>
      <h3 class="seth">{t('Networks that may open this program')}</h3>
      <p class="mut mb">
        {t('Leave it empty to allow every network. Write one address or range on each line, for example the fixed address of the office.')}
      </p>
      <div class="setform">
        <Row err={err && errText(err, t)}>
          <Area
            rows={4}
            value={text}
            onInput={(x) => {
              set(x);
              setErr(null);
            }}
            placeholder={'41.33.10.20\n10.0.0.0/24'}
            dir="ltr"
            class="mono"
            aria-label={t('Networks that may open this program')}
          />
        </Row>
      </div>
      <SaveBar
        on={v !== null && v !== d.ipAllow.join('\n')}
        onSave={send}
        onDrop={() => {
          set(null);
          setErr(null);
        }}
      />
      <h3 class="seth">{t('Live links for sheets')}</h3>
      <p class="mut mb">
        {t(
          'A search that Google Sheets or Excel reads without signing in. It holds what its maker may see. Like public forms and client pages, it also works from outside the networks above.',
        )}
      </p>
      <Switch
        on={d.live}
        label={t('People may make live links')}
        onChange={async (live) => {
          await attempt(() => api.patch('/admin/settings', { live }), t('Saved'));
          again();
        }}
      />
      {d.live && <EveryLive />}
      <h3 class="seth">{t('What is always on')}</h3>
      <ul class="plainlist sec_">
        {[
          t('Passwords are stored so that nobody can read them, not even an admin.'),
          t('Eight wrong passwords in a row lock the sign-in for 15 minutes.'),
          t('Turning an account off signs it out everywhere and removes its keys.'),
          t('Every change to people, access, rules and projects is written in the audit log.'),
          t('Everything taken out as a file is written there too: items, tests, time sheets, whole projects and backups.'),
        ].map((x) => (
          <li key={x}>
            <Icon n="shield-check" s={17} c="okink" />
            <span>{x}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
const said = (x) => t(`${x.action[0].toUpperCase()}${x.action.slice(1)}@log`);
const AREAS = [
  ['people', T('People'), 'users'],
  ['project', T('Projects'), 'folder'],
  ['access', T('Access'), 'lock'],
  ['workflow', T('Workflows'), 'workflow'],
  ['automation', T('Rules'), 'zap'],
  ['settings', T('Settings'), 'settings-2'],
  ['export', T('Files taken out'), 'download'],
  ['security', T('Security'), 'shield'],
  ['code', T('Code'), 'git-branch'],
  ['plan', T('Plans'), 'chart-gantt'],
];
function Audit() {
  const [f, set] = useState({ area: null, userId: null, q: '' }),
    [more, setMore] = useState([]),
    qs = Object.entries(f)
      .filter(([, x]) => x)
      .map(([k, x]) => `${k}=${encodeURIComponent(x)}`)
      .join('&'),
    [d, e, again] = useGet(`/admin/audit?${qs}`),
    l = [...(d || []), ...more],
    put = (x) => {
      set({ ...f, ...x });
      setMore([]);
    };
  const [end, setEnd] = useState(false);
  const next = async () => {
      const r = await attempt(() => api.get(`/admin/audit?${qs}&before=${l.at(-1).id}`));
      if (r) {
        setMore([...more, ...r]);
        setEnd(r.length < 100);
      }
    },
    save = async () => {
      const r = await attempt(() => api.get(`/admin/audit?${qs}&limit=5000&save=1`));
      if (!r) return;
      const c = (x) => {
        const s = String(x ?? ''),
          y = /^[=+\-@\t]/.test(s) ? `'${s}` : s;
        return /[",\n]/.test(y) ? `"${y.replace(/"/g, '""')}"` : y;
      };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(
        new Blob(
          [
            `\uFEFF${[[t('When'), t('Person'), t('Area'), t('What'), t('On'), t('Details'), 'IP'], ...r.map((x) => [x.at, user(x.userId)?.name, x.area, said(x), x.target, x.detail, x.ip])].map((y) => y.map(c).join(',')).join('\r\n')}`,
          ],
          { type: 'text/csv' },
        ),
      );
      a.download = 'audit.csv';
      a.click();
    };
  return (
    <>
      <Head title={t('Audit log')} about={t('Who changed what in people, access, rules and settings. It cannot be edited.')}>
        <Btn icon="download" onClick={save}>
          {t('Save as CSV')}
        </Btn>
      </Head>
      <div class="filters">
        <label class="find box wide">
          <Icon n="search" s={16} />
          <input
            value={f.q}
            onInput={(x) => put({ q: x.currentTarget.value })}
            placeholder={t('Search the log')}
            aria-label={t('Search the log')}
          />
        </label>
        <Pick
          clear
          value={f.area}
          options={AREAS.map(([id, l_, i]) => ({ id, label: t(l_), icon: i }))}
          placeholder={t('Every area')}
          label={t('Area')}
          onChange={(area) => put({ area: area || null })}
        />
        <Pick
          clear
          search
          value={f.userId}
          options={[...S.users.values()].map((u) => ({ id: u.id, label: u.name }))}
          placeholder={t('Everyone')}
          label={t('Person')}
          onChange={(x) => put({ userId: x || null })}
        />
      </div>
      {!d ? (
        <Loading e={e} again={again} />
      ) : !l.length ? (
        <Empty small icon="scroll-text" title={t('Nothing in the log matches')} />
      ) : (
        <>
          <div class="tablebox">
            <table class="tbl audit">
              <thead>
                <tr>
                  <th>{t('When')}</th>
                  <th>{t('Person@log')}</th>
                  <th>{t('What')}</th>
                  <th>{t('On')}</th>
                  <th>{t('Details')}</th>
                </tr>
              </thead>
              <tbody>
                {l.map((x) => (
                  <tr key={x.id}>
                    <td class="mut nowrap" data-tip={x.ip || undefined}>
                      {fmtFull(x.at)}
                    </td>
                    <td class="nowrap">
                      {x.userId ? (
                        <span class="person">
                          <Avatar id={x.userId} size={22} tip={false} />
                          {user(x.userId)?.name}
                        </span>
                      ) : (
                        <span class="mut">{t('The system')}</span>
                      )}
                    </td>
                    <td>
                      <b>{said(x)}</b>
                    </td>
                    <td>
                      <span dir="auto">{x.target}</span>
                    </td>
                    <td class="mut su">
                      <span class="cut" dir="auto">
                        {x.detail}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {l.length >= 100 && !end && (
            <Btn class="mt" onClick={next}>
              {t('Show older')}
            </Btn>
          )}
        </>
      )}
    </>
  );
}
function Backups() {
  const [l, e, again] = useGet('/admin/backups'),
    [busy, setBusy] = useState(false),
    owner = S.me.role === 'owner';
  const now = async () => {
    setBusy(true);
    await attempt(() => api.post('/admin/backups'), t('The backup is ready'));
    setBusy(false);
    again();
  };
  return (
    <>
      <Head title={t('Backups')} about={t('A full copy of the data is made every day, and the last 14 days are kept.')}>
        <Btn kind="hot" icon="database-backup" busy={busy} onClick={now}>
          {t('Make one now')}
        </Btn>
      </Head>
      {!l ? (
        <Loading e={e} again={again} />
      ) : !l.length ? (
        <Empty icon="database-backup" title={t('No backup yet')} />
      ) : (
        <div class="rlist">
          {l.map((b, i) => (
            <div class="rrow" key={b.name}>
              <span class={cx('tile', !i && 'ok')}>
                <Icon n="database" s={18} />
              </span>
              <span class="rmain">
                <b>{fmtFull(b.at)}</b>
                <small class="mut" dir="ltr">
                  {b.name}
                </small>
              </span>
              <span class="mut">{fmtSize(b.size)}</span>
              {owner && (
                <a class="btn sm" href={`/api/admin/backups/${b.name}`}>
                  <Icon n="download" s={15} />
                  {t('Download')}
                </a>
              )}
            </div>
          ))}
        </div>
      )}
      <Note icon="hard-drive">
        {t('The copies are on the same server. Download one now and then, and keep it somewhere else. Attached files are not inside it.')}
      </Note>
    </>
  );
}
