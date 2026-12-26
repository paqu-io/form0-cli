import { colors } from '../utils/theme.js';
import { t, tn } from '../utils/i18n.js';

/** An answer of `form-commands.js` as lines to read; all that is in it can be asked for again. */

const say = (key, params) => t(`formFill.print.${key}`, params);

export function shownValue(value) {
  if (value == null) return colors.textMuted(say('none'));
  if (Array.isArray(value)) return value.map(shownValue).join(', ');
  if (typeof value !== 'object') return colors.value(String(value));
  return colors.value(
    value.other != null ? `other:${value.other}` : say('attached', { count: value.attached })
  );
}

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

const appeared = ({ section, count, required, field, readOnly }) => {
  const name = colors.label(section ?? field);
  const about = section ? tn('formFill.print.fields', count) : marks({ required, readOnly });
  return about ? `${name} (${about})` : name;
};

function outlineLines({ form, parts }) {
  const width = Math.max(
    0,
    ...parts.flatMap(({ fields }) => fields.map(({ field }) => field.length))
  );
  return [
    colors.header(form),
    ...parts.flatMap(({ section, label, fields }) => [
      ...(section ? [`  ${colors.fieldSection(label)} ${colors.textMuted(section)}`] : []),
      ...fields.map((line) => {
        const about = marks(line);
        const name = colors.label(line.field.padEnd(width));
        return `    ${name}  ${shownValue(line.value)}${about ? `  (${about})` : ''}  ${colors.textMuted(line.label)}`;
      }),
    ]),
  ];
}

const choiceLines = (choices, before = '') => {
  const width = Math.max(...choices.map(({ value }) => value.length));
  return choices.map(
    ({ value, label }) => `      ${before}${colors.code(value.padEnd(width))}  ${label ?? ''}`
  );
};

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
    `${colors.label(field)}  ${label}${about ? `  (${about})` : ''}`,
    `  ${shownValue(value)}`,
    ...(description ? [`  ${colors.textMuted(description)}`] : []),
    ...(limits.length ? [`  ${limits.join(', ')}`] : []),
    ...(choices ? choiceLines(choices) : []),
    ...(other ? choiceLines([{ value: 'other:…', label: say('other') }]) : []),
  ];
}

const issueLine = ({ message, label, expected, code }) => {
  const about = label && code !== 'custom' ? `  ${colors.textMuted(label)}` : '';
  const takes = expected?.choices ? choiceLines(expected.choices) : [];
  return [`  ${colors.warning('!')} ${message}${about}`, ...takes].join('\n');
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

function changeLines({ changed, shown, hidden }) {
  return [
    ...changed.flatMap(({ what }) => what.map((entry) => `  ${difference(entry)}`)),
    ...(shown.length ? [`  ${say('nowAsked')} ${shown.map(appeared).join(', ')}`] : []),
    ...(hidden.length ? [`  ${say('noLongerAsked')} ${hidden.map(appeared).join(', ')}`] : []),
  ];
}

const STATUS = {
  applied: colors.success,
  unchanged: colors.textMuted,
  refused: colors.error,
  needs_answer: colors.info,
};
const statusLine = (status) => STATUS[status](t(`formFill.status.${status}`));

/** @param {object} answer a command's @returns {string} */
export function printedAnswer(answer) {
  const { status, saved, outline, field, toFix, last, notices, issues, question, problems } =
    answer;
  const reads = outline || field || toFix || last !== undefined;
  const lines = [
    ...(reads && status !== 'refused' ? [] : [statusLine(status)]),
    ...(outline ? outlineLines(outline) : []),
    ...(field ? fieldLines(field) : []),
    ...(toFix ? toFix.map(issueLine) : []),
    ...(last === null ? [say('nothingYet')] : []),
    ...(last ? [`${last.command}: ${statusLine(last.status)}`, ...changeLines(last)] : []),
    ...(saved ? [`  ${say('saved', { file: saved })}`] : []),
    ...changeLines(answer),
    ...notices.map(
      ({ title, message }) =>
        `  ${colors.info('i')} ${[title && colors.label(title), message].filter(Boolean).join('. ')}`
    ),
    ...issues.map(issueLine),
    ...(question ? questionLines(question) : []),
  ];
  const left = problems ? tn('formFill.print.toFix', problems) : say('ready');
  // Said where it may have changed, or was asked for; not after every refusal.
  if (outline || toFix || (!saved && ['applied', 'needs_answer'].includes(status)))
    lines.push(`  ${colors.textMuted(left)}`);
  return lines.join('\n');
}
