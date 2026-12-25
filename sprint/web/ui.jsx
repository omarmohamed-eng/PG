// Shared pieces: icons, buttons, menus, dialogs, pickers and the small parts every page uses.
import { createPortal } from 'preact/compat';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import ICONS from 'icons';
import {
  S,
  attempt,
  bump,
  commas,
  cx,
  fmtDay,
  fmtMonth,
  fmtWeekday,
  isRtl,
  norm,
  t,
  toasts,
  today,
  untoast,
  use,
  user,
  onBack,
} from './lib.js';
import { errText } from './errors.js';
import { addDays, dow, isDay } from '../shared/dates.js';
import { nameHit } from '../shared/names.js';

const FLIP = new Set([
  'chevron-right',
  'chevron-left',
  'chevrons-right',
  'arrow-right',
  'arrow-left',
  'list-tree',
  'panel-left',
  'log-out',
  'chart-gantt',
  'corner-down-right',
  'undo-2',
  'reply',
  'list',
  'list-checks',
  'indent-increase',
  'text-align-start',
  'list-ordered',
]);
export const hasIcon = (n) => !!ICONS[n];
export const Icon = ({ n, s = 16, w = 1.75, c, color }) => (
  <svg
    class={cx('i', FLIP.has(n) && 'flip', c)}
    width={s}
    height={s}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width={w}
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    style={color ? { color } : undefined}
    dangerouslySetInnerHTML={{ __html: ICONS[n] || '' }}
  />
);

// ---- colours that mean something: projects, epics, people
export const HUES = ['#2f6fd0', '#c25a1b', '#0b7a67', '#a35c00', '#c0392b', '#54607a', '#8a4bb8', '#b3417a', '#3d7d2c', '#0e7c86'];
export const TINTS = [
  ['#e6effc', '#1f56ad'],
  ['#fbe9dd', '#a0440f'],
  ['#ddf3ee', '#0a6757'],
  ['#fbeed8', '#875000'],
  ['#fde8e6', '#a42c20'],
  ['#e9ecf2', '#47526a'],
  ['#f3e8fa', '#7440a0'],
  ['#fbe6ef', '#98315f'],
  ['#e4f2df', '#316a22'],
  ['#dcf1f3', '#0b6670'],
];
const SQUARES = ['#12665a', '#c25a1b', '#2457a8', '#673a92', '#a63d2f', '#54607a', '#97690c', '#9b3a6b', '#3d6d2c', '#0e6a74'];
export const FACES = [
  ['#c9d8f5', '#24406f'],
  ['#f3d9b8', '#6b4212'],
  ['#d8e9d0', '#2f5a24'],
  ['#e3d6f3', '#4f3480'],
  ['#f5d0da', '#7a2740'],
  ['#c9e8e6', '#17565a'],
  ['#5b3a36', '#ffffff'],
  ['#d9dde6', '#3a4559'],
  ['#f3e3ac', '#5f4b06'],
  ['#2f4a5c', '#ffffff'],
];
const at = (a, n) => a[(((n ?? 0) % a.length) + a.length) % a.length];
export const hue = (n) => at(HUES, n),
  tint = (n) => at(TINTS, n),
  square = (n) => at(SQUARES, n),
  face = (n) => at(FACES, n);

export function Btn({ icon, end, kind, small, on, busy, class: c, children, label, ...p }) {
  return (
    <button
      type="button"
      class={cx('btn', kind, small && 'sm', on && 'on', !children && 'only', c)}
      disabled={busy || p.disabled}
      aria-label={label}
      data-tip={!children ? label : undefined}
      {...p}
    >
      {busy ? <i class="spin" /> : icon && <Icon n={icon} s={small ? 15 : 16} w={kind === 'hot' ? 2.2 : 1.9} />}
      {children}
      {end && <Icon n={end} s={14} w={2} />}
    </button>
  );
}
/** A button with an icon only. The label is read out and shown on hover. */
export const Ib = ({ n, label, s = 18, on, bad, badge, class: c, ...p }) => (
  <button
    type="button"
    class={cx('ib', on && 'on', bad && 'bad', c)}
    aria-label={badge ? `${label}: ${badge}` : label}
    aria-pressed={on === undefined ? undefined : !!on}
    data-tip={label}
    {...p}
  >
    <Icon n={n} s={s} />
    {badge ? <b class="badge">{badge > 99 ? '99+' : badge}</b> : null}
  </button>
);
export const Kbd = ({ children }) => <kbd dir="auto">{children}</kbd>;
export const Spin = ({ s = 16 }) => <i class="spin" style={{ width: s, height: s }} />;

export function Avatar({ id, u, size = 24, tip = true }) {
  const x = u || user(id);
  if (!x)
    return (
      <span
        class="av none"
        style={{ width: size, height: size }}
        {...(tip ? { role: 'img', 'aria-label': t('Nobody'), 'data-tip': t('Nobody') } : { 'aria-hidden': true })}
      >
        <Icon n="user" s={Math.round(size * 0.6)} />
      </span>
    );
  const [bg, fg] = face(x.color),
    p = x.name.trim().split(/\s+/);
  const ini = /[\u0600-\u06FF]/.test(p[0]) ? p[0][0] : (p[0][0] + (p.length > 1 ? p.at(-1)[0] : p[0][1] || '')).toUpperCase();
  return (
    <span
      class={cx('av', x.active === false && 'off')}
      style={{ width: size, height: size, background: bg, color: fg, fontSize: Math.max(8.5, size * 0.37) }}
      {...(tip ? { role: 'img', 'aria-label': x.name, 'data-tip': x.name } : { 'aria-hidden': true })}
    >
      {x.avatar ? <img src={x.avatar} alt="" /> : <span aria-hidden="true">{ini}</span>}
    </span>
  );
}
export const Person = ({ id, size = 22, none }) => (
  <span class="person">
    <Avatar id={id} size={size} tip={false} />
    <span class="cut">{user(id)?.name || none || t('Nobody')}</span>
  </span>
);
/** A row of faces. With onPick they work as filters. */
export function Faces({ ids, size = 30, max = 6, on = [], onPick }) {
  const list = ids.slice(0, max),
    rest = ids.slice(max);
  const one = (id) =>
    onPick ? (
      <button
        type="button"
        key={id ?? 0}
        class={cx('face', on.includes(id) && 'on')}
        onClick={(e) => onPick(id, e)}
        aria-pressed={on.includes(id)}
        aria-label={id ? user(id)?.name : t('Nobody')}
      >
        <Avatar id={id} size={size} />
      </button>
    ) : (
      <span key={id} class="face">
        <Avatar id={id} size={size} />
      </span>
    );
  return (
    <span class="faces">
      {list.map(one)}
      {rest.length > 0 &&
        (onPick ? (
          <Drop
            button={(p) => (
              <button
                type="button"
                class={cx('face more', rest.some((x) => on.includes(x)) && 'on')}
                style={{ width: size, height: size }}
                aria-label={t('More people')}
                {...p}
              >
                <bdi dir="ltr">+{rest.length}</bdi>
              </button>
            )}
          >
            <PickList multi value={on} options={rest.map((id) => userOpt(id))} onChange={(v, x) => onPick(x)} />
          </Drop>
        ) : (
          <span class="face more" style={{ width: size, height: size }}>
            <bdi dir="ltr">+{rest.length}</bdi>
          </span>
        ))}
    </span>
  );
}
export const userOpt = (id) => {
  const u = user(id);
  return id && u
    ? { id, label: u.name, node: <Avatar u={u} size={22} tip={false} />, hint: u.title || undefined, words: u.name }
    : { id: null, label: t('Nobody'), node: <Avatar size={22} tip={false} /> };
};

// ---- layers: what is on top closes first, by Escape or a click outside it
const layers = [];
function useLayer(ref, close, o = {}) {
  const f = useRef(close);
  f.current = close;
  useLayoutEffect(() => {
    const l = {
      get el() {
        return ref.current;
      },
      close: (w) => f.current?.(w),
      ...o,
    };
    layers.push(l);
    return () => {
      layers.splice(layers.indexOf(l), 1);
    };
  }, []);
}
export const layered = () => layers.length;
onBack(() => {
  const l = layers.at(-1);
  if (!l || l.page) return false; // a window with its own address closes when that address is left
  l.close('esc');
  return true;
});
/** Something over the page that is not a window, like the menu on a phone. Escape and Back close it. */
export function Over({ close }) {
  useLayer(useRef(), close, { modal: true });
  return null;
}
addEventListener(
  'pointerdown',
  (e) => {
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      if (l.el?.contains(e.target) || l.at?.contains?.(e.target)) break;
      if (l.modal) break;
      l.close('out');
    }
  },
  true,
);
addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || !layers.length || e.isComposing || e.target.closest?.('[data-esc]')) return;
    e.stopPropagation();
    e.preventDefault();
    layers.at(-1).close('esc');
  },
  true,
);

// Enter in a small window closes it and the button behind it gets the focus back. The same press must not press that button too.
let pressed = null;
addEventListener('keydown', (e) => (pressed = e.target), true);
addEventListener('keypress', (e) => e.key === 'Enter' && e.target !== pressed && e.preventDefault(), true);

/** A floating panel beside an element (or a point). On a phone it comes up from the bottom. */
export function Pop({ at: a, onClose, children, align = 'start', side, width, class: c, sheet = true }) {
  const ref = useRef(),
    [pos, set] = useState(null);
  useLayer(ref, onClose, { at: a?.nodeType ? a : null });
  const phone = sheet && innerWidth <= 760;
  useLayoutEffect(() => {
    if (phone) return undefined;
    let raf;
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const r = a.nodeType ? a.getBoundingClientRect() : { left: a.x, right: a.x, top: a.y, bottom: a.y, width: 0 };
      const w = el.offsetWidth,
        h = el.offsetHeight,
        m = 8,
        rtl = isRtl();
      const end = (align === 'end') !== rtl;
      let x, y;
      if (side === 'right') {
        x = rtl ? r.left - w - 4 : r.right + 4;
        if (x + w > innerWidth - m) x = r.left - w - 4;
        if (x < m) x = r.right + 4;
        y = r.top - 5;
      } else {
        x = end ? r.right - w : r.left;
        y = r.bottom + 5;
        if (y + h > innerHeight - m && r.top - h - 5 >= m) y = r.top - h - 5;
      }
      x = Math.max(m, Math.min(x, innerWidth - w - m));
      y = Math.max(m, Math.min(y, innerHeight - h - m));
      set((p) => (p && p.x === x && p.y === y ? p : { x, y }));
    };
    place();
    const go = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(place);
    };
    const o = new ResizeObserver(go);
    o.observe(ref.current);
    addEventListener('scroll', go, true);
    addEventListener('resize', go);
    return () => {
      cancelAnimationFrame(raf);
      o.disconnect();
      removeEventListener('scroll', go, true);
      removeEventListener('resize', go);
    };
  }, [a, phone]);
  const shown = phone || !!pos;
  useEffect(() => {
    const el = ref.current;
    if (shown && el && !el.contains(document.activeElement))
      ((!phone && el.querySelector('[autofocus],input,textarea,.opts[tabindex="0"],[role^=menuitem]')) || el).focus({
        preventScroll: true,
      });
  }, [shown]); // a hidden panel cannot take the keyboard, so this waits until it has its place. On a phone the keys on the screen stay away until the search box is touched
  const body = (
    <div
      ref={ref}
      class={cx('pop', phone && 'sheet', c)}
      tabIndex={-1}
      style={phone ? undefined : { left: pos?.x ?? 0, top: pos?.y ?? 0, width, visibility: pos ? 'visible' : 'hidden' }}
      onClick={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
  return createPortal(
    phone ? (
      <>
        <div class="shade" />
        {body}
      </>
    ) : (
      body
    ),
    document.body,
  );
}
/** A button that opens a panel. button(p) must spread p on a real button. children may be a function that gets close(). */
export function Drop({ button, children, onOpen, ...pop }) {
  const [a, set] = useState(null),
    close = (w) => {
      if (w !== 'out') a?.focus?.({ preventScroll: true });
      set(null);
    };
  return (
    <>
      {button({
        onClick: (e) => {
          e.stopPropagation();
          e.preventDefault();
          if (!a) onOpen?.();
          set(a ? null : e.currentTarget);
        },
        'aria-haspopup': 'true',
        'aria-expanded': !!a,
      })}
      {a && (
        <Pop at={a} onClose={close} {...pop}>
          {typeof children === 'function' ? children(close) : children}
        </Pop>
      )}
    </>
  );
}
const arrows = (sel) => (e) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
  const l = [...e.currentTarget.querySelectorAll(sel)].filter((x) => !x.disabled);
  if (!l.length) return;
  e.preventDefault();
  const i = l.indexOf(document.activeElement);
  l[
    e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : e.key === 'ArrowDown' ? (i + 1) % l.length : (i - 1 + l.length) % l.length
  ].focus();
};
/** Items: { icon, label, hint, on, bad, off, onClick, sub }, '-' for a line, { head } for a small title. */
export function MenuList({ items, close }) {
  const [sub, setSub] = useState(null);
  return (
    <div class="menu" role="menu" onKeyDown={arrows('[role^=menuitem]')}>
      {items.filter(Boolean).map((x, i) =>
        x === '-' ? (
          <hr key={i} />
        ) : x.head ? (
          <h6 key={i}>{x.head}</h6>
        ) : x.node ? (
          <div key={i} class="node">
            {x.node}
          </div>
        ) : (
          <button
            type="button"
            key={i}
            role={x.on === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-label={x.bare ? x.label : undefined}
            aria-checked={x.on}
            class={cx(x.bad && 'bad', x.on && 'on')}
            disabled={x.off}
            onClick={(e) => {
              if (x.sub) setSub(sub ? null : { i, at: e.currentTarget });
              else {
                close?.();
                x.onClick?.(e);
              }
            }}
          >
            {x.icon ? <Icon n={x.icon} s={16} /> : x.pic || null}
            <span class="lb">
              {x.bare ? null : x.label}
              {x.about && <small>{x.about}</small>}
            </span>
            {x.hint && <span class="hint">{x.hint}</span>}
            {x.on && <Icon n="check" s={15} w={2.4} />}
            {x.sub && <Icon n="chevron-right" s={14} />}
          </button>
        ),
      )}
      {sub && (
        <Pop at={sub.at} side="right" onClose={() => setSub(null)}>
          {(() => {
            const s = items.filter(Boolean)[sub.i]?.sub;
            const done = () => {
              setSub(null);
              close?.();
            };
            return typeof s === 'function' ? s(done) : <MenuList items={s || []} close={done} />;
          })()}
        </Pop>
      )}
    </div>
  );
}
export const Menu = ({ button, items, ...p }) => (
  <Drop button={button} {...p}>
    {(close) => <MenuList items={typeof items === 'function' ? items() : items} close={close} />}
  </Drop>
);

/** A searchable list. Options: { id, label, node, hint, group, words, off, bare }; bare shows the node alone. onChange(value, clicked). */
export function PickList({ options, value, multi, onChange, close, search, placeholder, create, empty, foot }) {
  const [q, setQ] = useState(''),
    [at_, setAt] = useState(-1),
    box = useRef();
  const has = (id) => (multi ? value.includes(id) : value === id);
  const wide = search ?? options.length > 7;
  const list = useMemo(() => {
    const n = norm(q);
    if (!n) return options;
    const hit = options.filter((o) => norm(o.words || o.label).includes(n) || nameHit(o.label, q));
    return hit.sort((a, b) => norm(b.label).startsWith(n) - norm(a.label).startsWith(n));
  }, [q, options]);
  const canNew = create && q.trim() && !options.some((o) => norm(o.label) === norm(q));
  const all = canNew ? [...list, { id: '\0new', label: t('Create "{name}"', { name: q.trim() }), node: <Icon n="plus" s={16} /> }] : list;
  const cur =
    at_ < 0
      ? q
        ? 0
        : multi
          ? -1
          : Math.max(
              0,
              all.findIndex((o) => has(o.id)),
            )
      : Math.min(at_, all.length - 1);
  const pick = (o) => {
    if (!o || o.off) return;
    if (o.id === '\0new') {
      create(q.trim());
      setQ('');
      if (!multi) close?.();
      return;
    }
    if (multi) onChange(has(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id], o.id);
    else {
      onChange(o.id);
      close?.();
    }
  };
  useEffect(() => {
    box.current?.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
  }, [cur, q]);
  useEffect(() => {
    const pop = box.current.closest('.pop'); // it opened while the list was still on its way
    if (pop && document.activeElement === pop && innerWidth > 760) box.current.closest('.pick').querySelector('input,.opts').focus();
  }, []);
  const key = (e) => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setAt(Math.min(cur + 1, all.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setAt(Math.max(cur - 1, 0));
    } else if (e.key === 'Enter' || (e.key === ' ' && e.target.tagName !== 'INPUT')) {
      e.preventDefault();
      e.stopPropagation();
      pick(all[cur]);
    }
  };
  let g;
  return (
    <div class="pick" onKeyDown={key}>
      {(wide || create) && (
        <label class="find">
          <Icon n="search" s={15} />
          <input
            autofocus
            value={q}
            onInput={(e) => {
              setQ(e.currentTarget.value);
              setAt(-1);
            }}
            placeholder={placeholder || t('Search')}
            aria-label={placeholder || t('Search')}
          />
        </label>
      )}
      <div class="opts" role="listbox" aria-multiselectable={multi} ref={box} tabIndex={wide || create ? -1 : 0}>
        {all.slice(0, 200).map((o, i) => {
          const h = o.group !== g && (g = o.group);
          return [
            h && <h6 key={`g${o.group}`}>{h}</h6>,
            <button
              type="button"
              key={o.id ?? 'none'}
              role="option"
              aria-label={o.bare ? o.label : undefined}
              tabIndex={-1}
              aria-selected={has(o.id)}
              disabled={o.off}
              class={cx(i === cur && 'cur', has(o.id) && 'on')}
              onPointerMove={() => i !== cur && setAt(i)}
              onClick={() => pick(o)}
            >
              {multi && <i class={cx('tick', has(o.id) && 'on')}>{has(o.id) && <Icon n="check" s={11} w={3.4} />}</i>}
              {o.node}
              {o.bare ? (
                <span class="lb" />
              ) : (
                <span class="lb">
                  {o.label}
                  {o.about && <small>{o.about}</small>}
                </span>
              )}
              {o.hint && <span class="hint">{o.hint}</span>}
              {!multi && has(o.id) && <Icon n="check" s={15} w={2.4} />}
            </button>,
          ];
        })}
        {!all.length && <p class="none">{empty || t('Nothing matches.')}</p>}
      </div>
      {foot && <div class="foot">{foot}</div>}
    </div>
  );
}
/** A field that opens a list. */
export function Pick({
  value,
  options,
  onChange,
  multi,
  placeholder,
  label,
  clear,
  small,
  plain,
  icon,
  class: c,
  disabled,
  show,
  width,
  ...rest
}) {
  const opts = typeof options === 'function' ? options() : options,
    cur = multi ? opts.filter((o) => value?.includes(o.id)) : opts.find((o) => o.id === value);
  const text = multi ? commas(cur.map((o) => o.label)) : cur?.label;
  const filled = multi ? cur.length > 0 : cur && value != null;
  return (
    <Drop
      width={width}
      button={(p) => (
        <button
          type="button"
          class={cx('sel', small && 'sm', plain && 'plain', !filled && 'empty', c)}
          disabled={disabled}
          aria-label={label ? `${label}: ${text || t('None')}` : undefined}
          {...p}
        >
          {icon && <Icon n={icon} s={15} />}
          {show ? (
            show(cur)
          ) : (
            <>
              {!multi && cur?.node}
              <span class="cut">{text || placeholder || t('None')}</span>
            </>
          )}
          {!plain && <Icon n="chevron-down" s={14} w={2} />}
        </button>
      )}
    >
      {(close) => (
        <PickList
          options={opts}
          value={multi ? value || [] : value}
          multi={multi}
          onChange={onChange}
          close={close}
          foot={
            clear && filled ? (
              <button
                type="button"
                class="link"
                onClick={() => {
                  onChange(multi ? [] : null);
                  close();
                }}
              >
                {typeof clear === 'string' ? clear : t('Clear')}
              </button>
            ) : null
          }
          {...rest}
        />
      )}
    </Drop>
  );
}

// ---- dates
export function Month({ value, onPick, min, marks }) {
  const [m, setM] = useState((value || today()).slice(0, 7));
  const first = `${m}-01`,
    ws = S.settings.weekStart ?? 0,
    off = S.settings.weekend || [5, 6],
    start = addDays(first, -((dow(first) - ws + 7) % 7));
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const step = (n) => {
    const [y, k] = m.split('-').map(Number),
      d = new Date(Date.UTC(y, k - 1 + n, 1));
    setM(d.toISOString().slice(0, 7));
  };
  const rows = days[35].slice(0, 7) === m ? 42 : 35;
  const key = (e) => {
    const d = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: isRtl() ? 1 : -1, ArrowRight: isRtl() ? -1 : 1 }[e.key];
    const c = e.target.dataset?.day;
    if (!d || !c) return;
    e.preventDefault();
    e.stopPropagation();
    const n = addDays(c, d);
    if (n.slice(0, 7) !== m) setM(n.slice(0, 7));
    const root = e.currentTarget;
    setTimeout(() => root.querySelector(`[data-day="${n}"]`)?.focus(), 20);
  };
  return (
    <div class="month" onKeyDown={key}>
      <header>
        <Ib n="chevron-left" s={16} label={t('Month before')} onClick={() => step(-1)} />
        <b>{fmtMonth(first)}</b>
        <Ib n="chevron-right" s={16} label={t('Month after')} onClick={() => step(1)} />
      </header>
      <div class="grid">
        {days.slice(0, 7).map((d) => (
          <span key={d} class="wd">
            {fmtWeekday(d, 'short').slice(0, 3)}
          </span>
        ))}
        {days.slice(0, rows).map((d) => (
          <button
            type="button"
            key={d}
            data-day={d}
            disabled={min && d < min}
            class={cx(d.slice(0, 7) !== m && 'out', off.includes(dow(d)) && 'off', d === today() && 'now', d === value && 'on', marks?.(d))}
            aria-label={fmtDay(d, true)}
            aria-pressed={d === value}
            onClick={() => onPick(d)}
          >
            {Number(d.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}
function TypeDate({ value, onDone }) {
  const go = (e) => {
    const v = e.currentTarget.value;
    if (isDay(v) && v > '1990' && v !== value) onDone(v);
  };
  return (
    <input type="date" defaultValue={value || ''} aria-label={t('Type a date')} onBlur={go} onKeyDown={(e) => e.key === 'Enter' && go(e)} />
  );
}
export function DatePick({ value, onChange, placeholder, small, plain, late, min, disabled, label, class: c }) {
  const nextWeek = () => {
    let d = addDays(today(), 1);
    while (dow(d) !== (S.settings.weekStart ?? 0)) d = addDays(d, 1);
    return d;
  };
  return (
    <Drop
      button={(p) => (
        <button
          type="button"
          class={cx('sel', small && 'sm', plain && 'plain', !value && 'empty', late && 'late', c)}
          disabled={disabled}
          aria-label={label ? `${label}: ${value ? fmtDay(value, true) : t('None')}` : undefined}
          {...p}
        >
          <Icon n="calendar" s={15} />
          <span class="cut">{value ? fmtDay(value) : placeholder || t('None')}</span>
        </button>
      )}
    >
      {(close) => {
        const set = (d) => {
          close();
          if (d !== value) onChange(d);
        };
        return (
          <div class="datepick">
            <div class="quick">
              <button type="button" onClick={() => set(today())}>
                {t('Today')}
              </button>
              <button type="button" onClick={() => set(addDays(today(), 1))}>
                {t('Tomorrow')}
              </button>
              <button type="button" onClick={() => set(nextWeek())}>
                {t('Next week')}
              </button>
            </div>
            <Month value={value} min={min} onPick={set} />
            <div class="foot">
              <TypeDate value={value} onDone={set} />
              {value && (
                <button type="button" class="link" onClick={() => set(null)}>
                  {t('Clear')}
                </button>
              )}
            </div>
          </div>
        );
      }}
    </Drop>
  );
}

// ---- dialogs
export function Dialog({ title, onClose, children, foot, width = 560, class: c, plain, label, page }) {
  const ref = useRef(),
    back = useRef(document.activeElement),
    since = useRef(Date.now()),
    down = useRef(false);
  useLayer(
    ref,
    (w) => {
      if (w === 'esc') onClose?.();
    },
    { modal: true, page },
  );
  useEffect(() => {
    const el = ref.current;
    if (!el.contains(document.activeElement))
      (el.querySelector('[autofocus]') || el.querySelector('input:not([type=checkbox]):not([type=radio]),textarea') || el).focus({
        preventScroll: true,
      });
    document.body.classList.add('modal');
    return () => {
      if (!document.querySelector('.dialog')) document.body.classList.remove('modal');
      back.current?.focus?.({ preventScroll: true });
    };
  }, []);
  const trap = (e) => {
    if (e.key !== 'Tab') return;
    const l = [...ref.current.querySelectorAll('a[href],button,input,textarea,select,[tabindex="0"],[contenteditable=true]')].filter(
      (x) => !x.disabled && x.offsetParent,
    );
    if (!l.length) return;
    const f = l[0],
      z = l.at(-1);
    if (e.shiftKey && document.activeElement === f) {
      e.preventDefault();
      z.focus();
    } else if (!e.shiftKey && document.activeElement === z) {
      e.preventDefault();
      f.focus();
    }
  };
  return createPortal(
    <div
      class="veil"
      onPointerDown={(e) => {
        down.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        // the second click of a double click on the button that opened this is not a wish to close it
        if (e.target === e.currentTarget && down.current && Date.now() - since.current > 400) onClose?.();
      }}
    >
      <div
        ref={ref}
        class={cx('dialog', c)}
        role="dialog"
        aria-modal="true"
        aria-label={label || (typeof title === 'string' ? title : undefined)}
        tabIndex={-1}
        style={{ width }}
        onKeyDown={trap}
      >
        {!plain && (
          <header>
            <h2>{title}</h2>
            <Ib n="x" label={t('Close')} onClick={onClose} />
          </header>
        )}
        {plain ? children : <div class="in">{children}</div>}
        {foot && <footer>{foot}</footer>}
      </div>
    </div>,
    document.body,
  );
}
const asks = [];
const ask = (o) =>
  new Promise((ok) => {
    asks.push({ ...o, id: Math.random(), ok });
    bump();
  });
/** Asks before something that is hard to undo. With typed, the person writes that word first. */
export const confirm = (title, text, yes, o = {}) => ask({ title, text, yes, ...o });
/** Asks for one line of text. Gives null when closed. */
export const prompt = (title, o = {}) => ask({ title, input: true, yes: o.yes || t('Save'), ...o });
/** Opens any dialog from code: show((close) => <Dialog …/>) */
export const show = (render) => ask({ render });
function Ask({ a }) {
  const [v, set] = useState(a.value || ''),
    done = (r) => {
      if (!asks.includes(a)) return; // closed already
      asks.splice(asks.indexOf(a), 1);
      bump();
      a.ok(r);
    };
  if (a.render) return a.render(done);
  const no = () => done(a.input ? null : false);
  const ready = a.input ? a.optional || v.trim() : !a.typed || v.trim() === a.typed;
  const go = () => ready && done(a.input ? v.trim() : true);
  return (
    <Dialog
      title={a.title}
      onClose={no}
      width={440}
      foot={
        <>
          <Btn onClick={no}>{t('Cancel')}</Btn>
          <Btn kind={a.bad ? 'bad hot' : 'hot'} disabled={!ready} onClick={go}>
            {a.yes}
          </Btn>
        </>
      }
    >
      {a.text && <p class="say">{a.text}</p>}
      {a.typed && <p class="say">{t('Type {word} to confirm.', { word: a.typed })}</p>}
      {(a.input || a.typed) &&
        (a.long ? (
          <textarea autofocus class="inp" rows={4} value={v} placeholder={a.placeholder} onInput={(e) => set(e.currentTarget.value)} />
        ) : (
          <input
            autofocus
            class="inp"
            value={v}
            placeholder={a.placeholder}
            aria-label={a.title}
            onInput={(e) => set(e.currentTarget.value)}
            onKeyDown={(e) => e.key === 'Enter' && go()}
          />
        ))}
    </Dialog>
  );
}
export function Asks() {
  const list = use(() => asks.slice());
  return list.map((a) => <Ask key={a.id} a={a} />);
}
export function Toasts() {
  const l = use(() => toasts.list);
  return (
    <div class="toasts" role="status" aria-live="polite">
      {l.map((x) => (
        <div key={x.id} class={cx('toast', x.bad && 'bad')}>
          <Icon n={x.bad ? 'circle-alert' : 'circle-check'} s={17} />
          <span>{x.text}</span>
          {x.undo && (
            <button
              type="button"
              class="link"
              onClick={() => {
                untoast(x.id);
                x.undo();
              }}
            >
              {t('Undo')}
            </button>
          )}
          {x.act && (
            <button
              type="button"
              class="link"
              onClick={() => {
                untoast(x.id);
                x.act[1]();
              }}
            >
              {x.act[0]}
            </button>
          )}
          {x.link && (
            <a href={x.link.href} onClick={() => untoast(x.id)}>
              {x.link.label}
            </a>
          )}
          <Ib n="x" s={14} label={t('Close')} onClick={() => untoast(x.id)} />
        </div>
      ))}
    </div>
  );
}
/** One small label for every [data-tip] on the page. */
export function Tips() {
  const [tip, set] = useState(null),
    ref = useRef();
  useEffect(() => {
    let tm;
    const on = (e) => {
      const el = e.target.closest?.('[data-tip]');
      clearTimeout(tm);
      if (!el || !el.dataset.tip) return set(null);
      if (e.type === 'focusin' && !el.matches(':focus-visible')) return undefined;
      tm = setTimeout(() => document.contains(el) && set({ el, text: el.dataset.tip }), 450);
      return undefined;
    };
    const off = () => {
      clearTimeout(tm);
      set(null);
    };
    if (matchMedia('(hover: hover)').matches) addEventListener('pointerover', on);
    addEventListener('focusin', on);
    addEventListener('pointerdown', off, true);
    addEventListener('scroll', off, true);
    addEventListener('keydown', off, true);
    return () => {
      removeEventListener('pointerover', on);
      removeEventListener('focusin', on);
      removeEventListener('pointerdown', off, true);
      removeEventListener('scroll', off, true);
      removeEventListener('keydown', off, true);
    };
  }, []);
  useLayoutEffect(() => {
    if (!tip || !ref.current) return;
    const r = tip.el.getBoundingClientRect(),
      w = ref.current.offsetWidth,
      h = ref.current.offsetHeight;
    let y = r.bottom + 7;
    if (y + h > innerHeight - 6) y = r.top - h - 7;
    ref.current.style.left = `${Math.max(6, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 6))}px`;
    ref.current.style.top = `${y}px`;
    ref.current.style.opacity = 1;
  }, [tip]);
  return (
    tip &&
    createPortal(
      <div class="tip" ref={ref} role="tooltip">
        {tip.text}
      </div>,
      document.body,
    )
  );
}

// ---- forms
const CONTROL = ['input:not([type=hidden],[type=file],[type=radio],[type=checkbox])', 'textarea', 'select', 'button.sel']
  .map((x) => `:scope>div ${x}`)
  .join(',');
let nextId = 0;
export function Row({ label, help, children, err, wide, need: n, id }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const l = ref.current.firstElementChild,
      e = label && !id && ref.current.querySelector(CONTROL);
    if (!e) return;
    e.id ||= `in${++nextId}`;
    l.htmlFor = e.id;
    if (e.tagName === 'BUTTON') {
      l.id ||= `la${++nextId}`;
      e.setAttribute('aria-labelledby', `${l.id} ${e.id}`);
    }
  });
  return (
    <div class={cx('row', wide && 'wide')} ref={ref}>
      {label && (
        <label for={id}>
          {label}
          {n && <em aria-label={t('required')}>*</em>}
        </label>
      )}
      <div>
        {children}
        {help && <p class="help">{help}</p>}
        {err && <p class="err">{err}</p>}
      </div>
    </div>
  );
}
export const Input = ({ value, onInput, class: c, ...p }) => (
  <input class={cx('inp', c)} value={value ?? ''} onInput={(e) => onInput?.(e.currentTarget.value)} {...p} />
);
export function Area({ value, onInput, class: c, rows = 3, max = 420, ...p }) {
  const ref = useRef();
  useLayoutEffect(() => {
    const e = ref.current;
    e.style.height = 'auto';
    e.style.height = `${Math.min(max, e.scrollHeight + 2)}px`;
  }, [value]);
  return (
    <textarea ref={ref} class={cx('inp', c)} rows={rows} value={value ?? ''} onInput={(e) => onInput?.(e.currentTarget.value)} {...p} />
  );
}
export const Switch = ({ on, onChange, label, about, disabled, aria }) => (
  <label class={cx('switch', disabled && 'off')}>
    <input
      type="checkbox"
      role="switch"
      aria-label={aria}
      checked={!!on}
      disabled={disabled}
      onChange={(e) => onChange(e.currentTarget.checked)}
    />
    <i />
    {label && (
      <span>
        {label}
        {about && <small>{about}</small>}
      </span>
    )}
  </label>
);
export const Check = ({ on, onChange, label, some, disabled, ...p }) => (
  <label class="check">
    <input
      type="checkbox"
      checked={!!on}
      disabled={disabled}
      ref={(e) => {
        if (e) e.indeterminate = !!some && !on;
      }}
      onChange={(e) => onChange(e.currentTarget.checked, e)}
      {...p}
    />
    {label && <span>{label}</span>}
  </label>
);
export const Seg = ({ value, options, onChange, label }) => (
  <div class="seg" role="group" aria-label={label}>
    {options.map((o) => (
      <button
        type="button"
        key={o.id}
        class={cx(o.id === value && 'on')}
        aria-pressed={o.id === value}
        aria-label={o.label ? undefined : o.tip}
        data-tip={o.tip}
        onClick={() => onChange(o.id)}
      >
        {o.icon && <Icon n={o.icon} s={15} />}
        {o.label}
      </button>
    ))}
  </div>
);
export const Colors = ({ value, onChange, list = SQUARES }) => (
  <div class="colors" role="group" aria-label={t('Colour')}>
    {list.map((x, i) => (
      <button
        type="button"
        key={i}
        class={cx(i === value && 'on')}
        style={{ background: Array.isArray(x) ? x[0] : x, color: Array.isArray(x) ? x[1] : '#fff' }}
        aria-label={`${t('Colour')} ${i + 1}`}
        aria-pressed={i === value}
        onClick={() => onChange(i)}
      >
        {i === value && <Icon n="check" s={14} w={3} />}
      </button>
    ))}
  </div>
);
/** Text that turns into a box when it is clicked. Enter or leaving saves, Escape puts it back. */
export function Inline({ value, onSave, placeholder, class: c, long, disabled, label, tag: Tag = 'span', type, edit: start }) {
  const [edit, setEdit] = useState(!!start),
    [v, set] = useState(value ?? ''),
    gone = useRef(false);
  useEffect(() => {
    if (!edit) set(value ?? '');
  }, [value, edit]);
  const save = () => {
    if (gone.current) return;
    gone.current = true;
    setEdit(false);
    const x = String(v).trim();
    if (x !== String(value ?? '')) onSave(x);
  };
  if (!edit)
    return disabled ? (
      <Tag class={cx('inline fixed', c)}>{value || placeholder}</Tag>
    ) : (
      <Tag
        class={cx('inline', !value && value !== 0 && 'empty', c)}
        tabIndex={0}
        role="button"
        aria-label={label ? `${label}: ${value || t('None')}` : undefined}
        onClick={(e) => {
          if (e.target.closest('a')) return;
          gone.current = false;
          setEdit(true);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.target === e.currentTarget) {
            e.preventDefault();
            gone.current = false;
            setEdit(true);
          }
        }}
      >
        {value || value === 0 ? value : placeholder}
      </Tag>
    );
  const p = {
    autofocus: true,
    'data-esc': 1,
    value: v,
    'aria-label': label,
    class: cx('inp inline-in', c),
    onInput: (e) => set(e.currentTarget.value),
    onBlur: save,
    ref: (e) => {
      if (e && document.activeElement !== e && !gone.current) {
        e.focus();
        e.select?.();
      }
    },
    onKeyDown: (e) => {
      if (e.isComposing) return;
      if (e.key === 'Enter' && !(long && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        save();
      } else if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        gone.current = true;
        setEdit(false);
      }
    },
  };
  return long ? <textarea {...p} rows={Math.max(1, Math.ceil(v.length / 60))} /> : <input type={type || 'text'} {...p} />;
}

// ---- states of a page
export const Empty = ({ icon = 'inbox', title, text, children, small }) => (
  <div class={cx('nothing', small && 'sm')}>
    <Icon n={icon} s={small ? 22 : 30} w={1.5} />
    <h3>{title}</h3>
    {text && <p>{text}</p>}
    {children}
  </div>
);
/** A page that could not be shown. What is not there will not come back by trying again, so that one leads to the start instead. */
export const Oops = ({ e, again }) =>
  /^(no_(item|project|plan|permission)|not_found)$/.test(e?.code) ? (
    <Empty icon="search-x" title={errText(e, t)}>
      <a class="btn" href="#/">
        {t('Go to the start')}
      </a>
    </Empty>
  ) : (
    <Empty icon="triangle-alert" title={t('This did not load')} text={errText(e, t)}>
      {again && (
        <Btn onClick={again} icon="rotate-cw">
          {t('Try again')}
        </Btn>
      )}
    </Empty>
  );
export const Bones = ({ n = 5, h = 20 }) => (
  <div class="bones" role="status" aria-busy="true" aria-label={t('Loading')}>
    {Array.from({ length: n }, (_, i) => (
      <i key={i} style={{ height: h, width: `${94 - ((i * 17) % 38)}%` }} />
    ))}
  </div>
);
/** done, in progress and to do, as one bar */
export function Bar({ done = 0, prog = 0, n, h = 6, label }) {
  const all = n || 0;
  return (
    <span class="bar" style={{ height: h }} data-tip={label ?? (all ? t('{done} of {n} done', { done, n: all }) : t('Nothing in it yet'))}>
      {all > 0 && (
        <>
          <i class="d" style={{ width: `${(done / all) * 100}%` }} />
          <i class="p" style={{ width: `${(prog / all) * 100}%` }} />
        </>
      )}
    </span>
  );
}
export const Copy = ({ text, label = t('Copy'), small = true }) => {
  const [ok, set] = useState(false);
  return (
    <Btn
      small={small}
      icon={ok ? 'check' : 'copy'}
      onClick={() =>
        attempt(async () => {
          await copy(text);
          set(true);
          setTimeout(() => set(false), 1600);
        })
      }
    >
      {ok ? t('Copied') : label}
    </Btn>
  );
};
export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const a = document.createElement('textarea');
    a.value = text;
    document.body.append(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
}
export const Html = ({ html, class: c, onClick }) => (
  <div class={cx('rich', c)} dir="auto" onClick={onClick} dangerouslySetInnerHTML={{ __html: html || '' }} />
);
export const Pill = ({ tone, children, icon }) => (
  <span class={cx('pill', tone)}>
    {icon && <Icon n={icon} s={13} w={2} />}
    {children}
  </span>
);
export const Note = ({ tone = 'info', icon, children, end }) => (
  <div class={cx('note', tone)}>
    <Icon n={icon || { info: 'info', warn: 'triangle-alert', bad: 'circle-alert', ok: 'circle-check' }[tone]} s={17} />
    <div>{children}</div>
    {end}
  </div>
);
export const Head = ({ title, about, children, back }) => (
  <header class="phead">
    {back && (
      <a class="ib" href={back} aria-label={t('Back')}>
        <Icon n="arrow-left" s={18} />
      </a>
    )}
    <div>
      <h1>{title}</h1>
      {about && <p>{about}</p>}
    </div>
    <span class="sp" />
    {children}
  </header>
);
/** File chooser that does not need a visible input. */
export const chooseFiles = (accept, multiple = true) =>
  new Promise((ok) => {
    const i = document.createElement('input');
    i.type = 'file';
    i.multiple = multiple;
    if (accept) i.accept = accept;
    i.onchange = () => ok([...i.files]);
    i.oncancel = () => ok([]);
    i.click();
  });
