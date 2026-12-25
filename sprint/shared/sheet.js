// Rows of a spreadsheet: reading a CSV file or pasted cells, and making tests out of them.
/** What stands between two cells is read from the first line, unless it is given. */
export function parseCsv(src, between) {
  const s = String(src).replace(/^\uFEFF/, '');
  const head = s.slice(0, s.indexOf('\n') + 1 || s.length);
  const sep = between || [',', ';', '\t'].map((c) => [head.split(c).length, c]).sort((a, b) => b[0] - a[0])[0][1];
  const rows = [];
  let row = [],
    cell = '',
    q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          cell += '"';
          i++;
        } else q = false;
      } else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell.replace(/\r$/, ''));
      cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell.replace(/\r$/, ''));
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const plain = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
/** What the columns of a sheet of tests are called, in the programs people come from and in Arabic. */
const COLUMNS = {
  name: /^(name|title|summary|scenario|test|(test )?(case|name|title)|test case (name|title)|الاسم|العنوان|السيناريو|الاختبار|(اسم|عنوان) الاختبار)$/,
  folder: /^(folder|section|suite|module|area|group|category|المجلد|القسم|المجموعه)$/,
  ready: /^(before|before you start|given|setup|prerequisites?|pre-?conditions?|قبل البدء|الشروط المسبقه|المتطلبات)$/,
  priority: /^(priority|importance|الاولويه|الاهميه)$/,
  do: /^((test )?steps?|steps? \(step\)|(step )?(action|description)s?|what to do|when|الخطوه|الخطوات|خطوات الاختبار|الاجراء)$/,
  see: /^(expected|(expected|step) (results?|outcome)|steps? \(expected results?\)|what should happen|then|المتوقع|النتيجه|النتيجه المتوقعه)$/,
};
const PLACES = ['name', 'folder', 'do', 'see'];
const PRIORITIES = [
  /^(1|p1|highest|critical|blocker|urgent|الاعلي|عاجله?|حرجه?)$/,
  /^(2|p2|high|major|عاليه?|مهمه?)$/,
  /^(3|p3|medium|normal|متوسطه?|عاديه?)$/,
  /^(4|p4|low|minor|منخفضه?)$/,
  /^(5|p5|lowest|trivial|الادني)$/,
];
const MARK = /^\s*(?:\d+\s*[.)-]|[-•*])\s+/;
/** The lines of one cell. In a numbered list a line without a number belongs to the one above. */
function lines(cell) {
  const l = cell.split(/\r?\n/).filter((x) => x.trim()),
    listed = l.some((x) => MARK.test(x)),
    out = [];
  for (const x of l)
    if (listed && !MARK.test(x) && out.length) out[out.length - 1] += `\n${x.trim()}`;
    else out.push(x.replace(MARK, '').trim());
  return out;
}
/** A test that has only one row may hold all its steps in that row. */
function split([a, b]) {
  const doing = lines(a),
    seeing = lines(b);
  if (doing.length < 2) return [{ do: doing[0] || a, see: b }];
  return doing.map((x, n) => ({ do: x, see: seeing.length === doing.length ? seeing[n] : n === doing.length - 1 ? b : '' }));
}
const headOf = (row = []) => {
  const l = row.map((c) => Object.keys(COLUMNS).find((k) => COLUMNS[k].test(plain(c))));
  return l.includes('name') && (l.filter(Boolean).length > 1 || l.length === 1) ? l : null;
};
/** Tests out of rows. The first row may say what the columns are; without it they are the name, the folder, what to do and what should happen. A row without a name is one more step of the test above. */
export function testsOf(rows) {
  const head = headOf(rows[0]),
    cols = head || PLACES,
    out = [];
  for (const row of head ? rows.slice(1) : rows) {
    const cell = (k) => row.find((c, n) => cols[n] === k && c?.trim())?.trim() ?? '',
      step = [cell('do'), cell('see')];
    if (cell('name')) {
      const priority = PRIORITIES.findIndex((x) => x.test(plain(cell('priority')))) + 1;
      out.push({
        name: cell('name'),
        ...(cell('folder') && { folder: cell('folder') }),
        ...(cell('ready') && { ready: cell('ready') }),
        ...(priority && { priority }),
        steps: [],
      });
    }
    if (out.length && step.some(Boolean)) out.at(-1).steps.push(step);
  }
  return out.map((t) => ({ ...t, steps: t.steps.length === 1 ? split(t.steps[0]) : t.steps.map(([a, b]) => ({ do: a, see: b })) }));
}
/** Tests out of what someone pasted: cells of a sheet, or the text of a CSV file. A comma inside a pasted cell is only a comma. */
export function testsFrom(text) {
  const rows = parseCsv(text);
  return testsOf(headOf(rows[0]) ? rows : parseCsv(text, '\t'));
}
/** Steps out of what someone pasted into a step: two columns of a sheet, or a list. Nothing when it is only one line of text. */
export function stepsFrom(text) {
  const rows = parseCsv(text, '\t');
  if (rows.length < 2 && !(rows[0]?.length > 1)) return null;
  return rows.some((r) => r.length > 1)
    ? rows.map(([a, b = '']) => ({ do: a.trim(), see: b.trim() }))
    : lines(text).map((x) => ({ do: x, see: '' }));
}
