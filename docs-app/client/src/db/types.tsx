// The kinds of column: their names, icons and what each is for.
import type { ReactNode } from 'react'
import { AlignLeft, AtSign, BadgeCheck, CalendarDays, CalendarPlus, CalendarClock, CheckSquare, CircleDot, FileText, Hash, Link2, Loader, MapPin, MousePointerClick, Paperclip, Phone, Search, SquareFunction, Tags, Type, UserPlus, UserRoundPen, Users, ArrowUpRight, Fingerprint } from 'lucide-react'
import type { Prop, PropType } from '../../../shared/types.ts'
import { L } from '../i18n.ts'
import { PIcon } from '../ui.tsx'

const ICONS: Record<PropType, any> = { title: Type, text: AlignLeft, number: Hash, select: CircleDot, multi: Tags, status: Loader, date: CalendarDays, person: Users, files: Paperclip, checkbox: CheckSquare, url: Link2, email: AtSign, phone: Phone, formula: SquareFunction, relation: ArrowUpRight, rollup: Search, created_time: CalendarPlus, created_by: UserPlus, edited_time: CalendarClock, edited_by: UserRoundPen, uid: Fingerprint, button: MousePointerClick, place: MapPin, verification: BadgeCheck }
export const TypeIcon = ({ t, s = 16 }: { t: PropType; s?: number }) => { const I = ICONS[t] || FileText; return <I size={s} strokeWidth={1.8} /> }
export const PropIcon = ({ p, s = 16 }: { p: Prop; s?: number }) => (p.icon ? <PIcon icon={p.icon} s={s} /> : <TypeIcon t={p.type} s={s} />)
export const PropName = ({ p, s }: { p: Prop; s?: number }) => <span className="pn"><PropIcon p={p} s={s} /><span className="ell" dir="auto">{p.name}</span></span>

/** [type, name, what it is for] in the order they are offered. */
export const TYPES: [PropType, string, string, string, string][] = [
  ['text', 'نص', 'Text', 'ملاحظة أو وصف قصير', 'A note or short description'],
  ['number', 'رقم', 'Number', 'عدد أو مبلغ أو نسبة', 'A count, amount or percentage'],
  ['select', 'اختيار واحد', 'Select', 'اختيار من قايمة', 'One choice from a list'],
  ['multi', 'وسوم', 'Multi-select', 'أكتر من اختيار', 'Several choices from a list'],
  ['status', 'حالة', 'Status', 'مراحل الشغل من أول لآخر', 'Stages from to-do to complete'],
  ['date', 'تاريخ', 'Date', 'يوم أو فترة، وتذكير', 'A day or range, with reminders'],
  ['person', 'شخص', 'Person', 'مين مسؤول، ويوصله إشعار', 'Who owns it, and gets notified'],
  ['files', 'ملفات وصور', 'Files & media', 'مرفقات وصور', 'Attachments and pictures'],
  ['checkbox', 'علامة صح', 'Checkbox', 'خلصت أو لأ', 'Done or not'],
  ['url', 'لينك', 'URL', 'عنوان على الويب', 'A web address'],
  ['email', 'إيميل', 'Email', 'تدوس عليه يفتح رسالة', 'Click to write to it'],
  ['phone', 'تليفون', 'Phone', 'تدوس عليه يتصل', 'Click to call it'],
  ['formula', 'معادلة', 'Formula', 'تتحسب من باقي الأعمدة', 'Worked out from other columns'],
  ['relation', 'علاقة', 'Relation', 'اربط بصفحات من جدول تاني', 'Link to pages in another database'],
  ['rollup', 'تجميع', 'Rollup', 'هات قيمة من الصفحات المرتبطة', 'Bring a value from linked pages'],
  ['button', 'زرار', 'Button', 'ينفذ خطوات بدوسة', 'Runs steps with one click'],
  ['uid', 'رقم مميز', 'ID', 'رقم تلقائي مابيتكررش', 'An automatic unique number'],
  ['place', 'مكان', 'Place', 'عنوان يظهر على الخريطة', 'An address shown on a map'],
  ['created_time', 'وقت الإنشاء', 'Created time', 'تلقائي', 'Automatic'],
  ['created_by', 'أنشأه', 'Created by', 'تلقائي', 'Automatic'],
  ['edited_time', 'وقت آخر تعديل', 'Last edited time', 'تلقائي', 'Automatic'],
  ['edited_by', 'آخر من عدّل', 'Last edited by', 'تلقائي', 'Automatic'],
  ['verification', 'توثيق', 'Verification', 'الصفحة متراجعة وصحيحة', 'The page was checked and is right'],
]
export const typeName = (t: PropType) => { const x = TYPES.find((q) => q[0] === t); return x ? L(x[1], x[2]) : L('الاسم', 'Title') }
export const EDITABLE = new Set<PropType>(['title', 'text', 'number', 'select', 'multi', 'status', 'date', 'person', 'files', 'checkbox', 'url', 'email', 'phone', 'relation', 'place'])
export const TEXTY = new Set<PropType>(['title', 'text', 'url', 'email', 'phone', 'number'])
export const AGG_NAMES: Record<string, [string, string]> = {
  none: ['من غير', 'None'], count_all: ['عدد الصفوف', 'Count all'], count_values: ['عدد القيم', 'Count values'], count_unique: ['قيم مختلفة', 'Count unique values'], count_empty: ['عدد الفاضي', 'Count empty'], count_not_empty: ['عدد المليان', 'Count not empty'], percent_empty: ['نسبة الفاضي', 'Percent empty'], percent_not_empty: ['نسبة المليان', 'Percent not empty'],
  sum: ['المجموع', 'Sum'], average: ['المتوسط', 'Average'], median: ['الوسيط', 'Median'], min: ['الأقل', 'Min'], max: ['الأكبر', 'Max'], range: ['الفرق', 'Range'], earliest: ['أقرب تاريخ', 'Earliest date'], latest: ['أبعد تاريخ', 'Latest date'], date_range: ['المدة', 'Date range'],
  checked: ['المتعلّم عليه', 'Checked'], unchecked: ['غير المتعلّم', 'Unchecked'], percent_checked: ['نسبة المتعلّم', 'Percent checked'], percent_unchecked: ['نسبة غير المتعلّم', 'Percent unchecked'], show_original: ['اعرض القيم', 'Show original'], show_unique: ['اعرض من غير تكرار', 'Show unique values'],
}
export const aggName = (f: string) => L(...(AGG_NAMES[f] || AGG_NAMES.none))
/** Shorter names for the row of totals. */
export const aggShort = (f: string) => ({ count_all: L('العدد', 'Count'), count_values: L('القيم', 'Values'), count_unique: L('مختلف', 'Unique'), count_empty: L('فاضي', 'Empty'), count_not_empty: L('مليان', 'Filled'), percent_empty: L('فاضي', 'Empty'), percent_not_empty: L('مليان', 'Filled'), percent_checked: L('خلص', 'Checked'), percent_unchecked: L('باقي', 'Unchecked') } as Record<string, string>)[f] || aggName(f)
export const typeRow = (t: PropType): { icon: ReactNode; text: string; desc?: string } => { const x = TYPES.find((q) => q[0] === t)!; return { icon: <TypeIcon t={t} />, text: L(x[1], x[2]), desc: L(x[3], x[4]) } }
