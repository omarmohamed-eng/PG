import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameHit, whoIs } from '../shared/names.js';

const TEAM = [
  'Omar Mohamed',
  'Marwa Abdelrehim',
  'Islam Fathy',
  'Ahmed Khaled',
  'Mostafa Reda',
  'Nour Hassan',
  'Laila Mansour',
  'Salma Sherif',
  'Youssef Nabil',
  'Karim Adel',
  'Hana Samir',
  'Ghada Othman',
  'Abdelrahman Gamal',
  'Mai Saeed',
].map((name, id) => ({ id, name }));
const find = (q) => whoIs(TEAM, q)?.name;

test('a name typed in Arabic finds the same name written in English', () => {
  const want = {
    عمر: 'Omar Mohamed',
    مروة: 'Marwa Abdelrehim',
    مروه: 'Marwa Abdelrehim',
    عبدالرحيم: 'Marwa Abdelrehim',
    إسلام: 'Islam Fathy',
    اسلام: 'Islam Fathy',
    فتحي: 'Islam Fathy',
    أحمد: 'Ahmed Khaled',
    خالد: 'Ahmed Khaled',
    محمد: 'Omar Mohamed',
    مصطفى: 'Mostafa Reda',
    نور: 'Nour Hassan',
    ليلى: 'Laila Mansour',
    سلمى: 'Salma Sherif',
    شريف: 'Salma Sherif',
    يوسف: 'Youssef Nabil',
    كريم: 'Karim Adel',
    هنا: 'Hana Samir',
    غادة: 'Ghada Othman',
    عثمان: 'Ghada Othman',
    عبدالرحمن: 'Abdelrahman Gamal',
    جمال: 'Abdelrahman Gamal',
    مي: 'Mai Saeed',
    سعيد: 'Mai Saeed',
    'نور حسن': 'Nour Hassan',
  };
  for (const [q, name] of Object.entries(want)) assert.equal(find(q), name, q);
});
test('the start of a name is enough while typing, and a stranger finds nobody', () => {
  assert.equal(find('مرو'), 'Marwa Abdelrehim');
  assert.equal(find('مصط'), 'Mostafa Reda');
  assert.equal(find('Youss'), 'Youssef Nabil');
  assert.equal(find('زينب'), undefined);
  assert.equal(find('Peter'), undefined);
  assert.equal(find(''), undefined);
});
test('a name typed in English finds a name written in Arabic', () => {
  const team = ['عمر محمد', 'مروة عبدالرحيم', 'نور الشريف'].map((name, id) => ({ id, name }));
  assert.equal(whoIs(team, 'omar').name, 'عمر محمد');
  assert.equal(whoIs(team, 'Marwa').name, 'مروة عبدالرحيم');
  assert.equal(whoIs(team, 'nour').name, 'نور الشريف');
  assert.equal(whoIs(team, 'ahmed'), undefined);
});
test('two names that sound close stay two people', () => {
  assert.equal(nameHit('Marwa Adel', 'عمر'), 0);
  assert.equal(nameHit('Omar Adel', 'مروة'), 0);
  assert.equal(nameHit('Ahmed Ali', 'محمد'), 0);
  assert.equal(nameHit('Mohamed Ali', 'أحمد'), 0);
});
