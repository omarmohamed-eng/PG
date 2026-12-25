// The formula window: write it, see the answer on a real row while typing, and look up any function.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { CircleCheck, Sparkles, TriangleAlert } from 'lucide-react'
import type { Prop, PropType } from '../../../shared/types.ts'
import { FN_NAMES, toShown } from '../../../shared/formula.ts'
import { fold } from '../../../shared/engine.ts'
import { call } from '../api.ts'
import { S, UNTITLED } from '../store.ts'
import { errText, L } from '../i18n.ts'
import { cx, keys, pop, type Anchor } from '../ui.tsx'
import { Fv } from './cells.tsx'
import { rowOf, setProp } from './core.tsx'
import { PropIcon, typeName } from './types.tsx'

/** [name, how to write it, Arabic, English, an example]. Grouped the way people look for them. */
type Fn = [string, string, string, string, string]
const GROUPS: [string, string, Fn[]][] = [
  ['شروط', 'Logic', [
    ['if', 'if(condition, yes, no)', 'لو الشرط صح يرجع الأولى، غير كده التانية.', 'Gives the first value when the condition is true, otherwise the second.', 'if(prop("Price") > 100, "Big", "Small")'],
    ['ifs', 'ifs(c1, v1, c2, v2, else)', 'شروط كتير ورا بعض، وأول واحد يصح هو اللي يرجع.', 'Several conditions in a row. The first true one wins.', 'ifs(prop("Rate") > 0.5, "High", prop("Rate") > 0.2, "OK", "Low")'],
    ['and', 'a and b', 'صح لو الاتنين صح.', 'True when both are true.', 'prop("Open") and prop("Paid")'],
    ['or', 'a or b', 'صح لو واحد منهم صح.', 'True when either one is true.', 'prop("Open") or prop("Paid")'],
    ['not', 'not a', 'يعكس صح وغلط.', 'Turns true into false and back.', 'not prop("Done")'],
    ['empty', 'empty(value)', 'صح لو القيمة فاضية أو صفر. ومن غير قيمة: خانة فاضية.', 'True when the value is empty or zero. With no value it is a blank cell.', 'empty(prop("Due"))'],
    ['ifEmpty', 'ifEmpty(value, other)', 'يستخدم القيمة التانية لو الأولى فاضية.', 'Uses the second value when the first is empty.', 'ifEmpty(prop("Notes"), "No notes")'],
    ['equal', 'equal(a, b)', 'زي a == b.', 'Same as a == b.', 'equal(1, 1)'],
    ['unequal', 'unequal(a, b)', 'زي a != b.', 'Same as a != b.', 'unequal(1, 2)'],
    ['let', 'let(name, value, result)', 'يدي اسم لقيمة عشان تستخدمها أكتر من مرة.', 'Names a value so you can use it more than once.', 'let(x, prop("Price") * 2, x + x)'],
    ['lets', 'lets(a, 1, b, 2, a + b)', 'نفس let بأكتر من اسم.', 'Like let, with several names.', 'lets(a, 2, b, 3, a * b)'],
  ]],
  ['نصوص', 'Text', [
    ['length', 'length(text)', 'عدد الحروف أو عدد العناصر.', 'How many letters or items.', 'length("hello")'],
    ['substring', 'substring(text, from, to)', 'جزء من النص.', 'A part of a text.', 'substring("Notion", 0, 3)'],
    ['contains', 'contains(text, part)', 'صح لو النص فيه الجزء ده.', 'True when the text has this part.', 'contains(prop("Name"), "2027")'],
    ['test', 'test(text, pattern)', 'صح لو النص ماشي مع النمط.', 'True when the text matches a pattern.', 'test("A12", "[0-9]")'],
    ['match', 'match(text, pattern)', 'كل الأجزاء اللي ماشية مع النمط.', 'Every part that matches a pattern.', 'match("a1b2", "[0-9]")'],
    ['replace', 'replace(text, pattern, new)', 'يبدل أول مرة بس.', 'Replaces the first match.', 'replace("a-b-c", "-", " ")'],
    ['replaceAll', 'replaceAll(text, pattern, new)', 'يبدل كل المرات.', 'Replaces every match.', 'replaceAll("a-b-c", "-", " ")'],
    ['lower', 'lower(text)', 'حروف صغيرة.', 'Lower case.', 'lower("ABC")'],
    ['upper', 'upper(text)', 'حروف كبيرة.', 'Upper case.', 'upper("abc")'],
    ['trim', 'trim(text)', 'يشيل المسافات من الأطراف.', 'Removes spaces at both ends.', 'trim("  hi ")'],
    ['repeat', 'repeat(text, times)', 'يكرر النص. حلوة لشريط تقدم.', 'Repeats a text. Handy for progress bars.', 'repeat("⭐", prop("Rating"))'],
    ['padStart', 'padStart(text, length, with)', 'يكمل النص من الأول لحد الطول.', 'Fills a text at the start up to a length.', 'padStart("7", 3, "0")'],
    ['padEnd', 'padEnd(text, length, with)', 'يكمل النص من الآخر لحد الطول.', 'Fills a text at the end up to a length.', 'padEnd("7", 3, "0")'],
    ['split', 'split(text, by)', 'يقسم النص لقايمة.', 'Cuts a text into a list.', 'split("a,b,c", ",")'],
    ['link', 'link(text, address)', 'يعمل لينك.', 'Makes a link.', 'link("Site", "https://digi-tell.co")'],
    ['style', 'style(text, "b", "red")', 'لون وتخين: b و i و u و s و c، ولون زي "red" أو "red_background".', 'Bold, italic, underline, strike, code (b i u s c), and colours such as "red" or "red_background".', 'style("Late", "b", "red")'],
    ['unstyle', 'unstyle(text)', 'يشيل التنسيق.', 'Removes styles.', 'unstyle(prop("Label"))'],
    ['format', 'format(value)', 'يحول أي قيمة لنص.', 'Turns any value into text.', 'format(42)'],
    ['concat', 'concat(a, b)', 'يلزق نصوص أو قوايم في بعض.', 'Joins texts or lists.', 'concat("a", "b")'],
    ['join', 'join(list, by)', 'يلزق عناصر القايمة بفاصل.', 'Joins the items of a list.', 'join(["a", "b"], " + ")'],
  ]],
  ['أرقام', 'Numbers', [
    ['sum', 'sum(1, 2, 3)', 'المجموع.', 'The total.', 'sum(prop("Orders").map(current.prop("Price")))'],
    ['mean', 'mean(1, 2, 3)', 'المتوسط.', 'The average.', 'mean(4, 6)'],
    ['median', 'median(1, 2, 3)', 'الوسيط.', 'The middle value.', 'median(1, 5, 9)'],
    ['min', 'min(1, 2)', 'الأقل. تنفع مع التواريخ.', 'The smallest. Works with dates too.', 'min(3, 8)'],
    ['max', 'max(1, 2)', 'الأكبر. تنفع مع التواريخ.', 'The largest. Works with dates too.', 'max(3, 8)'],
    ['round', 'round(number, digits)', 'يقرب الرقم.', 'Rounds a number.', 'round(3.14159, 2)'],
    ['ceil', 'ceil(number)', 'يقرب لفوق.', 'Rounds up.', 'ceil(3.2)'],
    ['floor', 'floor(number)', 'يقرب لتحت.', 'Rounds down.', 'floor(3.8)'],
    ['abs', 'abs(number)', 'من غير إشارة سالب.', 'Without the minus sign.', 'abs(-5)'],
    ['sign', 'sign(number)', '1 للموجب و-1 للسالب.', '1 when positive, -1 when negative.', 'sign(-5)'],
    ['mod', 'mod(a, b)', 'باقي القسمة.', 'What is left after dividing.', 'mod(7, 3)'],
    ['pow', 'pow(a, b)', 'أس.', 'To the power of.', 'pow(2, 10)'],
    ['sqrt', 'sqrt(number)', 'الجذر التربيعي.', 'Square root.', 'sqrt(81)'],
    ['cbrt', 'cbrt(number)', 'الجذر التكعيبي.', 'Cube root.', 'cbrt(27)'],
    ['exp', 'exp(number)', 'e أس الرقم.', 'e to the power of.', 'exp(1)'],
    ['ln', 'ln(number)', 'لوغاريتم طبيعي.', 'Natural logarithm.', 'ln(e())'],
    ['log10', 'log10(number)', 'لوغاريتم 10.', 'Logarithm, base 10.', 'log10(1000)'],
    ['log2', 'log2(number)', 'لوغاريتم 2.', 'Logarithm, base 2.', 'log2(8)'],
    ['pi', 'pi()', 'ثابت الدايرة.', 'The circle constant.', 'pi()'],
    ['e', 'e()', 'الثابت e.', 'The constant e.', 'e()'],
    ['toNumber', 'toNumber(value)', 'يحول نص أو تاريخ لرقم.', 'Turns a text or date into a number.', 'toNumber("42")'],
    ['formatNumber', 'formatNumber(number, "sar", 0)', 'يكتب الرقم كعملة أو نسبة.', 'Writes a number as money or percent.', 'formatNumber(0.42, "percent")'],
    ['add', 'add(a, b)', 'زي a + b.', 'Same as a + b.', 'add(1, 2)'],
    ['subtract', 'subtract(a, b)', 'زي a - b.', 'Same as a - b.', 'subtract(5, 2)'],
    ['multiply', 'multiply(a, b)', 'زي a * b.', 'Same as a * b.', 'multiply(5, 2)'],
    ['divide', 'divide(a, b)', 'زي a / b.', 'Same as a / b.', 'divide(6, 2)'],
  ]],
  ['تواريخ', 'Dates', [
    ['now', 'now()', 'دلوقتي باليوم والساعة.', 'This moment.', 'now()'],
    ['today', 'today()', 'النهارده من غير ساعة.', 'Today, without a time.', 'today()'],
    ['dateAdd', 'dateAdd(date, 7, "days")', 'يزود: years, quarters, months, weeks, days, hours, minutes.', 'Adds time: years, quarters, months, weeks, days, hours, minutes.', 'dateAdd(today(), 1, "weeks")'],
    ['dateSubtract', 'dateSubtract(date, 7, "days")', 'ينقص من التاريخ.', 'Takes time away.', 'dateSubtract(today(), 1, "months")'],
    ['dateBetween', 'dateBetween(a, b, "days")', 'الفرق بين تاريخين.', 'The time between two dates.', 'dateBetween(prop("Due"), today(), "days")'],
    ['dateRange', 'dateRange(start, end)', 'فترة من تاريخين.', 'A range from two dates.', 'dateRange(today(), dateAdd(today(), 3, "days"))'],
    ['dateStart', 'dateStart(range)', 'بداية الفترة.', 'The start of a range.', 'dateStart(prop("Dates"))'],
    ['dateEnd', 'dateEnd(range)', 'نهاية الفترة.', 'The end of a range.', 'dateEnd(prop("Dates"))'],
    ['formatDate', 'formatDate(date, "D MMMM YYYY")', 'يكتب التاريخ بالشكل اللي تحبه.', 'Writes a date the way you like.', 'formatDate(today(), "dddd D MMMM")'],
    ['parseDate', 'parseDate("2027-01-15")', 'يقرا تاريخ من نص.', 'Reads a date from a text.', 'parseDate("2027-01-15")'],
    ['minute', 'minute(date)', 'الدقيقة.', 'The minute.', 'minute(now())'],
    ['hour', 'hour(date)', 'الساعة.', 'The hour.', 'hour(now())'],
    ['day', 'day(date)', 'يوم الأسبوع: 1 الاتنين و7 الحد.', 'Day of the week: 1 is Monday, 7 is Sunday.', 'day(today())'],
    ['date', 'date(date)', 'اليوم في الشهر.', 'Day of the month.', 'date(today())'],
    ['week', 'week(date)', 'رقم الأسبوع في السنة.', 'Week of the year.', 'week(today())'],
    ['month', 'month(date)', 'رقم الشهر.', 'The month.', 'month(today())'],
    ['year', 'year(date)', 'السنة.', 'The year.', 'year(today())'],
    ['timestamp', 'timestamp(date)', 'التاريخ كرقم.', 'A date as a number.', 'timestamp(now())'],
    ['fromTimestamp', 'fromTimestamp(number)', 'تاريخ من رقم.', 'A date from a number.', 'fromTimestamp(1800000000000)'],
  ]],
  ['قوايم وعلاقات', 'Lists and relations', [
    ['map', 'map(list, current)', 'يغير كل عنصر. current هو العنصر وindex مكانه.', 'Changes each item. current is the item, index its place.', 'prop("Tasks").map(current.prop("Hours"))'],
    ['filter', 'filter(list, condition)', 'يسيب اللي الشرط صح فيها بس.', 'Keeps items where the condition is true.', 'prop("Tasks").filter(current.prop("Done"))'],
    ['find', 'find(list, condition)', 'أول عنصر الشرط صح فيه.', 'The first item that fits.', 'prop("Tasks").find(not current.prop("Done"))'],
    ['findIndex', 'findIndex(list, condition)', 'مكان أول عنصر يصح.', 'The place of the first item that fits.', 'findIndex([3, 5], current == 5)'],
    ['some', 'some(list, condition)', 'صح لو عنصر واحد يصح.', 'True when any item fits.', 'prop("Tasks").some(current.prop("Late"))'],
    ['every', 'every(list, condition)', 'صح لو كلهم يصحوا.', 'True when all items fit.', 'prop("Tasks").every(current.prop("Done"))'],
    ['first', 'first(list)', 'أول عنصر.', 'The first item.', 'first(prop("Owner"))'],
    ['last', 'last(list)', 'آخر عنصر.', 'The last item.', 'last([1, 2, 3])'],
    ['at', 'at(list, place)', 'عنصر بمكانه، من 0.', 'An item by its place, from 0.', 'at([1, 2, 3], 1)'],
    ['slice', 'slice(list, from, to)', 'جزء من القايمة.', 'A part of a list.', 'slice([1, 2, 3], 0, 2)'],
    ['sort', 'sort(list, by)', 'يرتب.', 'Sorts.', 'prop("Tasks").sort(current.prop("Due"))'],
    ['reverse', 'reverse(list)', 'يعكس الترتيب.', 'Turns the order around.', 'reverse([1, 2, 3])'],
    ['unique', 'unique(list)', 'من غير تكرار.', 'Without repeats.', 'unique([1, 1, 2])'],
    ['flat', 'flat(list)', 'يفك القوايم اللي جوه بعض.', 'Opens lists inside lists.', 'flat([[1], [2, 3]])'],
    ['includes', 'includes(list, value)', 'صح لو القيمة موجودة.', 'True when the value is there.', 'includes([1, 2], 2)'],
    ['name', 'name(person)', 'اسم شخص.', "A person's name.", 'name(prop("Created by"))'],
    ['email', 'email(person)', 'إيميل شخص.', "A person's email.", 'email(prop("Created by"))'],
    ['id', 'id()', 'رقم الصفحة الداخلي.', "The page's internal id.", 'id()'],
  ]],
]
const ALL = GROUPS.flatMap((g) => g[2])
const NAMES = new Set([...FN_NAMES, 'and', 'or', 'not'])
const PROP_HINT: Partial<Record<PropType, [string, string]>> = { date: ['تاريخ أو فترة. جرب dateStart وdateBetween.', 'A date or range. Try dateStart and dateBetween.'], relation: ['قايمة صفحات. جرب map وfilter.', 'A list of pages. Try map and filter.'], person: ['قايمة ناس. جرب first وname.', 'A list of people. Try first and name.'], multi: ['قايمة نصوص. جرب includes وjoin.', 'A list of texts. Try includes and join.'], number: ['رقم.', 'A number.'], checkbox: ['صح أو غلط.', 'True or false.'], select: ['اسم الاختيار كنص.', "The option's name as text."], status: ['اسم الحالة كنص.', "The status's name as text."] }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
/** Colours the text behind the box. It never changes a single letter, so the two stay on top of each other. */
function paint(src: string, at: number | null, names: Set<string>): string {
  const re = /(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|(prop\(\s*"(?:\\.|[^"\\])*"?\s*\)?)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(\d+(?:\.\d+)?)|(true|false|current|index)\b|([A-Za-z_]\w*)/g
  let out = '', i = 0
  const put = (from: number, to: number, cls?: string) => { if (to <= from) return; const mark = at != null && at >= from && at < to; const t = esc(src.slice(from, to)); out += cls || mark ? `<span class="${cx(cls, mark && 'bad')}">${t}</span>` : t }
  for (let m; (m = re.exec(src)); ) { put(i, m.index); const c = m[1] ? 'x-c' : m[2] ? (names.has((/"((?:\\.|[^"\\])*)/.exec(m[2])?.[1] || '').replace(/\\(.)/g, '$1')) || /\.\s*$/.test(src.slice(0, m.index)) ? 'x-p' : 'x-p no') : m[3] ? 'x-s' : m[4] ? 'x-n' : m[5] ? 'x-k' : NAMES.has(m[6]) ? 'x-f' : ''; put(m.index, m.index + m[0].length, c); i = m.index + m[0].length }
  put(i, src.length)
  return out + '\n'
}

export const formulaPop = (a: Anchor, db: string, p: Prop, row?: string) => pop(a, (close) => <Formula db={db} p={p} row={row} close={close} />, { w: 'min(720px, calc(100vw - 16px))', cls: 'fx-pop' })
export function Formula({ db, p, row, close, value, save, vars }: { db: string; p?: Prop; row?: string; close: () => void; value?: string; save?: (src: string) => void; vars?: string[] }) {
  const props = S.dbs.get(db)?.db.props || []
  const first = toShown(value ?? p?.formula?.src ?? '', props)
  const [src, setSrc] = useState(first)
  const [out, setOut] = useState<any>(null)
  const [pick, setPick] = useState<{ fn?: Fn; p?: Prop } | null>(null)
  const [word, setWord] = useState<{ from: number; to: number; q: string } | null>(null)
  const ta = useRef<HTMLTextAreaElement>(null), back = useRef<HTMLPreElement>(null), list = useRef<HTMLDivElement>(null)
  const names = useMemo(() => new Set(props.map((x) => x.name)), [props])
  useEffect(() => {
    if (!src.trim()) { setOut(null); return }
    let live = true
    const t = setTimeout(() => { call('formula.test', { db, src, id: p?.id, row }).then((r) => live && setOut(r)).catch(() => {}) }, 160)
    return () => { live = false; clearTimeout(t) }
  }, [src])
  useLayoutEffect(() => { const e = ta.current!; e.style.height = '0'; e.style.height = Math.max(84, Math.min(280, e.scrollHeight)) + 'px'; back.current!.style.height = e.style.height }, [src])
  useEffect(() => { const e = ta.current!; e.focus(); e.setSelectionRange(9e6, 9e6) }, [])
  const f = fold(word?.q || '')
  const hitP = props.filter((x) => x.id !== p?.id && x.type !== 'button' && (!f || fold(x.name).includes(f)))
  const hitF = GROUPS.map(([ar, en, l]) => [L(ar, en), l.filter((x) => !f || x[0].toLowerCase().startsWith(f) || (f.length > 2 && fold(x[2] + x[3]).includes(f)))] as const).filter((g) => g[1].length)
  const flat: { fn?: Fn; p?: Prop }[] = [...hitP.map((x) => ({ p: x })), ...hitF.flatMap((g) => g[1].map((fn) => ({ fn })))]
  const cur = pick && flat.some((x) => (x.p ? x.p.id === pick.p?.id : x.fn === pick.fn)) ? pick : word ? flat[0] : pick
  const look = (v: string, at: number) => {
    const left = v.slice(0, at)
    // Inside quotes only a column name makes sense, and only right after prop(.
    const inProp = /\bprop\(\s*"([^"]*)$/.exec(left)
    if (inProp) return setWord({ from: at - inProp[0].length, to: v[at] === '"' ? at + (v[at + 1] === ')' ? 2 : 1) : at, q: inProp[1] })
    if (((left.match(/"/g) || []).length % 2)) return setWord(null)
    const w = /[\p{L}_][\p{L}\p{N}_]*$/u.exec(left)
    setWord(w ? { from: at - w[0].length, to: at, q: w[0] } : null)
  }
  const put = (x: { fn?: Fn; p?: Prop }) => {
    const e = ta.current!
    const from = word?.from ?? e.selectionStart, to = word?.to ?? e.selectionEnd
    const op = x.fn && ['and', 'or', 'not'].includes(x.fn[0])
    const t = x.p ? `prop("${x.p.name.replace(/(["\\])/g, '\\$1')}")` : op ? x.fn![0] + ' ' : x.fn![0] + '()'
    const n = src.slice(0, from) + t + src.slice(to), at = from + t.length - (x.fn && !op && !['now', 'today', 'pi', 'e', 'id'].includes(x.fn[0]) ? 1 : 0)
    setSrc(n); setWord(null)
    requestAnimationFrame(() => { e.focus(); e.setSelectionRange(at, at) })
  }
  const bad = out?.err
  const done = async () => { if (bad) return; if (save) { save(src.trim()); close(); return } if (src.trim() === first.trim() || (await setProp(db, p!.id, { formula: { src: src.trim() } }))) close() }
  const key = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape') return
    e.stopPropagation()
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); done(); return }
    if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); if (word && cur) put(cur); else { const t = e.currentTarget, at = t.selectionStart; setSrc(src.slice(0, at) + '  ' + src.slice(t.selectionEnd)); requestAnimationFrame(() => t.setSelectionRange(at + 2, at + 2)) } return }
    if (word && flat.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); const i = flat.findIndex((x) => x === cur || (x.p ? x.p.id === cur?.p?.id : x.fn === cur?.fn)); setPick(flat[(i + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length]); return }
    if (word && cur && e.key === 'Enter' && !e.shiftKey && word.q.length > 0 && (cur.p ? fold(cur.p.name) !== f || /prop\(/.test(src.slice(word.from, word.to)) : cur.fn![0] !== word.q)) { e.preventDefault(); put(cur); return }
    // Brackets and quotes close themselves, and typing the closing one steps over it.
    const t = e.currentTarget, a = t.selectionStart, b = t.selectionEnd, pair = ({ '(': ')', '[': ']', '"': '"' } as Record<string, string>)[e.key]
    if ([')', ']', '"'].includes(e.key) && a === b && src[a] === e.key) { e.preventDefault(); t.setSelectionRange(a + 1, a + 1); look(src, a + 1); return }
    if (pair && !(e.key === '"' && /[\w"]$/.test(src.slice(0, a)) && a === b)) { e.preventDefault(); const n = src.slice(0, a) + e.key + src.slice(a, b) + pair + src.slice(b); setSrc(n); requestAnimationFrame(() => { t.setSelectionRange(a + 1, b + 1); look(n, a + 1) }) }
    if (e.key === 'Backspace' && a === b && a > 0 && ['()', '[]', '""'].includes(src.slice(a - 1, a + 1))) { e.preventDefault(); const n = src.slice(0, a - 1) + src.slice(a + 1); setSrc(n); requestAnimationFrame(() => { t.setSelectionRange(a - 1, a - 1); look(n, a - 1) }) }
  }
  useEffect(() => { list.current?.querySelector('.mi.at')?.scrollIntoView({ block: 'nearest' }) }, [cur])
  const r = row ? rowOf(db, row) : null
  const same = (x: { fn?: Fn; p?: Prop }) => (x.p ? x.p.id === cur?.p?.id : x.fn === cur?.fn)
  return <div className="fx">
    <div className="fx-in"><pre ref={back} dir="ltr" aria-hidden dangerouslySetInnerHTML={{ __html: paint(src, bad ? out.at : null, names) }} /><textarea ref={ta} dir="ltr" spellCheck={false} value={src} placeholder={'prop("' + (props.find((x) => x.type === 'number')?.name || 'Price') + '") * 2'} aria-label={L('المعادلة', 'Formula')} onChange={(e) => { setSrc(e.target.value); look(e.target.value, e.target.selectionStart) }} onKeyDown={key} onClick={(e) => look(src, e.currentTarget.selectionStart)} onScroll={(e) => { back.current!.scrollTop = e.currentTarget.scrollTop }} /></div>
    <div className={cx('fx-out', bad && 'bad')}>{!src.trim() ? <span className="dim">{L('اكتب المعادلة، والنتيجة هتظهر هنا على صف حقيقي.', 'Write the formula and the answer shows here on a real row.')}</span> : bad ? <><TriangleAlert size={15} /><span>{errText(out.err)}</span></> : out ? <><CircleCheck size={15} className="okc" /><span className="mut ell" dir="auto">{out.title ?? r?.title ?? UNTITLED()}</span><b>=</b><span className="fx-v" dir="auto">{out.v == null || out.v === '' || (Array.isArray(out.v) && !out.v.length) ? <i className="dim">{L('فاضي', 'Empty')}</i> : <Fv v={out.v} p={p} />}</span></> : null}
      <span className="sp" /><button className="btn sm main" disabled={!!bad} onClick={done} data-tip={L('احفظ', 'Save') + '|Mod+Enter'}>{L('تمام', 'Done')}</button></div>
    <div className="fx-b"><div className="fx-l" ref={list}>
      {!!vars?.length && <><div className="mhead">{L('قيم من الخطوات', 'Values from steps')}</div>{vars.map((v) => <div key={v} className="mi" onMouseDown={(e) => { e.preventDefault(); const t = ta.current!, at = word?.from ?? t.selectionStart; setSrc(src.slice(0, at) + v + src.slice(word?.to ?? t.selectionEnd)) }}><span className="mtx"><span dir="ltr">{v}</span></span></div>)}</>}
      {!!hitP.length && <div className="mhead">{L('الأعمدة', 'Properties')}</div>}
      {hitP.map((x) => <div key={x.id} className={cx('mi', same({ p: x }) && 'at')} onPointerMove={() => !same({ p: x }) && setPick({ p: x })} onMouseDown={(e) => { e.preventDefault(); put({ p: x }) }}><span className="mic"><PropIcon p={x} s={15} /></span><span className="mtx"><span dir="auto">{x.name}</span></span></div>)}
      {hitF.map(([n, l]) => <div key={n}><div className="mhead">{n}</div>{l.map((x) => <div key={x[0]} className={cx('mi', same({ fn: x }) && 'at')} onPointerMove={() => !same({ fn: x }) && setPick({ fn: x })} onMouseDown={(e) => { e.preventDefault(); put({ fn: x }) }}><span className="mic fxf">ƒ</span><span className="mtx"><span dir="ltr">{x[0]}</span></span></div>)}</div>)}
      {!flat.length && <div className="mempty">{L('مفيش حاجة بالاسم ده', 'Nothing by that name')}</div>}
    </div><div className="fx-h">{cur?.fn ? <><b dir="ltr">{cur.fn[0]}</b><p>{L(cur.fn[2], cur.fn[3])}</p><small className="mut">{L('شكلها', 'How to write it')}</small><code dir="ltr">{cur.fn[1]}</code><small className="mut">{L('مثال', 'Example')}</small><code dir="ltr">{cur.fn[4]}</code></> : cur?.p ? <><b className="row"><PropIcon p={cur.p} />{cur.p.name}</b><p>{L('عمود من نوع ', 'Column type: ')}{typeName(cur.p.type)}. {L(...(PROP_HINT[cur.p.type] || ['', '']))}</p><code dir="ltr">{`prop("${cur.p.name}")`}</code></> : <><b><Sparkles size={15} /> {L('ازاي تكتب معادلة', 'How formulas work')}</b><p>{L('دوس على عمود أو دالة من القايمة عشان تتحط في المعادلة. تقدر كمان تكتبها بالنقطة زي Notion:', 'Click a column or function in the list to add it. You can also use dots, as in Notion:')}</p><code dir="ltr">{'prop("Tasks").filter(current.prop("Done")).length()'}</code><p className="dim">{L(`احفظ بـ ${keys('Mod+Enter')}، وكمّل الاسم بـ Tab.`, `Save with ${keys('Mod+Enter')}, complete a name with Tab.`)}</p></>}</div></div>
  </div>
}
export const FN_HELP = ALL
