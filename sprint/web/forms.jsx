// Forms: a few questions that turn into an item. For the team, or for anyone with the link.
import { useState } from 'preact/hooks';
import { S, T, api, attempt, cx, dirOf, go, openItem, plural, t, toast, ty, use, useGet, usePhone } from './lib.js';
import {
  Area,
  Bones,
  Btn,
  Dialog,
  Empty,
  Ib,
  Icon,
  Inline,
  Input,
  Menu,
  Note,
  Oops,
  Pick,
  Row,
  Seg,
  Switch,
  confirm,
  copy,
} from './ui.jsx';
import { TypeIcon, typeOpts } from './bits.jsx';
import { FKINDS, Sorted } from './settings.jsx';
import { Question, Questions, missing, pack, placeErr, toFirst } from './ask.jsx';
import { errText } from './errors.js';

const KINDS = {
  text: [T('Short text'), 'type'],
  long: [T('Long text'), 'text-align-start'],
  select: [T('One choice'), 'circle-dot'],
  multi: [T('Several choices'), 'list-checks'],
  yes: [T('Yes or no'), 'toggle-right'],
  date: [T('Date'), 'calendar'],
  number: [T('Number'), 'hash'],
  email: [T('Email'), 'mail'],
  url: [T('Link'), 'link'],
  file: [T('Files'), 'paperclip'],
};
/** Where an answer can go, and which kinds of question fit there. */
const GOES = [
  ['summary', T('Title of the item'), ['text']],
  ['description', T('Description'), ['text', 'long']],
  ['due', T('Due date'), ['date']],
  ['start', T('Start date'), ['date']],
  ['priority', T('Priority'), ['select']],
  ['labels', T('Labels'), ['select', 'multi']],
  ['component', T('Component'), ['select']],
  ['file', T('Attachments'), ['file']],
  ['none', T('A line in the description'), null],
];
const fits = (kind, f) =>
  ({
    text: ['text', 'email'],
    long: ['text', 'long'],
    number: ['number'],
    date: ['date'],
    select: ['select'],
    multi: ['multi'],
    url: ['url'],
    yes: ['yes'],
  })[f.kind]?.includes(kind);
const goesOpts = (p, kind) => [
  ...GOES.filter(([, , k]) => !k || k.includes(kind))
    .filter(([id]) => kind !== 'file' || id === 'file')
    .map(([id, l]) => ({ id, label: t(l) })),
  ...[...p.fields, ...S.fields]
    .filter((f) => fits(kind, f))
    .map((f) => ({ id: `field:${f.id}`, label: f.name, node: <Icon n={FKINDS[f.kind][1]} s={15} />, group: t('Fields') })),
];
const link = (f) => `${location.origin}/f/${f.token}`;

export function Forms({ p }) {
  const id = use(() => S.route.parts[3]),
    edit = use(() => S.route.parts[4] === 'edit'),
    [list, err, again] = useGet(`/projects/${p.id}/forms`);
  if (err) return <Oops e={err} again={again} />;
  if (!list) return <Bones n={4} h={64} />;
  const f = list.find((x) => x.id === Number(id));
  if (f && edit && p.can.manage) return <Builder key={f.id} p={p} f={f} again={again} />;
  if (f) return <Fill key={f.id} p={p} f={f} />;
  const make = async (from) => {
    const base = p.types.find((x) => x.level === 0);
    const r = await attempt(() =>
      api.post(
        `/projects/${p.id}/forms`,
        from || {
          name: t('New form'),
          typeId: base.id,
          open: true,
          questions: [
            { id: 'q1', label: t('What do you need?'), kind: 'text', to: 'summary', required: true },
            { id: 'q2', label: t('Tell us more'), kind: 'long', to: 'description' },
          ],
        },
      ),
    );
    if (r) {
      await again();
      go(`/p/${p.key}/forms/${r.id}/edit`);
    }
  };
  return (
    <div class="mt">
      <header class="phead sethead">
        <div>
          <h2>{t('Forms')}</h2>
          <p>{t('Ask the right questions once, and every answer arrives as a complete item.')}</p>
        </div>
        <span class="sp" />
        {p.can.manage && (
          <Btn kind="hot" icon="plus" class="keep" onClick={() => make()}>
            {t('New form')}
          </Btn>
        )}
      </header>
      {list.length ? (
        <div class="cards">
          {list.map((x) => (
            <FormCard key={x.id} p={p} f={x} again={again} make={make} />
          ))}
        </div>
      ) : (
        <Empty
          icon="clipboard-list"
          title={t('No forms yet')}
          text={t('Good for bug reports, requests from other teams, and feedback from clients who have no account.')}
        >
          {p.can.manage && (
            <Btn kind="hot" icon="plus" onClick={() => make()}>
              {t('New form')}
            </Btn>
          )}
        </Empty>
      )}
    </div>
  );
}
function FormCard({ p, f, again, make }) {
  const x = ty(f.typeId),
    admin = p.can.manage;
  return (
    <article class="pcard">
      <header class="flex">
        <TypeIcon x={x} s={26} tip={false} />
        <b class="grow cut">{f.name}</b>
        {admin && (
          <Menu
            align="end"
            button={(b) => <Ib n="ellipsis" label={t('More actions')} {...b} />}
            items={[
              { icon: 'pencil', label: t('Edit'), onClick: () => go(`/p/${p.key}/forms/${f.id}/edit`) },
              {
                icon: 'copy',
                label: t('Duplicate'),
                onClick: () =>
                  make({
                    name: t('{name} copy', { name: f.name }),
                    intro: f.intro,
                    thanks: f.thanks,
                    typeId: f.typeId,
                    questions: f.questions,
                    open: false,
                  }),
              },
              {
                icon: 'trash-2',
                bad: true,
                label: t('Delete'),
                onClick: async () => {
                  if (
                    (await confirm(
                      t('Delete the form "{name}"?', { name: f.name }),
                      t('Its link stops working. The items it made stay.'),
                      t('Delete'),
                      { bad: true },
                    )) &&
                    (await attempt(() => api.del(`/projects/${p.id}/forms/${f.id}`)))
                  )
                    again();
                },
              },
            ]}
          />
        )}
      </header>
      <p class="mut grow" dir={f.intro ? 'auto' : undefined}>
        {f.intro || t('Makes a {type}', { type: x?.name })}
      </p>
      <footer class="flex mut">
        {!f.open ? (
          <span class="pill todo">{t('Closed')}</span>
        ) : f.token ? (
          <span class="pill done">
            <Icon n="globe" s={13} w={2} />
            {t('Anyone with the link')}
          </span>
        ) : (
          <span class="pill prog">
            <Icon n="users" s={13} w={2} />
            {t('The team only')}
          </span>
        )}
        {admin && <small>{f.answers ? plural(f.answers, 'answer', 'answers') : t('No answers yet')}</small>}
        <span class="sp" />
        {f.token && f.open && <Ib n="link" label={t('Copy the link')} onClick={() => copy(link(f)).then(() => toast(t('Link copied')))} />}
        {f.open && (
          <a class="btn sm" href={`#/p/${p.key}/forms/${f.id}`}>
            {t('Fill in')}
          </a>
        )}
      </footer>
    </article>
  );
}
function Fill({ p, f }) {
  const [a, set] = useState({}),
    [files, setFiles] = useState([]),
    [errs, setErrs] = useState({}),
    [busy, setBusy] = useState(false),
    [sent, setSent] = useState(null);
  const send = async () => {
    const e = missing(f.questions, a, files);
    setErrs(e);
    if (Object.keys(e).length) {
      toFirst();
      return;
    }
    setBusy(true);
    try {
      const r = await api.post(`/forms/${f.id}/answer`, await pack(f.questions, a, files));
      setSent(r.key);
    } catch (x) {
      setErrs(placeErr(x));
      toFirst();
    }
    setBusy(false);
  };
  const back = (
    <a class="backlink" href={`#/p/${p.key}/forms`}>
      <Icon n="arrow-left" s={15} />
      {t('All forms')}
    </a>
  );
  if (sent)
    return (
      <div class="formpage">
        {back}
        <div class="sheet_ center">
          <Icon n="circle-check" s={40} w={1.5} c="okink" />
          <h2>{t('Sent')}</h2>
          <p dir="auto">{f.thanks || t('Thank you.')}</p>
          <div class="flex">
            <Btn onClick={() => openItem(sent)}>{t('Open {key}', { key: sent })}</Btn>
            <Btn
              kind="hot"
              onClick={() => {
                set({});
                setFiles([]);
                setSent(null);
              }}
            >
              {t('Send another')}
            </Btn>
          </div>
        </div>
      </div>
    );
  return (
    <div class="formpage">
      {back}
      <form
        class="sheet_"
        dir={dirOf(`${f.name} ${f.intro}`)}
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <h2 dir="auto">{f.name}</h2>
        {f.intro && (
          <p class="intro" dir="auto">
            {f.intro}
          </p>
        )}
        {!f.open && <Note>{t('This form is closed. Nobody can send it now.')}</Note>}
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
        {errs[''] && <p class="err">{errs['']}</p>}
        <Btn kind="hot" type="submit" busy={busy} disabled={!f.open}>
          {t('Send')}
        </Btn>
      </form>
    </div>
  );
}

// ---- the builder
function Builder({ p, f, again }) {
  const now = { name: f.name, intro: f.intro || '', thanks: f.thanks || '', typeId: f.typeId, open: f.open, questions: f.questions },
    [x, set0] = useState(now),
    [cur, setCur] = useState(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(null),
    [look, setLook] = useState('build'),
    phone = usePhone(),
    set = (y) => {
      setErr(null);
      set0((o) => ({ ...o, ...y }));
    },
    dirty = JSON.stringify(x) !== JSON.stringify(now);
  const sel = x.questions.find((q) => q.id === cur),
    put = (id, y) => set({ questions: x.questions.map((q) => (q.id === id ? { ...q, ...y } : q)) });
  const add = (kind) => {
    const id = `q${Math.random().toString(36).slice(2, 7)}`,
      free = (to) => !x.questions.some((q) => q.to === to);
    const to =
      kind === 'file'
        ? 'file'
        : kind === 'text' && free('summary')
          ? 'summary'
          : kind === 'long' && free('description')
            ? 'description'
            : kind === 'date' && free('due')
              ? 'due'
              : 'none';
    const at = cur ? x.questions.findIndex((q) => q.id === cur) + 1 : x.questions.length;
    const l = [...x.questions];
    l.splice(at, 0, {
      id,
      label: '',
      kind,
      to,
      required: false,
      ...(['select', 'multi'].includes(kind) ? { options: [t('First choice'), t('Second choice')] } : {}),
    });
    set({ questions: l });
    setCur(id);
  };
  const drop = (id) => {
    set({ questions: x.questions.filter((q) => q.id !== id).map((q) => (q.showIf?.q === id ? { ...q, showIf: undefined } : q)) });
    setCur(null);
  };
  const save = async () => {
    const blank = x.questions.find((q) => !q.label?.trim());
    if (blank) {
      setCur(blank.id);
      setErr(t('One question has no text.'));
      return false;
    }
    if (!x.questions.some((q) => q.to === 'summary')) {
      setErr(t('One question has to give the item its title.'));
      return false;
    }
    setBusy(true);
    try {
      await api.patch(`/projects/${p.id}/forms/${f.id}`, x);
      await again();
      toast(t('Saved'));
      setBusy(false);
      return true;
    } catch (e) {
      setErr(errText(e, t));
      setBusy(false);
      return false;
    }
  };
  const share = async (on) => {
    if (dirty && !(await save())) return;
    if (await attempt(() => api.patch(`/projects/${p.id}/forms/${f.id}`, { public: on }))) again();
  };
  const side = sel ? (
    <Ask p={p} x={x} q={sel} put={(y) => put(sel.id, y)} drop={() => drop(sel.id)} />
  ) : (
    <FormSettings p={p} x={x} set={set} f={f} share={share} />
  );
  return (
    <div class="mt">
      <div class="rbhead">
        <a class="ib" href={`#/p/${p.key}/forms`} aria-label={t('All forms')}>
          <Icon n="arrow-left" s={18} />
        </a>
        <h2>
          <Inline value={x.name} onSave={(name) => name && set({ name })} label={t('Name')} />
        </h2>
        <span class="sp" />
        <Seg
          value={look}
          options={[
            { id: 'build', label: t('Build') },
            { id: 'try', label: t('Try it') },
          ]}
          onChange={setLook}
        />
        <Btn onClick={() => setCur(null)} on={!sel} icon="settings-2">
          {t('Form settings')}
        </Btn>
        <Btn kind="hot" class="keep" busy={busy} disabled={!dirty} onClick={save}>
          {dirty ? t('Save') : t('Saved')}
        </Btn>
      </div>
      {err && <Note tone="bad">{err}</Note>}
      {look === 'try' ? (
        <Preview x={x} />
      ) : (
        <div class="rbcols">
          <div class="formbuild" dir={dirOf(`${x.name} ${x.intro}`)}>
            <div
              class="sheet_ head_"
              role="button"
              tabIndex={0}
              onClick={() => setCur(null)}
              onKeyDown={(e) => e.key === 'Enter' && setCur(null)}
            >
              <h2 dir="auto">{x.name}</h2>
              {x.intro && (
                <p class="intro" dir="auto">
                  {x.intro}
                </p>
              )}
            </div>
            <Sorted class="qlist" rows={x.questions} onOrder={(questions) => set({ questions })}>
              {(q) => (
                <div
                  class={cx('qcard', q.id === cur && 'on')}
                  role="button"
                  tabIndex={0}
                  aria-label={q.label}
                  onClick={() => setCur(q.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && e.target === e.currentTarget) setCur(q.id);
                  }}
                >
                  <div class="noclick">
                    <Question q={q} off />
                  </div>
                  <footer>
                    <Icon n="corner-down-right" s={14} />
                    {goesOpts(p, q.kind).find((o) => o.id === q.to)?.label}
                    {q.showIf && (
                      <span class="chip mini">
                        <Icon n="split" s={12} />
                        {t('Only when "{q}" is "{a}"', {
                          q: x.questions.find((y) => y.id === q.showIf.q)?.label,
                          a: q.showIf.is === 'true' ? t('Yes') : q.showIf.is === 'false' ? t('No') : q.showIf.is,
                        })}
                      </span>
                    )}
                  </footer>
                </div>
              )}
            </Sorted>
            <Menu
              button={(b) => (
                <button type="button" class="addq" {...b}>
                  <Icon n="plus" s={17} />
                  {t('Add a question')}
                </button>
              )}
              items={Object.entries(KINDS).map(([k, [l, icon]]) => ({ icon, label: t(l), onClick: () => add(k) }))}
            />
          </div>
          {phone && sel ? (
            <Dialog
              title={t('Question')}
              onClose={() => setCur(null)}
              foot={
                <Btn kind="hot" onClick={() => setCur(null)}>
                  {t('Done@do')}
                </Btn>
              }
            >
              {side}
            </Dialog>
          ) : (
            <aside class="rside">
              {sel && !phone && (
                <h3>
                  {t('Question')}
                  <span class="sp" />
                  <Ib n="x" s={16} label={t('Close')} onClick={() => setCur(null)} />
                </h3>
              )}
              {side}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
function Preview({ x }) {
  const [a, set] = useState({}),
    [files, setFiles] = useState([]),
    [errs, setErrs] = useState({});
  return (
    <div class="formpage">
      <form
        class="sheet_"
        dir={dirOf(`${x.name} ${x.intro}`)}
        onSubmit={(e) => {
          e.preventDefault();
          const m = missing(x.questions, a, files);
          setErrs(m);
          if (Object.keys(m).length) toFirst();
          else toast(t('It works. Nothing was sent, this is only a try.'));
        }}
      >
        <h2 dir="auto">{x.name}</h2>
        {x.intro && (
          <p class="intro" dir="auto">
            {x.intro}
          </p>
        )}
        <Questions
          list={x.questions}
          a={a}
          put={(k, v) => {
            set((o) => ({ ...o, [k]: v }));
            setErrs({});
          }}
          errs={errs}
          files={files}
          setFiles={setFiles}
        />
        <Btn kind="hot" type="submit">
          {t('Send')}
        </Btn>
      </form>
    </div>
  );
}
function FormSettings({ p, x, set, f, share }) {
  return (
    <>
      <h3>{t('Form settings')}</h3>
      <Row label={t('A few words at the top')}>
        <Area value={x.intro} onInput={(intro) => set({ intro })} rows={2} dir="auto" />
      </Row>
      <Row label={t('Every answer makes a')}>
        <Pick value={x.typeId} options={typeOpts(p, (l) => l >= 0)} onChange={(typeId) => set({ typeId })} />
      </Row>
      <Row label={t('What people read after sending')}>
        <Area value={x.thanks} onInput={(thanks) => set({ thanks })} rows={2} placeholder={t('Thank you.')} dir="auto" />
      </Row>
      <Row>
        <Switch
          on={x.open}
          label={t('The form is open')}
          about={t('Close it to stop new answers for a while.')}
          onChange={(open) => set({ open })}
        />
      </Row>
      <Row>
        <Switch
          on={!!f.token}
          label={t('Anyone with the link can fill it in')}
          about={t('No account needed. Off means only people in this company who can open the project.')}
          onChange={share}
        />
      </Row>
      {f.token && (
        <div class="copyrow">
          <input class="inp" readOnly dir="ltr" value={link(f)} aria-label={t('Link')} onFocus={(e) => e.currentTarget.select()} />
          <Btn icon="copy" label={t('Copy')} onClick={() => copy(link(f)).then(() => toast(t('Link copied')))} />
          <a class="btn only" href={link(f)} target="_blank" rel="noreferrer" aria-label={t('Open@do')} data-tip={t('Open@do')}>
            <Icon n="external-link" s={16} />
          </a>
        </div>
      )}
    </>
  );
}
function Ask({ p, x, q, put, drop }) {
  const choice = ['select', 'multi'].includes(q.kind),
    fld = /^field:/.test(q.to) && [...p.fields, ...S.fields].find((f) => `field:${f.id}` === q.to),
    before = x.questions.slice(0, x.questions.indexOf(q)).filter((y) => ['select', 'multi', 'yes'].includes(y.kind)),
    on = before.find((y) => y.id === q.showIf?.q),
    [opts, setOpts] = useState(null);
  const kind = (k) => {
    const to = goesOpts(p, k).some((o) => o.id === q.to) ? q.to : k === 'file' ? 'file' : 'none';
    put({
      kind: k,
      to,
      options: ['select', 'multi'].includes(k) ? (q.options?.length ? q.options : [t('First choice'), t('Second choice')]) : [],
    });
  };
  const goes = (to) => {
    const f = [...p.fields, ...S.fields].find((y) => `field:${y.id}` === to);
    put({
      to,
      ...(f && ['select', 'multi'].includes(f.kind) ? { options: f.options, kind: f.kind } : {}),
      ...(to === 'priority' ? { options: [t('Highest'), t('High'), t('Medium'), t('Low'), t('Lowest')] } : {}),
      ...(to === 'component' && p.components.length ? { options: p.components.map((c) => c.name) } : {}),
    });
    setOpts(null);
  };
  return (
    <>
      <Row label={t('Question')}>
        <Area autofocus value={q.label} onInput={(label) => put({ label })} rows={1} dir="auto" placeholder={t('What went wrong?')} />
      </Row>
      <Row label={t('A hint under it')}>
        <Input value={q.help} onInput={(help) => put({ help })} dir="auto" />
      </Row>
      <Row label={t('Kind of answer')}>
        <Pick
          value={q.kind}
          options={Object.entries(KINDS).map(([id, [l, icon]]) => ({ id, label: t(l), node: <Icon n={icon} s={16} /> }))}
          onChange={kind}
          search={false}
        />
      </Row>
      {choice && (
        <Row label={t('Choices')} help={fld ? t('They come from the field "{name}".', { name: fld.name }) : t('One on each line.')}>
          <Area
            value={opts ?? (q.options || []).join('\n')}
            disabled={!!fld}
            onInput={(v) => {
              setOpts(v);
              put({
                options: v
                  .split('\n')
                  .map((o) => o.trim())
                  .filter(Boolean),
              });
            }}
            rows={3}
            dir="auto"
          />
        </Row>
      )}
      <Row label={t('Where the answer goes')}>
        <Pick value={q.to} options={goesOpts(p, q.kind)} onChange={goes} disabled={q.kind === 'file'} />
      </Row>
      <Row>
        <Switch on={q.required} label={t('Required')} onChange={(required) => put({ required })} />
      </Row>
      {before.length > 0 && (
        <Row label={t('Show it only when')}>
          <Pick
            value={q.showIf?.q || null}
            options={[{ id: null, label: t('Always show it') }, ...before.map((y) => ({ id: y.id, label: y.label }))]}
            onChange={(id) => {
              const y = before.find((z) => z.id === id);
              put({ showIf: y ? { q: id, is: y.kind === 'yes' ? 'true' : y.options[0] } : undefined });
            }}
          />
          {on && (
            <div class="mt8">
              <Pick
                value={q.showIf.is}
                options={
                  on.kind === 'yes'
                    ? [
                        { id: 'true', label: t('Yes') },
                        { id: 'false', label: t('No') },
                      ]
                    : on.options.map((o) => ({ id: o, label: o }))
                }
                onChange={(is) => put({ showIf: { q: on.id, is } })}
                show={(c) => <span class="cut">{t('is "{a}"', { a: c?.label || q.showIf.is })}</span>}
              />
            </div>
          )}
        </Row>
      )}
      <Btn small kind="bad" icon="trash-2" onClick={drop}>
        {t('Remove the question')}
      </Btn>
    </>
  );
}
