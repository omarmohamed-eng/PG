// Cutting a page into slides.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nameOfSlide, slideAt, slidesOf } from '../shared/slides.ts'
import type { J } from '../shared/schema.ts'

let n = 0
const b = (t: string, s = '', kids?: J[]): J => ({ type: 'blk', attrs: { t, id: 'b' + ++n }, content: [{ type: 'line', content: s ? [{ type: 'text', text: s }] : [] }, ...(kids ? [{ type: 'kids', content: kids }] : [])] }) as J
const line = (): J => ({ type: 'divider', attrs: { id: 'd' + ++n } }) as J
const says = (l: J[][]) => l.map((s) => s.map((x) => x.content?.[0]?.content?.map((c) => c.text).join('') ?? x.type))

test('dividers end a slide, and headings then stay where they are', () => {
  const doc = [b('p', 'مقدمة'), line(), b('h1', 'الخطة'), b('p', 'أول'), b('h2', 'التفاصيل'), line(), line(), b('p', ''), b('p', 'آخر'), b('p', '')]
  assert.deepEqual(says(slidesOf(doc)), [['مقدمة'], ['الخطة', 'أول', 'التفاصيل'], ['آخر']])
})
test('without dividers the big headings begin a slide', () => {
  const doc = [b('p', 'مقدمة'), b('p', ''), b('h1', 'الخطة'), b('h2', 'يناير'), b('p', 'أول'), b('h3', 'جزء'), b('h2', 'فبراير'), b('p', 'تاني')]
  assert.deepEqual(says(slidesOf(doc)), [['مقدمة'], ['الخطة'], ['يناير', 'أول', 'جزء'], ['فبراير', 'تاني']])
})
test('blank lines inside a slide stay, a list of contents and a path do not show, and an empty page has no slides', () => {
  const doc = [{ type: 'toc', attrs: { id: 'x' } } as J, { type: 'crumbs', attrs: { id: 'y' } } as J, b('p', 'أ'), b('p', ''), b('p', 'ب'), { type: 'media', attrs: { id: 'm', k: 'image' } } as J]
  assert.deepEqual(says(slidesOf(doc)), [['أ', '', 'ب', 'media']])
  assert.deepEqual(slidesOf([b('p', ''), line(), b('p', '')]), [])
  assert.deepEqual(says(slidesOf([b('p', '', [b('p', 'جوه')])])), [['']], 'an empty line that holds others is not blank')
})
test('a slide is called by its first words, and found by any block in it', () => {
  const inner = b('p', 'جوه الاتنين'), l = slidesOf([b('h2', 'أول عنوان'), b('p', 'x'), b('h2', 'تاني عنوان'), b('toggle', 'قايمة', [inner])])
  assert.deepEqual(l.map(nameOfSlide), ['أول عنوان', 'تاني عنوان'])
  assert.equal(nameOfSlide([b('p', 'كلمة '.repeat(40))]).length <= 60, true)
  assert.equal(slideAt(l, inner.attrs!.id), 1)
  assert.equal(slideAt(l, 'nowhere'), -1)
})
