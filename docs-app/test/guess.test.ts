import test from 'node:test'
import assert from 'node:assert/strict'
import { guessColumn, readDate, statusGroup } from '../shared/guess.ts'
import { decodeText, readCsv, writeCsv } from '../shared/csv.ts'

const now = Date.UTC(2027, 0, 13) // a Wednesday
const d = (s: string, order?: any) => { const v = readDate(s, { now, order }); return v ? [v.s, v.e].filter(Boolean).join(' > ') : null }
test('dates the way people and programs write them', () => {
  assert.equal(d('January 11, 2027'), '2027-01-11')
  assert.equal(d('January 11, 2027 → January 13, 2027'), '2027-01-11 > 2027-01-13')
  assert.equal(d('@January 11, 2027 10:30 AM (GMT+3) → 11:15 AM'), '2027-01-11T10:30 > 2027-01-11T11:15')
  assert.equal(d('Jan 5, 2027 12:00 AM'), '2027-01-05T00:00')
  assert.equal(d('2027-01-11 14:05'), '2027-01-11T14:05')
  assert.equal(d('2027/1/9'), '2027-01-09')
  assert.equal(d('11 يناير 2027'), '2027-01-11')
  assert.equal(d('١١ يناير ٢٠٢٧ ٣:٣٠ م'), '2027-01-11T15:30')
  assert.equal(d('11 – 13 يناير 2027'), '2027-01-11 > 2027-01-13')
  assert.equal(d('3 أغسطس – 5 أغسطس 2027'), '2027-08-03 > 2027-08-05')
  assert.equal(d('25/12/2026'), '2026-12-25')
  assert.equal(d('03/04/2027', 'mdy'), '2027-03-04')
  assert.equal(d('03/04/2027', 'dmy'), '2027-04-03')
  assert.equal(d('Today'), '2027-01-13'); assert.equal(d('Last Friday'), '2027-01-08'); assert.equal(d('Next Monday'), '2027-01-18')
  assert.equal(d('Monday, January 11, 2027'), '2027-01-11')
  assert.equal(d('hello 12'), null); assert.equal(d('12'), null); assert.equal(d('February 31, 2027'), null); assert.equal(d('Phase 1 2027'), null)
})
test('column types', () => {
  const t = (n: string, v: string[]) => { const g = guessColumn(n, v); return g.type + (g.fmt ? ':' + g.fmt : '') + (g.opts ? ':' + g.opts.join('|') : '') }
  assert.equal(t('Done', ['Yes', 'No', 'No']), 'checkbox')
  assert.equal(t('Budget', ['$1,200.50', '$300', '']), 'number:usd')
  assert.equal(t('Rate', ['12%', '7.5%']), 'number:percent')
  assert.equal(t('الميزانية', ['١٢٠٠ ريال', '٣٠٠ ريال']), 'number:sar')
  assert.equal(t('Phone', ['0501234567', '966501234567']), 'phone')
  assert.equal(t('Code', ['0012', '0013']), 'text')
  assert.equal(t('Site', ['https://a.com/x', 'www.b.com']), 'url')
  assert.equal(t('Mail', ['a@b.co', 'c@d.com']), 'email')
  assert.equal(t('Due', ['January 1, 2027', '', 'January 9, 2027 → January 12, 2027']), 'date')
  assert.equal(t('Status', ['Not started', 'Done', 'In progress']), 'status:Not started|Done|In progress')
  assert.equal(t('Priority', ['High', 'Low', 'high']), 'select:High|Low')
  assert.equal(t('Tags', ['Email, SMS', 'SMS', 'Push']), 'multi:Email|SMS|Push')
  assert.equal(t('Notes', ['Call them, then send the file', 'Nothing yet, waiting on Sam']), 'text')
  assert.equal(t('City', ['الرياض', 'جدة', 'الرياض', 'الرياض', 'جدة', 'جدة']), 'select:الرياض|جدة')
  assert.equal(t('Name', ['a', 'b', 'c', 'd', 'e']), 'text')
  assert.deepEqual(['Not started', 'In progress', 'Done', 'خلص', 'لسه ما بدأش', 'بيتكتب', 'Published'].map(statusGroup), ['todo', 'doing', 'done', 'done', 'todo', 'doing', 'done'])
})
test('CSV: quotes, line breaks, separators and old Arabic files', () => {
  assert.deepEqual(readCsv('\ufeffName,Note\r\n"A, B","line 1\nline ""2"""\r\nC,\r\n'), [['Name', 'Note'], ['A, B', 'line 1\nline "2"'], ['C', '']])
  assert.deepEqual(readCsv('a;b\n1;2,5'), [['a', 'b'], ['1', '2,5']])
  assert.deepEqual(readCsv('sep=;\na;b'), [['a', 'b']])
  assert.equal(decodeText(new Uint8Array([0xc7, 0xe1, 0xd1, 0xed, 0xc7, 0xd6])), 'الرياض')
  const rows = [['الاسم', 'x,y'], ['=1+1', '-5'], ['a\nb', '- not a number']]
  assert.deepEqual(readCsv(writeCsv(rows)), [['الاسم', 'x,y'], ["'=1+1", '-5'], ['a\nb', "'- not a number"]])
})
