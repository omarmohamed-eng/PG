// A small made-up workspace, written out the way Notion's own exports look, to test importing.
import fs from 'node:fs'
import { ZipOut } from '../server/zip.ts'

const ID = { home: '1a2b3c4d5e6f70819203a4b5c6d7e8f0', projects: '2b3c4d5e6f70819203a4b5c6d7e8f01a', web: '3c4d5e6f70819203a4b5c6d7e8f01a2b', app: '4d5e6f70819203a4b5c6d7e8f01a2b3c', tasks: '5e6f70819203a4b5c6d7e8f01a2b3c4d', t1: '6f70819203a4b5c6d7e8f01a2b3c4d5e', t2: '70819203a4b5c6d7e8f01a2b3c4d5e6f', t3: '819203a4b5c6d7e8f01a2b3c4d5e6f70', notes: '9203a4b5c6d7e8f01a2b3c4d5e6f7081', sub: 'a4b5c6d7e8f01a2b3c4d5e6f70819203' }
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const enc = (s: string) => s.split('/').map(encodeURIComponent).join('/')
const dash = (h: string) => `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
const svg = (c: string) => `<span class="icon property-icon"><svg role="graphics-symbol" viewBox="0 0 16 16" style="width:14px" class="${c}"><path d="M0 0"></path></svg></span>`
const page = (id: string, title: string, body: string, o: { icon?: string; cover?: string; props?: string; font?: string } = {}) => `<html><head><meta http-equiv="Content-Type" content="text/html; charset=utf-8"/><title>${title}</title><style>/* cspell:disable-file */ html { -webkit-print-color-adjust: exact; }</style></head><body><article id="${dash(id)}" class="page ${o.font || 'sans'}"><header>${o.cover || ''}${o.icon ? `<div class="page-header-icon undefined">${o.icon}</div>` : ''}<h1 class="page-title">${title}</h1><p class="page-description"></p>${o.props || ''}</header><div class="page-body">${body}</div></article><span class="sans" style="font-size:14px;padding-top:2em"></span></body></html>`
const st = (c: string, t: string) => `<span class="status-value select-value-color-${c}"><div class="status-dot status-dot-color-${c}"></div>${t}</span>`
const sel = (c: string, t: string) => `<span class="selected-value select-value-color-${c}">${t}</span>`
const who = (n: string) => `<span class="user"><img src="https://example.com/${encodeURIComponent(n)}.png" class="icon user-icon"/>${n}</span>`
const row = (t: string, k: string, v: string) => `<tr class="property-row property-row-${t}"><th>${svg('types' + t[0].toUpperCase() + t.slice(1))}${k}</th><td>${v}</td></tr>`

export function htmlFiles(): Record<string, string | Buffer> {
  const H = `Team Home ${ID.home}`, P = `${H}/Projects ${ID.projects}`, T = `${H}/Tasks ${ID.tasks}`
  const web = `${P}/Website redesign ${ID.web}`, app = `${P}/Mobile app ${ID.app}`
  const t1 = `${T}/Write copy ${ID.t1}`, t2 = `${T}/Pick colours ${ID.t2}`, t3 = `${T}/Fix login ${ID.t3}`
  const rel = (from: string, to: string) => enc('../'.repeat(from.split('/').length - 1) + to + '.html')
  const taskHead = `<thead><tr><th>${svg('typesTitle')}Name</th><th>${svg('typesCheckbox')}Done</th><th>${svg('typesRelation')}Project</th><th>${svg('typesRelation')}Blocked by</th><th>${svg('typesRelation')}Blocking</th><th>${svg('typesNumber')}Hours</th></tr></thead>`
  const task = (id: string, name: string, path: string, done: boolean, proj: string, by: string, to: string, h: string, from: string) => `<tr id="${dash(id)}"><td class="cell-title"><a href="${rel(from, path)}">${name}</a></td><td class="cell-d"><div class="checkbox checkbox-${done ? 'on' : 'off'}"></div></td><td class="cell-p">${proj}</td><td>${by}</td><td>${to}</td><td class="cell-h">${h}</td></tr>`
  const a = (from: string, to: string, t: string) => `<a href="${rel(from, to)}"><span class="icon">🎯</span> ${t}</a>`
  const tasksIn = (from: string) => `<table class="collection-content">${taskHead}<tbody>${task(ID.t1, 'Write copy', t1, true, a(from, web, 'Website redesign'), '', a(from, t2, 'Pick colours'), '3.5', from)}${task(ID.t2, 'Pick colours', t2, false, a(from, web, 'Website redesign'), a(from, t1, 'Write copy'), '', '2', from)}${task(ID.t3, 'Fix login', t3, false, a(from, app, 'Mobile app'), '', '', '', from)}</tbody></table>`
  const props = (name: string, r: string) => `<table class="properties"><tbody>${r}</tbody></table>${name ? '' : ''}`
  return {
    'index.html': '<html><head><title>Export</title></head><body><h1>Export</h1><ul><li><a href="x">Team Home</a></li></ul></body></html>',
    [`${H}.html`]: page(ID.home, 'Team Home', `
      <figure class="block-color-gray_background callout" style="white-space:pre-wrap;display:flex" id="c1"><div style="font-size:1.5em"><span class="icon">👋</span></div><div style="width:100%"><p id="c2">Welcome <strong>everyone</strong></p></div></figure>
      <div id="cl" class="column-list"><div style="width:33.33%" class="column"><h2 id="h2">Quick links</h2><figure class="link-to-page" id="n1"><a href="${enc(`${H}/Notes ${ID.notes}.html`)}"><span class="icon">📓</span>Notes</a></figure></div><div style="width:66.66%" class="column"><p>Open <a href="https://www.notion.so/Website-redesign-${ID.web}?pvs=21">the redesign</a> on <time>@January 11, 2027</time> with ${who('Dana Reyes')}</p></div></div>
      <figure class="link-to-page" id="p1"><a href="${enc(`${P}.html`)}"><span class="icon">🎯</span>Projects</a></figure>
      <div class="collection-content" id="tk"><h4 class="collection-title"><span class="icon">✅</span> Tasks</h4>${tasksIn(H)}</div>`, { icon: '<span class="icon">🏠</span>', cover: '<img class="page-cover-image" src="https://www.notion.so/images/page-cover/gradients_8.png" style="object-position:center 40%"/>' }),
    [`${P}.html`]: page(ID.projects, 'Projects', `<table class="collection-content"><thead><tr><th>${svg('typesTitle')}Project name</th><th>${svg('typesStatus')}Status</th><th>${svg('typesSelect')}Priority</th><th>${svg('typesDate')}Dates</th><th>${svg('typesPerson')}Owner</th><th>${svg('typesFormula')}Progress</th></tr></thead><tbody>
      <tr id="${dash(ID.web)}"><td class="cell-title"><a href="${rel(P, web)}"><span class="icon">🌐</span>Website redesign</a></td><td>${st('blue', 'In progress')}</td><td>${sel('red', 'High')}</td><td><time>@January 11, 2027 → January 25, 2027</time></td><td>${who('Dana Reyes')}</td><td>50%</td></tr>
      <tr id="${dash(ID.app)}"><td class="cell-title"><a href="${rel(P, app)}">Mobile app</a></td><td>${st('default', 'Not started')}</td><td>${sel('yellow', 'Medium')}</td><td><time>@February 2, 2027 10:00 AM (GMT+3)</time></td><td>${who('Someone Else')}</td><td>0%</td></tr></tbody></table>`, { icon: '<span class="icon">🎯</span>' }),
    [`${web}.html`]: page(ID.web, 'Website redesign', `<h1>Goal</h1><p>Faster and clearer.</p><figure class="image"><a href="${enc(`Website redesign ${ID.web}/shot.png`)}"><img style="width:400px" src="${enc(`Website redesign ${ID.web}/shot.png`)}"/></a><figcaption>Today</figcaption></figure>
      <h2>Its tasks</h2><div class="collection-content" id="lk"><h4 class="collection-title">Tasks of this project</h4><table class="collection-content"><thead><tr><th>${svg('typesTitle')}Name</th><th>${svg('typesCheckbox')}Done</th></tr></thead><tbody><tr id="${dash(ID.t1)}"><td class="cell-title"><a href="${rel(web, t1)}">Write copy</a></td><td><div class="checkbox checkbox-on"></div></td></tr></tbody></table></div>`, {
      icon: '<span class="icon">🌐</span>', props: props('x', row('status', 'Status', st('blue', 'In progress')) + row('select', 'Priority', sel('red', 'High')) + row('date', 'Dates', '<time>@January 11, 2027 → January 25, 2027</time>') + row('person', 'Owner', who('Dana Reyes')) + row('file', 'Brief', `<a href="${enc(`Website redesign ${ID.web}/brief.pdf`)}">brief.pdf</a>`) + row('relation', 'Tasks', a(web, t1, 'Write copy') + '<br/>' + a(web, t2, 'Pick colours')) + row('formula', 'Progress', '50%') + row('url', 'Site', '<a href="https://example.com/site" class="url-value">https://example.com/site</a>') + row('multi_select', 'Tags', sel('pink', 'Design') + sel('green', 'Web'))),
    }),
    [`${web}/shot.png`]: PNG,
    [`${web}/brief.pdf`]: Buffer.from('%PDF-1.4 made up'),
    [`${app}.html`]: page(ID.app, 'Mobile app', '<p>Later.</p>', { props: props('x', row('status', 'Status', st('default', 'Not started')) + row('relation', 'Tasks', a(app, t3, 'Fix login'))) }),
    [`${t1}.html`]: page(ID.t1, 'Write copy', '<ul class="to-do-list"><li><div class="checkbox checkbox-on"></div>Home page</li></ul>', {}),
    [`${t2}.html`]: page(ID.t2, 'Pick colours', '', {}),
    [`${t3}.html`]: page(ID.t3, 'Fix login', '<p>Broken since Monday.</p>', {}),
    [`${H}/Notes ${ID.notes}.html`]: page(ID.notes, 'Notes', `<p>First note</p><figure class="link-to-page"><a href="${enc(`Notes ${ID.notes}/Deep page ${ID.sub}.html`)}">Deep page</a></figure>`, { icon: '<img class="icon" src="https://www.notion.so/icons/book_blue.svg"/>', font: 'serif' }),
    [`${H}/Notes ${ID.notes}/Deep page ${ID.sub}.html`]: page(ID.sub, 'Deep page', '<p>At the bottom.</p>'),
  }
}
export function mdFiles(): Record<string, string | Buffer> {
  const H = `Team Home ${ID.home}`, P = `${H}/Projects ${ID.projects}`, T = `${H}/Tasks ${ID.tasks}`
  const web = `Website redesign ${ID.web}`, app = `Mobile app ${ID.app}`, t1 = `Write copy ${ID.t1}`, t2 = `Pick colours ${ID.t2}`, t3 = `Fix login ${ID.t3}`
  const l = (dir: string, n: string, f: string) => `${n} (../${encodeURIComponent(dir)}/${encodeURIComponent(f)}.md)`
  const pd = `Projects ${ID.projects}`, td = `Tasks ${ID.tasks}`
  return {
    [`${H}.md`]: `# Team Home\n\n<aside>\n👋 Welcome **everyone**\n\n</aside>\n\n## Quick links\n\n[Notes](${encodeURIComponent(H)}/${encodeURIComponent('Notes ' + ID.notes)}.md)\n\nOpen [the redesign](https://www.notion.so/Website-redesign-${ID.web}?pvs=21) and $x^2$\n\n[Projects](${encodeURIComponent(H)}/${encodeURIComponent(pd)}.csv)\n\n[Tasks](${encodeURIComponent(H)}/${encodeURIComponent(td)}.csv)\n`,
    [`${P}.csv`]: `\ufeffProject name,Status,Priority,Dates,Owner\nWebsite redesign,In progress,High,"January 11, 2027 → January 25, 2027",Dana Reyes\nMobile app,Not started,Medium,"February 2, 2027 10:00 AM",Someone Else\n`,
    [`${P}_all.csv`]: `\ufeffProject name,Brief,Dates,Owner,Priority,Site,Status,Tags,Tasks\nWebsite redesign,Projects%20${ID.projects}/${encodeURIComponent(web)}/brief.pdf,"January 11, 2027 → January 25, 2027",Dana Reyes,High,https://example.com/site,In progress,"Design, Web","${l(td, 'Write copy', t1)}, ${l(td, 'Pick colours', t2)}"\nMobile app,,"February 2, 2027 10:00 AM",Someone Else,Medium,,Not started,,"${l(td, 'Fix login', t3)}"\n`,
    [`${P}/${web}.md`]: `# Website redesign\n\nStatus: In progress\nPriority: High\nDates: January 11, 2027 → January 25, 2027\nOwner: Dana Reyes\nSite: https://example.com/site\nTags: Design, Web\n\n# Goal\n\nFaster and clearer.\n\n![Today](${encodeURIComponent(web)}/shot.png)\n\nToday\n`,
    [`${P}/${web}/shot.png`]: PNG,
    [`${P}/${web}/brief.pdf`]: Buffer.from('%PDF-1.4 made up'),
    [`${P}/${app}.md`]: '# Mobile app\n\nStatus: Not started\n\nLater.\n',
    [`${T}.csv`]: '\ufeffName,Done,Project\nWrite copy,Yes,"x"\n',
    [`${T}_all.csv`]: `\ufeffName,Done,Project,Hours\nWrite copy,Yes,"${l(pd, 'Website redesign', web)}",3.5\nPick colours,No,"${l(pd, 'Website redesign', web)}",2\nFix login,No,"${l(pd, 'Mobile app', app)}",\n`,
    [`${T}/${t1}.md`]: `# Write copy\n\nDone: Yes\nProject: ${l(pd, 'Website redesign', web)}\nHours: 3.5\n\n- [x]  Home page\n`,
    [`${T}/${t2}.md`]: '# Pick colours\n\nDone: No\n',
    [`${T}/${t3}.md`]: '# Fix login\n\nDone: No\n\nBroken since Monday.\n',
    [`${H}/Notes ${ID.notes}.md`]: `# Notes\n\nFirst note\n\n[Deep page](${encodeURIComponent('Notes ' + ID.notes)}/${encodeURIComponent('Deep page ' + ID.sub)}.md)\n`,
    [`${H}/Notes ${ID.notes}/Deep page ${ID.sub}.md`]: '# Deep page\n\nAt the bottom.\n',
  }
}
export async function zipOf(files: Record<string, string | Buffer>, to: string) {
  const out = fs.createWriteStream(to)
  const z = new ZipOut(out)
  for (const [n, d] of Object.entries(files)) await z.add(n, d, { time: Date.UTC(2027, 0, 5) })
  await z.end()
  await new Promise<void>((ok) => out.end(() => ok()))
}
