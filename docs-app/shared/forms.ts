// Forms: which questions a person sees, and what still needs an answer. Used by the page that is filled in and by the server that receives it.
import type { FormCfg, FormQ, Icon, Cover, Opt, Prop, PropType, Row } from './types.ts'
import { filterOk, isBlank, type Env } from './engine.ts'

/** Columns a question can fill. */
export const ASKABLE: PropType[] = ['title', 'text', 'number', 'select', 'multi', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'relation']
/** These list the team's people and pages, so only members see them. */
export const INSIDE: PropType[] = ['person', 'relation']

export interface AskOut extends FormQ { type: PropType; name: string; opts?: Opt[]; one?: boolean; num?: Prop['num']; list?: { id: string; name: string; icon?: Icon; avatar?: string | null; color?: string }[] }
export interface FormOut {
  id: string; title: string; desc?: string; cover?: Cover; icon?: Icon; color?: string; submit?: string; thanks?: FormCfg['thanks']
  qs: AskOut[]; shut?: 'closed' | 'ended' | 'full'; need?: 'sign_in'; me?: string | null; anon?: boolean; ws?: string; draft?: boolean
}
export type Answers = Record<string, any>

export const answerRow = (props: Prop[], a: Answers): Row => {
  const t = props.find((p) => p.type === 'title')
  return { id: '', ws: '', kind: 'page', parent: null, space: null, owner: null, title: t ? String(a[t.id] ?? '') : '', icon: null, cover: null, pos: '', opt: {}, ct: 0, cb: null, et: 0, eb: null, props: a }
}
/** The questions to show so far. An answer to a question that is hidden again does not count. */
export function shown<T extends FormQ>(qs: T[], props: Prop[], a: Answers, env: Env): T[] {
  const seen: Answers = {}
  return qs.filter((q) => {
    if (!props.some((p) => p.id === q.p)) return false
    if (q.when?.items?.length && !filterOk(q.when, props, answerRow(props, seen), env)) return false
    if (a[q.p] != null) seen[q.p] = a[q.p]
    return true
  })
}
export const empty = (p: Prop, v: any) => (p.type === 'title' ? !String(v ?? '').trim() : typeof v === 'string' ? !v.trim() : isBlank(p, answerRow([p], { [p.id]: v })))
/** What is wrong with an answer, as a short code. */
export function wrong(q: FormQ, p: Prop, v: any): string | null {
  if (empty(p, v)) return q.req ? 'answer_needed' : null
  if (p.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v).trim())) return 'bad_email'
  if (p.type === 'url' && !/^(https?:\/\/)?[^\s/]+\.[^\s]{2,}$/i.test(String(v).trim())) return 'bad_url'
  if (p.type === 'phone' && (String(v).match(/[\d٠-٩]/g) || []).length < 6) return 'bad_phone'
  if (p.type === 'number' && !Number.isFinite(+v)) return 'bad_number'
  if (q.max && typeof v === 'string' && v.length > q.max) return 'too_long'
  return null
}
export const shutBy = (f: FormCfg, answers: number, now: number): FormOut['shut'] => (f.closed ? 'closed' : f.closeAt && Date.parse(f.closeAt) < now ? 'ended' : f.maxAnswers && answers >= f.maxAnswers ? 'full' : undefined)
