// A search that Google Sheets or Excel reads by itself: making the link, how to use it, and the list of links.
import { useState } from 'preact/hooks';
import { ago, api, attempt, plural, t, toast, useGet, user } from './lib.js';
import { Avatar, Btn, Dialog, Icon, Input, Note, Pick, Row, Seg, confirm, copy, show } from './ui.jsx';
import { FIRST, columnOpts, columnTitle } from './table.jsx';

const HOURS = ['estimate', 'spent'];
const heads = (cols) => cols.map((c) => [c, HOURS.includes(c) ? t('{name} in hours', { name: columnTitle(c) }) : columnTitle(c)]);
/** Asks for a name and the columns, makes the link, then shows how to use it. `start` is { name, jql, filterId, cols }. */
export const liveLink = (start) => show((done) => <Live start={start} done={done} />);

const CopyRow = ({ text, label }) => (
  <div class="copyrow">
    <input class="inp mono" readOnly value={text} dir="ltr" onFocus={(e) => e.currentTarget.select()} aria-label={label} />
    <Btn icon="copy" onClick={() => copy(text).then(() => toast(t('Copied')))}>
      {t('Copy')}
    </Btn>
  </div>
);
function Live({ l, start, done }) {
  const [link, setLink] = useState(l),
    [v, set] = useState(() => (l ? { name: l.name, cols: l.cols.map((c) => c[0]) } : { name: start.name, cols: start.cols || FIRST })),
    [edit, setEdit] = useState(!l),
    [kind, setKind] = useState('sheets'),
    [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const b = { name: v.name, cols: heads(v.cols) };
    const r = await attempt(() =>
      link ? api.patch(`/me/live/${link.id}`, b) : api.post('/me/live', { ...b, jql: start.jql, filterId: start.filterId }),
    );
    setBusy(false);
    if (r) {
      setLink(r);
      setEdit(false);
    }
  };
  const url = link && `${location.origin}/live/${link.token}.csv`;
  if (edit)
    return (
      <Dialog
        title={link ? t('Name and columns') : t('Live link for Google Sheets and Excel')}
        width={520}
        onClose={() => done(link)}
        foot={
          <>
            <Btn onClick={() => (link && !l ? setEdit(false) : done(link))}>{t('Cancel')}</Btn>
            <Btn kind="hot" busy={busy} disabled={!v.name.trim() || !v.cols.length} onClick={save}>
              {link ? t('Save') : t('Make the link')}
            </Btn>
          </>
        }
      >
        {!link && (
          <p class="say">{t('A sheet that reads this list by itself and stays up to date, so nobody has to export a file again.')}</p>
        )}
        <Row label={t('Name')}>
          <Input autofocus value={v.name} onInput={(name) => set({ ...v, name })} dir="auto" />
        </Row>
        <Row label={t('Columns')}>
          <Pick multi search value={v.cols} options={columnOpts()} onChange={(cols) => set({ ...v, cols })} />
        </Row>
        {!link && start.filterId && <p class="help">{t('When you change the filter, the sheet follows it.')}</p>}
        <Note>
          {t(
            'Whoever has the link can read these columns without signing in. It holds what you may see, but never items that only some people may see.',
          )}
        </Note>
      </Dialog>
    );
  return (
    <Dialog
      title={link.name}
      width={560}
      onClose={() => done(link)}
      foot={
        <>
          <Btn icon="columns-3-cog" onClick={() => setEdit(true)}>
            {t('Name and columns')}
          </Btn>
          <span class="sp" />
          <Btn kind="hot" onClick={() => done(link)}>
            {t('Done@do')}
          </Btn>
        </>
      }
    >
      <Seg
        value={kind}
        onChange={setKind}
        label={t('Which program')}
        options={[
          { id: 'sheets', label: 'Google Sheets' },
          { id: 'excel', label: 'Excel' },
        ]}
      />
      {kind === 'sheets' ? (
        <ol class="stepsl livesteps">
          <li>
            <p>{t('Copy this, and paste it in the first cell of an empty sheet.')}</p>
            <CopyRow text={`=IMPORTDATA("${url}")`} label={t('Formula')} />
          </li>
          <li>
            <p>{t('Google asks one time whether the sheet may read from here. Press Allow access.')}</p>
          </li>
          <li>
            <p>{t('That is all. While the sheet is open, it brings the newest data every hour.')}</p>
          </li>
        </ol>
      ) : (
        <ol class="stepsl livesteps">
          <li>
            <p>{t('Copy this address.')}</p>
            <CopyRow text={url} label={t('Address')} />
          </li>
          <li>
            <p>{t('In Excel open Data, choose From Web, paste the address, then press Load.')}</p>
          </li>
          <li>
            <p>{t('Refresh All in the same menu brings the newest data.')}</p>
          </li>
        </ol>
      )}
    </Dialog>
  );
}

const turnOff = async (l, again) => {
  if (
    await confirm(t('Turn off {name}?', { name: l.name }), t('The sheets that use it stop getting new data.'), t('Turn off'), { bad: true })
  ) {
    await attempt(() => api.del(`/me/live/${l.id}`), t('Turned off'));
    again();
  }
};
const used = (l) =>
  l.lastAt ? t('read {n}, last {when}', { n: plural(l.hits, 'time', 'times'), when: ago(l.lastAt) }) : t('not read yet');
/** One's own links, on the page for other programs. */
export function LiveLinks() {
  const [list, , again] = useGet('/me/live');
  if (!list?.length) return null;
  const open = (l) => show((done) => <Live l={l} done={done} />).then(again);
  return (
    <>
      <h3 class="seth">{t('Live links for sheets')}</h3>
      <div class="rlist">
        {list.map((l) => (
          <div class="rrow" key={l.id}>
            <Icon n="file-spreadsheet" s={18} />
            <span class="rmain">
              <b dir="auto">{l.name}</b>
              <small class="mut">
                {plural(l.cols.length, 'column', 'columns')} · {used(l)}
              </small>
            </span>
            <Btn small onClick={() => open(l)}>
              {t('How to use it')}
            </Btn>
            <Btn small onClick={() => turnOff(l, again)}>
              {t('Turn off')}
            </Btn>
          </div>
        ))}
      </div>
    </>
  );
}
/** Every link of the company, for its admins. */
export function EveryLive() {
  const [list, , again] = useGet('/admin/live');
  if (!list?.length) return null;
  return (
    <div class="rlist">
      {list.map((l) => (
        <div class="rrow" key={l.id}>
          <Avatar id={l.userId} size={26} />
          <span class="rmain">
            <b dir="auto">{l.name}</b>
            <small class="mut">
              {user(l.userId)?.name} · {used(l)}
            </small>
            <code class="livejql" dir="ltr">
              {l.jql}
            </code>
          </span>
          <Btn small onClick={() => turnOff(l, again)}>
            {t('Turn off')}
          </Btn>
        </div>
      ))}
    </div>
  );
}
