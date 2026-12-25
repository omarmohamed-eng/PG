// Work trackers: GitHub, Jira, a Notion database, and our own Sprint and Tasks.
import type { Color, PropType, StatusGroup } from '../../shared/types.ts'
import { MAX_ROWS, type FeedConf, type FeedKey } from '../../shared/feeds.ts'
import { decodeText, readCsv } from '../../shared/csv.ts'
import { DAY } from '../../shared/dates.ts'
import { statusGroup } from '../../shared/guess.ts'
import { users } from '../store.ts'
import { Api, nid } from '../import/notion.ts'
import { ask, askJson, FeedErr, human, nearColor, nextLink, plain, wallOf, webUrl, type Ask, type Choice, type Field, type Haul, type Raw, type Rec, type Source } from './kit.ts'
import { fromList, listIn } from './table.ts'

const MAN: PropType[] = ['multi', 'person', 'text'], ONE: PropType[] = ['select', 'person', 'text'], PICK: PropType[] = ['select', 'multi', 'text']
const token = (k: FeedKey) => (k?.token ? { token: String(k.token).trim().slice(0, 4000) } : {})
const history = (c: FeedConf) => ([30, 90, 365, 0].includes(+c.days!) ? +c.days! : 90)
const names = (l: any, max: number) => [...new Set((Array.isArray(l) ? l : String(l || '').split(/[\s,،]+/)).map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max)
/** The first moment that still counts, when only part of the past is wanted. */
const since = (a: Ask) => { const d = history(a.conf), old = d ? Date.now() - d * DAY : 0, m = a.mark ? Date.parse(a.mark) - 5 * 60000 : 0; return Math.max(old, m || 0) }

/* ---------- GitHub ---------- */
const GH = () => (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/$/, '')
const ghHead = (a: Ask) => ({ accept: 'application/vnd.github+json', 'x-github-api-version': '2026-03-10', ...(a.key.token ? { authorization: 'Bearer ' + a.key.token } : {}) })
const repoOf = (s: string) => { const m = /^(?:https?:\/\/(?:www\.)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i.exec(s.trim()); if (!m) throw new FeedErr('feed_repo', { detail: s.slice(0, 80) }); return `${m[1]}/${m[2]}` }
const ghStates = (ar: boolean): Record<string, Choice> => ({
  open: { name: ar ? 'مفتوحة' : 'Open', color: 'green', group: 'todo' }, draft: { name: ar ? 'مسودة' : 'Draft', color: 'gray', group: 'todo' }, merged: { name: ar ? 'اتدمجت' : 'Merged', color: 'purple', group: 'done' },
  closed: { name: ar ? 'خلصت' : 'Closed', color: 'blue', group: 'done' }, not: { name: ar ? 'اتقفلت من غير تنفيذ' : 'Not planned', color: 'default', group: 'done' },
})
export const github: Source = {
  clean: (c, k) => { const repos = names(c.repos, 20).map(repoOf); if (!repos.length) throw new FeedErr('feed_repo'); return { conf: { repos, what: c.what === 'issues' || c.what === 'pulls' ? c.what : 'all', days: history(c) }, key: token(k) } },
  pick: async (a) => {
    const out: { id: string; name: string; hint?: string }[] = []
    let u: string | null = `${GH()}/user/repos?per_page=100&sort=pushed`
    for (let n = 0; u && n < 5; n++) { const { j, r }: { j: any; r: any } = await askJson(u, { headers: ghHead(a) }); for (const x of Array.isArray(j) ? j : []) if (x.has_issues !== false) out.push({ id: x.full_name, name: x.full_name, ...(x.private ? { hint: a.ar ? 'خاص' : 'Private' } : {}) }); u = nextLink(r.headers) }
    return out
  },
  read: async (a): Promise<Haul> => {
    const st = ghStates(a.ar), kind = { issue: a.ar ? 'مشكلة' : 'Issue', pull: 'Pull request' }, { repos = [], what } = a.conf, from = since(a)
    const rows: Rec[] = [], labels = new Map<string, Choice>()
    let mark = a.mark ? Date.parse(a.mark) : 0, more = false, cut = false
    for (const repo of repos) {
      let u: string | null = `${GH()}/repos/${repo}/issues?state=all&per_page=100&sort=updated&direction=desc${from ? `&since=${new Date(from).toISOString().slice(0, 19)}Z` : ''}`
      while (u) {
        const { j, r }: { j: any; r: any } = await askJson(u, { headers: ghHead(a) }).catch((e: any) => { throw e.code === 'feed_none' || e.code === 'feed_auth' ? new FeedErr(e.code === 'feed_auth' && a.key.token ? 'feed_auth' : 'github_none', { detail: repo }) : e })
        for (const x of Array.isArray(j) ? j : []) {
          const pull = !!x.pull_request
          if ((what === 'issues' && pull) || (what === 'pulls' && !pull)) continue
          const upd = Date.parse(x.updated_at)
          mark = Math.max(mark, upd || 0)
          for (const l of x.labels || []) if (l?.name) labels.set(l.name, { name: l.name, color: nearColor(l.color) })
          const s = x.state === 'open' ? (x.draft ? 'draft' : 'open') : pull ? (x.pull_request.merged_at ? 'merged' : 'not') : x.state_reason === 'not_planned' || x.state_reason === 'duplicate' ? 'not' : 'closed'
          rows.push({
            key: `${repo}#${x.number}`, at: upd, ct: Date.parse(x.created_at), et: upd,
            v: {
              title: x.title, num: x.number, state: st[s].name, kind: pull ? kind.pull : kind.issue, who: (x.assignees || []).map((q: any) => human(q.login)), labels: (x.labels || []).map((l: any) => l?.name).filter(Boolean), by: human(x.user?.login), mile: x.milestone?.title,
              repo, made: x.created_at, upd: x.updated_at, closed: x.closed_at, talk: x.comments, link: x.html_url, body: plain(x.body),
            },
          })
        }
        a.step?.(rows.length)
        u = nextLink(r.headers)
        if (a.stopped?.()) throw new FeedErr('stopped')
        if (a.peek) { more ||= !!u; break }
        if (rows.length >= MAX_ROWS) { cut = !!u || repos.indexOf(repo) < repos.length - 1; break }
      }
      if (cut) break
    }
    const fields: Field[] = [
      { key: 'title', name: ['العنوان', 'Title'], type: 'title' }, { key: 'state', name: ['الحالة', 'Status'], type: 'status', can: ['status', 'select'], opts: Object.values(st) }, { key: 'kind', name: ['النوع', 'Type'], type: 'select', can: PICK, off: what !== 'all', opts: [{ name: kind.issue, color: 'orange' }, { name: kind.pull, color: 'blue' }] },
      { key: 'who', name: ['المسؤولين', 'Assignees'], type: 'multi', can: MAN }, { key: 'labels', name: ['العلامات', 'Labels'], type: 'multi', can: ['multi', 'text'], opts: [...labels.values()] }, { key: 'mile', name: ['المرحلة', 'Milestone'], type: 'select', can: PICK, low: true },
      { key: 'repo', name: ['المشروع', 'Repository'], type: 'select', can: PICK, off: repos.length < 2 }, { key: 'upd', name: ['آخر تحديث', 'Updated'], type: 'date' }, { key: 'link', name: ['اللينك', 'Link'], type: 'url' }, { key: 'num', name: ['الرقم', 'Number'], type: 'number', can: ['number', 'text'], low: true },
      { key: 'by', name: ['كتبها', 'Author'], type: 'select', can: ONE, low: true }, { key: 'made', name: ['اتفتحت', 'Created'], type: 'date', low: true }, { key: 'closed', name: ['اتقفلت', 'Closed on'], type: 'date', low: true }, { key: 'talk', name: ['التعليقات', 'Comments'], type: 'number', low: true }, { key: 'body', name: ['الوصف', 'Description'], type: 'text', off: true },
    ]
    const d = history(a.conf)
    return { title: repos.length === 1 ? repos[0].split('/')[1] : 'GitHub', fields, rows, all: !a.mark && !cut, ...(d ? { from: Date.now() - d * DAY } : {}), mark: mark ? new Date(mark).toISOString() : undefined, cut, more, link: repos.length === 1 ? `https://github.com/${repos[0]}/${what === 'pulls' ? 'pulls' : 'issues'}` : undefined }
  },
}

/* ---------- Jira ---------- */
const cloud = (c: FeedConf) => !!c.email
const jHead = (a: Ask) => ({ 'content-type': 'application/json', authorization: cloud(a.conf) ? 'Basic ' + Buffer.from(`${a.conf.email}:${a.key.token || ''}`).toString('base64') : 'Bearer ' + (a.key.token || '') })
const jColor: Record<string, Color> = { 'blue-gray': 'gray', 'medium-gray': 'gray', yellow: 'yellow', green: 'green', 'warm-red': 'red', brown: 'brown', blue: 'blue', 'blue-grey': 'gray' }
const jGroup = (k?: string): StatusGroup => (k === 'done' ? 'done' : k === 'indeterminate' ? 'doing' : 'todo')
/** Jira's rich text as plain lines. */
export function adf(n: any): string {
  if (!n) return ''
  if (typeof n === 'string') return n
  const t = n.type, kids = () => (n.content || []).map(adf).join('')
  if (t === 'text') return n.text || ''
  if (t === 'hardBreak') return '\n'
  if (t === 'mention') return n.attrs?.text || ''
  if (t === 'emoji') return n.attrs?.text || n.attrs?.shortName || ''
  if (t === 'inlineCard' || t === 'blockCard') return n.attrs?.url || ''
  if (t === 'date') return n.attrs?.timestamp ? new Date(+n.attrs.timestamp).toISOString().slice(0, 10) : ''
  if (t === 'listItem' || t === 'taskItem') return '• ' + kids().trim() + '\n'
  if (['paragraph', 'heading', 'codeBlock', 'blockquote', 'panel', 'tableRow'].includes(t)) return kids().trimEnd() + '\n'
  if (t === 'tableCell' || t === 'tableHeader') return kids().trim() + '\t'
  return kids()
}
/** A project's own fields, for the simple kinds that fit a column. */
function ownField(f: any): Field | null {
  const s = f.schema || {}, t = s.type, k = `${s.custom || ''}`
  if (!f.custom || /gh-epic|lexorank|vsm|devsummary|parent-?link|sd-|request/i.test(k)) return null
  const type: PropType | null = /gh-sprint/.test(k) ? 'select' : t === 'number' ? 'number' : t === 'date' || t === 'datetime' ? 'date' : t === 'option' || t === 'user' || t === 'option-with-child' ? 'select' : t === 'array' && ['option', 'string', 'user'].includes(s.items) ? 'multi' : t === 'string' ? (/:url$/.test(k) ? 'url' : 'text') : null
  return type ? { key: f.id, name: [f.name, f.name], type, off: true, can: type === 'select' ? ONE : type === 'multi' ? MAN : undefined } : null
}
const own = (v: any): Raw => { const one = (x: any): string => (x == null ? '' : typeof x === 'object' ? (x.displayName ? human(x.displayName, x.emailAddress) : String(x.value ?? x.name ?? '')) : String(x)); return v == null ? null : Array.isArray(v) ? v.map(one).filter(Boolean) : typeof v === 'object' ? (v.type === 'doc' ? adf(v).trim() : one(v)) : v }
export const jira: Source = {
  clean: (c, k) => {
    const u = webUrl(c.site), email = String(c.email || '').trim().slice(0, 200)
    if (u.protocol !== 'https:' && !process.env.ALLOW_LOCAL_FETCH) throw new FeedErr('feed_https')
    if (/\.atlassian\.net$/i.test(u.hostname) && !email) throw new FeedErr('jira_email')
    // A server of their own may live under a folder, such as /jira.
    const base = u.origin + (/\.atlassian\.net$/i.test(u.hostname) ? '' : (/^(\/[\w-]+)?(?=\/(?:browse|projects|secure|rest|issues)(?:\/|$))/.exec(u.pathname)?.[1] ?? (/^\/[\w-]+\/?$/.test(u.pathname) ? u.pathname.replace(/\/$/, '') : '')))
    return { conf: { site: base, email, projects: names(c.projects, 50).map((x) => x.replace(/["\\]/g, '').slice(0, 100)), query: String(c.query || '').trim().slice(0, 4000), days: history(c) }, key: token(k) }
  },
  pick: async (a) => {
    if (cloud(a.conf)) {
      const out: { id: string; name: string; hint?: string }[] = []
      for (let at = 0; at < 500; at += 50) { const { j } = await askJson(`${a.conf.site}/rest/api/3/project/search?maxResults=50&startAt=${at}&orderBy=-lastIssueUpdatedTime`, { headers: jHead(a) }); for (const p of j.values || []) out.push({ id: p.key, name: p.name, hint: p.key }); if (j.isLast !== false) break }
      return out
    }
    const { j } = await askJson(`${a.conf.site}/rest/api/2/project`, { headers: jHead(a) })
    return (Array.isArray(j) ? j : []).slice(0, 500).map((p: any) => ({ id: p.key, name: p.name, hint: p.key }))
  },
  read: async (a): Promise<Haul> => {
    const { site, projects = [], query = '' } = a.conf, is = cloud(a.conf), v = is ? 3 : 2, headers = jHead(a)
    if (!projects.length && !query) throw new FeedErr('jira_scope')
    const extra = await askJson(`${site}/rest/api/${v}/field`, { headers }).then(({ j }) => (Array.isArray(j) ? j : [])).catch((e: any) => { if (['feed_auth', 'feed_down', 'feed_limit'].includes(e.code)) throw e; return [] as any[] })
    const mine = extra.map(ownField).filter((f): f is Field => !!f)
    const sprint = mine.find((f) => extra.find((x) => x.id === f.key)?.schema?.custom?.includes('gh-sprint')), points = mine.find((f) => /^story points?( estimate)?$|نقاط/i.test(f.name[1]))
    if (sprint) { sprint.off = false; sprint.name = ['السبرنت', 'Sprint'] }
    if (points) { points.off = false; points.name = ['النقاط', 'Points'] }
    const ask4 = mine.filter((f) => !f.off || a.want?.includes(f.key) || a.peek).slice(0, 80), from = since(a)
    // Minutes back from now, because Jira reads times in the zone of whoever asks.
    const back = from ? Math.ceil((Date.now() - from) / 60000) : 0
    const base = query.replace(/\border\s+by\b[\s\S]*$/i, '').trim()
    const jql = [projects.length ? `project in (${projects.map((p) => `"${p}"`).join(', ')})` : '', base ? `(${base})` : '', back ? `updated >= -${back}m` : 'created >= "1970-01-01"'].filter(Boolean).join(' AND ') + ' ORDER BY updated DESC'
    const fields = ['summary', 'status', 'issuetype', 'priority', 'assignee', 'reporter', 'labels', 'created', 'updated', 'duedate', 'resolutiondate', 'parent', 'project', 'components', 'fixVersions', ...(!a.want || a.want.includes('body') ? ['description'] : []), ...ask4.map((f) => f.key)]
    const rows: Rec[] = [], opts: Record<string, Map<string, Choice>> = { state: new Map(), prio: new Map() }
    let next: string | undefined, at = 0, mark = a.mark ? Date.parse(a.mark) : 0, more = false, cut = false
    for (;;) {
      const size = a.peek ? 50 : 100
      const { j } = await askJson(`${site}/rest/api/${v}/search${is ? '/jql' : ''}`, { method: 'POST', headers, body: JSON.stringify({ jql, fields, maxResults: size, ...(is ? (next ? { nextPageToken: next } : {}) : { startAt: at }) }) }).catch((e: any) => { throw e.code === 'feed_refused' ? new FeedErr('jira_query', { detail: e.detail }) : e })
      const l: any[] = j.issues || []
      for (const x of l) {
        const f = x.fields || {}, upd = Date.parse(String(f.updated || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
        mark = Math.max(mark, upd || 0)
        if (f.status?.name) opts.state.set(f.status.name, { name: f.status.name, group: jGroup(f.status.statusCategory?.key), color: jColor[f.status.statusCategory?.colorName] })
        if (f.priority?.name) opts.prio.set(f.priority.name, { name: f.priority.name, color: /highest|blocker|critical/i.test(f.priority.name) ? 'red' : /high|major/i.test(f.priority.name) ? 'orange' : /medium|normal/i.test(f.priority.name) ? 'yellow' : /low|minor|trivial/i.test(f.priority.name) ? 'blue' : undefined })
        rows.push({
          key: String(x.id || x.key), at: upd, ct: Date.parse(String(f.created || '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) || undefined, et: upd || undefined,
          v: {
            title: f.summary, code: x.key, state: f.status?.name, kind: f.issuetype?.name, prio: f.priority?.name, who: f.assignee ? human(f.assignee.displayName, f.assignee.emailAddress) : null, by: f.reporter ? human(f.reporter.displayName, f.reporter.emailAddress) : null, labels: f.labels, due: f.duedate, made: f.created, upd: f.updated,
            fin: f.resolutiondate, up: f.parent ? `${f.parent.key} ${f.parent.fields?.summary || ''}`.trim() : null, project: f.project?.name, parts: (f.components || []).map((c: any) => c.name), rel: (f.fixVersions || []).map((c: any) => c.name), link: `${site}/browse/${x.key}`, body: plain(adf(f.description)),
            ...Object.fromEntries(ask4.map((q) => [q.key, q === sprint ? sprintOf(f[q.key]) : own(f[q.key])])),
          },
        })
      }
      a.step?.(rows.length)
      if (a.stopped?.()) throw new FeedErr('stopped')
      at += l.length; next = j.nextPageToken
      const end = !l.length || (is ? !next || j.isLast === true : at >= (j.total ?? 0))
      if (a.peek) { more = !end; break }
      if (end) break
      if (rows.length >= MAX_ROWS) { cut = true; break }
    }
    const list: Field[] = [
      { key: 'title', name: ['المهمة', 'Task'], type: 'title' }, { key: 'code', name: ['الكود', 'Key'], type: 'text' }, { key: 'state', name: ['الحالة', 'Status'], type: 'status', can: ['status', 'select'], opts: [...opts.state.values()] }, { key: 'who', name: ['المسؤول', 'Assignee'], type: 'select', can: ONE }, { key: 'prio', name: ['الأولوية', 'Priority'], type: 'select', can: PICK, opts: [...opts.prio.values()] },
      { key: 'kind', name: ['النوع', 'Type'], type: 'select', can: PICK }, { key: 'due', name: ['الميعاد', 'Due'], type: 'date' }, ...(sprint ? [sprint] : []), ...(points ? [points] : []), { key: 'labels', name: ['العلامات', 'Labels'], type: 'multi', can: ['multi', 'text'], low: true }, { key: 'up', name: ['تابعة لـ', 'Parent'], type: 'select', can: PICK, low: true },
      { key: 'project', name: ['المشروع', 'Project'], type: 'select', can: PICK, off: projects.length === 1 }, { key: 'link', name: ['اللينك', 'Link'], type: 'url' }, { key: 'by', name: ['كتبها', 'Reporter'], type: 'select', can: ONE, low: true }, { key: 'made', name: ['اتفتحت', 'Created'], type: 'date', low: true }, { key: 'upd', name: ['آخر تحديث', 'Updated'], type: 'date', low: true }, { key: 'fin', name: ['خلصت يوم', 'Resolved'], type: 'date', low: true },
      { key: 'parts', name: ['الأجزاء', 'Components'], type: 'multi', can: ['multi', 'text'], off: true }, { key: 'rel', name: ['الإصدار', 'Fix versions'], type: 'multi', can: ['multi', 'text'], off: true }, { key: 'body', name: ['الوصف', 'Description'], type: 'text', off: true },
    ]
    const d = history(a.conf)
    return { title: projects.length === 1 ? String(rows[0]?.v.project || projects[0]) : 'Jira', fields: [...list, ...mine.filter((f) => f !== sprint && f !== points).slice(0, 60)], rows, all: !a.mark && !cut, ...(d ? { from: Date.now() - d * DAY } : {}), mark: mark ? new Date(mark).toISOString() : undefined, cut, more, link: projects.length === 1 ? `${site}/browse/${projects[0]}` : site }
  },
}
/** The sprint a task is in now, or was in last. Old servers write sprints as one long text. */
function sprintOf(v: any): string | null {
  const l = (Array.isArray(v) ? v : v ? [v] : []).map((s) => (typeof s === 'string' ? { name: /\bname=([^,\]]+)/.exec(s)?.[1], state: /\bstate=(\w+)/.exec(s)?.[1]?.toLowerCase() } : s)).filter((s) => s?.name)
  return (l.find((s) => s.state === 'active') || l.find((s) => s.state === 'future') || l[l.length - 1])?.name || null
}

/* ---------- a Notion database ---------- */
const nColor = (c: any): Color | undefined => { const t = String(c || '').replace(/_background$/, ''); return (['gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'].includes(t) ? t : undefined) as Color | undefined }
const said = (l: any): string => (Array.isArray(l) ? l.map((x) => x.plain_text ?? x.text?.content ?? '').join('') : '')
const KINDS: Record<string, PropType> = { rich_text: 'text', number: 'number', select: 'select', multi_select: 'multi', status: 'status', date: 'date', people: 'multi', files: 'files', checkbox: 'checkbox', url: 'url', email: 'email', phone_number: 'phone', formula: 'text', rollup: 'text', created_time: 'date', last_edited_time: 'date', created_by: 'select', last_edited_by: 'select', unique_id: 'text', relation: 'number' }
function nVal(p: any, tz: string): Raw {
  const v = p?.[p?.type]
  if (v == null) return null
  const man = (u: any) => human(u?.name, u?.person?.email)
  const day = (t: string) => (t.length > 10 ? wallOf(t, tz) || t.slice(0, 10) : t), span = (d: any): Raw => (d?.start ? { s: day(d.start), ...(d.end ? { e: day(d.end) } : {}) } : null)
  switch (p.type) {
    case 'title': case 'rich_text': return said(v)
    case 'select': case 'status': return v.name
    case 'multi_select': return v.map((x: any) => x.name)
    case 'people': return v.map(man).filter(Boolean)
    case 'created_by': case 'last_edited_by': return man(v)
    // Files kept by Notion have links that stop working after an hour, so only the ones from elsewhere come.
    case 'files': return v.filter((f: any) => f.external?.url).map((f: any) => ({ url: f.external.url, name: f.name || '' }))
    case 'date': return span(v)
    case 'formula': return v.type === 'date' ? span(v.date) : v[v.type]
    case 'rollup': return v.type === 'array' ? v.array.map((x: any) => { const q = nVal(x, tz); return q == null ? '' : Array.isArray(q) ? q.join(', ') : typeof q === 'object' ? (q as any).s : String(q) }).filter(Boolean).join(', ') : v.type === 'date' ? span(v.date) : v[v.type]
    case 'unique_id': return (v.prefix ? v.prefix + '-' : '') + v.number
    case 'relation': return v.length || null
    default: return v
  }
}
const nErr = (e: any): never => { if (e instanceof FeedErr) throw e; const m = String(e?.message || ''); throw new FeedErr(m === 'stopped' ? 'stopped' : m === 'notion_key' ? 'feed_auth' : m === 'notion_rights' || m === 'notion_missing' ? 'feed_none' : e?.http === 429 ? 'feed_limit' : 'feed_down') }
export const notion: Source = {
  clean: (c, k) => { const base = nid(/([0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f-]{27})/i.exec(String(c.base || ''))?.[1] || ''); return { conf: { base }, key: token(k) } },
  pick: async (a) => {
    const api = new Api(a.key.token || '', a.stopped)
    try { return (await api.all('/search', { filter: { property: 'object', value: 'data_source' }, sort: { timestamp: 'last_edited_time', direction: 'descending' } }, 500)).map((x: any) => ({ id: nid(x.id), name: said(x.title) || said(x.name) || (a.ar ? 'من غير اسم' : 'Untitled') })) } catch (e) { return nErr(e) }
  },
  read: async (a): Promise<Haul> => {
    const api = new Api(a.key.token || '', a.stopped), id = a.conf.base
    if (!id) throw new FeedErr('feed_none')
    try {
      const ds = await api.call('/data_sources/' + id), props = Object.entries(ds.properties || {}).map(([name, p]: [string, any]) => ({ name, ...p }))
      const mark = a.mark ? new Date(Date.parse(a.mark) - 2 * 60000).toISOString() : null
      const body = { ...(mark ? { filter: { timestamp: 'last_edited_time', last_edited_time: { on_or_after: mark } } } : {}), sorts: [{ timestamp: 'created_time', direction: 'ascending' }] }
      const l: any[] = a.peek ? (await api.call(`/data_sources/${id}/query`, { ...body, page_size: 50 })).results : await api.all(`/data_sources/${id}/query`, body, MAX_ROWS, a.step)
      let last = a.mark ? Date.parse(a.mark) : 0
      const rows = l.filter((x) => x.object === 'page' && !x.in_trash && !x.archived).map((x): Rec => { const et = Date.parse(x.last_edited_time); last = Math.max(last, et || 0); return { key: nid(x.id), at: et, et, ct: Date.parse(x.created_time), v: { ...Object.fromEntries(Object.values(x.properties || {}).map((p: any) => [p.id, nVal(p, a.tz)])), '\u0000url': x.url } } })
      const fields = props.filter((p) => p.type === 'title' || KINDS[p.type]).map((p): Field => {
        const type: PropType = p.type === 'title' ? 'title' : p.type === 'formula' || p.type === 'rollup' ? kindOf(rows, p.id) : KINDS[p.type], o = p[p.type]?.options as any[] | undefined, g = new Map<string, StatusGroup>()
        for (const [i, q] of (p.status?.groups || []).entries()) for (const x of q.option_ids || []) g.set(x, i === 0 ? 'todo' : i === (p.status.groups.length - 1) ? 'done' : 'doing')
        return { key: p.id, name: [p.name, p.name], type, ...(p.type === 'people' ? { can: MAN } : /_by$/.test(p.type) ? { can: ONE, low: true } : p.type === 'relation' ? { off: true } : {}), ...(p.type === 'number' && p.number?.format ? { fmt: p.number.format } : {}), ...(o ? { opts: o.map((x) => ({ name: x.name, color: nColor(x.color), ...(p.type === 'status' ? { group: g.get(x.id) || statusGroup(x.name) } : {}) })) } : {}) }
      })
      fields.push({ key: '\u0000url', name: ['في Notion', 'In Notion'], type: 'url', low: true })
      return { title: said(ds.title) || said(ds.name) || 'Notion', fields: fields.sort((x, y) => +(y.type === 'title') - +(x.type === 'title')), rows, all: !mark, mark: last ? new Date(last).toISOString() : undefined, cut: !a.peek && l.length >= MAX_ROWS, more: a.peek && l.length >= 50, link: ds.url || undefined }
    } catch (e) { return nErr(e) }
  },
}
/** What a formula or rollup gives, seen from its values. */
function kindOf(rows: Rec[], id: string): PropType { const v = rows.map((r) => r.v[id]).filter((x) => x != null && x !== ''); return !v.length ? 'text' : v.every((x) => typeof x === 'number') ? 'number' : v.every((x) => typeof x === 'boolean') ? 'checkbox' : v.every((x) => (typeof x === 'object' && !Array.isArray(x)) || (typeof x === 'string' && /^\d{4}-\d\d-\d\dT/.test(x))) ? 'date' : 'text' }

/* ---------- our own programs ---------- */
const at = (k: 'SPRINT' | 'TASKS', shown = false) => (((shown && process.env[k + '_PUBLIC_URL']) || process.env[k + '_URL'] || '') as string).replace(/\/$/, '')
export const have = (k: string) => (k === 'sprint' ? !!at('SPRINT') : k === 'tasks' ? !!at('TASKS') : true)
const SCOLS = ['key', 'type', 'summary', 'status', 'priority', 'assignee', 'reporter', 'points', 'sprint', 'release', 'component', 'labels', 'parent', 'start', 'due', 'estimate', 'spent', 'resolution', 'team', 'project', 'created', 'updated', 'resolved']
export const sprint: Source = {
  clean: (c, k) => ({ conf: { query: String(c.query || '').trim().slice(0, 4000) }, key: token(k) }),
  read: async (a): Promise<Haul> => {
    if (!have('sprint')) throw new FeedErr('feed_off')
    const r = await ask(`${at('SPRINT')}/api/export.csv?${new URLSearchParams({ jql: a.conf.query || '', cols: SCOLS.join(',') })}`, { inside: true, headers: { authorization: 'Bearer ' + (a.key.token || '') } }).catch((e: any) => { throw e.code === 'feed_refused' ? new FeedErr('jira_query', { detail: e.detail }) : e })
    const [head = [], ...l] = readCsv(decodeText(r.body)), low = head.map((h) => h.toLowerCase())
    if (!low.includes('key')) throw new FeedErr('feed_format')
    const rows = l.map((q): Rec => { const v = Object.fromEntries(SCOLS.map((c) => [c, q[low.indexOf(c)] ?? ''])) as Record<string, Raw>; v.labels = String(v.labels || '').split(/\s+/).filter(Boolean); v.link = `${at('SPRINT', true)}/#/i/${v.key}`; return { key: String(v.key), v, at: Date.parse(String(v.updated)) || undefined } })
    const f = (key: string, ar: string, en: string, type: PropType, more: Partial<Field> = {}): Field => ({ key, name: [ar, en], type, ...more })
    return {
      title: 'DigiTell Sprint', all: l.length < 5000, cut: l.length >= 5000, rows, link: at('SPRINT', true) || undefined,
      fields: [f('summary', 'المهمة', 'Task', 'title'), f('key', 'الكود', 'Key', 'text'), f('status', 'الحالة', 'Status', 'status', { can: ['status', 'select'] }), f('assignee', 'المسؤول', 'Assignee', 'select', { can: ONE }), f('priority', 'الأولوية', 'Priority', 'select', { can: PICK }), f('type', 'النوع', 'Type', 'select', { can: PICK }), f('sprint', 'السبرنت', 'Sprint', 'select', { can: PICK }), f('points', 'النقاط', 'Points', 'number'),
        f('due', 'الميعاد', 'Due', 'date'), f('project', 'المشروع', 'Project', 'select', { can: PICK }), f('link', 'اللينك', 'Link', 'url'), f('start', 'البداية', 'Start', 'date', { low: true }), f('labels', 'العلامات', 'Labels', 'multi', { can: ['multi', 'text'], low: true }), f('parent', 'تابعة لـ', 'Parent', 'text', { low: true }), f('team', 'الفريق', 'Team', 'select', { can: PICK, low: true }), f('release', 'الإصدار', 'Release', 'multi', { can: ['multi', 'text'], low: true }),
        f('component', 'الجزء', 'Component', 'multi', { can: ['multi', 'text'], off: true }), f('reporter', 'كتبها', 'Reporter', 'select', { can: ONE, low: true }), f('estimate', 'التقدير بالدقايق', 'Estimate (minutes)', 'number', { off: true }), f('spent', 'الوقت الفعلي بالدقايق', 'Spent (minutes)', 'number', { off: true }), f('resolution', 'النتيجة', 'Resolution', 'select', { off: true }), f('created', 'اتفتحت', 'Created', 'date', { low: true }), f('updated', 'آخر تحديث', 'Updated', 'date', { low: true }), f('resolved', 'خلصت يوم', 'Resolved', 'date', { off: true })],
    }
  },
}
const TNAMES: Record<string, [string, string]> = { title: ['المهمة', 'Task'], name: ['المهمة', 'Task'], assignee: ['المسؤول', 'Assignee'], assignees: ['المسؤولين', 'Assignees'], project: ['المشروع', 'Project'], projects: ['المشاريع', 'Projects'], section: ['القسم', 'Section'], status: ['الحالة', 'Status'], client: ['العميل', 'Client'], importance: ['الأهمية', 'Importance'], due_on: ['الميعاد', 'Due'], start_on: ['البداية', 'Start'], estimated: ['الوقت المتوقع', 'Estimated'], description: ['الوصف', 'Description'], created_at: ['اتعملت', 'Created'], completed: ['خلصت', 'Done'], completed_at: ['خلصت يوم', 'Done on'], url: ['اللينك', 'Link'], id: ['الرقم', 'Number'], team: ['الفريق', 'Team'], tags: ['العلامات', 'Labels'] }
/** A few tasks are not enough to see that these repeat, so it is said here. */
const TKINDS: Record<string, PropType> = { status: 'status', assignee: 'select', project: 'select', section: 'select', client: 'select', team: 'select', importance: 'select' }
export const tasks: Source = {
  clean: (c, k) => ({ conf: { query: String(c.query || '').trim().slice(0, 500) }, key: token(k) }),
  read: async (a): Promise<Haul> => {
    if (!have('tasks')) throw new FeedErr('feed_off')
    const key = a.key.token || users.get(a.uid)?.prefs?.tasksKey
    if (!key) throw new FeedErr('feed_auth')
    const { j } = await askJson(`${at('TASKS')}/api/v1/search_tasks?${new URLSearchParams({ query: a.conf.query || '', limit: a.peek ? '50' : '1000' })}`, { inside: true, headers: { authorization: 'Bearer ' + key } })
    const l = listIn(j)
    if (!l) throw new FeedErr('feed_format')
    if (!l.length) throw new FeedErr('feed_empty')
    const h = fromList({ ...a, conf: { id: l.every((x) => x?.id != null) ? 'id' : '' } }, l.map((x) => ({ ...x, url: x.url || `${at('TASKS', true)}/#/t/${x.id}` })), 'DigiTell Tasks', { link: at('TASKS', true) || undefined })
    for (const f of h.fields) { if (TNAMES[f.key]) f.name = TNAMES[f.key]; if (TKINDS[f.key] && f.type === 'text') f.type = TKINDS[f.key]; if (f.key === 'id') f.low = true }
    // The search gives a limited number, so a task that is not in the answer may still be there.
    return { ...h, all: l.length < 1000, ordered: false }
  },
}
