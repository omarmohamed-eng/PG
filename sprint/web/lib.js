// The page's memory: people, projects and items, kept fresh by live updates. Also the address bar, texts, dates and calls to the server.
import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks';
import { errText } from './errors.js';
import { nameHit } from '../shared/names.js';

// ---- language
const saved = () => {
  try {
    return JSON.parse(localStorage.getItem('sprint.look') || '{}');
  } catch {
    return {};
  }
};
let AR = {},
  COUNT = {};
/** The direction a text is written in, from its first letter. */
export const dirOf = (s) => {
  const m = /[a-z\u0590-\u08ff]/i.exec(String(s ?? ''));
  return m ? (/[a-z]/i.test(m[0]) ? 'ltr' : 'rtl') : undefined;
};
export const L = { lang: saved().lang || document.documentElement.lang || 'en', picked: !!saved().lang };
/** The Arabic texts are a file of their own, so only people who read Arabic load them. */
export const loadTexts = async (lang = L.lang) => {
  if (lang === 'ar' && !AR.Save) {
    const m = await import('./ar.js');
    AR = m.default;
    COUNT = m.COUNT;
  }
};
const form = (n, f) => {
  const r = n % 100;
  return !Number.isInteger(n) || r < 3 ? f[4] : r <= 10 ? f[2] : f[3];
};
const counted = (n, word) => {
  const x = Number(String(n).replace(/,/g, '')),
    f = COUNT[word];
  return x === 1 ? f[0] : x === 2 ? f[1] : `${n} ${form(x, f)}`;
};
/** Keeps a name written in the other direction together, so that it does not mix with the words around it. */
const own = (x) => (typeof x === 'string' && (L.lang === 'ar' ? /[a-z]/i : /[\u0590-\u08ff]/).test(x) ? `\u2068${x}\u2069` : x);
/** Some English words need two in Arabic. 'Open@do' is the button and 'Open' the state; English shows both as Open. */
const bare = (s) => (s.includes('@') ? s.replace(/@[a-z]+$/, '') : s);
/** Text in the person's language. {name} is replaced from the second argument. In Arabic {n|day} is the number with the form of the noun that goes with it. */
export function t(s, v) {
  let x = L.lang === 'ar' ? (AR[s] ?? AR[bare(s)] ?? bare(s)) : bare(s);
  if (v) x = x.replace(/\{(\w+)(?:\|(\w+))?\}/g, (m, k, word) => (v[k] == null ? m : word ? counted(v[k], word) : own(v[k])));
  return x;
}
/** Marks a text that is translated later, where it is shown. */
export const T = (s) => s;
/** One or many: plural(3, 'item', 'items') */
export const plural = (n, one, many) => {
  const word = one.replace(/ (is|was)$/, '');
  return L.lang === 'ar' && COUNT[word] ? counted(num(n), word) : `${num(n)} ${n === 1 ? t(one) : t(many)}`;
};
/** Only the noun, for a number that is drawn apart from it. */
export const noun = (n, one, many) =>
  L.lang === 'ar' && n != null && COUNT[one] ? form(Number(n), COUNT[one]) : n === 1 ? t(one) : t(many);
const loc = () => (L.lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
const fmt = new Map();
const dtf = (o) => {
  const k = loc() + JSON.stringify(o);
  if (!fmt.has(k)) fmt.set(k, new Intl.DateTimeFormat(loc(), o));
  return fmt.get(k);
};
export const num = (n, d = 1) => (n == null ? '' : Number(n).toLocaleString('en-US', { maximumFractionDigits: d }));
const utc = (d) => new Date(`${d}T00:00:00Z`);
export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: S.settings.tz || 'Africa/Cairo' }).format(new Date());
/** Another year is only said when it is not clear: 12 Jan is enough in December. */
const farYear = (d) => d.slice(0, 4) !== today().slice(0, 4) && Math.abs(utc(d) - utc(today())) > 150 * 864e5;
export function fmtDay(d, year) {
  if (!d) return '';
  const y = farYear(d);
  return dtf({ day: 'numeric', month: 'short', ...(y || year ? { year: 'numeric' } : {}), timeZone: 'UTC' }).format(utc(d));
}
/** Day and month only. The year is added when it is not the year of the day before it. */
export const fmtAxis = (d, before) =>
  dtf({
    day: 'numeric',
    month: 'short',
    ...(before && before.slice(0, 4) !== d.slice(0, 4) ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(utc(d));
/** Two days as one short text: 3 – 16 Jan. */
export function fmtRange(a, b) {
  if (!a || !b) return fmtDay(a || b);
  if (a === b) return fmtDay(a);
  const y = farYear(a) || farYear(b);
  return dtf({ day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}), timeZone: 'UTC' })
    .formatRange(utc(a), utc(b))
    .replace(/(\d)–(\d)/, '$1 – $2');
}
export const fmtWeekday = (d, w = 'short') => dtf({ weekday: w, timeZone: 'UTC' }).format(utc(d));
export const fmtMonth = (d, m = 'long') => dtf({ month: m, year: 'numeric', timeZone: 'UTC' }).format(utc(d));
export const fmtTime = (iso) => dtf({ hour: 'numeric', minute: '2-digit', hour12: true, timeZone: S.settings.tz }).format(new Date(iso));
export const fmtFull = (iso) =>
  dtf({
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: S.settings.tz,
  }).format(new Date(iso));
export const dayOfIso = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: S.settings.tz || 'Africa/Cairo' }).format(new Date(iso));
export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  const r = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto', style: 'short' });
  if (s < 50) return t('just now');
  if (s < 3000) return r.format(-Math.round(s / 60), 'minute');
  if (s < 72000) return r.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 12) return r.format(-Math.round(s / 86400), 'day');
  return fmtDay(dayOfIso(iso));
}
/** Minutes as 1d 4h 30m; a day is 8 working hours. */
export function fmtMin(m) {
  if (m == null) return '';
  if (!m) return '0';
  let x = Math.round(m);
  const o = [];
  for (const [k, n] of [
    ['w', 2400],
    ['d', 480],
    ['h', 60],
    ['m', 1],
  ])
    if (x >= n) {
      o.push(`${Math.floor(x / n)}${t(k)}`);
      x %= n;
    }
  return o.join(' ');
}
export const fmtSize = (n) => `\u2066${n > 1e6 ? `${num(n / 1048576)} MB` : n > 1000 ? `${num(n / 1024, 0)} KB` : `${n} B`}\u2069`;
export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
/** Whether a name fits what someone types, in either alphabet: "مروة" finds Marwa. */
export const finds = (name, q) => norm(name).includes(norm(q)) || nameHit(name, q) > 0;
export const cx = (...a) => a.filter(Boolean).join(' ');
export const uniq = (a) => [...new Set(a)];
/** A list in parts, in the order the parts are met: key -> rows. */
export const grouped = (list, key) => {
  const m = new Map();
  for (const x of list) {
    const k = key(x);
    if (m.has(k)) m.get(k).push(x);
    else m.set(k, [x]);
  }
  return m;
};
/** Several names or keys in one line, with the comma of the language. */
export const commas = (a) => a.filter(Boolean).join(t(', '));
/** Parts of one line with a dot between them. A name in the other direction keeps to itself, so the line still reads in order. */
export const dots = (...a) => a.filter(Boolean).map(own).join(' · ');

// ---- memory
export const S = {
  ready: false,
  me: null,
  users: new Map(),
  teams: [],
  projects: new Map(),
  items: new Map(),
  loaded: new Map(),
  idx: {},
  filters: [],
  dashboards: [],
  plans: [],
  settings: {},
  hello: null,
  jql: { fields: {}, funcs: [] },
  admin: false,
  demo: false,
  online: [],
  route: null,
};
const subs = new Set();
let queued = false;
export function bump() {
  if (queued) return;
  queued = true;
  queueMicrotask(() => {
    queued = false;
    for (const f of [...subs]) f();
  });
}
const same = (a, b) => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  if (a && b && Object.getPrototypeOf(a) === Object.prototype && Object.getPrototypeOf(b) === Object.prototype) {
    const k = Object.keys(a);
    return k.length === Object.keys(b).length && k.every((x) => Object.is(a[x], b[x]));
  }
  return false;
};
/** Reads something from memory and draws again only when that thing changes. */
export function use(fn) {
  const [, draw] = useReducer((x) => x + 1, 0),
    last = useRef(),
    f = useRef(fn);
  f.current = fn;
  const v = fn();
  if (!same(v, last.current)) last.current = v;
  useEffect(() => {
    const s = () => {
      const n = f.current();
      if (!same(n, last.current)) draw();
    };
    subs.add(s);
    s();
    return () => subs.delete(s);
  }, []);
  return last.current;
}
/** Draws again when the language is switched. */
export const useLang = () => use(() => L.lang);
export const user = (id) => S.users.get(id),
  st = (id) => S.idx.statuses?.get(id),
  ty = (id) => S.idx.types?.get(id),
  sprint = (id) => S.idx.sprints?.get(id),
  release = (id) => S.idx.releases?.get(id),
  component = (id) => S.idx.components?.get(id),
  level = (id) => S.idx.levels?.get(id),
  field = (id) => S.idx.fields?.get(Number(id)),
  team = (id) => S.teams.find((x) => x.id === id),
  project = (k) => (typeof k === 'number' ? S.projects.get(k) : byKey(String(k).toUpperCase()));
/** A project by its key. A key it had before still finds it. */
function byKey(k) {
  const l = [...S.projects.values()];
  return l.find((p) => p.key === k) || l.find((p) => p.options?.oldKeys?.includes(k));
}
export const projects = (all) => [...S.projects.values()].filter((p) => all || !p.archivedAt).sort((a, b) => a.name.localeCompare(b.name));
/** What the person signed in may use. Guests work only inside the projects they were added to, so company pages stay closed to them. */
export const guest = () => S.me?.role === 'guest',
  mayAdd = () => projects().some((p) => p.can.create),
  opens = (path) =>
    !guest() || !['/plans', '/dashboards', '/goals', '/teams', '/rules'].some((x) => path === x || path.startsWith(`${x}/`));
export const cat = (i) => st(i.statusId)?.cat,
  isDone = (i) => cat(i) === 'done',
  lvl = (i) => ty(i.typeId)?.level ?? 0;
export const PRI = [T('Highest'), T('High'), T('Medium'), T('Low'), T('Lowest')];
const TABSETS = {
  scrum: ['summary', 'timeline', 'backlog', 'board', 'calendar', 'reports', 'list', 'tests', 'releases', 'forms', 'dev'],
  kanban: ['summary', 'timeline', 'board', 'calendar', 'reports', 'list', 'tests', 'releases', 'forms', 'dev'],
};
/** Tests are for people who build something that breaks, so the page is there from the start where there are bugs. Any project can add it. */
const firstTabs = (p) => (TABSETS[p.kind] || TABSETS.kanban).filter((x) => x !== 'tests' || p.types.some((y) => y.icon === 'bug'));
const tidy = (p) => ({ ...p, tabs: p.tabs?.length ? p.tabs : firstTabs(p) });
export function setProject(m) {
  S.projects.set(m.id, tidy(m));
  index();
  bump();
}
function index() {
  const ix = {
    statuses: new Map(),
    types: new Map(),
    sprints: new Map(),
    releases: new Map(),
    components: new Map(),
    levels: new Map(),
    fields: new Map(S.fields?.map((f) => [f.id, f]) || []),
  };
  for (const p of S.projects.values())
    for (const k of Object.keys(ix)) for (const x of p[k] || []) ix[k].set(x.id, { ...x, projectId: p.id });
  S.idx = ix;
}
export function applyBoot(b) {
  if (S.build && b.build && b.build !== S.build && !S.old) {
    S.old = true;
    toast(t('There is a new version.'), { act: [t('Load it'), () => location.reload()], ms: 6e5 });
  }
  S.build ||= b.build;
  Object.assign(S, {
    ready: true,
    me: b.me,
    users: new Map(b.users.map((u) => [u.id, u])),
    teams: b.teams,
    projects: new Map(b.projects.map((p) => [p.id, tidy(p)])),
    fields: b.fields,
    filters: b.filters,
    dashboards: b.dashboards,
    plans: b.plans,
    settings: b.settings,
    jql: b.jql,
    demo: b.demo,
    admin: b.admin,
    online: b.online,
  });
  index();
  applyLook();
  bump();
}
export const reboot = async () => applyBoot(await api.get('/boot'));
export function putItems(list) {
  for (const i of list) if (i) S.items.set(i.id, i);
  bump();
}
/** Loads the items above these ones, so their epic can be shown. */
export async function loadParents(list) {
  let l = list;
  for (let n = 0; n < 3; n++) {
    const ids = uniq(l.map((i) => i.parentId).filter((x) => x && !S.items.has(x)));
    if (!ids.length) return;
    l = await api.get(`/items?ids=${ids.slice(0, 400).join(',')}`).catch(() => []);
    putItems(l);
  }
}
export const itemByKey = (k) => {
  for (const i of S.items.values()) if (i.key === k) return i;
  return null;
};
export const itemsOf = (projectId) => [...S.items.values()].filter((i) => i.projectId === projectId && !i.archivedAt);
/** Loads a project's items once; live updates keep them fresh after that. */
export function loadItems(id) {
  if (!S.loaded.has(id))
    S.loaded.set(
      id,
      api
        .get(`/projects/${id}/items`)
        .then((l) => {
          putItems(l);
          S.loaded.get(id).done = true;
          bump();
        })
        .catch((e) => {
          S.loaded.delete(id);
          throw e;
        }),
    );
  return S.loaded.get(id);
}
export function useProjectItems(id) {
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (id) loadItems(id).catch(setErr);
  }, [id]);
  const list = use(() => itemsOf(id));
  return { items: list, ready: use(() => !!S.loaded.get(id)?.done), err };
}

// ---- server
let here = Date.now(); // when this person last did something on the page
for (const e of ['pointerdown', 'pointermove', 'keydown', 'wheel'])
  addEventListener(e, () => (here = Date.now()), { capture: true, passive: true });
/** A page that refreshes itself while nobody is there says so, and then it does not keep the sign-in alive. */
const away = () => Date.now() - here > 12e4;
export async function req(method, url, body, { raw, type } = {}) {
  let r;
  try {
    r = await fetch(`/api${url}`, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { 'x-sprint': '1' }),
        ...(away() ? { 'x-idle': '1' } : {}),
        ...(raw
          ? { 'content-type': type || 'application/octet-stream' }
          : body !== undefined
            ? { 'content-type': 'application/json' }
            : {}),
      },
      body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('offline'), { code: 'offline' });
  }
  const j = await r.json().catch(() => ({ error: 'server' }));
  if (r.ok) return j;
  if (r.status === 401 && S.ready && j.error === 'sign_in') location.reload();
  throw Object.assign(new Error(j.error), { ...j, code: j.error, status: r.status });
}
export const api = {
  get: (u) => req('GET', u),
  post: (u, b = {}) => req('POST', u, b),
  patch: (u, b) => req('PATCH', u, b),
  del: (u) => req('DELETE', u),
};
/** Reads a page of data from the server: [data, error, reload]. */
export function useGet(url, deps = []) {
  const [s, set] = useState({}),
    n = useRef(0);
  const load = () => {
    const k = ++n.current;
    if (!url) return set({});
    api.get(url).then(
      (d) => k === n.current && set({ d }),
      (e) => k === n.current && set({ e }),
    );
  };
  useEffect(() => {
    set((x) => ({ d: x.u === url ? x.d : undefined }));
    load();
    return () => {
      n.current++;
    };
  }, [url, ...deps]);
  return [s.d, s.e, load];
}

// ---- short messages at the bottom
export const toasts = { list: [], n: 0 };
export function toast(text, o = {}) {
  const x = { id: ++toasts.n, text, ...o };
  toasts.list = [...toasts.list.slice(-2), x];
  bump();
  setTimeout(() => untoast(x.id), o.ms || (o.undo || o.bad ? 8000 : 4000));
  return x.id;
}
export const untoast = (id) => {
  toasts.list = toasts.list.filter((x) => x.id !== id);
  bump();
};
export const oops = (e) => {
  if (!e?.code) console.error(e);
  toast(errText(e, t), { bad: true });
};
/** Runs something that may fail and says so in words. Gives back the result, or undefined. */
export const attempt = async (f, done) => {
  try {
    const r = await f();
    if (done) toast(typeof done === 'function' ? done(r) : done);
    return r ?? true;
  } catch (e) {
    oops(e);
    return undefined;
  }
};

// ---- address
const read = (hash = location.hash) => {
  const [p, q] = hash.replace(/^#/, '').split('?');
  return {
    path: p || '/',
    parts: p.split('/').filter(Boolean).map(decodeURIComponent),
    q: Object.fromEntries(new URLSearchParams(q || '')),
  };
};
S.route = read();
// Each page of this tab carries its number and the page before it, so that going back can be told from going on.
let at = history.state?.n || 0,
  was = location.hash,
  leaving = false,
  closeTop = () => false;
history.replaceState({ n: at, from: history.state?.from }, '');
/** What Back closes before it leaves a page. fn closes the window on top, and says whether there was one. */
export const onBack = (fn) => {
  closeTop = fn;
};
addEventListener('hashchange', () => {
  const n = history.state?.n;
  leaving = false;
  if (n === undefined) history.replaceState({ n: ++at, from: was }, '');
  else if (n < at && closeTop()) {
    history.go(at - n); // only the window goes, the page under it stays
    return;
  } else at = n;
  was = location.hash;
  if (S.old && !document.querySelector('.dialog,.pop')) {
    location.reload();
    return;
  }
  S.route = read();
  bump();
});
export const go = (to, replace) => {
  const h = `#${to}`;
  if (replace) {
    history.replaceState(history.state, '', h);
    was = location.hash;
    S.route = read();
    bump();
  } else location.hash = h;
};
/** Closes a window that has its own address: one step back when the page under it is the one before, so Back does not open it again. */
export const leaveTo = (to) => {
  const same = (a, b) => JSON.stringify(read(a)) === JSON.stringify(read(b));
  if (leaving) return;
  leaving = history.state?.from !== undefined && same(history.state.from, `#${to}`);
  if (leaving) history.back();
  else go(to);
};
export const useRoute = () => use(() => S.route);
const withQ = (patch) => {
  const q = { ...S.route.q, ...patch };
  for (const k of Object.keys(q)) if (q[k] == null || q[k] === '') delete q[k];
  const s = new URLSearchParams(q).toString();
  return S.route.path + (s ? `?${s}` : '');
};
/** Change parts of the address after the ?, null removes one. */
export const setQ = (patch, replace = true) => go(withQ(patch), replace);
export const closeItem = () => leaveTo(withQ({ item: null, write: null }));
export const openItem = (key) => setQ({ item: key }, false);
/** Where this program is, in links for other people: its public address, also when this page was opened with another one. */
export const site = () => S.settings.url || location.origin;
export const itemUrl = (key) => `${site()}/#/i/${key}`;

// ---- look
/** Whose program this is. Known before signing in too. */
export const brand = () => (S.settings.company ? S.settings : S.hello || {});
export const appName = () => brand().app || 'Sprint';
const usual = () => ({ look: 'classic', theme: 'light', accent: '', dense: false, ...brand().defaults });
export function applyLook(p) {
  const x = { ...usual(), ...(S.me ? S.me.prefs?.view : saved()), ...p },
    lang = S.me?.lang || L.lang;
  L.lang = lang;
  const d = document.documentElement;
  const dark = x.theme === 'dark' || (x.theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  d.dataset.look = x.look;
  d.dataset.theme = dark ? 'dark' : 'light';
  d.dataset.dense = x.dense ? '1' : '';
  d.dataset.accent = x.accent || '';
  d.lang = lang;
  d.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(d).getPropertyValue('--top').trim() || '#ffffff';
  try {
    localStorage.setItem('sprint.look', JSON.stringify({ look: x.look, theme: x.theme, dense: x.dense, accent: x.accent, lang }));
  } catch {
    /* private window */
  }
}
/** Switches the language for someone who has not signed in. */
export async function flipLang() {
  const lang = L.lang === 'ar' ? 'en' : 'ar';
  try {
    await loadTexts(lang);
  } catch {
    return toast(t('No connection. Check your internet and try again.'), { bad: true });
  }
  L.lang = lang;
  applyLook();
  bump();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyLook());
export const isRtl = () => document.documentElement.dir === 'rtl';
export const view = () => ({ ...usual(), ...S.me?.prefs?.view });
/** Saves a personal choice, on every device. */
export function setPref(k, v) {
  S.me = { ...S.me, prefs: { ...S.me.prefs, [k]: v } };
  if (k === 'view') applyLook();
  bump();
  return api.patch('/me', { prefs: { [k]: v } }).catch(oops);
}
export const pref = (k, d) => S.me?.prefs?.[k] ?? d;
export const usePref = (k, d) => [use(() => pref(k, d)), (v) => setPref(k, v)];
/** The page this person wants when they open the program without a link. A choice that is gone means the usual one. */
export function firstPage() {
  const to = pref('start', ''),
    [, kind, id] = to.split('/');
  if (to === 'last') {
    try {
      const p = project(JSON.parse(localStorage.getItem('sprint.lastProjectKey')));
      return p && !p.archivedAt ? `/p/${p.key}` : '/';
    } catch {
      return '/';
    }
  }
  if (kind === 'p') return project(id) && !project(id).archivedAt ? to : '/';
  return kind === 'dashboards' && S.dashboards.some((d) => d.id === Number(id)) ? to : '/';
}
/** Remembered in this browser only. */
export function useLocal(k, d) {
  const [v, set] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(`sprint.${k}`)) ?? d;
    } catch {
      return d;
    }
  });
  return [
    v,
    (x) => {
      const n = typeof x === 'function' ? x(v) : x;
      set(n);
      try {
        localStorage.setItem(`sprint.${k}`, JSON.stringify(n));
      } catch {
        /* full or private */
      }
    },
  ];
}
export function useMedia(q) {
  const m = useMemo(() => matchMedia(q), [q]);
  const [v, set] = useState(m.matches);
  useEffect(() => {
    const f = () => set(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, [m]);
  return v;
}
export const usePhone = () => useMedia('(max-width: 760px)');
/** A tablet held upright, or a narrow window: the side menu opens over the page, and what is only nice to see gives way. */
export const useTight = () => useMedia('(max-width: 1000px)');
/** No room for a list beside the page: on a phone, and on a tablet where the projects already stand at the side. */
export const useSlim = () => {
  const phone = usePhone(),
    tight = useTight(),
    rail = use(() => view().look === 'digitell');
  return phone || (tight && rail);
};
export const useTitle = (s) => {
  const x = use(() => (s ? `${s} · ${appName()}` : `${brand().company || 'DigiTell'} ${appName()}`));
  useEffect(() => {
    document.title = x;
  }, [x]);
};

// ---- live updates
let es,
  wanted = new Set(),
  timer,
  metaTimer,
  again,
  lost = false;
/** Hears what changes on the server. After a cut it comes back by itself, and the page catches up. */
export function live() {
  es?.close();
  clearTimeout(again);
  const line = (es = new EventSource('/api/events'));
  es.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.kind === 'out') location.reload();
    else if (d.kind === 'items') {
      d.ids.forEach((i) => wanted.add(i));
      clearTimeout(timer);
      timer = setTimeout(pull, 120);
    } else if (d.kind === 'meta') {
      clearTimeout(metaTimer);
      metaTimer = setTimeout(() => reboot().catch(() => {}), 250);
    } else if (d.kind === 'estimate') {
      for (const f of tables) f(d.projectId);
      if (d.by) invite(d);
    } else if (d.kind === 'tests') {
      for (const f of testers) f(d.projectId);
    } else refreshMe();
  };
  es.onerror = () => {
    lost = true;
    // The browser tries again after a cut, but not after an answer like 401, or 502 while the server starts.
    if (line === es && line.readyState === 2) again = setTimeout(retry, 1500 + Math.random() * 2500);
  };
  es.onopen = () => {
    if (lost) {
      lost = false;
      for (const id of S.loaded.keys()) S.loaded.delete(id);
      reboot()
        .then(() => {
          const p = project(S.route.parts[1]);
          if (S.route.parts[0] === 'p' && p) loadItems(p.id);
          for (const f of tables) f(p?.id, true);
          for (const f of testers) f(p?.id);
        })
        .catch(() => {});
    }
  };
}
/** One plain question first: who is signed out goes to the sign-in, and a server that is not back yet is asked later. */
const retry = () =>
  askMe().then(live, () => {
    again = setTimeout(retry, 4000 + Math.random() * 4000);
  });
export const tables = new Set(); // open pages where people estimate together
const testers = new Set(); // open pages that show tests
/** Calls f when a test or a round of this project changes somewhere. */
export function useTestNews(projectId, f) {
  const r = useRef();
  r.current = { projectId, f };
  useEffect(() => {
    let tm;
    const h = (id) => {
      if (id !== r.current.projectId) return;
      clearTimeout(tm);
      tm = setTimeout(() => r.current.f(), 150);
    };
    testers.add(h);
    return () => {
      clearTimeout(tm);
      testers.delete(h);
    };
  }, []);
}
/** Someone began to estimate in a project of mine. */
function invite({ projectId, by }) {
  const p = S.projects.get(projectId);
  if (!p || (S.route.parts[0] === 'p' && S.route.parts[1] === p.key)) return; // the project's own pages have a line for it
  toast(t('{name} is estimating with the team in {project}', { name: S.users.get(by)?.name, project: p.name }), {
    act: [t('Join'), () => go(`/p/${p.key}/estimate`)],
    ms: 20000,
  });
}
export const watchers = new Set(); // open pages that want to know when any of these items change
async function pull() {
  const ids = [...wanted];
  wanted = new Set();
  if (!ids.length) return;
  for (let n = 0; n < ids.length; n += 400) {
    const part = ids.slice(n, n + 400);
    const got = await api.get(`/items?ids=${part.join(',')}`).catch(() => null);
    if (!got) return;
    const have = new Set(got.map((i) => i.id));
    for (const id of part) if (!have.has(id)) S.items.delete(id);
    putItems(got.filter((i) => S.items.has(i.id) || S.loaded.has(i.projectId) || S.route.q.item === i.key));
  }
  for (const f of watchers) f(ids);
}
const askMe = () =>
  api.patch('/me', {}).then((me) => {
    S.me = me;
    bump();
  });
export const refreshMe = () => askMe().catch(() => {});
/** Calls f when one of these items changes somewhere. */
export function useChanges(test, f) {
  const r = useRef();
  r.current = { test, f };
  useEffect(() => {
    const h = (ids) => {
      if (ids.some((i) => r.current.test(i))) r.current.f();
    };
    watchers.add(h);
    return () => watchers.delete(h);
  }, []);
}
