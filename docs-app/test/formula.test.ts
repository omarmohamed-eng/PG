import test from 'node:test'
import assert from 'node:assert/strict'
import { compile, runFormula, toText, toStored, toShown, type FCtx, type FV } from '../shared/formula.ts'
import { parseWall } from '../shared/dates.ts'

const NOW = parseWall('2023-08-30T17:55')!
const data: Record<string, Record<string, FV>> = {
  p1: { Name: 'Campaign', Price: 25, Done: true, Due: { k: 'date', s: parseWall('2023-09-07')! }, Tags: ['a', 'b'], Tasks: [{ k: 'page', id: 't1' }, { k: 'page', id: 't2' }], Empty: null, سعر: 10 },
  t1: { Status: 'Done', Points: 3 },
  t2: { Status: 'Open', Points: 5 },
}
const ctx: FCtx = {
  now: NOW, lang: 'en', page: { k: 'page', id: 'p1' },
  prop: (p, n) => { if (!(n in data[p.id])) throw new Error('no prop ' + n); return data[p.id][n] },
  title: (id) => 'Title ' + id,
}
const run = (s: string) => runFormula(compile(s), ctx)
const eq = (s: string, v: any) => assert.deepEqual(run(s), v, s)

test('arithmetic and order of operations', () => {
  eq('1 + 2 * 3', 7); eq('(1 + 2) * 3', 9); eq('2 ^ 3 ^ 2', 512); eq('-2 + 5', 3); eq('5 % 10', 5); eq('10 / 4', 2.5); eq('10 / 0', null)
  eq('1 < 2 and 3 >= 3', true); eq('not true or true', true); eq('!(1 == 2)', true); eq('not 1 == 2', true)
})
test('the examples on the Notion help page', () => {
  eq('if(true, 1, 2)', 1); eq('ifs(false, 1, false, 2, 3)', 3); eq('let(radius, 4, round(pi() * radius ^ 2))', 50); eq('lets(base, 3, height, 8, base * height / 2)', 12)
  eq('empty(0)', true); eq('empty([])', true); eq('length("hello")', 5); eq('substring("Notion", 0, 3)', 'Not'); eq('contains("Notion", "ot")', true)
  eq('test("Notion", "Not")', true); eq('match("Notion Notion", "Not")', ['Not', 'Not']); eq('replace("Notion Notion", "N", "M")', 'Motion Notion'); eq('replaceAll("Notion Notion", "N", "M")', 'Motion Motion')
  eq('repeat("0", 4)', '0000'); eq('"   notion   ".trim()', 'notion'); eq('split("apple,pear,orange", ",")', ['apple', 'pear', 'orange']); eq('format(1234)', '1234')
  eq('formatDate(now(), "MM/DD/YYYY")', '08/30/2023'); eq('median(1, 2, 4)', 2); eq('round(1.234, 2)', 1.23); eq('ceil(0.4)', 1); eq('log2(1024)', 10); eq('sign(-10)', -1)
  eq('dateBetween(now(), parseDate("2022-09-07"), "days")', 357); eq('join(["a", "b", "c"], ", ")', 'a, b, c'); eq('toNumber("2")', 2); eq('sum([1, 2], 3)', 6); eq('mean(1, 2, 3)', 2)
})
test('dot notation, lists and current', () => {
  eq('prop("Tasks").length()', 2); eq('prop("Tasks").map(current.prop("Points")).sum()', 8); eq('prop("Tasks").filter(current.prop("Status") == "Done").length()', 1)
  eq('[3, 1, 2].sort()', [1, 2, 3]); eq('[1, 2, 3].map(current * index)', [0, 2, 6]); eq('[1, 2, 2].unique().reverse()', [2, 1]); eq('[1, 2, 3].at(-1)', 3); eq('[[1], [2, 3]].flat()', [1, 2, 3])
  eq('["a", "b"].findIndex(current == "b")', 1); eq('[1, 2].some(current > 1)', true); eq('prop("Tasks").every(current.prop("Points") > 3)', false)
})
test('text joins and Arabic names', () => {
  eq('"السعر: " + prop("سعر") + " ريال"', 'السعر: 10 ريال'); eq('prop("Name") + "!"', 'Campaign!'); eq('prop("Empty") + 1', 1); eq('prop("Empty") * 2', null)
  eq('formatNumber(1234.5, "sar", 2)', 'SAR 1,234.50'); eq('formatNumber(0.25, "percent")', '25%')
  assert.equal(runFormula(compile('formatNumber(1234.5, "sar", 2)'), { ...ctx, lang: 'ar' }), '1,234.50 ر.س')
})
test('dates', () => {
  assert.equal(toText(run('dateAdd(prop("Due"), 1, "months")'), ctx), 'October 7, 2023')
  eq('prop("Due") > now()', true); eq('dateBetween(prop("Due"), today(), "days")', 8); eq('day(prop("Due"))', 4); eq('month(prop("Due"))', 9); eq('week(prop("Due"))', 36)
  eq('formatDate(prop("Due"), "MMMM D, YYYY", "en")', 'September 7, 2023'); eq('formatDate(prop("Due"), "D MMMM", "ar")', '7 سبتمبر')
  eq('dateEnd(dateRange(today(), prop("Due"))) == prop("Due")', true)
})
test('style and link keep their parts', () => {
  assert.deepEqual(run('style("Hot", "b", "red") + " now"'), { k: 'rich', parts: [{ x: 'Hot', b: 1, col: 'red' }, { x: ' now' }] })
  assert.deepEqual(run('link("Site", "javascript:alert(1)")'), { k: 'rich', parts: [{ x: 'Site', href: 'https://alert(1)' }] })
})
test('mistakes are reported, not swallowed', () => {
  assert.throws(() => run('1 +'), /incomplete/); assert.throws(() => run('foo(1)'), /no_function:foo/); assert.throws(() => run('foo'), /unknown:foo/); assert.throws(() => run('"abc'), /unclosed_text/)
})
test('saving by id survives a rename', () => {
  const st = toStored('prop("Price") * 2 + prop("Tasks").map(current.prop("Price")).sum()', [{ id: 'x1', name: 'Price' }, { id: 'x2', name: 'Tasks' }])
  assert.equal(st, 'prop("#x1") * 2 + prop("#x2").map(current.prop("Price")).sum()')
  assert.equal(toShown(st, [{ id: 'x1', name: 'Cost' }, { id: 'x2', name: 'Tasks' }]), 'prop("Cost") * 2 + prop("Tasks").map(current.prop("Price")).sum()')
})
test('the older function spellings Notion still accepts', () => {
  eq('and(true, 1 < 2)', true); eq('or(false, false)', false); eq('not(empty(""))', false); eq('larger(3, 2)', true); eq('smallerEq(3, 2)', false); eq('unaryMinus(4)', -4)
  eq('[1, 2, 3, 4].splice(1, 2)', [1, 4]); eq('[1, 2].count()', 2)
  assert.throws(() => compile('if(false, nope(1), 2)'), /no_function:nope/)
})
