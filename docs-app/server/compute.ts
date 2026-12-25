// Works out formulas and rollups. Values are found on demand, so a formula can use another formula, a rollup,
// or a property of a page two relations away, and a circle is reported instead of looping.
import type { Prop, Row } from '../shared/types.ts'
import { aggregate, optOf, type Env } from '../shared/engine.ts'
import { compile, FErr, runFormula, type FCtx, type FPage, type FV } from '../shared/formula.ts'
import { parseWall, toWall } from '../shared/dates.ts'
import { dbs, pages, relIn, users, wss, type PRec } from './store.ts'

export const wsTz = (ws: string) => (wss.get(ws)?.settings as any)?.tz || process.env.TZ_NAME || 'Asia/Riyadh'
export const wsLang = (ws: string) => wss.get(ws)?.settings.lang || 'ar'

export function envFor(ws: string, uid?: string | null): Env {
  const u = uid ? users.get(uid) : null
  const tz = u?.prefs?.tz || wsTz(ws)
  return {
    me: uid || null, tz, now: toWall(Date.now(), tz), lang: u?.prefs?.lang || wsLang(ws), weekStart: u?.prefs?.weekStart ?? 0,
    user: (id) => users.get(id), page: (id) => { const p = pages.get(id); return p && !p.trashed ? p : undefined },
  }
}

export class Calc {
  memo = new Map<string, FV>()
  busy = new Set<string>()
  env: Env
  constructor(env: Env) { this.env = env }

  person(id: string): FV { const u = users.get(id); return u ? { k: 'person', id, name: u.name, email: u.email } : null }
  value(p: PRec, x: Prop): FV {
    const v: any = p.props[x.id]
    switch (x.type) {
      case 'title': return p.title
      case 'number': return typeof v === 'number' ? v : null
      case 'checkbox': return !!v
      case 'select': case 'status': return optOf(x, v)?.name ?? null
      case 'multi': return ((v as string[]) || []).map((o) => optOf(x, o)?.name).filter((n) => n != null) as string[]
      case 'date': {
        if (!v?.s) return null
        const s = parseWall(v.s)
        if (s == null) return null
        const e = v.e ? parseWall(v.e) : null
        return { k: 'date', s, ...(e != null ? { e } : {}), ...(v.s.length > 10 ? { t: true } : {}) }
      }
      case 'person': return ((v as string[]) || []).map((id) => this.person(id)).filter(Boolean) as FV[]
      case 'relation': return ((v as string[]) || []).filter((id) => pages.has(id) && !pages.get(id)!.trashed).map((id) => ({ k: 'page', id }) as FPage)
      case 'files': return ((v as any[]) || []).map((f) => f.name)
      case 'created_time': return { k: 'date', s: toWall(p.ct, this.env.tz), t: true }
      case 'edited_time': return { k: 'date', s: toWall(p.et, this.env.tz), t: true }
      case 'created_by': return p.cb ? this.person(p.cb) : null
      case 'edited_by': return p.eb ? this.person(p.eb) : null
      case 'uid': return x.uid?.prefix ? `${x.uid.prefix}-${p.num ?? ''}` : p.num ?? null
      case 'verification': return !!p.verify && (!p.verify.until || p.verify.until > Date.now())
      case 'place': return v?.name || v?.addr || null
      case 'formula': case 'rollup': return this.computed(p, x)
      case 'button': return null
      default: return v == null || v === '' ? null : String(v)
    }
  }
  computed(p: PRec, x: Prop): FV {
    const k = p.id + ':' + x.id
    if (this.memo.has(k)) return this.memo.get(k)!
    if (this.busy.has(k)) throw new FErr('circle')
    this.busy.add(k)
    try {
      const r = x.type === 'formula' ? this.formula(p, x.formula?.src || '') : this.rollup(p, x)
      this.memo.set(k, r)
      return r
    } finally { this.busy.delete(k) }
  }
  /** With `keep`, columns kept from the person who wrote the formula are as good as missing. */
  ctx(p: PRec, keep?: (db: string) => Set<string>): FCtx {
    return {
      now: this.env.now, lang: this.env.lang, page: { k: 'page', id: p.id },
      title: (id) => pages.get(id)?.title || '',
      prop: (pg, name) => {
        const t = pages.get(pg.id)
        const d = t?.parent ? dbs.get(t.parent) : null
        if (!t || !d) return null
        const x = name.startsWith('#') ? d.props.find((q) => q.id === name.slice(1)) : d.props.find((q) => q.name === name) || (name === 'Name' ? d.props.find((q) => q.type === 'title') : undefined)
        if (!x || keep?.(d.id).has(x.id)) throw new FErr('no_prop:' + name)
        return this.value(t, x)
      },
    }
  }
  formula(p: PRec, src: string, keep?: (db: string) => Set<string>): FV {
    if (!src.trim()) return null
    return runFormula(compile(src), this.ctx(p, keep))
  }
  rollup(p: PRec, x: Prop): FV {
    const d = p.parent ? dbs.get(p.parent) : null
    const rel = d?.props.find((q) => q.id === x.rollup?.rel && q.type === 'relation')
    const td = rel?.relation ? dbs.get(rel.relation.db) : null
    const t = td?.props.find((q) => q.id === x.rollup?.prop)
    if (!rel || !t || !x.rollup) return null
    const rows = ((p.props[rel.id] as string[]) || []).map((id) => pages.get(id)).filter((q): q is PRec => !!q && !q.trashed)
    const fn = x.rollup.fn
    if (fn === 'show_original' || fn === 'show_unique') {
      const vs = rows.flatMap((r) => { const v = this.value(r, t); return Array.isArray(v) ? v : v == null ? [] : [v] })
      if (fn === 'show_original') return vs
      const seen = new Set<string>()
      return vs.filter((v) => { const s = JSON.stringify(v); return seen.has(s) ? false : (seen.add(s), true) })
    }
    const comp = t.type === 'formula' || t.type === 'rollup'
    const lite = rows.map((r) => ({ ...r, c: comp ? { [t.id]: this.value(r, t) } : undefined })) as unknown as Row[]
    const a = aggregate(lite, t, fn, this.env)
    if (a.n == null) return null
    return fn === 'earliest' || fn === 'latest' ? { k: 'date', s: a.n } : a.n
  }
  /** Every formula and rollup of one row. A broken one holds its error instead of failing the row. */
  row(p: PRec): Record<string, any> | undefined {
    const d = p.parent ? dbs.get(p.parent) : null
    if (!d) return undefined
    let out: Record<string, any> | undefined
    for (const x of d.props) {
      if (x.type !== 'formula' && x.type !== 'rollup') continue
      out ||= {}
      try { out[x.id] = this.computed(p, x) } catch (e: any) { out[x.id] = { k: 'err', code: e instanceof FErr ? e.message : 'failed' } }
    }
    return out
  }
}
/** Rows elsewhere whose formulas or rollups can read this page, a few relations away. */
export function readersOf(id: string, max = 3): PRec[] {
  const seen = new Set([id]), out: PRec[] = []
  let front = [id]
  for (let n = 0; n < max && front.length && out.length < 2000; n++) {
    const next: string[] = []
    for (const t of front) {
      for (const s of relIn.get(t) || []) if (!seen.has(s)) { seen.add(s); next.push(s) }
      // A relation can also be followed from the other side.
      const p = pages.get(t)
      const d = p?.parent ? dbs.get(p.parent) : null
      for (const x of d?.props || []) if (x.type === 'relation') for (const s of (p!.props[x.id] as string[]) || []) if (!seen.has(s)) { seen.add(s); next.push(s) }
    }
    for (const s of next) { const p = pages.get(s); if (p?.parent && dbs.get(p.parent)?.props.some((x) => x.type === 'rollup' || x.type === 'formula')) out.push(p) }
    front = next
  }
  return out
}
