// Pages for people without an account: a form to fill in, and the progress page of a project for a client.
import { useEffect, useState } from 'preact/hooks';
import { L, api, cx, dirOf, flipLang, fmtDay, num, plural, t, today, useLang } from './lib.js';
import { Bar, Bones, Btn, Icon, Input, Row, hue, square } from './ui.jsx';
import { Questions, missing, pack, placeErr, toFirst } from './ask.jsx';
import { errText } from './errors.js';
import { daysBetween } from '../shared/dates.js';

function Frame({ company, logo, color, children, wide }) {
  return (
    <div class="pubpage" style={{ '--c': square(color ?? 1) }}>
      <div class={cx('pubin', wide && 'wide')}>
        <header>
          {logo && <img src={logo} alt="" />}
          <b>{company || ''}</b>
          <span class="sp" />
          <button type="button" class="link lang" onClick={flipLang}>
            {L.lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}
const useLoad = (url) => {
  const [d, set] = useState(null),
    [err, setErr] = useState(null);
  useEffect(() => {
    api.get(url).then(set, setErr);
  }, [url]);
  return [d, err];
};
const Gone = ({ title, e }) => (
  <Frame>
    <div class="sheet_ center">
      <Icon n="unlink" s={36} w={1.5} />
      <h2>{title}</h2>
      <p class="mut">{e.code === 'offline' ? errText(e, t) : t('Ask the person who sent it to you for a new one.')}</p>
    </div>
  </Frame>
);

export function PublicForm({ token }) {
  useLang();
  const [f, bad] = useLoad(`/public/forms/${token}`),
    [a, set] = useState({}),
    [who, setWho] = useState({ name: '', email: '', website: '' }),
    [files, setFiles] = useState([]),
    [errs, setErrs] = useState({}),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(false);
  useEffect(() => {
    if (f) document.title = `${f.name} · ${f.company}`;
  }, [f]);
  if (bad) return <Gone title={t('This form is closed')} e={bad} />;
  if (!f)
    return (
      <Frame>
        <div class="sheet_">
          <Bones n={6} h={28} />
        </div>
      </Frame>
    );
  const send = async () => {
    const e = missing(f.questions, a, files);
    if (who.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(who.email)) e.email = t('This does not look like an email address.');
    setErrs(e);
    if (Object.keys(e).length) {
      toFirst();
      return;
    }
    setBusy(true);
    try {
      await api.post(`/public/forms/${token}`, { ...who, ...(await pack(f.questions, a, files)) });
      setSent(true);
      scrollTo(0, 0);
    } catch (x) {
      setErrs(placeErr(x));
      toFirst();
    }
    setBusy(false);
  };
  if (sent)
    return (
      <Frame company={f.company} logo={f.logo} color={f.color}>
        <div class="sheet_ center">
          <Icon n="circle-check" s={44} w={1.5} c="okink" />
          <h2>{t('Sent')}</h2>
          <p class="intro" dir="auto">
            {f.thanks || t('Thank you.')}
          </p>
          <button
            type="button"
            class="link"
            onClick={() => {
              set({});
              setFiles([]);
              setSent(false);
            }}
          >
            {t('Send another')}
          </button>
        </div>
      </Frame>
    );
  return (
    <Frame company={f.company} logo={f.logo} color={f.color}>
      <form
        class="sheet_"
        dir={dirOf(`${f.name} ${f.intro}`)}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <h1 dir="auto">{f.name}</h1>
        {f.intro && (
          <p class="intro" dir="auto">
            {f.intro}
          </p>
        )}
        <Questions
          list={f.questions}
          a={a}
          put={(k, v) => {
            set((o) => ({ ...o, [k]: v }));
            setErrs({});
          }}
          errs={errs}
          files={files}
          setFiles={setFiles}
        />
        <div class="ask who">
          <div class="two">
            <Row label={t('Your name')}>
              <Input value={who.name} onInput={(name) => setWho({ ...who, name })} autocomplete="name" dir="auto" />
            </Row>
            <Row label={t('Your email')} err={errs.email}>
              <Input type="email" value={who.email} onInput={(email) => setWho({ ...who, email })} autocomplete="email" dir="ltr" />
            </Row>
          </div>
          <p class="help">{t('Only so the team can answer you. You can leave them empty.')}</p>
        </div>
        <div class="trap" aria-hidden="true">
          <label>
            Website
            <input
              tabIndex={-1}
              autocomplete="off"
              value={who.website}
              onInput={(e) => setWho({ ...who, website: e.currentTarget.value })}
            />
          </label>
        </div>
        {errs[''] && <p class="err">{errs['']}</p>}
        <Btn kind="hot" type="submit" busy={busy}>
          {t('Send')}
        </Btn>
      </form>
    </Frame>
  );
}

export function ClientPage({ token }) {
  useLang();
  const [d, bad] = useLoad(`/public/share/${token}`);
  useEffect(() => {
    if (d) document.title = `${d.name} · ${d.company}`;
  }, [d]);
  if (bad) return <Gone title={t('This link does not work any more')} e={bad} />;
  if (!d)
    return (
      <Frame wide>
        <div class="sheet_">
          <Bones n={8} h={28} />
        </div>
      </Frame>
    );
  const { todo, prog, done } = d.counts,
    all = todo + prog + done,
    pc = all ? Math.round((done / all) * 100) : 0,
    now = d.epics.filter((e) => e.cat !== 'done'),
    over = d.epics.filter((e) => e.cat === 'done'),
    next = d.releases.filter((r) => r.status === 'open'),
    past = d.releases.filter((r) => r.status === 'released').reverse();
  const when = (r) => {
    const n = r.date ? daysBetween(today(), r.date) : null;
    return n == null
      ? t('No date yet')
      : n < 0
        ? t('Was planned for {date}', { date: fmtDay(r.date) })
        : n === 0
          ? t('Today')
          : t('In {n}', { n: plural(n, 'day', 'days') });
  };
  return (
    <Frame company={d.company} logo={d.logo} color={d.color} wide>
      <section class="sheet_ clienthead">
        <div>
          <h1 dir="auto">{d.name}</h1>
          {d.note && (
            <p class="intro" dir="auto">
              {d.note}
            </p>
          )}
          {d.updated && <small class="mut">{t('Updated {date}', { date: fmtDay(d.updated.slice(0, 10), true) })}</small>}
        </div>
        <div class="bigpc">
          <b>{num(pc)}%</b>
          <span>{t('finished')}</span>
        </div>
        <div class="clientbar">
          <Bar done={done} prog={prog} n={all} h={12} />
          <ul class="legend">
            <li>
              <i style={{ background: 'var(--s-good)' }} />
              {t('{n} finished', { n: num(done) })}
            </li>
            <li>
              <i style={{ background: 'var(--c1)' }} />
              {t('{n} being done', { n: num(prog) })}
            </li>
            <li>
              <i class="to" />
              {t('{n} still to do', { n: num(todo) })}
            </li>
          </ul>
        </div>
      </section>
      {next.length > 0 && (
        <section class="sheet_">
          <h2>{t('What comes next')}</h2>
          <ol class="comes">
            {next.map((r, i) => (
              <li key={i} class={cx(r.date && r.date < today() && 'late')}>
                <i />
                <time>{r.date ? fmtDay(r.date) : ''}</time>
                <div>
                  <b dir="auto">{r.name}</b>
                  {r.description && <p dir="auto">{r.description}</p>}
                </div>
                <small>{when(r)}</small>
              </li>
            ))}
          </ol>
        </section>
      )}
      {now.length > 0 && (
        <section class="sheet_">
          <h2>{t('The big pieces')}</h2>
          <div class="bigs">
            {now.map((e, i) => (
              <div key={i} class="bigrow">
                <i class="dot" style={{ background: hue(e.color) }} />
                <div>
                  <b dir="auto">{e.summary}</b>
                  <small>{e.n ? t('{done} of {n} done', { done: num(e.done), n: num(e.n) }) : t('Not started')}</small>
                </div>
                <Bar done={e.done} n={e.n} h={8} />
                <span class="pct">{num(e.n ? Math.round((e.done / e.n) * 100) : 0)}%</span>
                <small class="when">{e.due ? fmtDay(e.due) : ''}</small>
              </div>
            ))}
          </div>
          {over.length > 0 && <p class="mut mt">{t('Already finished: {list}', { list: over.map((e) => e.summary).join(t(', ')) })}</p>}
        </section>
      )}
      {(d.doing.length > 0 || d.done.length > 0) && (
        <div class="clientcols">
          {d.doing.length > 0 && (
            <section class="sheet_">
              <h2>{t('Being done now')}</h2>
              <ul class="plainlist">
                {d.doing.map((x, i) => (
                  <li key={i}>
                    <Icon n="circle-dot" s={16} />
                    <span dir="auto">{x.summary}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {d.done.length > 0 && (
            <section class="sheet_">
              <h2>{t('Finished lately')}</h2>
              <ul class="plainlist">
                {d.done.map((x, i) => (
                  <li key={i}>
                    <Icon n="circle-check" s={16} c="okink" />
                    <span dir="auto">{x.summary}</span>
                    <small class="mut">{x.at ? fmtDay(x.at.slice(0, 10)) : ''}</small>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {past.length > 0 && (
        <section class="sheet_">
          <h2>{t('Released')}</h2>
          <ul class="plainlist">
            {past.slice(0, 8).map((r, i) => (
              <li key={i}>
                <Icon n="package-check" s={16} c="okink" />
                <span dir="auto">
                  <b>{r.name}</b> {r.description}
                </span>
                <small class="mut">{fmtDay((r.releasedAt || r.date || '').slice(0, 10))}</small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Frame>
  );
}
