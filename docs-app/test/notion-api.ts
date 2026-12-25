// A stand-in for Notion's API, built from the shapes in Notion's own documentation, to test the direct import.
import http from 'node:http'
import { PNG } from './notion-sample.ts'

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const rt = (t: string, a: any = {}, href: string | null = null) => ({ type: 'text', text: { content: t, link: href ? { url: href } : null }, annotations: { bold: false, italic: false, strikethrough: false, underline: false, code: false, color: 'default', ...a }, plain_text: t, href })
const blk = (n: number, type: string, v: any, kids = false) => ({ object: 'block', id: id(n), type, has_children: kids, in_trash: false, [type]: v })
const user = (n: number, name: string, email: string) => ({ object: 'user', id: id(n), type: 'person', name, avatar_url: null, person: { email } })
export const U1 = user(901, 'Dana R.', 'dana@example.com'), U2 = user(902, 'Not Here', 'nothere@example.com')
const base = (n: number, parent: any, extra: any = {}) => ({ object: 'page', id: id(n), created_time: '2026-11-02T08:00:00.000Z', last_edited_time: '2026-12-01T09:30:00.000Z', created_by: { object: 'user', id: U1.id }, last_edited_by: { object: 'user', id: U1.id }, cover: null, icon: null, parent, in_trash: false, is_locked: false, url: `https://www.notion.so/x-${id(n).replace(/-/g, '')}`, properties: {}, ...extra })
const title = (t: string) => ({ id: 'title', type: 'title', title: [rt(t)] })

export const stats = { calls: 0, limited: 0 }
export function notionApi(port: number): Promise<http.Server> {
  const B = `http://127.0.0.1:${port}`
  const HOME = 1, PROJ = 10, PROJ_DS = 11, TASK = 20, TASK_DS = 21, LINK = 30
  const pages: Record<string, any> = {
    [id(HOME)]: base(HOME, { type: 'workspace', workspace: true }, { icon: { type: 'emoji', emoji: '🚀' }, cover: { type: 'external', external: { url: 'https://www.notion.so/images/page-cover/gradients_8.png' } }, properties: { title: title('Product hub') } }),
    [id(2)]: base(2, { type: 'page_id', page_id: id(HOME) }, { icon: { type: 'icon', icon: { name: 'book', color: 'blue' } }, properties: { title: title('Handbook') } }),
    [id(101)]: base(101, { type: 'data_source_id', data_source_id: id(PROJ_DS), database_id: id(PROJ) }, { properties: {
      Name: title('Website redesign'), Status: { id: 'st', type: 'status', status: { id: 's2', name: 'In progress', color: 'blue' } }, Dates: { id: 'dt', type: 'date', date: { start: '2027-01-11', end: '2027-01-25', time_zone: null } }, Owner: { id: 'ow', type: 'people', people: [U1, U2] },
      Tasks: { id: 'tk', type: 'relation', has_more: false, relation: [{ id: id(201) }, { id: id(202) }] }, Budget: { id: 'bd', type: 'number', number: 12000 }, Files: { id: 'fl', type: 'files', files: [{ name: 'brief.png', type: 'file', file: { url: `${B}/f/brief.png?sig=1`, expiry_time: '2027-01-01T00:00:00.000Z' } }] }, Done: { id: 'dn', type: 'rollup', rollup: { type: 'number', number: 1, function: 'percent_checked' } }, Late: { id: 'lt', type: 'formula', formula: { type: 'boolean', boolean: false } }, ID: { id: 'no', type: 'unique_id', unique_id: { number: 7, prefix: 'PRJ' } }, Tags: { id: 'tg', type: 'multi_select', multi_select: [{ id: 't1', name: 'Web', color: 'green' }] },
    } }),
    [id(102)]: base(102, { type: 'data_source_id', data_source_id: id(PROJ_DS), database_id: id(PROJ) }, { properties: { Name: title('Mobile app'), Status: { id: 'st', type: 'status', status: { id: 's1', name: 'Not started', color: 'default' } }, Dates: { id: 'dt', type: 'date', date: { start: '2027-02-02T10:00:00.000+03:00', end: null, time_zone: null } }, Owner: { id: 'ow', type: 'people', people: [] }, Tasks: { id: 'tk', type: 'relation', has_more: true, relation: [] }, ID: { id: 'no', type: 'unique_id', unique_id: { number: 8, prefix: 'PRJ' } } } }),
    [id(103)]: base(103, { type: 'data_source_id', data_source_id: id(PROJ_DS), database_id: id(PROJ) }, { properties: { Name: title('New project'), Status: { id: 'st', type: 'status', status: { id: 's1', name: 'Not started', color: 'default' } } } }),
    [id(201)]: base(201, { type: 'data_source_id', data_source_id: id(TASK_DS), database_id: id(TASK) }, { properties: { Task: title('Write copy'), Done: { id: 'ok', type: 'checkbox', checkbox: true }, Project: { id: 'pj', type: 'relation', has_more: false, relation: [{ id: id(101) }] } } }),
    [id(202)]: base(202, { type: 'data_source_id', data_source_id: id(TASK_DS), database_id: id(TASK) }, { properties: { Task: title('Pick colours'), Done: { id: 'ok', type: 'checkbox', checkbox: false }, Project: { id: 'pj', type: 'relation', has_more: false, relation: [{ id: id(101) }] } } }),
    [id(203)]: base(203, { type: 'data_source_id', data_source_id: id(TASK_DS), database_id: id(TASK) }, { properties: { Task: title('Fix login'), Done: { id: 'ok', type: 'checkbox', checkbox: false }, Project: { id: 'pj', type: 'relation', has_more: false, relation: [{ id: id(102) }] } } }),
  }
  const kids: Record<string, any[]> = {
    [id(HOME)]: [
      blk(300, 'heading_1', { rich_text: [rt('Welcome')], color: 'default', is_toggleable: true }, true), blk(301, 'paragraph', { rich_text: [rt('Read '), rt('this', { bold: true, color: 'red' }), { type: 'mention', mention: { type: 'page', page: { id: id(2) } }, annotations: {}, plain_text: 'Handbook', href: null }, rt(' by '), { type: 'mention', mention: { type: 'date', date: { start: '2027-01-11', end: null } }, annotations: {}, plain_text: '2027-01-11', href: null }, { type: 'equation', equation: { expression: 'x^2' }, annotations: {}, plain_text: 'x^2', href: null }], color: 'default' }),
      blk(302, 'callout', { rich_text: [rt('Mind this')], icon: { type: 'emoji', emoji: '💡' }, color: 'yellow_background' }, true), blk(303, 'column_list', {}, true), blk(304, 'to_do', { rich_text: [rt('Ship it')], checked: true, color: 'default' }), blk(305, 'code', { rich_text: [rt('let a = 1')], language: 'javascript', caption: [] }),
      blk(306, 'image', { type: 'file', file: { url: `${B}/f/pic.png?sig=2`, expiry_time: '2027-01-01T00:00:00.000Z' }, caption: [rt('The look')] }), blk(307, 'video', { type: 'external', external: { url: 'https://www.youtube.com/watch?v=abc' }, caption: [] }), blk(308, 'table', { table_width: 2, has_column_header: true, has_row_header: false }, true), blk(309, 'synced_block', { synced_from: null }, true),
      { ...blk(2, 'child_page', { title: 'Handbook' }, true) }, blk(PROJ, 'child_database', { title: 'Projects' }), blk(TASK, 'child_database', { title: 'Tasks' }), blk(310, 'template', { rich_text: [rt('Add a section')] }, true), blk(311, 'unsupported', { block_type: 'button' }), blk(312, 'tab', {}, true), blk(313, 'bookmark', { url: 'https://example.com', caption: [] }), blk(314, 'divider', {}),
    ],
    [id(300)]: [blk(320, 'paragraph', { rich_text: [rt('Hidden until opened')], color: 'default' })],
    [id(302)]: [blk(321, 'bulleted_list_item', { rich_text: [rt('One more thing')], color: 'default' })],
    [id(303)]: [blk(322, 'column', { width_ratio: 0.25 }, true), blk(323, 'column', { width_ratio: 0.75 }, true)],
    [id(322)]: [blk(324, 'paragraph', { rich_text: [rt('Left')], color: 'default' })], [id(323)]: [blk(325, 'quote', { rich_text: [rt('Right')], color: 'default' })],
    [id(308)]: [blk(326, 'table_row', { cells: [[rt('A')], [rt('B')]] }), blk(327, 'table_row', { cells: [[rt('1')], [rt('2')]] })],
    [id(309)]: [blk(328, 'paragraph', { rich_text: [rt('Same everywhere')], color: 'default' })],
    [id(310)]: [blk(329, 'heading_2', { rich_text: [rt('New section')], color: 'default', is_toggleable: false })],
    [id(312)]: [blk(330, 'paragraph', { rich_text: [rt('First tab')], icon: null, color: 'default' }, true), blk(331, 'paragraph', { rich_text: [rt('Second tab')], icon: null, color: 'default' }, true)],
    [id(330)]: [blk(332, 'paragraph', { rich_text: [rt('In the first')], color: 'default' })], [id(331)]: [blk(333, 'paragraph', { rich_text: [rt('In the second')], color: 'default' })],
    [id(2)]: [blk(340, 'synced_block', { synced_from: { type: 'block_id', block_id: id(309) } }, true), blk(LINK, 'child_database', { title: 'My tasks' }), blk(341, 'paragraph', { rich_text: [rt('See '), rt('the redesign', {}, `/${id(101).replace(/-/g, '')}`)], color: 'default' })],
    [id(340)]: [blk(328, 'paragraph', { rich_text: [rt('Same everywhere')], color: 'default' })],
    [id(101)]: [blk(350, 'paragraph', { rich_text: [rt('Faster and clearer.')], color: 'default' })],
    [id(103)]: [blk(351, 'heading_2', { rich_text: [rt('Goal')], color: 'default', is_toggleable: false }), blk(352, 'to_do', { rich_text: [rt('Agree on the brief')], checked: false, color: 'default' })],
  }
  const db = (n: number, name: string, ds: number[], extra: any = {}) => ({ object: 'database', id: id(n), title: [rt(name)], description: [], icon: null, cover: null, parent: { type: 'page_id', page_id: id(HOME) }, is_inline: true, in_trash: false, data_sources: ds.map((x) => ({ id: id(x), name })), created_time: '2026-11-02T08:00:00.000Z', last_edited_time: '2026-12-01T09:30:00.000Z', ...extra })
  const dbs: Record<string, any> = { [id(PROJ)]: db(PROJ, 'Projects', [PROJ_DS], { is_inline: false, icon: { type: 'emoji', emoji: '🎯' } }), [id(TASK)]: db(TASK, 'Tasks', [TASK_DS]), [id(LINK)]: db(LINK, 'My tasks', [TASK_DS], { parent: { type: 'page_id', page_id: id(2) } }) }
  const P = (i: string, type: string, v: any = {}) => ({ id: i, type, [type]: v, description: null })
  const sources: Record<string, any> = {
    [id(PROJ_DS)]: { object: 'data_source', id: id(PROJ_DS), title: [rt('Projects')], parent: { type: 'database_id', database_id: id(PROJ) }, database_parent: { type: 'page_id', page_id: id(HOME) }, in_trash: false, last_edited_time: '2026-12-01T09:30:00.000Z', properties: {
      Tasks: P('tk', 'relation', { data_source_id: id(TASK_DS), database_id: id(TASK), type: 'dual_property', dual_property: { synced_property_id: 'pj', synced_property_name: 'Project' } }), Name: P('title', 'title'),
      Status: P('st', 'status', { options: [{ id: 's1', name: 'Not started', color: 'default' }, { id: 's2', name: 'In progress', color: 'blue' }, { id: 's3', name: 'Shipped', color: 'green' }], groups: [{ id: 'g1', name: 'To-do', color: 'gray', option_ids: ['s1'] }, { id: 'g2', name: 'In progress', color: 'blue', option_ids: ['s2'] }, { id: 'g3', name: 'Complete', color: 'green', option_ids: ['s3'] }] }),
      Dates: P('dt', 'date'), Owner: P('ow', 'people'), Budget: P('bd', 'number', { format: 'dollar' }), Files: P('fl', 'files'), Tags: P('tg', 'multi_select', { options: [{ id: 't1', name: 'Web', color: 'green' }] }), ID: P('no', 'unique_id', { prefix: 'PRJ' }),
      Done: P('dn', 'rollup', { relation_property_id: 'tk', relation_property_name: 'Tasks', rollup_property_id: 'ok', rollup_property_name: 'Done', function: 'percent_checked' }), Late: P('lt', 'formula', { expression: 'and({{notion:block_property:dt:00000000-0000-0000-0000-000000000000:0}} < now(), prop("Status") != "Shipped")' }),
    } },
    [id(TASK_DS)]: { object: 'data_source', id: id(TASK_DS), title: [rt('Tasks')], parent: { type: 'database_id', database_id: id(TASK) }, database_parent: { type: 'page_id', page_id: id(HOME) }, in_trash: false, last_edited_time: '2026-12-01T09:30:00.000Z', properties: { Task: P('title', 'title'), Done: P('ok', 'checkbox'), Project: P('pj', 'relation', { data_source_id: id(PROJ_DS), database_id: id(PROJ), type: 'dual_property', dual_property: { synced_property_id: 'tk', synced_property_name: 'Tasks' } }) } },
  }
  const V = (n: number, dbn: number, ds: number, type: string, name: string, configuration: any = {}, extra: any = {}) => ({ object: 'view', id: id(n), type, name, icon: null, data_source_id: id(ds), database_id: id(dbn), filter: null, sorts: [], quick_filters: null, configuration: { type, ...configuration }, dashboard_view_id: null, ...extra })
  const views: any[] = [
    V(401, PROJ, PROJ_DS, 'table', 'All', { properties: [{ property_id: 'title', visible: true, width: 320 }, { property_id: 'st', visible: true, width: 150 }, { property_id: 'bd', visible: false }], wrap_cells: true, frozen_column_index: 0 }, { sorts: [{ property: 'Dates', direction: 'descending' }] }),
    V(402, PROJ, PROJ_DS, 'board', 'By status', { group_by: { type: 'status', property_id: 'st', group_by: 'option', sort: { type: 'manual' }, hide_empty_groups: true }, cover: { type: 'page_cover' }, cover_size: 'small', properties: [{ property_id: 'dt', visible: true }] }, { filter: { and: [{ property: 'Status', status: { does_not_equal: 'Shipped' } }, { or: [{ property: 'Dates', date: { this_month: {} } }, { property: 'Budget', number: { greater_than: 500 } }] }] } }),
    V(403, PROJ, PROJ_DS, 'timeline', 'Roadmap', { date_property_id: 'dt', preference: { zoom_level: 'quarter' }, show_table: true }),
    V(404, PROJ, PROJ_DS, 'dashboard', 'Numbers', { rows: [{ id: 'r1', height: 300, widgets: [{ id: 'w1', view_id: id(405), width: 6, row_index: 0 }, { id: 'w2', view_id: id(406), width: 6, row_index: 0 }] }] }),
    V(405, PROJ, PROJ_DS, 'chart', 'Per status', { chart_type: 'donut', x_axis: { type: 'status', property_id: 'st', group_by: 'option' }, y_axis: { aggregator: 'count' }, legend_position: 'side' }, { dashboard_view_id: id(404) }),
    V(406, PROJ, PROJ_DS, 'chart', 'Money', { chart_type: 'number', value: { aggregator: 'sum', property_id: 'bd' } }, { dashboard_view_id: id(404) }),
    V(411, TASK, TASK_DS, 'table', 'Tasks'), V(421, LINK, TASK_DS, 'list', 'Open ones', {}, { filter: { property: 'Done', checkbox: { equals: false } } }),
  ]
  const part = (l: any[], cur: string | null, n = 100) => { const i = cur ? +cur : 0, m = Math.min(n, 2); return { object: 'list', results: l.slice(i, i + m), has_more: i + m < l.length, next_cursor: i + m < l.length ? String(i + m) : null } }
  const s = http.createServer(async (q, r) => {
    const u = new URL(q.url!, B)
    if (u.pathname.startsWith('/f/')) { r.writeHead(200, { 'content-type': 'image/png' }); r.end(PNG); return }
    stats.calls++
    const say = (c: number, j: any, h: any = {}) => { r.writeHead(c, { 'content-type': 'application/json', ...h }); r.end(JSON.stringify(j)) }
    if (q.headers.authorization !== 'Bearer ntn_made_up_key_for_tests_0001') return say(401, { object: 'error', status: 401, code: 'unauthorized', message: 'API token is invalid.' })
    if (!q.headers['notion-version']) return say(400, { code: 'missing_version' })
    if (stats.calls === 9) { stats.limited++; return say(429, { object: 'error', status: 429, code: 'rate_limited', additional_data: { retry_after: 0.3 } }) }
    let body = ''
    for await (const c of q) body += c
    const b = body ? JSON.parse(body) : {}, cur = u.searchParams.get('start_cursor') || b.start_cursor || null, p = u.pathname.replace(/^\/v1/, ''), m = /^\/(\w+)\/([0-9a-f-]+)(?:\/(\w+))?(?:\/(.+))?$/.exec(p)
    const dash = (x: string) => (x.includes('-') ? x : `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`)
    if (p === '/users/me') return say(200, { object: 'user', id: id(999), type: 'bot', name: 'Import', bot: { workspace_name: 'Acme' } })
    if (p === '/users') return say(200, part([U1, U2], cur))
    if (p === '/search') return say(200, part([...Object.values(pages).filter((x) => x.parent.type !== 'x'), ...Object.values(sources)], cur))
    if (p === '/views') return say(200, part(views.filter((v) => v.database_id === dash(u.searchParams.get('database_id') || '')).map((v) => ({ object: 'view', id: v.id })), cur))
    if (!m) return say(404, { code: 'object_not_found' })
    const i = dash(m[2])
    if (m[1] === 'views') return say(200, views.find((v) => v.id === i))
    if (m[1] === 'pages' && m[3] === 'properties') return say(200, part([{ object: 'property_item', type: 'relation', relation: { id: id(203) } }], cur))
    if (m[1] === 'pages') return pages[i] ? say(200, pages[i]) : say(404, { code: 'object_not_found' })
    if (m[1] === 'blocks' && m[3] === 'children') return say(200, part(kids[i] || [], cur))
    if (m[1] === 'databases') return dbs[i] ? say(200, dbs[i]) : say(404, { code: 'object_not_found' })
    if (m[1] === 'data_sources' && m[3] === 'query') return say(200, part(Object.values(pages).filter((x) => x.parent.data_source_id === i && x.id !== id(103)), cur))
    if (m[1] === 'data_sources' && m[3] === 'templates') { const t = i === id(PROJ_DS) ? [{ id: id(103), name: 'New project', is_default: true }] : []; return say(200, { object: 'list', templates: t, has_more: false, next_cursor: null }) }
    if (m[1] === 'data_sources') return sources[i] ? say(200, sources[i]) : say(404, { code: 'object_not_found' })
    say(404, { code: 'object_not_found' })
  })
  return new Promise((ok) => s.listen(port, '127.0.0.1', () => ok(s)))
}
