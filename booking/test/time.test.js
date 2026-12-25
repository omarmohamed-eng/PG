const test = require('node:test'), assert = require('node:assert');
const { wallToUtc, dateIn, minutesIn, addDays, validDate, validTz } = require('../lib/time');
const { openSlots, cut } = require('../lib/slots');
const iso = (t) => new Date(t).toISOString();

test('Riyadh and Cairo differ by an hour in winter and meet in summer', () => {
  assert.equal(iso(wallToUtc('2027-01-12', 600, 'Asia/Riyadh')), '2027-01-12T07:00:00.000Z');
  assert.equal(iso(wallToUtc('2027-01-12', 600, 'Africa/Cairo')), '2027-01-12T08:00:00.000Z');
  assert.equal(iso(wallToUtc('2027-07-12', 600, 'Africa/Cairo')), '2027-07-12T07:00:00.000Z');
});
test('dates near midnight belong to the local day', () => {
  const t = Date.parse('2027-01-11T22:30:00Z');
  assert.equal(dateIn(t, 'Asia/Riyadh'), '2027-01-12'); assert.equal(dateIn(t, 'Africa/Cairo'), '2027-01-12'); assert.equal(dateIn(t, 'Europe/London'), '2027-01-11');
  assert.equal(minutesIn(t, 'Asia/Riyadh'), 90); assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
test('bad input is refused', () => { assert(!validDate('2027-02-30')); assert(validDate('2027-02-28')); assert(!validTz('Mars/Base')); assert(!validTz('')); });
test('cut removes a stretch from busy time', () => { assert.deepEqual(cut([[0, 10]], 3, 5), [[0, 3], [5, 10]]); assert.deepEqual(cut([[0, 10]], 0, 10), []); });

const base = { id: 1, kind: 'solo', mins: 60, step: 60, buffer_before: 0, buffer_after: 0, notice_mins: 0, horizon_days: 60, daily_max: 0, capacity: 1 };
const host = (o = {}) => ({ id: 1, tz: 'Asia/Riyadh', weekly: Array(7).fill([[600, 840]]), overrides: {}, bookings: [], external: [], ...o });
const now = Date.parse('2027-01-10T00:00:00Z'), from = wallToUtc('2027-01-12', 0, 'Asia/Riyadh'), to = from + 864e5;
const run = (t, hosts) => openSlots({ ...base, ...t }, hosts, from, to, now).map((s) => [minutesIn(s.start, 'Asia/Riyadh') / 60, s.hosts, s.seats]);
const at = (h, len = 1, x = {}) => ({ start: from + h * 36e5, end: from + (h + len) * 36e5, before: 0, after: 0, type_id: 1, ...x });

test('slots fill the working window', () => assert.deepEqual(run({}, [host()]).map((x) => x[0]), [10, 11, 12, 13]));
test('bookings, breaks and Google busy time close slots', () => {
  assert.deepEqual(run({}, [host({ bookings: [at(11)] })]).map((x) => x[0]), [10, 12, 13]);
  assert.deepEqual(run({ buffer_after: 15 }, [host({ bookings: [at(11)] })]).map((x) => x[0]), [12, 13]);
  assert.deepEqual(run({}, [host({ bookings: [at(11, 1, { after: 15 })] })]).map((x) => x[0]), [10, 13]);
  assert.deepEqual(run({}, [host({ external: [[from + 10.5 * 36e5, from + 11.5 * 36e5]] })]).map((x) => x[0]), [12, 13]);
});
test('a day off and special hours replace the week', () => { assert.deepEqual(run({}, [host({ overrides: { '2027-01-12': [] } })]), []); assert.deepEqual(run({}, [host({ overrides: { '2027-01-12': [[960, 1020]] } })]).map((x) => x[0]), [16]); });
test('the daily limit closes the whole day', () => assert.deepEqual(run({ daily_max: 1 }, [host({ bookings: [at(11)] })]), []));
test('round robin offers a time when anyone is free', () => assert.deepEqual(run({ kind: 'round' }, [host({ bookings: [at(10)] }), host({ id: 2 })])[0], [10, [2], 1]));
test('a team meeting needs everyone, across time zones', () => {
  const r = run({ kind: 'collective' }, [host({ bookings: [at(12)] }), host({ id: 2, tz: 'Africa/Cairo' })]);
  assert.deepEqual(r.map((x) => x[0]), [11, 13]); assert.deepEqual(r[0][1], [1, 2]);
});
test('a group time stays open until its seats are gone', () => {
  const g = { kind: 'group', capacity: 2 };
  assert.equal(run(g, [host({ bookings: [at(10)] })])[0][2], 1); assert.equal(run(g, [host({ bookings: [at(10), at(10)] })])[0][0], 11);
});

test('phone numbers from Egypt, Saudi Arabia and elsewhere', () => {
  const { phone } = require('../lib/country');
  for (const [raw, dial, out] of [['01012345678', '20', '+201012345678'], ['1012345678', '20', '+201012345678'], ['+20 010 1234 5678', '966', '+201012345678'], ['00966512345678', '20', '+966512345678'], ['966512345678', '966', '+966512345678'],
    ['٠٥١٢٣٤٥٦٧٨', '966', '+966512345678'], ['01012345678', '966', '+201012345678'], ['0512345678', '', '+966512345678'], ['02 2345 6789', '20', '+20223456789'], ['011 234 5678', '966', '+966112345678'], ['920012345', '966', '+966920012345'], ['+971501234567', '20', '+971501234567'], ['501234567', '971', '+971501234567'],
    ['', '20', ''], ['0101234567', '20', null], ['051234567', '966', null], ['+96651234567', '966', null], ['abc', '20', null], ['12345678', '', null]]) assert.equal(phone(raw, dial), out, raw);
});
