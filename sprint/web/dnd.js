// Moving things with a mouse, a pen or a finger. A finger holds for a moment first, so scrolling still works.
let on = null;
// A browser only asks a page about a finger's moves if the page was listening before the finger came down.
addEventListener(
  'touchmove',
  (e) => {
    if (on && e.cancelable) e.preventDefault();
  },
  { passive: false },
);
const EDGE = 56;
function scrollers(x, y) {
  const l = [];
  for (let e = document.elementFromPoint(x, y); e && e !== document.body; e = e.parentElement) {
    const c = getComputedStyle(e);
    if (/(auto|scroll)/.test(c.overflowY + c.overflowX) && (e.scrollHeight > e.clientHeight || e.scrollWidth > e.clientWidth))
      l.push([e, c]);
  }
  return l;
}
/** o: { zone, item, ids, ghost, start, drop(zoneEl, before, after), end, free, move(x, y) }. With free, nothing is snapped and move() gets the pointer. */
export function drag(e, o) {
  if (e.button || on || (e.target.closest?.('a,button,input,textarea,select,[contenteditable=true],[data-nodrag]') && !o.handle)) return;
  const src = o.el || e.currentTarget,
    x0 = e.clientX,
    y0 = e.clientY,
    touch = e.pointerType === 'touch',
    id = e.pointerId;
  let live = false,
    hold,
    raf,
    x = x0,
    y = y0,
    ghost,
    line,
    spot = null;
  const r = src.getBoundingClientRect();
  const begin = () => {
    live = true;
    on = true;
    document.body.classList.add('dragging');
    getSelection()?.removeAllRanges();
    if (!o.free) {
      ghost = src.cloneNode(true);
      ghost.classList.add('ghost');
      ghost.classList.remove('cursor');
      Object.assign(ghost.style, { width: `${r.width}px`, height: `${r.height}px`, left: 0, top: 0 });
      if (o.ids?.length > 1) {
        const b = document.createElement('b');
        b.className = 'badge many';
        b.textContent = o.ids.length;
        ghost.append(b);
      }
      document.body.append(ghost);
      line = document.createElement('div');
      line.className = 'dropline';
      document.body.append(line);
    }
    o.start?.();
    if (touch) navigator.vibrate?.(12);
    tick();
  };
  const find = () => {
    const el = document.elementFromPoint(x, y),
      z = el?.closest(o.zone);
    if (!z || z.dataset.no !== undefined) return null;
    const ids = new Set((o.ids || []).map(String));
    const all = [...z.querySelectorAll(o.item)].filter((k) => k.closest(o.zone) === z),
      l = all.filter((k) => !ids.has(k.dataset.id));
    if (o.loose) return { z, before: null, after: l.at(-1), l: [] };
    const n = l.findIndex((k) => {
      const b = k.getBoundingClientRect();
      return y < b.top + b.height / 2;
    });
    return { z, l, before: n < 0 ? null : l[n], after: n < 0 ? l.at(-1) : l[n - 1] };
  };
  const tick = () => {
    if (!live) return;
    if (o.free) o.move?.(x, y, x - x0, y - y0);
    else {
      ghost.style.transform = `translate(${x - (x0 - r.left)}px,${y - (y0 - r.top)}px) rotate(${document.dir === 'rtl' ? -1.2 : 1.2}deg)`;
      const s = find();
      if (s?.z !== spot?.z) {
        spot?.z.classList.remove('over');
        s?.z.classList.add('over');
      }
      spot = s;
      if (s && !o.loose) {
        const zr = s.z.getBoundingClientRect(),
          b = s.before?.getBoundingClientRect(),
          a = s.after?.getBoundingClientRect(),
          ref = b || a || zr;
        line.style.display = s.l.length ? 'block' : 'none';
        Object.assign(line.style, {
          left: `${ref.left}px`,
          width: `${ref.width}px`,
          top: `${b ? (a ? (a.bottom + b.top) / 2 : b.top - 4) : a ? a.bottom + 3 : zr.top}px`,
        });
      } else line.style.display = 'none';
    }
    for (const [el, c] of scrollers(x, y)) {
      const b = el.getBoundingClientRect();
      const v = (p, a, z) => (p < a + EDGE ? -(a + EDGE - p) : p > z - EDGE ? p - (z - EDGE) : 0) / 3.4;
      if (/(auto|scroll)/.test(c.overflowY)) el.scrollTop += v(y, b.top, b.bottom);
      if (/(auto|scroll)/.test(c.overflowX)) el.scrollLeft += v(x, b.left, b.right);
    }
    raf = requestAnimationFrame(tick);
  };
  const move = (m) => {
    if (m.pointerId !== id) return;
    x = m.clientX;
    y = m.clientY;
    if (live) {
      m.preventDefault();
      return;
    }
    const d = Math.hypot(x - x0, y - y0);
    if (touch) {
      if (d > 9) stop();
    } else if (d > (o.slop ?? 5)) begin();
  };
  const noMenu = (m) => {
    if (touch) m.preventDefault();
  };
  const stop = (ok) => {
    clearTimeout(hold);
    cancelAnimationFrame(raf);
    removeEventListener('pointermove', move);
    removeEventListener('pointerup', up);
    removeEventListener('pointercancel', cancel);
    removeEventListener('keydown', key, true);
    removeEventListener('contextmenu', noMenu);
    if (!live) return;
    live = false;
    document.body.classList.remove('dragging');
    ghost?.remove();
    line?.remove();
    spot?.z.classList.remove('over');
    const eat = (c) => {
      c.stopPropagation();
      c.preventDefault();
    };
    addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => {
      removeEventListener('click', eat, true);
      on = null;
    }, 40);
    if (ok === true && (o.free || spot))
      o.drop?.(
        o.free ? { x, y, dx: x - x0, dy: y - y0 } : spot.z,
        spot?.before ? Number(spot.before.dataset.id) : null,
        spot?.after ? Number(spot.after.dataset.id) : null,
      );
    o.end?.();
  };
  const up = (m) => m.pointerId === id && stop(true),
    cancel = (m) => m.pointerId === id && stop(),
    key = (k) => {
      if (k.key === 'Escape' && live) {
        k.stopPropagation();
        k.preventDefault();
        stop();
      }
    };
  addEventListener('pointermove', move, { passive: false });
  addEventListener('pointerup', up);
  addEventListener('pointercancel', cancel);
  addEventListener('keydown', key, true);
  addEventListener('contextmenu', noMenu);
  if (touch) hold = setTimeout(begin, 260);
}
