// Rows from a sheet become tests: with or without a line of headings, one row for each step or all steps in one cell.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCsv, stepsFrom, testsFrom, testsOf } from '../shared/sheet.js';

const read = (...rows) => testsOf(parseCsv(rows.map((r) => r.join('\t')).join('\n')));

test('without headings a row is the name, the folder, what to do and what should happen', () => {
  assert.deepEqual(
    read(
      ['Book a visit', 'Booking', 'Open the link', 'The doctors show'],
      ['', '', 'Press 10:00', 'The visit is booked'],
      ['Cancel a visit', 'Booking', 'Press cancel', ''],
    ),
    [
      {
        name: 'Book a visit',
        folder: 'Booking',
        steps: [
          { do: 'Open the link', see: 'The doctors show' },
          { do: 'Press 10:00', see: 'The visit is booked' },
        ],
      },
      { name: 'Cancel a visit', folder: 'Booking', steps: [{ do: 'Press cancel', see: '' }] },
    ],
  );
  assert.deepEqual(read(['Book a visit'], ['Cancel a visit']), [
    { name: 'Book a visit', steps: [] },
    { name: 'Cancel a visit', steps: [] },
  ]);
});
test('headings say which column is which, in any order and in Arabic too', () => {
  assert.deepEqual(
    read(
      ['ID', 'Priority', 'Title', 'Section', 'Preconditions', 'Steps', 'Expected Result'],
      ['C7', 'High', 'Pay', 'Money', 'A card', 'Pay', 'A receipt'],
    ),
    [{ name: 'Pay', folder: 'Money', ready: 'A card', priority: 2, steps: [{ do: 'Pay', see: 'A receipt' }] }],
  );
  assert.deepEqual(
    read(
      ['المجلد', 'اسم الاختبار', 'الخطوة', 'النتيجة المتوقعة', 'الأولوية'],
      ['الدفع', 'دفع الزيارة', 'اضغط ادفع', 'يظهر الإيصال', 'عالية'],
    ),
    [{ name: 'دفع الزيارة', folder: 'الدفع', priority: 2, steps: [{ do: 'اضغط ادفع', see: 'يظهر الإيصال' }] }],
  );
  assert.equal(read(['Title', 'Open the link'], ['Pay', 'Press']).length, 2, 'one word that could be a heading is not enough');
});
test('several lines in one cell are several steps', () => {
  const [a, b] = testsOf(
    parseCsv(
      'Name,Steps,Expected\nPay,"1. Open\n2. Press pay","1. The amount\n2. A receipt"\nRefund,"- Open\n- Press refund","The money is back"\n',
    ),
  );
  assert.deepEqual(a.steps, [
    { do: 'Open', see: 'The amount' },
    { do: 'Press pay', see: 'A receipt' },
  ]);
  assert.deepEqual(b.steps, [
    { do: 'Open', see: '' },
    { do: 'Press refund', see: 'The money is back' },
  ]);
});
test('the first row without a name has nothing to belong to and is left out', () => {
  assert.deepEqual(read(['', '', 'Lost', ''], ['Pay', '', 'Press', '']), [{ name: 'Pay', steps: [{ do: 'Press', see: '' }] }]);
});
test('pasted cells keep their commas, and a pasted CSV text is still a CSV', () => {
  assert.deepEqual(testsFrom('Pay, then print\tMoney\tOpen, then press\tA, b, c'), [
    { name: 'Pay, then print', folder: 'Money', steps: [{ do: 'Open, then press', see: 'A, b, c' }] },
  ]);
  assert.deepEqual(
    testsFrom('Pay, then print\nRefund, then print').map((x) => x.name),
    ['Pay, then print', 'Refund, then print'],
  );
  assert.deepEqual(
    testsFrom('Name,Step\nPay,Press').map((x) => [x.name, x.steps.length]),
    [['Pay', 1]],
  );
});
test('steps can be pasted as two columns or as a list, and one line is only text', () => {
  assert.deepEqual(stepsFrom('Open\tA list\nPress\tA receipt\n'), [
    { do: 'Open', see: 'A list' },
    { do: 'Press', see: 'A receipt' },
  ]);
  assert.deepEqual(stepsFrom('1. Open, then wait\n2. Press\n'), [
    { do: 'Open, then wait', see: '' },
    { do: 'Press', see: '' },
  ]);
  assert.equal(stepsFrom('Only one line\n'), null);
});
