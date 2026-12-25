// Ready-made ways of working. A template sets up types, statuses, workflow, board, fields, forms and rules.
const T = {
  epic: { name: 'Epic', icon: 'zap', color: '#8a4bb8', level: 1 },
  story: { name: 'Story', icon: 'bookmark', color: '#3d8b37', level: 0 },
  task: { name: 'Task', icon: 'square-check', color: '#2f6fd0', level: 0 },
  bug: {
    name: 'Bug',
    icon: 'bug',
    color: '#c9372c',
    level: 0,
    template:
      '<h3>Steps to reproduce</h3><ol><li><p></p></li></ol><h3>What should happen</h3><p></p><h3>What happens now</h3><p></p><h3>Where</h3><p>Device, browser, version</p>',
  },
  sub: { name: 'Subtask', icon: 'list-checks', color: '#5b6b82', level: -1 },
  change: { name: 'Change', icon: 'arrow-left-right', color: '#b8560f', level: 0 },
  request: { name: 'Request', icon: 'message-square', color: '#0e7c86', level: 0 },
  incident: { name: 'Incident', icon: 'siren', color: '#c9372c', level: 0 },
};
const pr = [
  {
    name: 'Pull request opened: move to In review',
    doc: {
      trigger: { kind: 'pr.opened' },
      steps: [
        { t: 'cond', jql: 'statusCategory != Done' },
        { t: 'act', kind: 'move', to: 'In review' },
      ],
    },
  },
  {
    name: 'Last subtask finished: tell the assignee',
    doc: {
      trigger: { kind: 'item.moved', toCat: 'done' },
      steps: [
        {
          t: 'each',
          of: 'parent',
          steps: [
            { t: 'cond', kind: 'compare', left: '{{item.openChildren}}', op: 'is', right: '0' },
            { t: 'act', kind: 'notify', to: ['assignee'], text: 'Everything under {{item.key}} is finished. Is it ready to close?' },
          ],
        },
      ],
    },
  },
];
export const TEMPLATES = {
  scrum: {
    name: 'Scrum',
    about: 'Plan in sprints, estimate in points and see how fast the team really moves.',
    kind: 'scrum',
    icon: 'repeat',
    types: [T.epic, T.story, T.task, T.bug, T.sub],
    statuses: [
      ['To do', 'todo'],
      ['In progress', 'prog'],
      ['In review', 'prog'],
      ['Testing', 'prog'],
      ['Done', 'done'],
    ],
    rules: [
      ...pr,
      {
        name: 'Pull request merged: move to Testing',
        doc: {
          trigger: { kind: 'pr.merged' },
          steps: [
            { t: 'cond', jql: 'statusCategory != Done' },
            { t: 'act', kind: 'move', to: 'Testing' },
          ],
        },
      },
    ],
  },
  kanban: {
    name: 'Kanban',
    about: 'A steady flow of work with a limit on each column, for teams that do not plan in sprints.',
    kind: 'kanban',
    icon: 'columns-3',
    types: [T.epic, T.story, T.task, T.bug, T.sub],
    statuses: [
      ['Backlog', 'todo'],
      ['Selected', 'todo'],
      ['In progress', 'prog'],
      ['In review', 'prog'],
      ['Done', 'done'],
    ],
    max: { 'In progress': 4, 'In review': 3 },
    rules: pr,
  },
  bugs: {
    name: 'Bug tracking',
    about: 'Report, sort and fix bugs, with a form anyone can fill in and nothing closed before it is verified.',
    kind: 'kanban',
    icon: 'bug',
    types: [T.bug, T.task, T.epic, T.sub],
    statuses: [
      ['New', 'todo'],
      ['Confirmed', 'todo'],
      ['Fixing', 'prog'],
      ['In review', 'prog'],
      ['Verify', 'prog'],
      ['Closed', 'done'],
    ],
    fields: [
      {
        name: 'Severity',
        kind: 'select',
        options: ['Blocks work', 'Major', 'Minor', 'Cosmetic'],
        help: 'How bad it is for the person who hit it',
      },
      { name: 'Found in', kind: 'text', help: 'Version or build number' },
    ],
    forms: [
      {
        name: 'Report a bug',
        type: 'Bug',
        intro: 'Tell us what went wrong. One bug per form, please.',
        questions: [
          { label: 'What went wrong?', to: 'summary', required: true },
          { label: 'How can we see it ourselves?', to: 'description', kind: 'long', required: true },
          { label: 'How bad is it?', to: 'field:Severity', kind: 'select' },
          { label: 'A picture of the screen', to: 'file', kind: 'file' },
        ],
      },
    ],
    rules: pr,
  },
  release: {
    name: 'Release approvals',
    about: 'Every change to a live system is asked for, approved by named people, then released and recorded.',
    kind: 'kanban',
    icon: 'shield-check',
    types: [T.change, T.incident, T.task, T.epic, T.sub],
    statuses: [
      ['Draft', 'todo'],
      ['Waiting for approval', 'prog', { yes: 'Approved', no: 'Draft', lead: true }],
      ['Approved', 'prog'],
      ['Releasing', 'prog'],
      ['Live', 'done'],
      ['Rolled back', 'done'],
    ],
    moves: [
      ['Ask for approval', ['Draft'], 'Waiting for approval', { require: ['description'] }],
      ['Approve', ['Waiting for approval'], 'Approved'],
      ['Send back', ['Waiting for approval', 'Approved'], 'Draft'],
      ['Start release', ['Approved'], 'Releasing'],
      ['Live', ['Releasing'], 'Live'],
      ['Roll back', ['Releasing', 'Live'], 'Rolled back'],
      ['Plan again', ['Rolled back'], 'Draft'],
    ],
    fields: [
      { name: 'Risk', kind: 'select', options: ['Low', 'Medium', 'High'] },
      { name: 'System', kind: 'text' },
      { name: 'How to undo it', kind: 'long', help: 'The steps back if it goes wrong' },
    ],
  },
  requests: {
    name: 'Requests',
    about: 'Requests from other teams or clients through a form, answered in order and never lost.',
    kind: 'kanban',
    icon: 'inbox',
    types: [T.request, T.incident, T.task, T.sub],
    statuses: [
      ['New', 'todo'],
      ['Working on it', 'prog'],
      ['Waiting for them', 'prog'],
      ['Solved', 'done'],
      ['Not doing', 'done'],
    ],
    fields: [{ name: 'Needed for', kind: 'text' }],
    forms: [
      {
        name: 'Ask us for something',
        type: 'Request',
        intro: 'Tell us what you need and by when.',
        questions: [
          { label: 'What do you need?', to: 'summary', required: true },
          { label: 'The details', to: 'description', kind: 'long' },
          { label: 'Needed by', to: 'due', kind: 'date' },
        ],
      },
    ],
    rules: [
      {
        name: 'New request: share the load',
        doc: {
          trigger: { kind: 'item.created' },
          steps: [
            { t: 'cond', jql: 'assignee is EMPTY' },
            { t: 'act', kind: 'assign', how: 'balanced' },
          ],
        },
      },
    ],
  },
  simple: {
    name: 'Simple tasks',
    about: 'To do, doing, done. Nothing else to learn.',
    kind: 'kanban',
    icon: 'list-todo',
    types: [T.task, T.epic, T.sub],
    statuses: [
      ['To do', 'todo'],
      ['Doing', 'prog'],
      ['Done', 'done'],
    ],
  },
};

/** Filters that every new board starts with. */
const QUICK = [
  { name: 'My items', jql: 'assignee = currentUser()' },
  { name: 'Bugs', jql: 'type = Bug' },
  { name: 'Blocked', jql: 'blocked = yes' },
];
/**
 * A template with its texts put through `say`: forms, fields, filters and messages.
 * Statuses, types and boards keep their names, because searches, rules and commit messages use them.
 */
export function spoken(shape, say = (s) => s) {
  const may = (s) => (s ? say(s) : s),
    steps = (l) => l?.map((s) => ({ ...s, ...(s.text && { text: say(s.text) }), ...(s.steps && { steps: steps(s.steps) }) }));
  return {
    ...shape,
    quick: QUICK.filter((q) => q.name !== 'Bugs' || shape.types.some((t) => t.name === 'Bug')).map((q) => ({ ...q, name: say(q.name) })),
    fields: shape.fields?.map((f) => ({ ...f, was: f.name, name: say(f.name), help: may(f.help), options: f.options?.map(say) })),
    forms: shape.forms?.map((f) => ({
      ...f,
      name: say(f.name),
      intro: may(f.intro),
      thanks: may(f.thanks),
      questions: f.questions.map((q) => ({ ...q, label: say(q.label), help: may(q.help) })),
    })),
    rules: shape.rules?.map((r) => ({ ...r, doc: { ...r.doc, steps: steps(r.doc.steps) } })),
  };
}
