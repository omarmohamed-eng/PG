// How agents are spoken of everywhere: what started one, what it may do by itself, and what it cost.
import { MANY_ROWS, type AgentCause, type May } from '../../shared/agents.ts'
import { count, iso, L, lang } from './i18n.ts'
import { nameOf, S, UNTITLED } from './store.ts'

export const money = (n: number) => (n > 0 && n < 0.01 ? '<$0.01' : '$' + n.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
export const Money = ({ n }: { n: number }) => (n > 0 && n < 0.01 && lang === 'ar' ? <span>أقل من سنت</span> : <span className="num" dir="ltr">{money(n)}</span>)
const rows = (n: number) => (lang === 'ar' ? (n === 1 ? 'صف اتضاف أو اتغير' : `${count(n, ['صف', 'صفين', 'صفوف', 'صف'], ['', ''])} اتضافوا أو اتغيروا`) : n === 1 ? 'A row was added or changed' : `${n} rows were added or changed`)
/** What started a piece of work, in one line. Of other people's work only who and how is known, not where. */
export function sayCause(c: AgentCause): string {
  const me = !!c.by && c.by === S.me?.id, w = c.by ? iso(nameOf(c.by)) : '', t = c.on ? iso(c.on.title || UNTITLED()) : '', at = (ar: string, en: string) => (t ? L(` ${ar}${t}`, ` ${en} ${t}`) : '')
  switch (c.k) {
    case 'every': return L('في ميعاده', 'On schedule')
    case 'rows': return rows(c.n || 1) + at('في ', 'in')
    case 'talk': return (me ? L('تعليق منك', 'Your comment') : L(`تعليق من ${w}`, `${w} commented`)) + at('على ', 'on')
    case 'mention': return (me ? L('ناديته', 'You mentioned it') : L(`منشن من ${w}`, `${w} mentioned it`)) + at('في ', 'in')
    case 'reply': return (me ? L('رديت عليه', 'You replied to it') : L(`رد من ${w}`, `${w} replied to it`)) + at('في ', 'in')
    case 'assign': return (me ? L('كلّفته بشغل', 'You gave it a row') : L(`تكليف من ${w}`, `${w} gave it a row`)) + at('في ', 'in')
    case 'hand': return (me ? L('شغّلته بنفسك', 'You started it') : L(`تشغيل من ${w}`, `${w} started it`)) + at('على ', 'on')
    case 'auto': return L('من أتمتة أو زرار', 'From an automation or a button') + at('في ', 'in')
    default: return me ? L('محادثة معاك', 'A conversation with you') : L(`محادثة مع ${w}`, `A conversation with ${w}`)
  }
}
/** Steps that other people notice, or that lose something: what each lets the agent do without asking. */
export const MAY: Record<May, [string, string, string, string]> = {
  tell: ['يبعت رسايل للناس', 'Send people messages', 'بتوصل الوارد باسمه هو، ومعاها لينك الصفحة.', 'They arrive in the inbox under its own name, with a link to the page.'],
  comment: ['يكتب تعليقات', 'Write comments', 'واللي متابعين الصفحة بيوصلهم إشعار.', 'People who follow the page are told.'],
  many: ['يعدّل صفوف كتير مرة واحدة', 'Change many rows at once', `أكتر من ${MANY_ROWS} صف في نفس الخطوة.`, `More than ${MANY_ROWS} rows in one step.`],
  trash: ['ينقل صفحات للمهملات', 'Move pages to the trash', 'وتقدر ترجّعها من هناك.', 'You can restore them from there.'],
  values: ['يغيّر نوع عمود أو اختياراته', 'Change a column’s type or options', 'قيم موجودة ممكن تضيع مع التغيير.', 'Values that are there now may be lost.'],
  columns: ['يمسح أعمدة', 'Delete columns', 'وبتتمسح معاها القيم اللي فيها.', 'Their values go with them.'],
  move: ['ينقل صفحات بين فرق العمل', 'Move pages between teamspaces', 'المكان الجديد ممكن يشوفه ناس تانية.', 'Other people may see the new place.'],
}
/** When something is going to happen, said the way people say it. */
export function soon(t: number): string {
  const d = new Date(t), now = new Date(), day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((day(d) - day(now)) / 864e5)
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', o).format(d), time = f({ hour: 'numeric', minute: '2-digit', hour12: true })
  if (n === 0) return L(`النهارده الساعة ${time}`, `today at ${time}`)
  if (n === 1) return L(`بكرة الساعة ${time}`, `tomorrow at ${time}`)
  return n > 1 && n < 7 ? L(`${f({ weekday: 'long' })} الساعة ${time}`, `${f({ weekday: 'long' })} at ${time}`) : L(`${f({ day: 'numeric', month: 'long' })} الساعة ${time}`, `${f({ day: 'numeric', month: 'long' })} at ${time}`)
}
