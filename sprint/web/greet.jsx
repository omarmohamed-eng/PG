// Settings of a project: the welcome for people who open it the first time.
import { useState } from 'preact/hooks';
import { api, attempt, t, useGet, site } from './lib.js';
import { Bones, Btn, Ib, Icon, Input, Oops, Pick, Row, Switch } from './ui.jsx';
import { Head, SaveBar, Sorted } from './settings.jsx';
import { PLACES, tryWelcome } from './welcome.jsx';
import { TABS } from './panels.jsx';
import { Editor } from './lazy.jsx';

const MOST = 10;
const step = (text = '', to = null) => ({ id: Math.random().toString(36).slice(2, 12), text, to });
/** First steps that fit most teams, to begin from. */
const usual = (p) =>
  [
    p.tabs.includes('board') && step(t('See what the team is working on now'), 'page:board'),
    p.tabs.includes('backlog') && step(t('See what comes next'), 'page:backlog'),
    step(t('Find the items that are yours'), 'page:mine'),
    step(t('Choose what you want to be told about'), '#/me/notifications'),
  ].filter(Boolean);
const ways = (p) => {
  const pic = (n) => <Icon n={n} s={16} />;
  return [
    { id: 'none', label: t('No link'), node: pic('minus') },
    ...p.tabs.map((x) => ({ id: `page:${x}`, label: t(TABS[x][0]), node: pic(TABS[x][1]), group: t('Pages of this project') })),
    { id: 'page:mine', label: t('Their own items'), node: pic('circle-user-round'), group: t('Their own pages') },
    ...Object.entries(PLACES).map(([id, [label, icon]]) => ({ id, label: t(label), node: pic(icon), group: t('Their own pages') })),
    { id: 'other', label: t('An address or an item'), node: pic('link'), group: t('Somewhere else') },
  ];
};
/** An address of this program, copied from the browser, without the name of the server. */
const own = (x) => {
  const at = [location.origin, site()].find((o) => x.startsWith(`${o}/#/`));
  return at ? x.slice(at.length + 1) : x;
};

export function Greeting({ p }) {
  const [d, err, again] = useGet(`/welcome/${p.id}`),
    [f, set] = useState(null), // what is changed and not saved yet
    [turn, setTurn] = useState(0),
    [busy, setBusy] = useState(false);
  if (err) return <Oops e={err} again={again} />;
  if (!d) return <Bones />;
  const v = f || { live: d.live, title: d.title || '', body: d.body || '', steps: d.steps || [] },
    put = (x) => set((o) => ({ ...v, ...o, ...x })),
    opts = ways(p),
    ready = v.steps.filter((s) => s.text.trim());
  const change = (n, x) => put({ steps: v.steps.map((s, k) => (k === n ? { ...s, ...x } : s)) });
  const add = (n = v.steps.length) => {
    put({ steps: [...v.steps.slice(0, n), step(), ...v.steps.slice(n)] });
    setTimeout(() => document.querySelectorAll('.wsteps .wtext')[n]?.focus(), 30);
  };
  const save = async () => {
    setBusy(true);
    const steps = ready.map(({ id, text, to }) => ({ id, text, to }));
    if (await attempt(() => api.patch(`/welcome/${p.id}`, { ...v, steps }), t('Saved'))) {
      set(null);
      again();
    }
    setBusy(false);
  };
  return (
    <>
      <Head
        title={t('Welcome')}
        about={t(
          'What people see the first time they open this project: what it is about, and the first things to do. Everyone ticks the steps alone.',
        )}
      >
        <Btn icon="eye" disabled={!v.title && !v.body && !ready.length} onClick={() => tryWelcome(p, { ...v, steps: ready })}>
          {t('See it as they do')}
        </Btn>
      </Head>
      <div class="setform">
        <Switch
          on={v.live}
          label={t('Show it to people who are new here')}
          about={t('People who already know the project are not interrupted. They can read it from the Share menu.')}
          onChange={(live) => put({ live })}
        />
        <Row label={t('Title')}>
          <Input
            value={v.title}
            maxLength={120}
            dir="auto"
            placeholder={t('Welcome to {project}', { project: p.name })}
            onInput={(title) => put({ title })}
          />
        </Row>
        <Row label={t('What they should know')}>
          <Editor
            key={turn}
            value={v.body}
            projectId={p.id}
            min={130}
            placeholder={t('What we build and for whom, how we work, where things are…')}
            onChange={(body) => put({ body })}
          />
        </Row>
        <h3 class="seth">{t('First steps')}</h3>
        {v.steps.length > 0 && (
          <Sorted class="wsteps" rows={v.steps} onOrder={(steps) => put({ steps })}>
            {(s, n) => {
              const to = s.to ?? 'none',
                other = !opts.some((o) => o.id === to) || to === 'other';
              return (
                <>
                  <Input
                    class="wtext"
                    value={s.text}
                    maxLength={160}
                    dir="auto"
                    aria-label={t('Step {n}', { n: n + 1 })}
                    placeholder={t('What to do first')}
                    onInput={(text) => change(n, { text })}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' || e.isComposing) return;
                      e.preventDefault();
                      if (v.steps.length < MOST) add(n + 1);
                    }}
                  />
                  <Pick
                    value={other ? 'other' : to}
                    options={opts}
                    label={t('Where it leads')}
                    onChange={(x) => change(n, { to: x === 'none' ? null : x === 'other' ? '' : x })}
                  />
                  <Ib n="x" s={16} label={t('Remove')} onClick={() => put({ steps: v.steps.filter((_, k) => k !== n) })} />
                  {other && (
                    <Input
                      class="waddr"
                      value={to}
                      dir="ltr"
                      maxLength={1000}
                      aria-label={t('An address or an item')}
                      placeholder={t('https://… or {key}', { key: `${p.key}-12` })}
                      onInput={(x) => change(n, { to: own(x.trim()) })}
                    />
                  )}
                </>
              );
            }}
          </Sorted>
        )}
        <div class="wmore">
          {v.steps.length < MOST && (
            <Btn icon="plus" onClick={() => add()}>
              {t('Add a step')}
            </Btn>
          )}
          {!v.steps.length && (
            <Btn icon="footprints" onClick={() => put({ steps: usual(p) })}>
              {t('Begin with the usual steps')}
            </Btn>
          )}
        </div>
      </div>
      <SaveBar
        on={!!f}
        busy={busy}
        onSave={save}
        onDrop={() => {
          set(null);
          setTurn(turn + 1);
        }}
      />
    </>
  );
}
