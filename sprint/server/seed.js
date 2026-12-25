// Demo content: an invented team and its projects, with a past, so every page has something true to show.
import { all, get, insert, run, setSetting, tx, update } from './db.js';
import * as Plans from './plans.js';
import * as P from './projects.js';
import * as Promises from './promises.js';
import * as Q from './quality.js';
import * as items from './items.js';
import * as Welcome from './welcome.js';
import * as W from './workspace.js';
import { addDays, boxList, dayOf, isWorkday, startOf, today, token } from './util.js';

let r = 7;
const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647,
  pick = (l) => l[Math.floor(rnd() * l.length)],
  int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const at = (d, h = 9 + rnd() * 8) => {
  const t = new Date(Date.parse(startOf(d)) + h * 36e5).toISOString(),
    n = new Date(Date.now() - 6e4).toISOString();
  return t < n ? t : n;
};
const back = (d, n) => {
    let x = d;
    while (n > 0) {
      x = addDays(x, -1);
      if (isWorkday(x)) n--;
    }
    return x;
  },
  ahead = (d, n) => {
    let x = d;
    while (n > 0) {
      x = addDays(x, 1);
      if (isWorkday(x)) n--;
    }
    return x;
  };
const PEOPLE = [
  ['laila', 'Laila Mansour', 'owner', 'Head of product', 4],
  ['nour', 'Nour Hassan', 'member', 'Mobile developer', 0],
  ['karim', 'Karim Adel', 'admin', 'Backend lead', 1],
  ['salma', 'Salma Fathy', 'member', 'Backend developer', 2],
  ['youssef', 'Youssef Nabil', 'member', 'Platform engineer', 3],
  ['hana', 'Hana Samir', 'member', 'Designer and front end', 5],
  ['mostafa', 'Mostafa Reda', 'member', 'Tester', 6],
  ['rana', 'Rana Zaki', 'guest', 'Client', 7],
];
const PAST = {
  book: [
    'Patient sees free slots by doctor',
    'Reception adds a walk-in visit',
    'Clinic hours per branch',
    'Move a visit by dragging it',
    'Doctor profile page',
    'Show the waiting list for today',
    'Book for a family member',
    'Block double tap on the book button',
    'Branch map and directions',
    'Choose the visit type first',
    'Repeat visit in one tap',
    'Colour the calendar by doctor',
  ],
  pay: [
    'Receipt with the tax number',
    'Refund a cancelled visit',
    'Pay part now and part later',
    'Daily cash report',
    'Insurance card photo',
    'Discount codes',
    'Invoice numbers without gaps',
    'Export payments to a sheet',
  ],
  rx: [
    'Print the prescription on A5',
    'Drug search in Arabic and English',
    'Warn about two drugs that clash',
    'Dose templates per doctor',
    'Sign the prescription on the tablet',
    'Attach lab results',
  ],
  rem: [
    'Send the visit link by SMS',
    'Reminder two hours before',
    'Patient confirms from the message',
    'Quiet hours for messages',
    'Birthday message',
    'Count of messages per clinic',
  ],
  plat: [
    'Nightly backup check',
    'Sign in with a code',
    'Faster first screen',
    'Log who opened a file',
    'Split the images service',
    'Errors reach the team chat',
    'Upgrade the database',
    'Staging copy with fake names',
    'Limit on failed sign-ins',
    'Remove unused packages',
  ],
};
const BUGS = [
  'Search is empty after going back',
  'Wrong total when a discount is removed',
  'Keyboard hides the save button',
  'Arabic text cut in the receipt',
  'Visit appears twice after a refresh',
  'Photo upload stops at 99%',
  'Time zone wrong for Riyadh branch',
  'Doctor cannot open an old file',
  'Reminder sent after cancelling',
  'Slow list with 5,000 patients',
  'Print leaves an empty page',
  'Notification opens the wrong visit',
];
const NOW = [
  [219, 'Story', 'To do', 'Send the invoice as a PDF on WhatsApp', 'pay', 5, 'salma', 3],
  [222, 'Task', 'To do', 'Open a test account with the payment provider', 'pay', 1, 'laila', 2],
  [236, 'Bug', 'To do', 'Long Arabic names break the prescription header', 'rx', 2, 'hana', 3],
  [225, 'Story', 'In progress', 'Pay for the visit with mada or Apple Pay', 'pay', 8, 'salma', 2],
  [214, 'Story', 'In progress', "Patient picks a free slot from the doctor's calendar", 'book', 5, 'nour', 2],
  [228, 'Task', 'In progress', 'Move patient photos to the new storage', 'plat', 3, 'youssef', 4],
  [231, 'Bug', 'In review', 'Double booking when two receptionists save at once', 'book', 3, 'karim', 1],
  [238, 'Bug', 'In review', "Calendar shows yesterday's date after midnight", 'book', 1, 'nour', 3],
  [229, 'Story', 'Testing', 'Patient cancels or moves a visit from the link', 'book', 5, 'mostafa', 3],
  [233, 'Task', 'Testing', 'Load test for the booking API', 'plat', 2, 'mostafa', 3],
  [211, 'Story', 'Done', 'Reminder one day before the visit', 'rem', 5, 'nour', 2],
  [207, 'Story', 'Done', 'Doctor repeats the last prescription in one tap', 'rx', 3, 'hana', 3],
  [205, 'Story', 'Done', "Block the doctor's leave days in the calendar", 'book', 3, 'karim', 3],
];
const NEXT = [
  ['Story', 'Pay a deposit to hold the slot', 'pay', 5, 2],
  ['Story', 'Waiting list fills a cancelled slot by itself', 'book', 8, 2],
  ['Bug', 'Back button closes the booking page', 'book', 2, 3],
  ['Task', 'Rotate the keys of the message provider', 'plat', 1, 2],
  ['Story', "Reminder in the patient's language", 'rem', 3, 3],
];
const LATER = [
  ['Story', 'Video visit from the booking link', 'book', 13, 3],
  [
    'Story',
    'Clinic rating after the visit',
    'rem',
    null,
    4,
    '<p>An hour after the visit the patient gets one question: how was it, from 1 to 5. A low answer reaches the branch manager the same day.</p><h3>Done when</h3><ul><li><p>One message for each visit, never two.</p></li><li><p>The manager sees the rating next to the visit.</p></li><li><p>The average of each doctor is in the monthly report.</p></li></ul>',
  ],
  ['Story', 'Install and pay later with instalments', 'pay', 8, 3],
  ['Story', 'Send the prescription to the pharmacy', 'rx', 8, 2],
  ['Bug', 'Tablet turns the signature sideways', 'rx', 2, 3],
  ['Task', 'Remove the old booking page', 'plat', 2, 4],
  [
    'Story',
    'Copy a branch with its settings',
    'book',
    null,
    4,
    '<p>Opening a new branch means two hours of typing. One button should copy the working hours, rooms, services and prices of another branch.</p><h3>Done when</h3><ul><li><p>The new branch starts closed, so nobody books in it by mistake.</p></li><li><p>Doctors are not copied.</p></li></ul>',
  ],
  ['Story', 'Doctors see their own numbers', 'plat', 5, 3],
  ['Bug', 'Empty state is missing in the archive', 'plat', 1, 5],
  ['Story', 'Allergy warning on the first screen', 'rx', 3, 2],
  ['Task', 'Write the help pages for reception', 'plat', null, 4],
  [
    'Story',
    'Group reminder for vaccination days',
    'rem',
    null,
    4,
    '<p>Reception picks a day and an age group, and every patient on the list gets a reminder in their own language.</p><h3>Open question</h3><p>Does the family get one message, or one for each child?</p>',
  ],
  [
    'Story',
    'Choose a female or male doctor',
    'book',
    null,
    3,
    '<p>A filter on the list of doctors, and the choice is kept for the next visit.</p>',
  ],
  ['Task', 'Accessibility check of the patient pages', 'plat', null, 3],
  ['Bug', 'Export opens with broken Arabic in Excel', 'pay', 2, 2],
  ['Story', 'Family file with one payment', 'pay', 8, 4],
];
const OTHER = {
  GYM: {
    name: 'Gym app',
    template: 'kanban',
    color: 1,
    lead: 'nour',
    epics: [
      ['Entry by QR code', 0, 24],
      ['Classes and coaches', 10, 45],
      ['Renewals', 30, 70],
    ],
    list: [
      'Member opens the gate with a code',
      'Coach marks who came',
      'Freeze a subscription',
      'Class with a limit on places',
      'Reminder a week before renewal',
      'Family subscription',
      'Body measurements chart',
      'Cash drawer at closing',
      'Member moves to another branch',
      'Trial day for a friend',
      'Coach pay by class',
      'Lost code gets replaced',
      'Renew from the message',
      'Offer for members who left',
      'Locker numbers',
      'Peak hours chart',
    ],
  },
  LOG: {
    name: 'Logistics',
    template: 'scrum',
    color: 2,
    lead: 'youssef',
    epics: [
      ['Live map of trucks', -6, 30],
      ['Pallets by QR code', 14, 50],
      ['Customer portal', 40, 85],
    ],
    list: [
      'Driver opens the trip without an app',
      'Truck stops for more than an hour',
      'Scan a pallet into a truck',
      'Signature on delivery',
      'Customer follows the shipment',
      'Two editions, Egypt and Saudi',
      'Cost per kilometre',
      'Customs papers checklist',
      'Warehouse count by phone',
      'Return trip offers',
      'Fuel card import',
      'Late shipment warning',
      'Contract prices',
      'Driver papers that expire',
    ],
  },
  TSK: {
    name: 'Tasks',
    template: 'kanban',
    color: 3,
    lead: 'karim',
    epics: [
      ['Office in 3D', -10, 20],
      ['Goals and portfolios', 15, 60],
    ],
    list: [
      'Room names from the meeting',
      'Status that ends by itself',
      'Portfolio with traffic lights',
      'Weekly summary by voice',
      'Two people on one task',
      'Forms with conditions',
      'Faster search',
      'Dark colours for the office',
      'Calendar feed',
      'Copy a project',
      'Approval by phone',
    ],
  },
  SCH: {
    name: 'School',
    template: 'scrum',
    color: 6,
    lead: 'hana',
    epics: [
      ['Teacher attendance', 0, 28],
      ['Extra periods', 20, 55],
    ],
    list: [
      'Teacher signs in from the gate',
      'Principal sees who is missing',
      'Give the period to a free teacher',
      'Count extra periods for pay',
      'Subject supervisor visits a class',
      'Message to all teachers',
      'Weekly period table',
      'Late three times this month',
      'Holiday calendar',
      'Print the day sheet',
    ],
  },
};
/** Folder, name, priority, the items it covers (a number or a title), what must be there first, and the steps. */
const TESTS = [
  [
    'Booking/Patient link',
    'Book a visit from the link',
    1,
    [214],
    'A clinic with two doctors and free times tomorrow.',
    [
      ['Open the link of the clinic on a phone', 'The doctors show with their pictures'],
      ['Choose a doctor, then tomorrow', 'Only free times show'],
      ['Press 10:00 and confirm', 'The page says the visit is booked, with its day and time'],
      ['Open the calendar at reception', "The visit is there with the patient's name"],
    ],
  ],
  [
    'Booking/Patient link',
    'Move a visit to another day',
    2,
    [229],
    'A visit booked for tomorrow.',
    [
      ['Open the link in the message', 'The visit shows with two buttons: move and cancel'],
      ['Press move and choose the day after', 'Only free times of that day show'],
      ['Confirm', 'The old time is free again and the new one is taken'],
    ],
  ],
  [
    'Booking/Patient link',
    'Cancel a visit from the link',
    2,
    [229],
    '',
    [
      ['Open the link in the message and press cancel', 'The page asks once before it cancels'],
      ['Confirm', 'Reception sees the time as free within a minute'],
    ],
  ],
  [
    'Booking/Reception',
    'Two receptionists save the same slot',
    1,
    [231],
    'Two computers signed in to the same branch.',
    [
      ['Open the same doctor and the same free slot on both', 'Both see the slot as free'],
      ['Press save on both within a second', 'One visit is saved'],
      ['Read the message on the second computer', 'It says who took the slot and offers the next free one'],
    ],
  ],
  [
    'Booking/Reception',
    'The calendar follows the day',
    3,
    ['Colour the calendar by doctor'],
    '',
    [
      ['Open the calendar at reception before midnight and leave it open', "Today's visits show"],
      ['Look at it again after midnight', 'The new day shows without a refresh'],
    ],
  ],
  [
    'Booking/Reception',
    'Nobody books on a leave day',
    2,
    [205],
    '',
    [
      ['Mark tomorrow as leave for a doctor', 'The day turns grey in the calendar'],
      ['Open the patient link of that doctor', 'Tomorrow offers no times'],
    ],
  ],
  [
    'Payments',
    'Pay with a mada card',
    1,
    [225],
    'A test account with the payment provider.',
    [
      ['Open a visit that is not paid and press pay', 'The amount is the same as at reception'],
      ['Pay with a mada test card', 'The visit turns to paid within ten seconds'],
      ['Open the receipt', 'It has the tax number and the last four digits of the card'],
    ],
  ],
  [
    'Payments',
    'Pay with Apple Pay',
    1,
    [225],
    'An iPhone with a test card.',
    [
      ['Open the visit in Safari and press Apple Pay', 'The sheet of the phone shows the clinic and the amount'],
      ['Confirm with the face or the code', 'The visit turns to paid'],
    ],
  ],
  [
    'Payments',
    'Refund a cancelled visit',
    2,
    ['Refund a cancelled visit'],
    '',
    [
      ['Cancel a paid visit at reception', 'It asks whether to give the money back'],
      ['Choose yes', 'The refund is in the report of the day with a minus sign'],
    ],
  ],
  [
    'Payments',
    'The invoice arrives on WhatsApp',
    3,
    [219],
    '',
    [
      ['Finish a visit that is paid', 'A message with a PDF arrives within a minute'],
      ['Open the PDF', 'Name, visit and total are right, in Arabic and in English'],
    ],
  ],
  [
    'Prescriptions',
    'Repeat the last prescription',
    2,
    [207],
    'A patient who had a prescription before.',
    [
      ['Open the patient as a doctor and press repeat', 'The drugs and doses of the last visit show'],
      ['Change one dose and sign', 'The new prescription has the new dose, the old one stays as it was'],
    ],
  ],
  [
    'Prescriptions',
    'Two drugs that clash give a warning',
    1,
    ['Warn about two drugs that clash'],
    '',
    [
      ['Add warfarin, then aspirin', 'A red warning names both drugs'],
      ['Sign anyway', 'It asks for a reason and keeps it in the file'],
    ],
  ],
  [
    'Prescriptions',
    'Long names fit on the printed page',
    3,
    [236],
    '',
    [
      ['Print a prescription for a patient with a name of five parts', 'The name takes two lines and covers nothing'],
      ['Print the same in English', 'The header has the same height'],
    ],
  ],
  [
    'Reminders',
    'The reminder comes one day before',
    2,
    [211],
    'A visit booked for tomorrow.',
    [
      ['Wait for the time of the reminder', 'One message arrives, with the clinic, the day and the time'],
      ['Press the link in it', 'The visit opens without signing in'],
    ],
  ],
  [
    'Reminders',
    'No messages in the quiet hours',
    3,
    ['Quiet hours for messages'],
    '',
    [
      ['Set the quiet hours from 22:00 to 08:00', 'They show in the settings of the clinic'],
      ['Book at 23:00 for the next evening', 'The message waits until 08:00'],
    ],
  ],
];
export function seed() {
  tx(build);
}
function build() {
  setSetting('company', 'DigiTell');
  setSetting('welcome', {
    title: 'Welcome to Sprint',
    body: 'Pick your project on the side, open the board, and move your first card. Press ? any time to see the keyboard shortcuts.',
  });
  const t = today(),
    U = {};
  const born = at(back(t, 120));
  for (const [k, name, role, title, color] of PEOPLE) {
    const id = insert('users', {
      email: `${k}@example.com`,
      name,
      role,
      title,
      color,
      onboarded: 1,
      created_at: born,
      last_seen_at: at(back(t, k === 'rana' ? 3 : 0)),
      prefs: { github: `${k}-dev` },
    });
    U[k] = get('SELECT * FROM users WHERE id=?', id);
  }
  const c = (u, when) => ({ user: U[u], via: 'user', at: when, silent: true });
  const team = (name, lead, capacity, m, color) =>
    W.saveTeam(c('laila'), { name, leadId: U[lead].id, capacity, color, members: m.map((x) => U[x].id) });
  const T = {
    mobile: team('Mobile', 'nour', 24, ['nour', 'hana'], 0),
    back: team('Backend', 'karim', 26, ['karim', 'salma'], 1),
    plat: team('Platform', 'youssef', 16, ['youssef', 'mostafa'], 3),
  };
  const teamOf = { nour: T.mobile, hana: T.mobile, karim: T.back, salma: T.back, youssef: T.plat, mostafa: T.plat };
  const make = (key, name, template, color, lead) => {
    const id = P.createProject(c('laila', born), { name, key, template, color, leadId: U[lead].id });
    const m = P.meta(U.laila, id);
    for (const u of ['nour', 'karim', 'salma', 'youssef', 'hana', 'mostafa'])
      P.setMember(c('laila'), id, U[u].id, u === lead ? 'admin' : 'member');
    return {
      id,
      key,
      s: Object.fromEntries(m.statuses.map((x) => [x.name, x.id])),
      t: Object.fromEntries(m.types.map((x) => [x.name, x.id])),
      m,
    };
  };

  // ---- Clinics app: six finished sprints, one running, one planned
  const p = make('CLN', 'Clinics app', 'scrum', 0, 'karim');
  P.setMember(c('laila'), p.id, U.rana.id, 'viewer');
  P.changeProject(c('laila'), p.id, {
    description: 'Booking, payments and prescriptions for clinics, for reception, doctors and patients.',
  });
  const comp = Object.fromEntries(
    [
      ['Patient app', 'nour'],
      ['Reception', 'hana'],
      ['API', 'karim'],
      ['Messages', 'salma'],
    ].map(([n, l]) => [n, P.saveComponent(c('laila'), p.id, { name: n, leadId: U[l].id })]),
  );
  const E = {};
  for (const [k, name, color, s, d] of [
    ['book', 'Online booking', 0, -60, 18],
    ['pay', 'Payments', 2, -30, 34],
    ['rx', 'Prescriptions', 6, -50, 46],
    ['rem', 'Reminders', 3, -40, 12],
    ['plat', 'Platform', 5, -80, 60],
  ])
    E[k] = items.create(c('laila', born), {
      projectId: p.id,
      typeId: p.t.Epic,
      summary: name,
      color,
      start: addDays(t, s),
      due: addDays(t, d),
      assigneeId: U[k === 'pay' ? 'salma' : k === 'plat' ? 'youssef' : k === 'rx' ? 'hana' : 'nour'].id,
    });
  for (const [k, d] of [
    ['plat', 78],
    ['book', 58],
    ['rx', 48],
    ['rem', 38],
    ['pay', 28],
  ])
    items.move(c('laila', at(back(t, d))), E[k], { to: p.s['In progress'] });
  const rel = (name, start, date, description) =>
    P.saveRelease(c('laila'), p.id, { name, start, date, description, ownerId: U[name < '2.4' ? 'laila' : 'karim'].id });
  const back14 = back(t, 5),
    V = {};
  let start = back14;
  for (let n = 0; n < 6; n++) start = back(start, 10);
  V['2.2'] = rel('2.2', start, addDays(start, 27), 'Prescriptions in two languages');
  V['2.3'] = rel('2.3', addDays(start, 28), addDays(back14, -2), 'Refunds and family files');
  V['2.4'] = rel('2.4', back14, ahead(t, 8), 'Book, pay and get a reminder without calling');
  V['2.5'] = rel('2.5', ahead(t, 9), ahead(t, 32), 'Waiting list and deposits');
  const flow = ['In progress', 'In review', 'Testing', 'Done'],
    devs = ['nour', 'karim', 'salma', 'youssef', 'hana'],
    repo = insert('repos', {
      name: 'acme/clinics-app',
      url: 'https://github.com/acme/clinics-app',
      token: token(18),
      secret: token(24),
      last_event_at: at(t),
      created_at: born,
    });
  let prNo = 20;
  const dev = (id, who, opened, merged, state, checks = 'success', num = ++prNo) => {
    const i = get('SELECT key, summary FROM items WHERE id=?', id),
      slug = `${i.key.toLowerCase()}-${i.summary
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 24)}`;
    const put = (kind, ref, row) =>
      run(
        'INSERT OR IGNORE INTO dev_items VALUES (?,?)',
        insert('dev', { repo_id: repo, kind, ref: String(ref), author: `${who}-dev`, ...row }),
        id,
      );
    put('branch', slug, { title: slug, state: merged ? 'deleted' : 'open', url: 'https://github.com/acme/clinics-app', at: opened });
    if (state !== 'branch') {
      const first = new Date(Date.parse(opened) + int(1, 9) * 36e5).toISOString();
      put('pr', num, {
        title: `${i.key} ${i.summary}`,
        url: `https://github.com/acme/clinics-app/pull/${num}`,
        state,
        at: merged || opened,
        data: {
          branch: slug,
          into: 'main',
          openedAt: opened,
          mergedAt: merged,
          firstReviewAt: merged && first > merged ? merged : first,
          add: int(12, 420),
          del: int(3, 180),
          files: int(1, 14),
          checks,
          approvals: state === 'merged' ? 1 : checks === 'success' ? 1 : 0,
          votes: {},
          reviewers: state === 'open' ? ['laila-dev'] : [],
        },
      });
    }
    put('commit', token(10), {
      title: `${i.key} ${pick(['First version', 'Tests', 'Handle the empty case', 'Review notes'])}`,
      state: null,
      at: opened,
      data: { branch: slug, files: int(1, 9) },
    });
    return num;
  };
  const pool = Object.entries(PAST)
    .flatMap(([e, l]) => l.map((n) => ['Story', n, e]))
    .concat(BUGS.map((n) => ['Bug', n, pick(['book', 'pay', 'rx', 'plat'])]))
    .map((x) => [rnd(), x])
    .sort((a, b) => a[0] - b[0])
    .map((x) => x[1]);
  const plan = [9, 9, 9, 9, 9, 9];
  let carry = [];
  for (let n = 0; n < 6; n++) {
    const end = addDays(ahead(start, 10), -1),
      id = P.saveSprint(c('karim'), p.id, {
        name: `Sprint ${8 + n}`,
        start,
        end,
        goal: [
          'Prescriptions doctors can trust',
          'Reception works without paper',
          'Fewer calls to reception',
          'Money adds up every night',
          'Families in one file',
          'Messages patients answer',
        ][n],
      });
    const mine = [...carry];
    carry = [];
    for (const [type, name, e] of pool.splice(0, plan[n])) {
      const who = pick(devs),
        a = back(start, int(3, 16));
      const i = items.create(c(pick(['laila', 'karim', 'hana', 'mostafa']), at(a)), {
        projectId: p.id,
        typeId: p.t[type] ?? p.t.Task,
        summary: name,
        parentId: E[e],
        points: pick([1, 2, 3, 3, 5, 5, 8]),
        priority: pick([1, 2, 2, 3, 3, 3, 4]),
        assigneeId: U[who].id,
        components: [pick(Object.values(comp))],
        labels: rnd() < 0.3 ? [pick(['ux', 'speed', 'security', 'arabic'])] : [],
        teamId: teamOf[who],
        releases: [n < 3 ? V['2.2'] : V['2.3']],
      });
      items.change(c('karim', at(back(start, 1), 14)), i, { sprintId: id });
      mine.push([i, who, type]);
    }
    P.startSprint(c('karim', at(start, 9)), p.id, id, { start, end });
    mine.forEach(([i, who, type], k) => {
      let d = ahead(start, Math.floor(k / 5) * 3 + int(0, 1));
      const late = rnd() < 0.12 && n < 5;
      let last = 0;
      const cur = get('SELECT s.name FROM items i JOIN statuses s ON s.id=i.status_id WHERE i.id=?', i).name;
      let opened = null;
      for (const s of flow.slice(Math.max(0, flow.indexOf(cur) + 1))) {
        if (d > end || (late && s === 'Testing')) {
          carry.push([i, who, type]);
          return;
        }
        const when = new Date(Math.max(Date.parse(at(d, s === 'Done' ? 15 : 10 + rnd() * 5)), last + int(40, 150) * 6e4)).toISOString();
        last = Date.parse(when);
        items.move(c(s === 'Done' ? 'mostafa' : who, when), i, { to: p.s[s] });
        if (s === 'In review') opened = when;
        if (s === 'Testing' && opened && rnd() < 0.8) dev(i, who, opened, when, 'merged');
        if (rnd() < 0.5) insert('worklogs', { item_id: i, user_id: U[who].id, minutes: int(1, 6) * 45, day: d, created_at: when });
        d = ahead(d, s === 'In progress' ? int(1, 2) : int(0, 1));
      }
    });
    P.completeSprint(c('karim', at(end, 17)), p.id, id, { to: 'backlog' });
    start = ahead(start, 10);
  }
  for (const [i, who] of carry) {
    items.move(c(who, at(back14, 12)), i, { to: p.s.Done });
  }
  for (const v of ['2.2', '2.3']) {
    P.release(c('laila', at(get('SELECT release_date d FROM versions WHERE id=?', V[v]).d, 16)), p.id, V[v], {});
  }
  const envs = all("SELECT max(d.at) at, d.id FROM dev d WHERE d.kind='pr' AND d.state='merged' GROUP BY substr(d.at,1,10) ORDER BY 1");
  envs.forEach((e, k) => {
    if (k % 2) return;
    const id = insert('dev', {
      repo_id: repo,
      kind: 'deploy',
      ref: String(900 + k),
      title: 'Production',
      state: rnd() < 0.09 ? 'failed' : 'success',
      author: 'youssef-dev',
      at: new Date(Date.parse(e.at) + 5 * 36e5).toISOString(),
      data: { env: 'production' },
    });
    for (const x of all('SELECT item_id FROM dev_items WHERE dev_id=?', e.id)) run('INSERT INTO dev_items VALUES (?,?)', id, x.item_id);
  });
  run('UPDATE projects SET seq=? WHERE id=?', 204, p.id);
  const sEnd = ahead(back14, 9);
  const cur = P.saveSprint(c('karim'), p.id, {
      name: 'Sprint 14',
      start: back14,
      end: sEnd,
      goal: 'A patient can book, pay and get a reminder without calling the clinic',
    }),
    I = {};
  for (const [n, type, , name, e, pts, who, pr] of [...NOW].sort((a, b) => a[0] - b[0])) {
    run('UPDATE projects SET seq=? WHERE id=?', n - 1, p.id);
    const said = [pick(['laila', 'mostafa', 'hana']), at(back(back14, int(2, 9)))];
    I[n] = items.create(c(...(n === 238 ? ['mostafa', at(ahead(back14, 3), 10)] : said)), {
      projectId: p.id,
      typeId: p.t[type],
      summary: name,
      parentId: E[e],
      points: pts,
      priority: pr,
      assigneeId: U[who].id,
      releases: [V['2.4']],
      components: [comp[{ book: 'Patient app', pay: 'API', rx: 'Reception', rem: 'Messages', plat: 'API' }[e]]],
      teamId: teamOf[who] ?? null,
      start: n === 238 ? ahead(back14, 3) : back14,
      due: ahead(back14, int(4, 9)),
    });
    if (n !== 238) items.change(c('karim', at(back(back14, 1), 15)), I[n], { sprintId: cur });
  }
  P.startSprint(c('karim', at(back14, 9)), p.id, cur, { start: back14, end: sEnd });
  items.change(c('karim', at(back(t, 2), 11)), I[238], { sprintId: cur });
  const day = (n) => ahead(back14, n),
    last = 4; // the last working day before today: news for the daily stand-up
  const go = (n, who, steps) => {
    for (const [s, d, h] of steps) items.move(c(who, at(day(d), h)), I[n], { to: p.s[s] });
  };
  go(205, 'karim', [
    ['In progress', 0, 10],
    ['In review', 0, 16],
    ['Testing', 1, 11],
    ['Done', 1, 16],
  ]);
  go(207, 'hana', [
    ['In progress', 0, 10],
    ['In review', 1, 14],
    ['Testing', 2, 10],
    ['Done', 2, 15],
  ]);
  go(211, 'nour', [
    ['In progress', 0, 11],
    ['In review', 2, 10],
    ['Testing', 3, 11],
    ['Done', last, 16],
  ]);
  go(229, 'mostafa', [
    ['In progress', 0, 12],
    ['In review', 2, 15],
    ['Testing', last, 13],
  ]);
  go(233, 'mostafa', [
    ['In progress', 2, 10],
    ['In review', 3, 10],
    ['Testing', 4, 9],
  ]);
  go(231, 'karim', [
    ['In progress', 2, 9],
    ['In review', last, 9],
  ]);
  go(238, 'nour', [
    ['In progress', 4, 9],
    ['In review', 4, 12],
  ]);
  go(225, 'salma', [['In progress', 0, 13]]);
  go(214, 'nour', [['In progress', last, 9]]);
  go(228, 'youssef', [['In progress', 1, 9]]);
  prNo = 74;
  dev(I[205], 'karim', at(day(0), 16), at(day(1), 11), 'merged', 'success', 75);
  dev(I[207], 'hana', at(day(1), 14), at(day(2), 10), 'merged', 'success', 77);
  dev(I[211], 'nour', at(day(2), 10), at(day(3), 11), 'merged', 'success', 79);
  dev(I[229], 'mostafa', at(day(2), 15), at(day(3), 13), 'merged', 'success', 84);
  dev(I[231], 'karim', at(day(last), 9), null, 'open', 'success', 87);
  dev(I[238], 'nour', at(day(4), 12), null, 'open', 'running', 89);
  dev(I[214], 'nour', at(day(last), 10), null, 'branch');
  dev(I[228], 'youssef', at(day(1), 10), null, 'branch');
  items.link(c('salma', at(day(1))), I[222], { kind: 'blocks', to: I[225] });
  items.link(c('karim', at(day(0))), I[231], { kind: 'relates to', to: I[214] });
  items.change(c('salma', at(day(2))), I[225], { estimate: '3d' });
  for (const [n, who, m, d, note] of [
    [225, 'salma', '5h', 1, 'Read the provider guide'],
    [225, 'salma', '6h', 2, 'Payment page'],
    [214, 'nour', '3h', last, 'Slot list'],
    [231, 'karim', '4h', 2, 'Lock around save'],
    [228, 'youssef', '7h', 2, 'Copy script'],
    [229, 'mostafa', '2h', last, 'Checked on two phones'],
  ])
    items.work(c(who, at(day(d), 17)), I[n], { minutes: m, day: day(d), note });
  items.change(c('mostafa', at(day(0), 9)), I[231], {
    description:
      '<p>Two people at reception can save a visit in the same slot when they press save within the same second. The second visit should be refused with a clear message.</p><h3>Steps to reproduce</h3><ol><li><p>Open the same doctor and slot on two computers.</p></li><li><p>Press save on both at the same time.</p></li></ol><h3>What should happen</h3><p>The second person sees who took the slot and the next free one.</p>',
  });
  // Two items with a check list: one that is under way, and one that only waits for its last line.
  for (const [n, who, text, list, done] of [
    [
      225,
      'salma',
      '<p>Patients pay when they book, with mada or Apple Pay. Reception sees the payment beside the visit.</p><h3>Before it goes out</h3>',
      ['Works with a mada card', 'Works with Apple Pay', 'Texts read well in Arabic', 'Reception knows how to give the money back'],
      { 'Works with a mada card': 2, 'Texts read well in Arabic': last },
    ],
    [
      229,
      'nour',
      '<p>The link in the message lets a patient cancel, or move to another free slot, without a call.</p><h3>Before it goes out</h3>',
      ['The old slot is free again at once', 'Reception gets a message', 'Tried on a phone'],
      { 'The old slot is free again at once': 1, 'Reception gets a message': 2 },
    ],
  ]) {
    items.change(c(who, at(day(0), 13)), I[n], { description: text + boxList(list.map((x) => [false, x])) });
    for (const [x, d] of Object.entries(done)) items.change(c(who, at(day(d), 15)), I[n], { ticks: [{ text: x, on: true }] });
  }
  const say = (n, who, d, h, body, more = {}) => items.comment(c(who, at(day(d), h)), I[n], { body, ...more });
  const tag = (u) => `<span class="mention" data-type="mention" data-id="${U[u].id}" data-label="${U[u].name}">@${U[u].name}</span>`;
  say(231, 'mostafa', 1, 11, '<p>Happens on the Riyadh branch every morning around nine.</p>');
  say(231, 'karim', last, 9.5, `<p>Fixed with a lock on the slot. ${tag('laila')} can you look at the message text before I merge?</p>`);
  say(225, 'salma', last, 12, '<p>The provider needs a company account before we can test Apple Pay.</p>');
  say(225, 'karim', last, 13, '<p>Client asked for a date. Not promising one until the account is open.</p>', { teamOnly: true });
  say(229, 'mostafa', last, 14.5, '<p>Works on both phones. One question left about visits on the same day.</p>');
  const sub = (n, who, name, done, d = 2) => {
    const s = items.create(c(who, at(day(0), 11)), {
      projectId: p.id,
      typeId: p.t.Subtask,
      parentId: I[n],
      summary: name,
      assigneeId: U[who].id,
    });
    if (done) items.move(c(who, at(day(d), 12)), s, { to: p.s.Done });
  };
  sub(225, 'salma', 'Payment page in Arabic and English', true);
  sub(225, 'salma', 'Receipt after paying');
  sub(225, 'mostafa', 'Refund when the visit is cancelled');
  sub(214, 'nour', 'Slot list by day', true);
  sub(214, 'hana', 'Colours for morning and evening', true, last);
  sub(214, 'nour', 'No free slots message');
  // ---- tests by hand: a round before the last release, and one that runs for the next
  const old = (name) => get('SELECT id FROM items WHERE project_id=? AND summary=?', p.id, name).id,
    N = {};
  for (const [folder, name, priority, covers, ready, steps] of TESTS)
    N[name] = Q.save(c('mostafa', at(back(back14, 12))), p.id, {
      name,
      folder,
      priority,
      ready,
      steps: steps.map(([a, b]) => ({ do: a, see: b })),
      items: covers.map((x) => I[x] ?? old(x)),
    });
  const tried = (round, name, who, when, more) => Q.result(c(who, when), p.id, round, { num: N[name], ...more });
  const before = [
      'The calendar follows the day',
      'Refund a cancelled visit',
      'Two drugs that clash give a warning',
      'No messages in the quiet hours',
    ],
    r1 = Q.start(c('mostafa', at(back(back14, 4), 10)), p.id, {
      name: 'Before 2.3',
      place: 'Staging',
      releaseId: V['2.3'],
      tests: before.map((x) => N[x]),
      people: [U.mostafa.id],
    });
  before.forEach((x, k) => tried(r1, x, 'mostafa', at(back(back14, 3), 10 + k), { result: 'pass' }));
  Q.change(c('mostafa', at(back(back14, 3), 15)), p.id, r1, { closed: true });
  const r2 = Q.start(c('mostafa', at(day(2), 10)), p.id, {
    name: 'Before 2.4',
    place: 'Staging, iPhone and Android',
    note: 'Try each one on a phone first. Write the phone in the note when something looks wrong.',
    releaseId: V['2.4'],
    tests: Object.values(N).filter((x) => x !== N['The invoice arrives on WhatsApp']),
  });
  for (const [who, list] of [
    ['laila', ['Book a visit from the link', 'Long names fit on the printed page', 'No messages in the quiet hours']],
    ['mostafa', TESTS.map((x) => x[1]).slice(1, 9)],
    [
      'hana',
      [
        'Nobody books on a leave day',
        'Repeat the last prescription',
        'Two drugs that clash give a warning',
        'The reminder comes one day before',
      ],
    ],
  ])
    Q.change(c('mostafa', at(day(2), 10)), p.id, r2, { give: { nums: list.map((x) => N[x]), userId: U[who].id } });
  tried(r2, 'Nobody books on a leave day', 'hana', at(day(2), 13), { result: 'pass' });
  tried(r2, 'Repeat the last prescription', 'hana', at(day(2), 13.5), { result: 'pass' });
  tried(r2, 'Two drugs that clash give a warning', 'hana', at(day(3), 9.5), { result: 'pass' });
  tried(r2, 'The calendar follows the day', 'mostafa', at(day(3), 9.8), {
    steps: ['pass', 'fail'],
    note: 'It stays on yesterday until the page is opened again. Same on both phones.',
  });
  Q.bug(c('mostafa', at(day(3), 10)), p.id, r2, { num: N['The calendar follows the day'], item: I[238] });
  tried(r2, 'Two receptionists save the same slot', 'mostafa', at(day(3), 11), { steps: ['pass', 'fail'], note: 'Both visits are saved.' });
  Q.bug(c('mostafa', at(day(3), 11.1)), p.id, r2, { num: N['Two receptionists save the same slot'], item: I[231] });
  tried(r2, 'Pay with a mada card', 'mostafa', at(day(3), 12), {
    steps: ['pass', 'blocked'],
    note: 'The provider has not opened the test account yet.',
  });
  tried(r2, 'The reminder comes one day before', 'hana', at(day(last), 15), { result: 'pass' });
  tried(r2, 'Move a visit to another day', 'mostafa', at(day(last), 14), { result: 'pass' });
  tried(r2, 'Cancel a visit from the link', 'mostafa', at(day(last), 14.2), { result: 'pass' });
  const nx = P.saveSprint(c('karim'), p.id, {
    name: 'Sprint 15',
    start: ahead(sEnd, 1),
    end: ahead(sEnd, 10),
    goal: 'No empty chair: cancelled slots fill themselves',
  });
  const who2 = { book: 'nour', pay: 'salma', rx: 'hana', rem: 'salma', plat: 'youssef' };
  for (const [list, sp] of [
    [NEXT, nx],
    [LATER, null],
  ])
    for (const [type, name, e, pts, pr, description] of list)
      items.create(c(pick(['laila', 'hana', 'mostafa', 'karim']), at(back(t, int(3, 70)))), {
        projectId: p.id,
        typeId: p.t[type],
        summary: name,
        description,
        parentId: E[e],
        points: pts,
        priority: pr,
        assigneeId: sp || rnd() < 0.3 ? U[who2[e]].id : null,
        sprintId: sp,
        releases: sp ? [V['2.5']] : [],
        teamId: teamOf[who2[e]],
        components: [pick(Object.values(comp))],
      });
  const lvl = P.saveLevel(c('laila'), p.id, { name: 'Leads only', members: { users: [U.karim.id], roles: [], assignee: true } });
  items.create(c('laila', at(back(t, 6))), {
    projectId: p.id,
    typeId: p.t.Task,
    summary: 'Price of the payments contract',
    parentId: E.pay,
    priority: 2,
    assigneeId: U.karim.id,
    securityId: lvl,
  });
  P.changeProject(c('laila'), p.id, { options: { client: { note: 'We share this page with you so you can follow the work any time.' } } });
  W.saveForm(c('laila'), p.id, {
    name: 'Report a problem',
    typeId: p.t.Bug,
    intro: 'For clinics using the app. Tell us what went wrong and we answer within a day.',
    thanks: 'Thank you. We are on it.',
    questions: [
      { id: 'a', label: 'What went wrong?', kind: 'text', to: 'summary', required: true },
      { id: 'b', label: 'How can we see it ourselves?', kind: 'long', to: 'description' },
      { id: 'c', label: 'Where did it happen?', kind: 'select', to: 'none', options: ['Phone', 'Computer', 'Tablet'], required: true },
      { id: 'd', label: 'Which phone?', kind: 'text', to: 'none', showIf: { q: 'c', is: 'Phone' } },
      { id: 'e', label: 'A picture of the screen', kind: 'file', to: 'file' },
    ],
  });
  run('UPDATE forms SET public_token=? WHERE project_id=?', token(15), p.id);
  insert('automations', {
    project_id: p.id,
    name: 'In review for 2 days: ask about it',
    owner_id: U.karim.id,
    enabled: 1,
    created_at: born,
    doc: {
      trigger: { kind: 'schedule', every: 'workday', at: '10:00', jql: 'status = "In review" AND statusChanged < -2d' },
      steps: [{ t: 'act', kind: 'notify', to: ['assignee', 'watchers'], text: '{{item.key}} has waited for review for 2 days.' }],
    },
  });
  for (const a of all('SELECT * FROM automations WHERE project_id=?', p.id)) {
    const n = int(8, 60);
    update('automations', a.id, {
      runs: n,
      last_run_at: at(back(t, int(0, 2))),
      last_state: 'done',
      next_at: a.doc.includes('schedule') ? new Date(Date.parse(startOf(ahead(t, 1))) + 10 * 36e5).toISOString() : null,
    });
    for (let k = 0; k < 5; k++) {
      const i = pick(Object.values(I));
      insert('automation_runs', {
        automation_id: a.id,
        at: at(back(t, 5 - k)),
        state: k === 2 ? 'nothing' : 'done',
        item_id: i,
        ms: int(3, 30),
        log:
          k === 2
            ? [{ ok: null, code: 'stopped', args: ['statusCategory != Done'] }]
            : [{ ok: true, code: 'moved', args: [get('SELECT key FROM items WHERE id=?', i).key, 'In review'] }],
      });
    }
  }

  // ---- the other projects, lighter
  const O = {};
  for (const [key, d] of Object.entries(OTHER)) {
    const q = make(key, d.name, d.template, d.color, d.lead);
    O[key] = q;
    const scrum = d.template === 'scrum',
      st = q.m.statuses,
      ep = d.epics.map(([n, s, e], k) =>
        items.create(c('laila', born), {
          projectId: q.id,
          typeId: q.t.Epic,
          summary: n,
          start: addDays(t, s),
          due: addDays(t, e),
          color: (k * 3 + d.color) % 8,
          teamId: Object.values(T)[k % 3],
          assigneeId: U[d.lead].id,
        }),
      );
    let sp = null;
    if (scrum) {
      sp = P.saveSprint(c(d.lead), q.id, { name: 'Sprint 3', start: back(t, 3), end: ahead(t, 6), goal: d.epics[0][0] });
    }
    let made = [];
    d.list.forEach((n, k) => {
      const who = pick(devs),
        e = Math.min(ep.length - 1, Math.floor(k / (d.list.length / ep.length)));
      const s = addDays(t, d.epics[e][1] + int(0, 12)),
        pts = pick([2, 3, 5, 8]);
      const i = items.create(c(pick(['laila', d.lead]), at(back(t, int(8, 60)))), {
        projectId: q.id,
        typeId: rnd() < 0.2 ? q.t.Bug : q.t.Story,
        summary: n,
        parentId: ep[e],
        points: pts,
        priority: pick([2, 3, 3, 4]),
        assigneeId: rnd() < 0.8 ? U[who].id : null,
        teamId: teamOf[who],
        start: s,
        due: addDays(s, pts + 3),
        sprintId: scrum && k < 7 ? sp : null,
      });
      made.push([i, who]);
    });
    if (scrum) P.startSprint(c(d.lead, at(back(t, 3), 9)), q.id, sp, { start: back(t, 3), end: ahead(t, 6) });
    made.slice(0, 8).forEach(([i, who], k) => {
      const to = Math.min(st.length - 1, [st.length - 1, st.length - 1, st.length - 2, st.length - 2, 2, 2, 1, 1][k]);
      for (let x = 1; x <= to; x++) items.move(c(who, at(back(t, Math.max(0, 3 - Math.min(3, x))), 9 + x * 1.4)), i, { to: st[x].id });
    });
    if (made.length > 9) items.link(c('laila'), made[8][0], { kind: 'blocks', to: made[9][0] });
    O[key].made = made;
  }
  items.link(c('laila'), O.GYM.made[4][0], { kind: 'is blocked by', to: E.pay });
  items.link(c('laila'), O.LOG.made[4][0], { kind: 'relates to', to: O.TSK.made[2][0] });
  const x = make('REL', 'Live releases', 'release', 7, 'karim'),
    d = structuredClone(x.m.workflows[0].doc);
  d.statuses.find((s) => s.id === x.s['Waiting for approval']).approval = {
    yes: x.s.Approved,
    no: x.s.Draft,
    users: [U.laila.id, U.karim.id],
    need: 1,
  };
  P.saveFlow(c('laila'), x.id, x.m.workflows[0].id, { doc: d });
  const risk = x.m.fields.find((f) => f.name === 'Risk').id,
    sys = x.m.fields.find((f) => f.name === 'System').id,
    undo = x.m.fields.find((f) => f.name === 'How to undo it').id;
  const chg = (n, who, when, path, f) => {
    const i = items.create(c(who, when), {
      projectId: x.id,
      typeId: x.t.Change,
      summary: n,
      description: '<p>Tested on staging. Takes ten minutes, no downtime.</p>',
      assigneeId: U[who].id,
      priority: 2,
      fields: { [risk]: f[0], [sys]: f[1], [undo]: 'Go back to the last version' },
    });
    for (const [s, d2] of path) items.move({ ...c(who, at(back(t, d2))), force: true }, i, { to: x.s[s] });
    return i;
  };
  chg(
    'Clinics 2.3 to production',
    'youssef',
    at(back(t, 9)),
    [
      ['Waiting for approval', 8],
      ['Approved', 8],
      ['Releasing', 7],
      ['Live', 7],
    ],
    ['Low', 'Clinics'],
  );
  chg(
    'New database version',
    'youssef',
    at(back(t, 6)),
    [
      ['Waiting for approval', 5],
      ['Approved', 4],
    ],
    ['Medium', 'All'],
  );
  const wait = chg('Turn on online payments for three clinics', 'salma', at(back(t, 1)), [], ['High', 'Clinics']);
  items.move({ ...c('salma', at(t, 9)), silent: false }, wait, { to: x.s['Waiting for approval'] });

  // ---- company pages
  const cx = c('laila'),
    f = (name, jql, shared = true) => W.saveFilter(cx, { name, jql, shared });
  f('Open bugs', 'type = Bug AND statusCategory != Done ORDER BY priority DESC, created');
  f('Waiting for review', 'status = "In review" ORDER BY statusChanged');
  f('Due this week', 'due <= endOfWeek() AND statusCategory != Done ORDER BY due');
  f('Not estimated', 'points is EMPTY AND type in (Story, Task) AND statusCategory != Done');
  f('My finished work this month', 'assignee = currentUser() AND resolved >= startOfMonth()', false);
  W.saveDashboard(cx, {
    name: 'Delivery',
    shared: true,
    layout: [
      { id: 'a', kind: 'sprint', w: 6, projectId: p.id },
      { id: 'b', kind: 'velocity', w: 6, projectId: p.id },
      { id: 'c', kind: 'count', w: 3, title: 'Open bugs', jql: 'type = Bug AND statusCategory != Done' },
      { id: 'd', kind: 'count', w: 3, title: 'Blocked', jql: 'blocked = yes AND statusCategory != Done' },
      { id: 'e', kind: 'count', w: 3, title: 'Waiting for review', jql: 'status = "In review"' },
      { id: 'g', kind: 'count', w: 3, title: 'Late', jql: 'due < startOfDay() AND statusCategory != Done' },
      { id: 'h', kind: 'created', w: 8, projectId: p.id, days: 60 },
      { id: 'i', kind: 'breakdown', w: 4, title: 'Open work by project', jql: 'statusCategory != Done AND type != Epic', field: 'project' },
      { id: 'j', kind: 'list', w: 8, title: 'Due in two weeks', jql: 'due <= 14d AND statusCategory != Done ORDER BY due', n: 8 },
      { id: 'k', kind: 'activity', w: 4, n: 5 },
    ],
  });
  W.star(U.laila, 'project', p.id);
  W.star(U.laila, 'dashboard', 1);
  const g = (b) => W.saveGoal(cx, b);
  const top = g({
    name: 'Clinics run without phone calls',
    ownerId: U.laila.id,
    due: addDays(t, 90),
    description: 'Patients book, pay and change visits on their own.',
  });
  const g1 = g({
    name: 'Patients book and pay online',
    ownerId: U.karim.id,
    parentId: top,
    teamId: T.back,
    due: addDays(t, 40),
    items: [E.book, E.pay],
  });
  const g2 = g({
    name: '60 clinics use reminders',
    ownerId: U.laila.id,
    parentId: top,
    due: addDays(t, 60),
    measure: 'number',
    target: 60,
    current: 34,
    unit: 'clinics',
  });
  const g3 = g({
    name: 'Every release is approved and can be undone',
    ownerId: U.karim.id,
    due: addDays(t, 30),
    measure: 'number',
    target: 100,
    current: 92,
    unit: '%',
  });
  const up = (id, status, body, d3, cur3) => {
    W.goalUpdate(cx, id, { status, body, current: cur3 });
    run('UPDATE goal_updates SET at=? WHERE id=(SELECT max(id) FROM goal_updates)', at(back(t, d3)));
  };
  up(g1, 'risk', 'Booking is close. Payments wait for the provider account, which we expect this week.', 2);
  up(g2, 'on', 'Nine more clinics turned reminders on after the last release.', 4, 34);
  up(g3, 'on', 'Two changes went out without a way back. Both have one now.', 6, 92);
  up(top, 'on', 'On course for the end of the quarter.', 5);
  const pl = Plans.savePlan(cx, {
    name: 'Next quarter',
    config: { projects: [p.id, O.GYM.id, O.LOG.id], teams: Object.values(T), blockFrom: back14, teamEdits: true },
  });
  const sc = get('SELECT id FROM scenarios WHERE plan_id=?', pl).id;
  const nth = {};
  for (const v of all(
    'SELECT i.id, i.parent_id e, x.due_date d FROM items i JOIN items x ON x.id=i.parent_id WHERE i.project_id=? AND i.sprint_id IS NULL AND i.resolved_at IS NULL',
    p.id,
  )) {
    const k = (nth[v.e] = (nth[v.e] ?? -1) + 1),
      end = v.e === E.pay && k === 2 ? addDays(v.d, 9) : v.d;
    let s2 = addDays(t, 9 + k * 7),
      d2 = addDays(s2, 5 + (k % 3));
    if (d2 > end) {
      d2 = end;
      s2 = addDays(end, -5);
    }
    update('items', v.id, { start_date: s2, due_date: d2 });
  }
  const best = Plans.saveScenario(cx, pl, { name: 'One more backend developer' });
  const move = O.GYM.made[4][0];
  Plans.stage(cx, pl, sc, { [move]: { start: addDays(t, 36), due: addDays(t, 44) }, [E.rx]: { due: addDays(t, 58) } });
  Plans.stage(cx, pl, best, { [E.pay]: { due: addDays(t, 24) } });

  // ---- what the plan promised twelve working days ago, and what moved since
  const said = at(back(t, 12), 11),
    pm = Promises.keep(cx, pl, { name: 'Agreed with the clinics' }),
    was = get('SELECT dates, releases FROM promises WHERE id=?', pm),
    dates = JSON.parse(was.dates),
    vers = JSON.parse(was.releases);
  for (const i of all('SELECT id FROM items WHERE created_at>?', said)) delete dates[i.id];
  all(
    `SELECT i.id, i.resolved_at d FROM items i JOIN types x ON x.id=i.type_id WHERE i.project_id IN (${p.id},${O.GYM.id},${O.LOG.id}) AND x.level=0 AND i.created_at<? AND i.resolved_at>?`,
    said,
    said,
  ).forEach((i, n) => {
    const end = addDays(dayOf(i.d), [1, 0, 2, -2, 1, 0][n % 6]);
    dates[i.id] = [addDays(end, -4), end];
  });
  const moved = (id, who, ...steps) => {
    const end = get('SELECT due_date d FROM items WHERE id=?', id).d,
      first = addDays(end, -steps.reduce((n, [days]) => n + days, 0));
    let due = first;
    for (const [days, ago] of steps) items.log({ user: U[who], at: at(back(t, ago), 12) }, id, 'due', due, (due = addDays(due, days)));
    dates[id] = [dates[id][0] < first ? dates[id][0] : addDays(first, -4), first];
  };
  moved(E.pay, 'karim', [4, 7], [5, 2]);
  moved(O.GYM.made[4][0], 'youssef', [3, 3]);
  moved(O.GYM.made[6][0], 'youssef', [-2, 5]);
  moved(O.LOG.made[4][0], 'hana', [6, 4]);
  moved(O.LOG.made[5][0], 'hana', [2, 6]);
  vers[V['2.5']] = addDays(vers[V['2.5']], -5);
  update('promises', pm, { dates, releases: vers, created_at: said });

  // ---- what is waiting for people
  run('DELETE FROM notifications');
  const n = (u, kind, item, actor, d4, data = {}, read) =>
    insert('notifications', {
      user_id: U[u].id,
      kind,
      item_id: item,
      actor_id: actor ? U[actor].id : null,
      data,
      at: at(d4),
      read_at: read ? at(d4) : null,
    });
  n('laila', 'status', I[211], 'nour', day(3), { from: 'Testing', to: 'Done' }, true);
  n('laila', 'comment', I[225], 'salma', day(3), { text: 'The provider needs a company account before we can test Apple Pay.' }, true);
  n('laila', 'assigned', I[222], 'karim', back(t, 1));
  n('laila', 'mention', I[231], 'karim', back(t, 1), {
    text: 'Fixed with a lock on the slot. @Laila Mansour can you look at the message text before I merge?',
  });
  n('laila', 'round', null, 'mostafa', day(2), { projectId: p.id, roundId: r2, name: 'Before 2.4', n: 3 });
  n('laila', 'approval', wait, 'salma', t);
  for (const u of ['nour', 'karim', 'salma']) {
    n(u, 'assigned', I[u === 'nour' ? 214 : u === 'karim' ? 231 : 225], 'laila', back(t, 2));
  }
  for (const i of [231, 225, 214, 229, 219])
    run('INSERT OR REPLACE INTO visits VALUES (?,?,?,?)', U.laila.id, 'item', I[i], at(back(t, 1)));
  for (const q of [p, O.GYM, O.LOG, O.TSK])
    run('INSERT OR REPLACE INTO visits VALUES (?,?,?,?)', U.laila.id, 'project', q.id, at(back(t, q === p ? 0 : 2)));

  // ---- the Gym app greets everyone who opens it the first time; Laila knows it
  Welcome.write(c('nour'), O.GYM.id, {
    live: true,
    title: 'Welcome to the Gym app',
    body: [
      '<p>We build the app that gym owners, coaches and members open every day: the gate, the classes and the subscriptions.</p>',
      '<h3>How we work</h3>',
      '<ul><li><p>Take the top card that has no name on it. Two cards at a time, not more.</p></li>',
      '<li><p>A card is done when Mostafa has tried it on a real phone.</p></li>',
      '<li><p>Stuck for more than an hour? Put a flag on the card and ask.</p></li></ul>',
    ].join(''),
    steps: [
      { text: 'See what the team is working on now', to: 'page:board' },
      { text: 'Look at where the app goes in the next weeks', to: 'page:timeline' },
      { text: 'Find the items that are yours', to: 'page:mine' },
      { text: 'Choose what you want to be told about', to: '#/me/notifications' },
    ],
  });
}
