// Getting in: signing in, the first set-up, joining by a link, and the one-tap demo.
import { useEffect, useState } from 'preact/hooks';
import { L, S, api, attempt, applyLook, bump, cx, flipLang, go, t, useLang } from './lib.js';
import { Avatar, Btn, Icon, Input, Row } from './ui.jsx';
import { Logo } from './shell.jsx';
import { Zig } from './zig.jsx';
import { errText } from './errors.js';
import { addDays } from '../shared/dates.js';
import { firstName } from '../shared/names.js';

function Frame({ children, wide }) {
  const d = new Date().toISOString().slice(0, 10);
  return (
    <div class="gate">
      <div class="gatebox">
        <header>
          <Logo h={34} />
          <span class="sp" />
          <button type="button" class="link lang" onClick={flipLang}>
            {L.lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </header>
        <div class={cx('gatein', wide && 'wide')}>{children}</div>
      </div>
      <aside class="gateside" aria-hidden="true">
        <div>
          <h2>{t('Plan the sprint. See what is stuck. Ship.')}</h2>
          <Zig start={addDays(d, -6)} end={addDays(d, 7)} w={520} />
        </div>
      </aside>
    </div>
  );
}
const useForm = (init) => {
  const [v, set] = useState(init),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
  return {
    v,
    err,
    busy,
    put: (k) => (x) => {
      set((o) => ({ ...o, [k]: x }));
      setErr('');
    },
    run: async (f) => {
      setBusy(true);
      setErr('');
      try {
        await f(v);
      } catch (e) {
        setErr(errText(e, t));
      }
      setBusy(false);
    },
  };
};
/** Whose program this is, before anyone has signed in: its name, its logo, and the look and language it starts with. */
function useHello() {
  const [h, set] = useState(null);
  useEffect(() => {
    api.get('/hello').then(
      async (x) => {
        S.hello = x;
        applyLook();
        if (x.defaults?.lang && !L.picked && x.defaults.lang !== L.lang) await flipLang();
        bump();
        set(x);
      },
      () => set({ off: true }),
    );
  }, []);
  return h;
}
export function Login({ onIn }) {
  useLang();
  const h = useHello(),
    f = useForm({ email: '', password: '' });
  if (!h) return <Frame />;
  if (h.setup) return <Setup onIn={onIn} />;
  return (
    <Frame wide={!!h.demo}>
      {h.demo ? (
        <Demo list={h.demo} company={h.company} onIn={onIn} />
      ) : (
        <>
          <h1>{t('Sign in')}</h1>
          <p class="mut">{h.digitell ? t('Use the same email and password as DigiTell Tasks.') : h.company}</p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              f.run(async (v) => {
                await api.post('/login', v);
                onIn();
              });
            }}
          >
            <Row label={t('Email')} id="em">
              <Input id="em" type="email" autocomplete="username" autofocus dir="ltr" value={f.v.email} onInput={f.put('email')} required />
            </Row>
            <Row label={t('Password')} id="pw" err={f.err}>
              <Input
                id="pw"
                type="password"
                autocomplete="current-password"
                dir="ltr"
                value={f.v.password}
                onInput={f.put('password')}
                required
              />
            </Row>
            <Btn kind="hot" type="submit" busy={f.busy} class="wide">
              {t('Sign in')}
            </Btn>
          </form>
          <p class="mut small">{t('Forgot it? Ask your admin for a new link.')}</p>
        </>
      )}
    </Frame>
  );
}
function Demo({ list, onIn }) {
  useLang();
  const [busy, set] = useState(null);
  const inAs = async (u) => {
    set(u.id);
    if (await attempt(() => api.post('/demo', { userId: u.id }))) onIn();
    set(null);
  };
  return (
    <>
      <h1>{t('Try it as someone')}</h1>
      <p class="mut">{t('This is a demo with made-up data. Everyone here sees different things.')}</p>
      <div class="demo">
        {list.map((u) => (
          <button type="button" key={u.id} onClick={() => inAs(u)} disabled={busy}>
            <Avatar u={u} size={38} tip={false} />
            <span>
              <b>{u.name}</b>
              <small>{u.title}</small>
            </span>
            {busy === u.id ? <i class="spin" /> : <Icon n="chevron-right" s={16} />}
          </button>
        ))}
      </div>
    </>
  );
}
function Setup({ onIn }) {
  useLang();
  const f = useForm({ code: '', company: 'DigiTell', name: '', email: '', password: '' }),
    i = (k, label, p = {}) => (
      <Row label={label} id={`s-${k}`} help={p.help}>
        <Input id={`s-${k}`} value={f.v[k]} onInput={f.put(k)} required {...p} />
      </Row>
    );
  return (
    <Frame>
      <h1>{t('Set up Sprint')}</h1>
      <p class="mut">{t('You are the first one here, so you will be the owner.')}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          f.run(async (v) => {
            await api.post('/setup', v);
            onIn();
          });
        }}
      >
        {i('code', t('Set-up code'), { help: t('It is written in the server log.'), dir: 'ltr' })}
        {i('company', t('Company'))}
        {i('name', t('Your name'), { autocomplete: 'name' })}
        {i('email', t('Email'), { type: 'email', dir: 'ltr', autocomplete: 'username' })}
        {i('password', t('Password'), { type: 'password', dir: 'ltr', minLength: 8, autocomplete: 'new-password' })}
        {f.err && <p class="err">{f.err}</p>}
        <Btn kind="hot" type="submit" busy={f.busy} class="wide">
          {t('Start')}
        </Btn>
      </form>
    </Frame>
  );
}
export function Join({ token }) {
  useLang();
  const [d, set] = useState(null),
    [bad, setBad] = useState(null),
    f = useForm({ name: '', password: '' });
  useHello();
  useEffect(() => {
    api.get(`/join/${token}`).then(
      (x) => {
        set(x);
        f.put('name')(x.name || '');
      },
      (e) => setBad(errText(e, t)),
    );
  }, []);
  if (bad)
    return (
      <Frame>
        <h1>{t('This link does not work')}</h1>
        <p class="mut">{bad}</p>
        <a class="btn" href="#/" onClick={() => setTimeout(() => location.reload())}>
          {t('Go to sign in')}
        </a>
      </Frame>
    );
  if (!d) return <Frame />;
  return (
    <Frame>
      <h1>{t('Welcome, {name}', { name: firstName(d.name) })}</h1>
      <p class="mut">{t('Choose a password and you are in.')}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          f.run(async (v) => {
            await api.post(`/join/${token}`, v);
            go('/', true);
            location.reload();
          });
        }}
      >
        <Row label={t('Email')}>
          <Input value={d.email} disabled dir="ltr" />
        </Row>
        <Row label={t('Your name')} id="jn">
          <Input id="jn" value={f.v.name} onInput={f.put('name')} required autocomplete="name" />
        </Row>
        <Row label={t('New password')} id="jp" help={t('At least 8 characters.')} err={f.err}>
          <Input
            id="jp"
            type="password"
            minLength={8}
            value={f.v.password}
            onInput={f.put('password')}
            required
            dir="ltr"
            autocomplete="new-password"
          />
        </Row>
        <Btn kind="hot" type="submit" busy={f.busy} class="wide">
          {t('Start')}
        </Btn>
      </form>
    </Frame>
  );
}
