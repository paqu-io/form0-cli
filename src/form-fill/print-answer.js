import { colors } from '../utils/theme.js';
import { t, tn } from '../utils/i18n.js';
import { choiceLines, say, shownValue } from './print-values.js';

/** An answer of `form-commands.js` as lines to read; all that is in it can be asked for again. */

const marks = ({ required, readOnly, notHere, hidden }) =>
  [
    required && colors.warning(say('required')),
    readOnly && colors.textMuted(say('readOnly')),
    notHere && colors.textMuted(say('notHere')),
    hidden && colors.textMuted(say('hidden')),
  ]
    .filter(Boolean)
    .join(', ');

const difference = ({ field, count, ...values }) => {
  if (count) return say('moreChanged', { count });
  const both = 'to' in values ? `: ${shownValue(values.from)} → ${shownValue(values.to)}` : '';
  return `${colors.label(field)}${both}`;
};

const appeared =
  (ids) =>
  ({ row, section, list, count, required, field, plan, readOnly }) => {
    const place = row == null ? '' : `${ids.short(row)} `;
    const name = `${place}${colors.label(section ?? list ?? field ?? plan)}`;
    const about = section ? tn('formFill.print.fields', count) : marks({ required, readOnly });
    return about ? `${name} (${about})` : name;
  };

const rowName = (ids, { list, id }) =>
  `${colors.label(list)} ${colors.code(ids.row({ list, id }))}`;
const answersLine = (answers) => Object.values(answers).map(shownValue).join(', ');

function outlineLines({ form, row, list, label: listLabel, parts }, ids, drawing) {
  const nameOf = (line) => line.field ?? line.list ?? line.plan;
  const valueOf = (line) => {
    if (line.plan) return drawing.counts(line);
    return line.list ? colors.info(tn('formFill.print.rows', line.count)) : shownValue(line.value);
  };
  const width = Math.max(
    0,
    ...parts.flatMap(({ fields }) => fields.map((line) => nameOf(line).length))
  );
  const title = row == null ? (form ?? list) : `${listLabel} ${ids.short(row)}`;
  return [
    colors.header(title),
    ...parts.flatMap(({ section, label, fields }) => [
      ...(section ? [`  ${colors.fieldSection(label)} ${colors.textMuted(section)}`] : []),
      ...fields.map((line) => {
        const about = marks(line);
        // What is in no section stands to the left of what is.
        const indent = section ? '    ' : '  ';
        const name = colors.label(nameOf(line).padEnd(width + (section ? 0 : 2)));
        return `${indent}${name}  ${valueOf(line)}${about ? `  (${about})` : ''}  ${colors.textMuted(line.label)}`;
      }),
    ]),
  ];
}

/** The form as it opens: a line for each section, list and plan, by the name `inspect` takes. */
function overviewLines({ form, parts }, drawing) {
  const nameOf = (line) => line.section ?? line.list ?? line.plan ?? '';
  const countsOf = (line) => {
    if (line.plan) return drawing.counts(line);
    if (line.list) return colors.info(tn('formFill.print.rows', line.count));
    const { fields, required } = line;
    const told = [
      tn('formFill.print.fields', fields),
      required && tn('formFill.print.requiredFields', required),
    ];
    return colors.info(told.filter(Boolean).join(', '));
  };
  const width = Math.max(0, ...parts.map((line) => nameOf(line).length));
  return [
    colors.header(form),
    ...parts.map((line) =>
      nameOf(line)
        ? `  ${colors.label(nameOf(line).padEnd(width))}  ${countsOf(line)}  ${colors.textMuted(line.label)}`
        : `  ${countsOf(line)}`
    ),
  ];
}

const rowLines = ({ list, label, rows }, ids) => [
  `${colors.header(label)} ${colors.textMuted(list)}`,
  ...(rows.length ? [] : [`    ${colors.textMuted(say('noRows'))}`]),
  ...rows.map(({ id, within = [], open, answers }) => {
    // A row without an id can be read, but no command can name it.
    const outer = within.map((one) => ids.short(one));
    const name = id == null ? '-' : [...outer, ids.row({ list, id })].join(' / ');
    const about = open ? `  (${colors.warning(say('isOpen'))})` : '';
    return `    ${colors.code(name)}  ${answersLine(answers)}${about}`;
  }),
];

/** The choices a field takes, and whether another can be written in. */
const choicesTaken = ({ choices, other }) =>
  choices || other
    ? choiceLines([
        ...(choices ?? []),
        ...(other ? [{ value: 'other:…', label: say('other') }] : []),
      ])
    : [];

function fieldLines({
  field,
  label,
  value,
  description,
  choices,
  other,
  min,
  max,
  format,
  list,
  ...more
}) {
  const about = marks(more);
  const limits = [
    min != null && say('atLeast', { limit: min }),
    max != null && say('atMost', { limit: max }),
    more.integer && say('whole'),
    format,
  ].filter(Boolean);
  return [
    `${colors.label(field)}  ${label}${about ? `  (${about})` : ''}${list ? `  ${colors.textMuted(say('inList', { list }))}` : ''}`,
    `  ${shownValue(value)}`,
    ...(description ? [`  ${colors.textMuted(description)}`] : []),
    ...(limits.length ? [`  ${limits.join(', ')}`] : []),
    ...choicesTaken({ choices, other }),
  ];
}

/** `rows`: those to open to get there. Core names an element, or several, in ways of its own. */
const issueLine = (ids, drawing) => (issue) => {
  const { message, label, expected, code, row, rows = row == null ? [] : [row] } = issue;
  const { subject, subjects = subject ? [subject] : [], fields, takes } = issue;
  const { floors, rooms } = issue;
  const either = issue.ids ?? floors ?? rooms ?? [];
  const kind = (floors && 'floor') ?? (rooms && 'room');
  const seeHelp = code === 'unknown_command' ? ` ${say('seeHelp')}` : '';
  const said = `${ids.inText(message)}${seeHelp}`;
  const about = [
    rows.map((id) => ids.short(id)).join(' / '),
    drawing?.about(issue),
    [
      ...subjects.flatMap(({ id, type }) => (id == null ? [] : ids.short(id, type))),
      ...either.map((id) => ids.short(id, kind)),
    ]
      .filter((id) => !said.includes(id))
      .join(', '),
    code === 'custom' ? '' : label,
  ].filter(Boolean);
  // The command that does it: `move wall #3`.
  const does = issue.use && [`${issue.use.replaceAll('_', ' ')} ${ids.short(subject.id)}`];
  const instead = takes ?? does ?? (code === 'unknown_field' ? fields : null);
  const place = about.length ? `  ${colors.textMuted(about.join('  '))}` : '';
  return [
    `  ${colors.warning('!')} ${said}${place}`,
    ...choicesTaken(expected ?? {}),
    ...(instead?.length ? [`      ${colors.textMuted(instead.join(', '))}`] : []),
  ].join('\n');
};

const questionLines = ({ title, message, choices, input }) => [
  `  ${colors.info('?')} ${[title && colors.label(title), message].filter(Boolean).join('. ')}`,
  ...choiceLines(
    [
      ...choices.map(({ id, label }) => ({ value: input ? `${id} …` : id, label })),
      ...(choices.some(({ id }) => id === 'cancel')
        ? []
        : [{ value: 'cancel', label: say('dismiss') }]),
    ],
    colors.textMuted('answer ')
  ),
];

/** Rows made or removed; past the first few, only how many. */
const listedRows = (key, rows, ids) =>
  rows.map((row) => {
    if (row.count) return `  ${say(key, { row: tn('formFill.print.rows', row.count) })}`;
    const had = Object.keys(row.answers ?? {}).length ? `  (${answersLine(row.answers)})` : '';
    return `  ${say(key, { row: rowName(ids, row) })}${had}`;
  });

const isOfPlan = ({ kind }) => kind !== 'row' && kind !== 'form';

function changeLines(
  { created = [], changed = [], removed = [], shown = [], hidden = [] },
  ids,
  drawing
) {
  const asked = (entries) => entries.map(appeared(ids)).join(', ');
  const madeOrRemoved = (key, entries) => [
    ...(drawing?.listed(key, entries.filter(isOfPlan)) ?? []),
    ...listedRows(
      key,
      entries.filter((entry) => !isOfPlan(entry)),
      ids
    ),
  ];
  return [
    ...madeOrRemoved('created', created),
    ...changed.flatMap((entry) => {
      if (isOfPlan(entry)) return [drawing.changed(entry)];
      const { kind, id, count, what } = entry;
      if (count) return [`  ${say('moreRows', { count })}`];
      const place = kind === 'row' ? `${colors.code(ids.short(id))} ` : '';
      return what.map((one) => `  ${place}${difference(one)}`);
    }),
    ...madeOrRemoved('removed', removed),
    ...(shown.length ? [`  ${say('nowVisible')} ${asked(shown)}`] : []),
    ...(hidden.length ? [`  ${say('nowHidden')} ${asked(hidden)}`] : []),
  ];
}

/** What became of the row that was closed; one that was only just added is listed as removed. */
function closedLines({ closed, row: outer, removed = [] }, ids) {
  if (!closed || removed.some(({ id }) => id === closed.id)) return [];
  const row = rowName(ids, closed);
  if (!closed.saved) return [`  ${say('rowDropped', { row })}`];
  return [
    `  ${outer ? say('rowInRow', { row, outer: rowName(ids, outer) }) : say('rowSaved', { row })}`,
  ];
}

const STATUS = {
  applied: colors.success,
  unchanged: colors.textMuted,
  refused: colors.error,
  needs_answer: colors.info,
};
const statusLine = (status) => STATUS[status](t(`formFill.status.${status}`));
/** A command as it is typed. */
const typed = (command) => command.replaceAll('_', ' ');

/** What is left before the open row, or else the form, can be saved. */
function leftLine({ row, problems }) {
  if (problems) return tn(`formFill.print.${row ? 'toFixRow' : 'toFix'}`, problems);
  return say(row ? 'readyRow' : 'ready');
}

/** What `inspect` reads of the building plan. */
const PLAN_READS = ['floors', 'floor', 'plan', 'element', 'fields', 'listed', 'drawing'];

/**
 * @param {object} answer a command's
 * @param {object} ids `createShortIds`'
 * @param {object | null} [drawing] `createPlanPrinter`'s, when the form has a building plan
 * @returns {string}
 */
export function printedAnswer(answer, ids, drawing = null) {
  const { status, saved, draft, overview, outline, field, rows, toFix, last, question, closed } =
    answer;
  const ofPlan = PLAN_READS.some((name) => answer[name]);
  const { notices = [], issues = [], edit } = answer;
  const reads = overview || outline || field || rows || toFix || ofPlan || last !== undefined;
  const lines = [
    // Nothing to say of a command that only read; opening a row reads it too.
    ...(reads && status === 'unchanged' ? [] : [statusLine(status)]),
    ...(edit
      ? [`  ${say(answer.command === 'redo' ? 'redone' : 'undone', { command: typed(edit) })}`]
      : []),
    ...(overview ? overviewLines(overview, drawing) : []),
    ...(field ? fieldLines(field) : []),
    ...(rows ? rowLines(rows, ids) : []),
    ...(ofPlan ? drawing.read(answer) : []),
    ...(toFix ? toFix.map(issueLine(ids, drawing)) : []),
    ...(toFix?.length === 0 ? [`  ${say('noProblems')}`] : []),
    ...(last === null ? [say('nothingYet')] : []),
    ...(last
      ? [`${typed(last.command)}: ${statusLine(last.status)}`, ...changeLines(last, ids, drawing)]
      : []),
    ...(saved ? [`  ${say(draft ? 'draftSaved' : 'saved', { file: saved })}`] : []),
    ...closedLines(answer, ids),
    // A row just opened is read whole, with what it starts with.
    ...(outline ? outlineLines(outline, ids, drawing) : changeLines(answer, ids, drawing)),
    ...notices.map(
      ({ title, message }) =>
        `  ${colors.info('i')} ${[title && colors.label(title), message].filter(Boolean).join('. ')}`
    ),
    ...issues.map(issueLine(ids, drawing)),
    ...(question ? questionLines(question) : []),
  ];
  // Said where it may have changed, or was asked for; not after every refusal.
  const mayHaveChanged = ['applied', 'needs_answer'].includes(status) && (!saved || draft);
  if (overview || outline || toFix?.length || mayHaveChanged)
    lines.push(`  ${colors.textMuted(leftLine(answer))}`);
  return lines.join('\n');
}
