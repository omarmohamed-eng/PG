// The questions of a form, as the person who fills it in sees them. Used inside, in the builder's preview, and on the public page.
import { useRef } from 'preact/hooks';
import { cx, fmtSize, norm, t } from './lib.js';
import { Area, DatePick, Ib, Icon, Input, Pick, chooseFiles } from './ui.jsx';
import { errText } from './errors.js';

/** The questions that show, given the answers so far. */
export const shown = (list, a) =>
  list.filter(
    (q) =>
      !q.showIf ||
      []
        .concat(a[q.showIf.q] ?? '')
        .map(norm)
        .includes(norm(q.showIf.is)),
  );
/** Finds what is missing before anything is sent. */
export function missing(list, a, files) {
  const e = {};
  for (const q of shown(list, a)) {
    const v = a[q.id],
      none =
        q.kind === 'file'
          ? !files.length
          : v === undefined || v === null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length);
    if (q.required && none) e[q.id] = t('Please answer this one.');
    else if (!none && q.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) e[q.id] = t('This does not look like an email address.');
    else if (!none && q.kind === 'url' && !/^https?:\/\/\S+$/i.test(v)) e[q.id] = t('A link starts with https://');
  }
  return e;
}
const read = (f) =>
  new Promise((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok({ name: f.name, mime: f.type, data: String(r.result).split(',')[1] || '' });
    r.onerror = no;
    r.readAsDataURL(f);
  });
/** What goes to the server: only the answers of questions that show. */
export async function pack(list, a, files) {
  const ids = new Set(shown(list, a).map((q) => q.id));
  return { answers: Object.fromEntries(Object.entries(a).filter(([k]) => ids.has(k))), files: await Promise.all(files.map(read)) };
}
/** Puts the server's answer beside the right question. */
export const placeErr = (e) => (e.extra?.q ? { [e.extra.q]: errText(e, t) } : { '': errText(e, t) });

export function Question({ q, value, onChange, err, files = [], setFiles, off }) {
  const id = `q-${q.id}`,
    box = useRef();
  const add = (l) => setFiles?.([...files, ...l].slice(0, 5));
  const field = () => {
    switch (q.kind) {
      case 'long':
        return <Area id={id} value={value} onInput={onChange} rows={4} dir="auto" disabled={off} />;
      case 'number':
        return <Input id={id} type="number" inputMode="decimal" value={value} onInput={onChange} disabled={off} class="short" />;
      case 'date':
        return <DatePick value={value || null} onChange={onChange} placeholder={t('Choose a date')} disabled={off} />;
      case 'select':
        return q.options.length > 7 ? (
          <Pick
            value={value ?? null}
            options={q.options.map((o) => ({ id: o, label: o }))}
            onChange={onChange}
            placeholder={t('Choose one')}
            disabled={off}
          />
        ) : (
          <div class="answers" role="radiogroup" aria-labelledby={`${id}-l`}>
            {q.options.map((o) => (
              <label key={o} class={cx(value === o && 'on')}>
                <input type="radio" name={id} checked={value === o} disabled={off} onChange={() => onChange(o)} />
                <i class="round" />
                <span dir="auto">{o}</span>
              </label>
            ))}
          </div>
        );
      case 'multi': {
        const v = value || [];
        return (
          <div class="answers" role="group" aria-labelledby={`${id}-l`}>
            {q.options.map((o) => (
              <label key={o} class={cx(v.includes(o) && 'on')}>
                <input
                  type="checkbox"
                  checked={v.includes(o)}
                  disabled={off}
                  onChange={() => onChange(v.includes(o) ? v.filter((x) => x !== o) : [...v, o])}
                />
                <i>{v.includes(o) && <Icon n="check" s={12} w={3.4} />}</i>
                <span dir="auto">{o}</span>
              </label>
            ))}
          </div>
        );
      }
      case 'yes':
        return (
          <div class="answers side_" role="radiogroup" aria-labelledby={`${id}-l`}>
            {[
              [true, t('Yes')],
              [false, t('No')],
            ].map(([k, l]) => (
              <label key={l} class={cx(value === k && 'on')}>
                <input type="radio" name={id} checked={value === k} disabled={off} onChange={() => onChange(k)} />
                <i class="round" />
                <span>{l}</span>
              </label>
            ))}
          </div>
        );
      case 'file':
        return (
          <div
            ref={box}
            class="dropfile"
            onDragOver={(e) => {
              e.preventDefault();
              box.current.classList.add('over');
            }}
            onDragLeave={() => box.current.classList.remove('over')}
            onDrop={(e) => {
              e.preventDefault();
              box.current.classList.remove('over');
              add([...e.dataTransfer.files]);
            }}
          >
            {files.map((f, n) => (
              <span key={n} class="chip">
                <Icon n="paperclip" s={13} />
                <span class="cut" dir="auto">
                  {f.name}
                </span>
                <small class="mut">{fmtSize(f.size)}</small>
                <Ib n="x" s={13} label={t('Remove')} onClick={() => setFiles(files.filter((_, k) => k !== n))} />
              </span>
            ))}
            {files.length < 5 && (
              <button type="button" class="link" disabled={off} onClick={async () => add(await chooseFiles())}>
                <Icon n="upload" s={16} />
                {files.length ? t('Add another file') : t('Choose files, or drop them here')}
              </button>
            )}
          </div>
        );
      default:
        return (
          <Input
            id={id}
            type={{ email: 'email', url: 'url' }[q.kind] || 'text'}
            value={value}
            onInput={onChange}
            dir={q.kind === 'text' ? 'auto' : 'ltr'}
            placeholder={q.kind === 'url' ? 'https://' : undefined}
            disabled={off}
          />
        );
    }
  };
  return (
    <div class={cx('ask', err && 'bad')} data-q={q.id}>
      <label id={`${id}-l`} for={['text', 'long', 'number', 'url', 'email'].includes(q.kind) ? id : undefined} dir="auto">
        {q.label || t('Untitled question')}
        {q.required && <em aria-label={t('required')}>*</em>}
      </label>
      {q.help && (
        <p class="help" dir="auto">
          {q.help}
        </p>
      )}
      {field()}
      {err && (
        <p class="err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}
export const Questions = ({ list, a, put, errs = {}, files, setFiles }) =>
  shown(list, a).map((q) => (
    <Question key={q.id} q={q} value={a[q.id]} onChange={(v) => put(q.id, v)} err={errs[q.id]} files={files} setFiles={setFiles} />
  ));
export const toFirst = (e) =>
  setTimeout(() => {
    const el = document.querySelector('.ask.bad');
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el?.querySelector('input,textarea,button')?.focus({ preventScroll: true });
  }, 40);
