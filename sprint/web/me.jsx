// A person's own settings: profile, look, notifications, sign-in, and keys for other programs.
import { useState } from 'preact/hooks';
import {
  L,
  S,
  T,
  ago,
  api,
  appName,
  attempt,
  bump,
  cx,
  dots,
  fmtDay,
  opens,
  pref,
  projects,
  req,
  setPref,
  t,
  toast,
  use,
  useGet,
  view,
} from './lib.js';
import {
  Avatar,
  Bones,
  Btn,
  Colors,
  Dialog,
  Empty,
  FACES,
  Icon,
  Input,
  Note,
  Pick,
  Row,
  Seg,
  Switch,
  chooseFiles,
  confirm,
  copy,
  show,
} from './ui.jsx';
import { Head, Sorted } from './settings.jsx';
import { myMenu } from './shell.jsx';
import { Sections } from './sections.jsx';
import { LiveLinks } from './live.jsx';
import { setLang, setView } from './panels.jsx';
import { errText } from './errors.js';

const TABS = [
  ['profile', T('Profile'), 'circle-user-round'],
  ['look', T('Look and language'), 'palette'],
  ['menu', T('Menu and first page'), 'panel-left'],
  ['notifications', T('Notifications'), 'bell'],
  ['security', T('Sign-in'), 'key-round'],
  ['connect', T('Claude, ChatGPT and keys'), 'plug-zap'],
];
export function Me({ tab }) {
  const at = TABS.some((x) => x[0] === tab) ? tab : 'profile',
    Body = { profile: Profile, look: Look, menu: MyMenu, notifications: Notices, security: Security, connect: Connect }[at];
  return (
    <Sections base="/me" title={t('Your settings')} list={TABS} at={at}>
      <Body />
    </Sections>
  );
}
const put = (row, said) =>
  attempt(async () => {
    const r = await api.patch('/me', row);
    S.me = { ...S.me, ...r };
    S.users.set(r.id, { ...S.users.get(r.id), name: r.name, title: r.title, color: r.color, avatar: r.avatar });
    bump();
  }, said);

/** A square of 256 pixels cut from the middle of a picture. */
async function squared(file) {
  const b = await createImageBitmap(file, { imageOrientation: 'from-image' }),
    n = Math.min(b.width, b.height),
    c = document.createElement('canvas');
  c.width = c.height = 256;
  c.getContext('2d').drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, 256, 256);
  return new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
}
function Profile() {
  const me = use(() => S.me),
    [v, set] = useState({ name: me.name, title: me.title || '', github: me.prefs?.github || '' }),
    [busy, setBusy] = useState(false);
  const dirty = v.name !== me.name || v.title !== (me.title || '') || v.github !== (me.prefs?.github || '');
  const photo = async () => {
    const [f] = await chooseFiles('image/*', false);
    if (!f) return;
    setBusy(true);
    await attempt(async () => {
      let b;
      try {
        b = await squared(f);
      } catch {
        toast(t('This picture could not be read. Try a JPG or PNG.'), { bad: true });
        return;
      }
      const r = await req('POST', '/files?name=photo.jpg', b, { raw: true, type: 'image/jpeg' });
      await put({ avatarId: r.id }, t('Your photo is changed'));
    });
    setBusy(false);
  };
  return (
    <>
      <Head title={t('Profile')} about={t('This is what the others see.')} />
      <div class="setform">
        <div class="myface">
          <Avatar u={me} size={84} tip={false} />
          <div>
            <div class="flex">
              <Btn icon="image-up" busy={busy} onClick={photo}>
                {me.avatar ? t('Change the photo') : t('Add a photo')}
              </Btn>
              {me.avatar && (
                <Btn kind="quiet" onClick={() => put({ avatarId: null })}>
                  {t('Remove')}
                </Btn>
              )}
            </div>
            {!me.avatar && <Colors value={me.color} list={FACES} onChange={(color) => put({ color })} />}
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            put({ name: v.name, title: v.title, prefs: { github: v.github.trim().replace(/^@/, '') } }, t('Saved'));
          }}
        >
          <Row label={t('Name')} need>
            <Input value={v.name} onInput={(name) => set({ ...v, name })} maxLength={80} autocomplete="name" dir="auto" />
          </Row>
          <Row label={t('What you do')}>
            <Input
              value={v.title}
              onInput={(title) => set({ ...v, title })}
              maxLength={80}
              placeholder={t('For example Mobile developer')}
              dir="auto"
            />
          </Row>
          <Row label={t('Email')} help={t('Only an admin can change it.')}>
            <Input value={me.email} disabled dir="ltr" />
          </Row>
          <Row label={t('Your GitHub name')} help={t('So your commits, pull requests and reviews show under your name.')}>
            <Input value={v.github} onInput={(github) => set({ ...v, github })} placeholder="octocat" dir="ltr" />
          </Row>
          <Btn kind="hot" type="submit" disabled={!dirty || !v.name.trim()}>
            {t('Save')}
          </Btn>
        </form>
      </div>
    </>
  );
}

/** A small drawing of each look: Classic has its menu at the side, DigiTell has it on top with the projects as tiles. */
const Shot = ({ look }) => {
  const soft = look === 'digitell',
    x0 = soft ? 30 : 42,
    y0 = soft ? 34 : 28,
    w = soft ? 38 : 34;
  return (
    <svg viewBox="0 0 160 96" aria-hidden="true" class={`shot ${look}`}>
      <rect width="160" height="96" fill="var(--s0)" />
      <rect width="160" height={soft ? 20 : 13} fill="var(--s1)" />
      {!soft && <rect x="0" y="13" width="34" height="83" fill="var(--s1)" />}
      <rect x="6" y="4" width="16" height="5" rx="2" fill="var(--s3)" />
      <rect x="62" y="3.5" width="42" height="6" rx="3" fill="var(--s4)" />
      {soft
        ? [8, 28, 48, 68, 88].map((x, i) => (
            <rect key={x} x={x} y="13.5" width="14" height="2.6" rx="1.3" fill={i === 1 ? 'var(--s3)' : 'var(--s4)'} />
          ))
        : [20, 27, 34, 41].map((y, i) => (
            <rect key={y} x="5" y={y} width={i === 1 ? 24 : 18} height="3.5" rx="1.7" fill={i === 1 ? 'var(--s3)' : 'var(--s4)'} />
          ))}
      {soft &&
        ['#d9e7fc', '#fbe3d5', '#dcf1e4', '#eadffb'].map((c, i) => (
          <rect key={c} x="7" y={26 + i * 16} width="12" height="12" rx="3.5" fill={c} />
        ))}
      <rect x={x0} y={soft ? 25 : 18} width="30" height="5" rx="2" fill="var(--s7)" />
      {[0, 1, 2].map((i) => {
        const x = x0 + i * (w + 4);
        return (
          <g key={x}>
            <rect x={x} y={y0} width={w} height={96 - y0} rx={soft ? 5 : 4} fill="var(--s5)" />
            {[5, 23, 41].slice(0, 3 - i).map((y) => (
              <g key={y}>
                <rect x={x + 3} y={y0 + y} width={w - 6} height="15" rx={soft ? 4 : 3} fill="var(--s6)" />
                <rect x={x + 6} y={y0 + y + 4} width="17" height="2.6" rx="1.3" fill="var(--s4)" />
                <rect x={x + 6} y={y0 + y + 9} width="5" height="3" rx="1" fill="var(--s3)" />
              </g>
            ))}
          </g>
        );
      })}
    </svg>
  );
};
export const ACCENTS = [
  ['', T('As the look')],
  ['blue', T('Blue')],
  ['teal', T('Teal')],
  ['green', T('Green')],
  ['purple', T('Purple')],
  ['pink', T('Pink')],
  ['orange', T('Orange')],
  ['grey', T('Grey')],
];
export const Accent = ({ value, onChange }) => (
  <div class="accents" role="radiogroup" aria-label={t('Main colour')}>
    {ACCENTS.map(([id, l]) => (
      <button
        key={id}
        type="button"
        role="radio"
        aria-checked={(value || '') === id}
        aria-label={t(l)}
        data-tip={t(l)}
        class={cx('accent', (value || '') === id && 'on')}
        onClick={() => onChange(id)}
      >
        <i data-c={id || 'own'} />
      </button>
    ))}
  </div>
);
function Look() {
  const v = use(() => view()),
    lang = use(() => S.me.lang);
  const Choice = ({ on, pick, children, name, about }) => (
    <button type="button" role="radio" aria-checked={on} class={cx('lookcard', on && 'on')} onClick={pick}>
      {children}
      <span>
        <b>{name}</b>
        {about && <small>{about}</small>}
      </span>
    </button>
  );
  return (
    <>
      <Head title={t('Look and language')} about={t('Only you see this. The others keep their own.')} />
      <h3 class="seth">{t('Look')}</h3>
      <div class="lookcards" role="radiogroup" aria-label={t('Look')}>
        <Choice
          on={v.look === 'classic'}
          pick={() => setView({ look: 'classic' })}
          name={t('Classic')}
          about={t('Tabs on top, projects at the side')}
        >
          <Shot look="classic" />
        </Choice>
        <Choice
          on={v.look === 'digitell'}
          pick={() => setView({ look: 'digitell' })}
          name="DigiTell"
          about={t('Calm and soft, in the company colours')}
        >
          <Shot look="digitell" />
        </Choice>
      </div>
      <h3 class="seth">{t('Colours')}</h3>
      <Seg
        value={v.theme}
        onChange={(theme) => setView({ theme })}
        label={t('Colours')}
        options={[
          ['light', t('Light'), 'sun'],
          ['dark', t('Dark'), 'moon'],
          ['auto', t('Same as device'), 'monitor'],
        ].map(([id, label, icon]) => ({ id, label, icon }))}
      />
      <h3 class="seth">{t('Main colour')}</h3>
      <Accent value={v.accent} onChange={(accent) => setView({ accent })} />
      <h3 class="seth">{t('Room between lines')}</h3>
      <Seg
        value={v.dense ? 'less' : 'usual'}
        onChange={(x) => setView({ dense: x === 'less' })}
        label={t('Room between lines')}
        options={[
          { id: 'usual', label: t('Comfortable'), icon: 'rows-2' },
          { id: 'less', label: t('Compact'), icon: 'rows-3' },
        ]}
      />
      <h3 class="seth">{t('Language')}</h3>
      <Seg
        value={lang || L.lang}
        onChange={setLang}
        label={t('Language')}
        options={[
          { id: 'en', label: 'English' },
          { id: 'ar', label: 'العربية' },
        ]}
      />
    </>
  );
}

/** Which pages stand in this person's menu, in which order, and what opens first. */
function MyMenu() {
  const { shown, more } = use(myMenu),
    own = use(() => pref('menu')),
    start = use(() => pref('start', '')),
    save = (l) => setPref('menu', l),
    ids = shown.map((x) => x[0]),
    line = ([to, l, icon], on) => (
      <>
        <Icon n={icon} s={18} />
        <span class={cx('rmain', !on && 'mut')}>{t(l)}</span>
        <Switch on={on} aria={t(l)} onChange={() => save(on ? ids.filter((x) => x !== to) : [...ids, to])} />
      </>
    );
  return (
    <>
      <Head title={t('Menu and first page')} about={t('Only you see this. The others keep their own.')} />
      <div class="setform">
        <Row label={t('What opens first')} help={t('When you open {app} without a link to a page.', { app: appName() })}>
          <Pick
            search
            value={start}
            onChange={(x) => setPref('start', x)}
            options={[
              { id: '', label: t('For you'), icon: 'circle-user-round' },
              { id: 'last', label: t('The project I opened last'), icon: 'clock' },
              ...projects().map((p) => ({ id: `/p/${p.key}`, label: p.name, icon: 'folder' })),
              ...(opens('/dashboards')
                ? S.dashboards.map((d) => ({ id: `/dashboards/${d.id}`, label: d.name, icon: 'layout-dashboard' }))
                : []),
            ]}
          />
        </Row>
      </div>
      <h3 class="seth">{t('In my menu')}</h3>
      <Sorted rows={shown.map((x) => ({ id: x[0], x }))} onOrder={(l) => save(l.map((y) => y.id))}>
        {(y) => line(y.x, true)}
      </Sorted>
      {more.length > 0 && (
        <>
          <h3 class="seth">{t('Under More')}</h3>
          <div class="rlist">
            {more.map((x) => (
              <div class="rrow" key={x[0]}>
                {line(x, false)}
              </div>
            ))}
          </div>
        </>
      )}
      {own && (
        <Btn kind="quiet" icon="undo-2" class="mt" onClick={() => save(null)}>
          {t('Back to the usual menu')}
        </Btn>
      )}
    </>
  );
}

const KINDS = [
  ['assigned', T('An item is given to me')],
  ['mention', T('Somebody mentions me')],
  ['comment', T('A comment on an item I follow')],
  ['status', T('An item I follow moves to another status')],
  ['updated', T('Other changes to an item I follow')],
  ['approval', T('Something waits for my approval')],
  ['approval_done', T('My request is approved or declined')],
  ['review', T('Somebody asks me to review code')],
  ['round', T('Tests are given to me')],
  ['released', T('A release with my items goes out')],
  ['rule', T('A rule sends me a message')],
  ['rule_failed', T('One of my rules stops working')],
];
function Notices() {
  const on = use(() => S.me.prefs?.notify || {}),
    set = (k, x) => setPref('notify', { ...on, [k]: x });
  return (
    <>
      <Head title={t('Notifications')} about={t('What shows up in the bell. Your own changes never do.')} />
      <div class="rlist noticelist">
        {KINDS.map(([k, l]) => (
          <div class="rrow" key={k}>
            <span class="rmain">{t(l)}</span>
            <Switch on={on[k] !== false} onChange={(x) => set(k, x)} label="" aria={t(l)} />
          </div>
        ))}
      </div>
    </>
  );
}

const device = (ua = '') => {
  const b = /Edg\//.test(ua)
      ? 'Edge'
      : /OPR\//.test(ua)
        ? 'Opera'
        : /Chrome\//.test(ua)
          ? 'Chrome'
          : /Firefox\//.test(ua)
            ? 'Firefox'
            : /Safari\//.test(ua)
              ? 'Safari'
              : t('Browser'),
    o = /iPhone/.test(ua)
      ? 'iPhone'
      : /iPad/.test(ua)
        ? 'iPad'
        : /Android/.test(ua)
          ? 'Android'
          : /Mac OS/.test(ua)
            ? 'Mac'
            : /Windows/.test(ua)
              ? 'Windows'
              : /Linux/.test(ua)
                ? 'Linux'
                : '';
  return [b, o, /iPhone|Android.*Mobile/.test(ua) ? 'smartphone' : 'monitor'];
};
function Security() {
  const has = use(() => S.me.hasPassword),
    [l, , again] = useGet('/me/sessions'),
    [v, set] = useState({ old: '', password: '' }),
    [err, setErr] = useState(null);
  const save = async (e) => {
    e.preventDefault();
    try {
      await api.post('/me/password', v);
      set({ old: '', password: '' });
      setErr(null);
      S.me = { ...S.me, hasPassword: true };
      toast(t('Your password is changed. Other devices were signed out.'));
      again();
    } catch (x) {
      setErr(x);
    }
  };
  return (
    <>
      <Head title={t('Sign-in')} />
      {S.settings.digitell && (
        <Note>
          {t('You can always sign in with your DigiTell email and password. The password here is an extra one, for this program only.')}
        </Note>
      )}
      <h3 class="seth">{has ? t('Change the password') : t('Set a password for this program')}</h3>
      <form class="setform pw_" onSubmit={save}>
        {has && (
          <Row label={t('Current password')}>
            <Input type="password" value={v.old} onInput={(old) => set({ ...v, old })} autocomplete="current-password" dir="ltr" />
          </Row>
        )}
        <Row label={t('New password')} help={t('At least 8 characters.')} err={err && errText(err, t)}>
          <Input type="password" value={v.password} onInput={(password) => set({ ...v, password })} autocomplete="new-password" dir="ltr" />
        </Row>
        <Btn kind="hot" type="submit" disabled={v.password.length < 8 || (has && !v.old)}>
          {t('Save')}
        </Btn>
      </form>
      <h3 class="seth flex">
        {t('Where you are signed in')}
        {l?.length > 1 && (
          <button
            type="button"
            class="link"
            onClick={async () => {
              await attempt(() => api.del('/me/sessions'), t('Your other devices were signed out'));
              again();
            }}
          >
            {t('Sign out everywhere else')}
          </button>
        )}
      </h3>
      {!l ? (
        <Bones n={3} />
      ) : (
        <div class="rlist">
          {l.map((s) => {
            const [b, o, icon] = device(s.ua);
            return (
              <div class="rrow" key={s.id}>
                <Icon n={icon} s={20} />
                <span class="rmain">
                  <b>{dots(b, o)}</b>
                  <small class="mut">
                    {s.here ? t('This device') : t('Last used {when}', { when: ago(s.used) })}
                    {s.ip ? ` · ${s.ip.replace('::ffff:', '')}` : ''}
                  </small>
                </span>
                {!s.here && (
                  <Btn
                    small
                    onClick={async () => {
                      await attempt(() => api.del(`/me/sessions/${s.id}`));
                      again();
                    }}
                  >
                    {t('Sign out')}
                  </Btn>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function Connect() {
  const [l, , again] = useGet('/me/keys');
  const make = async (kind) => {
    const r = await attempt(() => api.post('/me/keys', { name: kind }));
    if (r) {
      again();
      show((done) => <Made token={r.token} kind={kind} done={done} />);
    }
  };
  const drop = async (k) => {
    if (
      await confirm(t('Remove the key {name}?', { name: k.name }), t('Whatever uses it stops working right away.'), t('Remove'), {
        bad: true,
      })
    ) {
      await attempt(() => api.del(`/me/keys/${k.id}`));
      again();
    }
  };
  return (
    <>
      <Head
        title={t('Claude, ChatGPT and keys')}
        about={t('Ask about your projects, or add and change items, from other programs. They can do what you can do, and nothing more.')}
      />
      <div class="cards conn_">
        {[
          ['Claude', 'message-circle', t('Ask what is late, or write bugs straight from the chat.')],
          ['ChatGPT', 'message-square', t('The same, from ChatGPT with developer mode on.')],
          [t('Another program'), 'code-xml', t('A key for your own scripts, n8n or any tool that calls an address.')],
        ].map(([n, icon, about], i) => (
          <div class="pcard" key={n}>
            <header>
              <span class="tile">
                <Icon n={icon} s={18} />
              </span>
              <b class="cut">{n}</b>
            </header>
            <p>{about}</p>
            <footer>
              <Btn small icon="plus" onClick={() => make(i === 2 ? t('Program') : n)}>
                {i === 2 ? t('Make a key') : t('Connect')}
              </Btn>
            </footer>
          </div>
        ))}
      </div>
      <h3 class="seth">{t('Your keys')}</h3>
      {!l ? (
        <Bones n={2} />
      ) : !l.length ? (
        <Empty small icon="key-round" title={t('No keys yet')} />
      ) : (
        <div class="rlist">
          {l.map((k) => (
            <div class="rrow" key={k.id}>
              <Icon n="key-round" s={18} />
              <span class="rmain">
                <b>{k.name}</b>
                <small class="mut">
                  {t('Made {date}', { date: fmtDay(k.at.slice(0, 10)) })} ·{' '}
                  {k.used ? t('used {when}', { when: ago(k.used) }) : t('not used yet')}
                </small>
              </span>
              <Btn small onClick={() => drop(k)}>
                {t('Remove')}
              </Btn>
            </div>
          ))}
        </div>
      )}
      <LiveLinks />
    </>
  );
}
function Made({ token, kind, done }) {
  const chat = kind === 'Claude' || kind === 'ChatGPT',
    url = `${location.origin}/mcp/${token}`,
    box = (x) => (
      <div class="copyrow">
        <input class="inp" readOnly value={x} dir="ltr" onFocus={(e) => e.currentTarget.select()} aria-label={t('Copy')} />
        <Btn icon="copy" onClick={() => copy(x).then(() => toast(t('Copied')))}>
          {t('Copy')}
        </Btn>
      </div>
    );
  return (
    <Dialog
      title={chat ? t('Connect {name}', { name: kind }) : t('Your key')}
      width={560}
      onClose={() => done()}
      foot={
        <Btn kind="hot" onClick={() => done()}>
          {t('Done@do')}
        </Btn>
      }
    >
      {chat ? (
        <ol class="stepsl">
          <li>
            <p>{t('Copy this private address. It is shown only now.')}</p>
            {box(url)}
          </li>
          <li>
            <p>
              {kind === 'Claude'
                ? t('In Claude, open Settings, then Connectors, and add a custom connector.')
                : t('In ChatGPT, open Settings, turn on developer mode for connectors, and create a new connector without sign-in.')}
            </p>
          </li>
          <li>
            <p>{t('Paste the address, then ask: what is late in my projects?')}</p>
          </li>
        </ol>
      ) : (
        <>
          <p class="say">{t('Copy it now, it is not shown again. Send it with every request as a Bearer token.')}</p>
          {box(token)}
          <pre
            class="code"
            dir="ltr"
          >{`curl ${location.origin}/api/search?jql=assignee%20%3D%20currentUser() \\\n  -H "Authorization: Bearer ${token.slice(0, 8)}..."`}</pre>
        </>
      )}
      <Note tone="warn">{t('Anyone who has it can act as you. If it leaks, remove the key here.')}</Note>
    </Dialog>
  );
}
