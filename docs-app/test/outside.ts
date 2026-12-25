// Stand-ins for the places a synced table reads from, built from each service's own documentation. They refuse what the real ones refuse.
import http from 'node:http'

export const KEYS = { github: 'github_pat_made_up_1', jira: 'jira_made_up_1', sprint: 'sprint_made_up_1', tasks: 'tasks_made_up_1', list: 'list_made_up_1' }
export interface Say { code?: number; type?: string; body?: string; head?: Record<string, string> }
/** What each address answers now. Tests change these between readings. */
export const world = {
  files: {} as Record<string, Say | string>,
  issues: [] as any[], jira: [] as any[], tasks: [] as any[], sprint: '' as string, list: [] as any[],
  asked: [] as { path: string; auth?: string; body?: any }[],
  down: '' as string,
}
export const issue = (n: number, title: string, more: any = {}) => ({
  id: 1000 + n, number: n, title, state: 'open', state_reason: null, draft: undefined, labels: [], assignees: [], user: { login: 'dana' }, milestone: null, comments: 0, created_at: '2026-12-01T08:00:00Z', updated_at: '2026-12-10T08:00:00Z', closed_at: null, html_url: `https://github.com/acme/app/issues/${n}`, body: null, repository_url: 'x', ...more,
})
export const jiraIssue = (n: number, summary: string, more: any = {}) => ({
  id: String(10000 + n), key: `APP-${n}`, self: 'x', fields: {
    summary, status: { name: 'To Do', statusCategory: { key: 'new', colorName: 'blue-gray' } }, issuetype: { name: 'Task' }, priority: { name: 'Medium' }, assignee: null, reporter: { displayName: 'Dana R.', emailAddress: 'dana@example.com' }, labels: [], created: '2026-12-01T10:00:00.000+0300', updated: '2026-12-10T10:00:00.000+0300', duedate: null, resolutiondate: null, project: { key: 'APP', name: 'Mobile app' }, components: [], fixVersions: [], customfield_10020: null, customfield_10016: null, customfield_10050: null, ...more,
  },
})
const FIELDS = [
  { id: 'summary', name: 'Summary', custom: false, schema: { type: 'string', system: 'summary' } }, { id: 'customfield_10020', name: 'Sprint', custom: true, schema: { type: 'array', items: 'json', custom: 'com.pyxis.greenhopper.jira:gh-sprint', customId: 10020 } },
  { id: 'customfield_10016', name: 'Story Points', custom: true, schema: { type: 'number', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float', customId: 10016 } }, { id: 'customfield_10050', name: 'Client', custom: true, schema: { type: 'option', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:select', customId: 10050 } },
  { id: 'customfield_10019', name: 'Rank', custom: true, schema: { type: 'any', custom: 'com.pyxis.greenhopper.jira:gh-lexo-rank', customId: 10019 } },
]
export function outside(port: number): Promise<http.Server> {
  const base = `http://127.0.0.1:${port}`
  const s = http.createServer(async (q, r) => {
    const u = new URL(q.url!, base), p = u.pathname, h = q.headers, auth = h.authorization as string | undefined
    let raw = ''
    for await (const c of q) raw += c
    const body = raw ? JSON.parse(raw) : undefined
    world.asked.push({ path: p + u.search, ...(auth ? { auth } : {}), ...(body ? { body } : {}) })
    const say = (code: number, j: any, head: any = {}) => { r.writeHead(code, { 'content-type': 'application/json', ...head }); r.end(JSON.stringify(j)) }
    if (world.down && p.startsWith(world.down)) { r.writeHead(503); return r.end('down') }

    if (p.startsWith('/gh/')) {
      if (!h['user-agent']) return say(403, { message: 'Request forbidden by administrative rules.' })
      if (auth && auth !== 'Bearer ' + KEYS.github) return say(401, { message: 'Bad credentials' })
      if (p === '/gh/user/repos') return auth ? say(200, [{ full_name: 'acme/app', private: false, has_issues: true }, { full_name: 'acme/secret', private: true, has_issues: true }]) : say(401, { message: 'Requires authentication' })
      const m = /^\/gh\/repos\/([^/]+\/[^/]+)\/issues$/.exec(p)
      if (!m || !['acme/app', 'acme/secret'].includes(m[1]) || (m[1] === 'acme/secret' && !auth)) return say(404, { message: 'Not Found' })
      const since = u.searchParams.get('since'), n = Number(u.searchParams.get('page') || 1), size = 2
      if (since && !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(since)) return say(422, { message: 'Validation Failed' })
      const l = (m[1] === 'acme/app' ? world.issues : []).filter((x) => !since || x.updated_at >= since).sort((x, y) => y.updated_at.localeCompare(x.updated_at)), more = n * size < l.length
      const next = new URL(u); next.searchParams.set('page', String(n + 1))
      return say(200, l.slice((n - 1) * size, n * size), more ? { link: `<${next}>; rel="next", <${next}>; rel="last"` } : {})
    }

    if (p.startsWith('/jira/')) {
      if (auth !== 'Basic ' + Buffer.from('dana@example.com:' + KEYS.jira).toString('base64')) return say(401, { errorMessages: ['Client must be authenticated to access this resource.'] })
      if (p === '/jira/rest/api/3/field') return say(200, FIELDS)
      if (p === '/jira/rest/api/3/project/search') return say(200, { isLast: true, values: [{ key: 'APP', name: 'Mobile app' }, { key: 'WEB', name: 'Website' }] })
      if (p === '/jira/rest/api/3/search') return say(410, { errorMessages: ['The requested API has been removed.'] })
      if (p !== '/jira/rest/api/3/search/jql' || q.method !== 'POST') return say(404, {})
      const jql = String(body?.jql || ''), where = jql.replace(/ORDER BY.*$/i, '')
      if (!/project|updated|created|key|assignee/i.test(where)) return say(400, { errorMessages: ['Unbounded JQL queries are not allowed here.'] })
      if (/nonsense/.test(jql)) return say(400, { errorMessages: ["Field 'nonsense' does not exist or you do not have permission to view it."] })
      if (body.startAt !== undefined || body.maxResults > 5000 || !Array.isArray(body.fields)) return say(400, { errorMessages: ['Invalid request payload.'] })
      const back = /updated >= -(\d+)m/.exec(jql), from = back ? Date.now() - Number(back[1]) * 60000 : 0, size = 2, at = Number(body.nextPageToken || 0)
      const l = world.jira.filter((x) => Date.parse(x.fields.updated.replace(/(\d\d)(\d\d)$/, '$1:$2')) >= from)
      const pick = (x: any) => ({ id: x.id, key: x.key, fields: Object.fromEntries(Object.entries(x.fields).filter(([k]) => body.fields.includes(k))) })
      return say(200, { issues: l.slice(at, at + size).map(pick), ...(at + size < l.length ? { nextPageToken: String(at + size) } : { isLast: true }) })
    }

    if (p === '/sprint/api/export.csv') {
      if (auth !== 'Bearer ' + KEYS.sprint) return say(401, { error: 'sign in' })
      if (/nonsense/.test(u.searchParams.get('jql') || '')) return say(400, { error: 'No field called nonsense' })
      r.writeHead(200, { 'content-type': 'text/csv; charset=utf-8' })
      return r.end('\ufeff' + world.sprint)
    }
    if (p.startsWith('/tasks/api/v1/')) {
      if (auth !== 'Bearer ' + KEYS.tasks) return say(401, { error: 'token' })
      const words = (u.searchParams.get('query') || '').toLowerCase(), l = world.tasks.filter((x) => x.title.toLowerCase().includes(words))
      if (p.endsWith('/search_tasks')) return say(200, { tasks: l, total: l.length })
      if (p.endsWith('/get_task')) { const t = world.tasks.find((x) => String(x.id) === u.searchParams.get('id')); return t ? say(200, t) : say(404, { error: 'not_found' }) }
      if (p.endsWith('/create_task') && q.method === 'POST') {
        if (!body?.title) return say(400, { error: 'title is required' })
        if (/nobody/i.test(body.assignee || '')) return say(400, { error: 'No person called ' + body.assignee })
        const t = { id: 900 + world.tasks.length, title: body.title, assignee: body.assignee || null, due_on: body.due_on || null, description: body.description || '', completed: false }
        world.tasks.push(t); return say(200, t)
      }
    }
    if (p === '/list') {
      if (h['x-api-key'] !== KEYS.list) return say(403, { message: 'no key' })
      const n = Number(u.searchParams.get('page') || 1), size = 3
      return say(200, { meta: { total: world.list.length }, data: world.list.slice((n - 1) * size, n * size), next: n * size < world.list.length ? `/list?page=${n + 1}` : null })
    }
    const f = world.files[p]
    if (f === undefined) { r.writeHead(404); return r.end('not here') }
    const x: Say = typeof f === 'string' ? { body: f } : f
    r.writeHead(x.code || 200, { 'content-type': x.type || 'text/csv; charset=utf-8', ...x.head })
    r.end(x.body || '')
  })
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok(s)))
}
