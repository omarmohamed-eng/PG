// Suggested edits: who hears about them, what became of each, and what people say about them. They stand in the page
// itself; here is only what the page cannot say. An answer is a change to the page like any other, so it can be undone,
// and the change and the word about it can come in either order.
import { schema, type J } from '../shared/schema.ts'
import { listSugs, type Item } from '../shared/suggest.ts'
import { all, get, js, run, tx } from './db.ts'
import { need } from './access.ts'
import { inTrash, pages, type PRec } from './store.ts'
import { onDaily, onTick } from './auto.ts'
import { onAsked, upToDate } from './docs.ts'
import { hears, notify } from './notify.ts'
import { arr, def, str } from './rpc.ts'
import { toPage } from './rt.ts'
import { circle, closeTalk, openTalk } from './social.ts'

/** Whoever suggests is left to finish before others hear of it, but not for hours. */
const PAUSE = 60000, LONG = 15 * 60000
/** An answer can be undone for a moment before anybody hears of it. */
const HOLD = 20000
/** How long a suggestion that has gone waits for the word about why, and how long one that was answered may still stand in the page. */
const WORD = 60000, SLOW = 5000
const CUT = 300

const short = (i: Item) => [i.kind, i.was.slice(0, CUT), i.now.slice(0, CUT), i.block]
const words = (r: any): string => (r.now.trim() ? r.now : r.was)
onAsked.push((p: PRec, body: J) => {
  const now = Date.now(), have = new Map(all('SELECT * FROM sugs WHERE page=?', p.id).map((r) => [r.by + ' ' + r.id, r]))
  const back: string[] = [], left: any[] = []
  tx(() => {
    for (const i of listSugs(schema.nodeFromJSON(body))) {
      const k = i.by + ' ' + i.id, r = have.get(k), is = short(i)
      have.delete(k)
      if (!r) run('INSERT INTO sugs(page,by,id,at,kind,was,now,block,seen) VALUES(?,?,?,?,?,?,?,?,?)', p.id, i.by, i.id, i.at, ...is, now)
      else if (r.gone || (r.done && r.done < now - SLOW)) { run('UPDATE sugs SET kind=?,was=?,now=?,block=?,seen=?,gone=NULL,done=NULL,ok=NULL,dby=NULL,heard=NULL WHERE page=? AND by=? AND id=?', ...is, now, p.id, i.by, i.id); back.push(i.by + ':' + i.id) }
      else if (!r.done && [r.kind, r.was, r.now, r.block].some((x, n) => x !== is[n])) run('UPDATE sugs SET kind=?,was=?,now=?,block=?,seen=? WHERE page=? AND by=? AND id=?', ...is, now, p.id, i.by, i.id)
    }
    for (const r of have.values()) if (!r.gone) { run('UPDATE sugs SET gone=? WHERE page=? AND by=? AND id=?', now, p.id, r.by, r.id); if (!r.done) left.push(r) }
  })
  for (const s of back) openTalk(p.id, s)
  for (const r of left) closeTalk(p.id, r.by + ':' + r.id, r.by)
})

def({
  /** What became of the suggestions on a page. Those that still wait are in the page itself. */
  'sug.list': (c, a) => { const p = need(c.uid, str(a.page, 40), 'view', { link: true }); return all('SELECT by,id,at,kind,was,now,block,done,ok,dby FROM sugs WHERE page=? AND ok IS NOT NULL ORDER BY done DESC LIMIT 200', p.id) },
  /** Says what somebody answered. The change to the page itself comes over the live connection. */
  'sug.done': (c, a) => {
    const p = need(c.uid, str(a.page, 40), 'content'), now = Date.now(), done: string[] = []
    upToDate(p.id)
    tx(() => {
      for (const x of arr(a.list, 5000)) {
        const by = str(x?.by, 40), id = str(x?.id, 60), r = get('SELECT * FROM sugs WHERE page=? AND by=? AND id=?', p.id, by, id)
        if (!r || r.ok != null || (r.gone && r.gone < now - WORD)) continue
        run('UPDATE sugs SET done=?,ok=?,dby=? WHERE page=? AND by=? AND id=?', now, a.ok ? 1 : 0, c.uid, p.id, by, id)
        done.push(by + ':' + id)
      }
    })
    for (const s of done) closeTalk(p.id, s, c.uid)
    if (done.length) toPage(p.id, { t: 'sugs', page: p.id })
    return { n: done.length }
  },
})

/* ---------- who hears ---------- */
/** More suggestions of the same person go on the note that nobody has read yet. */
function tell(user: string, page: string, by: string, n: number, text: string) {
  const old = get("SELECT id,data FROM notifs WHERE user=? AND page=? AND by=? AND kind='sug' AND read IS NULL AND arch IS NULL", user, page, by)
  if (old) run('DELETE FROM notifs WHERE id=?', old.id)
  notify(user, { kind: 'sug', page, by, data: { n: n + (js(old?.data, {}).n || 0), text } })
}
onTick.push((now) => {
  for (const g of all('SELECT page,by,count(*) n,max(seen) seen,min(seen) first FROM sugs WHERE told IS NULL AND done IS NULL AND gone IS NULL GROUP BY page,by')) {
    if (g.seen > now - PAUSE && g.first > now - LONG) continue
    const p = pages.get(g.page)
    if (p && inTrash(p.id)) continue
    const l = all('SELECT was,now FROM sugs WHERE page=? AND by=? AND told IS NULL AND done IS NULL AND gone IS NULL ORDER BY at', g.page, g.by)
    run('UPDATE sugs SET told=? WHERE page=? AND by=? AND told IS NULL AND done IS NULL AND gone IS NULL', now, g.page, g.by)
    if (p) for (const u of circle(p)) if (u !== g.by && hears(u, p.id)) tell(u, p.id, g.by, l.length, words(l[0]).slice(0, CUT))
  }
  for (const g of all('SELECT page,by,dby,sum(ok) yes,count(*) n,max(done) done FROM sugs WHERE ok IS NOT NULL AND heard IS NULL GROUP BY page,by,dby')) {
    if (g.done > now - HOLD) continue
    const p = pages.get(g.page), l = all('SELECT was,now FROM sugs WHERE page=? AND by=? AND dby=? AND ok IS NOT NULL AND heard IS NULL ORDER BY at', g.page, g.by, g.dby)
    run('UPDATE sugs SET heard=? WHERE page=? AND by=? AND dby=? AND ok IS NOT NULL AND heard IS NULL', now, g.page, g.by, g.dby)
    if (p && g.by !== g.dby && !inTrash(p.id) && hears(g.by, p.id)) notify(g.by, { kind: 'sugdone', page: p.id, by: g.dby, data: { yes: g.yes, no: g.n - g.yes, text: words(l[0]).slice(0, CUT) } })
  }
})
onDaily(() => { run('DELETE FROM sugs WHERE ok IS NULL AND gone<?', Date.now() - 864e5) })
