// Pull requests that wait for this person, their own, and the rest.
import { useState } from 'preact/hooks';
import { S, attempt, num, pref, setPref, t, use, useGet } from './lib.js';
import { Bones, Btn, Empty, Input, Oops } from './ui.jsx';
import { PrRow } from './dev.jsx';

export function Reviews() {
  const [d, err, again] = useGet('/reviews'),
    me = use(() => pref('github', '')),
    [v, set] = useState(me || '');
  const asked = (d || []).filter((x) => x.asked),
    mine = (d || []).filter((x) => x.mine && !x.asked),
    rest = (d || []).filter((x) => !x.asked && !x.mine);
  const save = () =>
    attempt(async () => {
      await setPref('github', v.trim().replace(/^@/, ''));
      again();
    }, t('Saved'));
  const Part = ({ title, l, empty }) => (
    <section class="panel">
      <header>
        <h3>{title}</h3>
        <span class="count">{num(l.length)}</span>
      </header>
      {l.length ? (
        <div class="prs">
          {l.map((x) => (
            <PrRow key={x.id} d={x} />
          ))}
        </div>
      ) : (
        <p class="mut">{empty}</p>
      )}
    </section>
  );
  return (
    <div class="page">
      <header class="phead">
        <div>
          <h1>{t('Reviews')}</h1>
          <p>{t('The code that waits for somebody to look at it, oldest first.')}</p>
        </div>
      </header>
      {!me && (
        <form
          class="note info"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div class="grow">{t('What is your name on GitHub? Then this page knows which reviews wait for you.')}</div>
          <Input value={v} onInput={set} placeholder="octocat" dir="ltr" aria-label={t('Your GitHub name')} style={{ maxWidth: 200 }} />
          <Btn kind="hot" type="submit" disabled={!v.trim()}>
            {t('Save')}
          </Btn>
        </form>
      )}
      {err ? (
        <Oops e={err} again={again} />
      ) : !d ? (
        <Bones n={5} h={46} />
      ) : !d.length ? (
        <Empty icon="git-pull-request" title={t('No open pull requests')} text={t('When code needs a review, it shows up here.')}>
          {S.admin && (
            <a class="btn" href="#/admin/repos">
              {t('Connected repositories')}
            </a>
          )}
        </Empty>
      ) : (
        <div class="stackwide">
          {(asked.length > 0 || me) && <Part title={t('Waiting for your review')} l={asked} empty={t('Nobody waits for you.')} />}
          {mine.length > 0 && <Part title={t('Yours')} l={mine} />}
          {rest.length > 0 && <Part title={t('Other open ones')} l={rest} />}
        </div>
      )}
    </div>
  );
}
