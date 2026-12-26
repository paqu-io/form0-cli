import { normalizeFieldValue, validateFieldValue } from 'form0-core';
import { expectedAnswer } from './form-fields.js';
import { formIssue, refusal } from './refusals.js';

/**
 * An answer against its field. What the field can't hold at all (a word for a number, a choice it
 * doesn't have) is refused; what it holds but the form doesn't accept (a number out of its range)
 * is kept with an issue and stops the save, as when it is typed in the form (2026-12-26, agreed).
 */

const said = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const isOther = (value) =>
  value !== null &&
  typeof value === 'object' &&
  Object.keys(value).length === 1 &&
  typeof value.other === 'string' &&
  value.other !== '';

const wrong = (code, entry, given) =>
  refusal(
    formIssue(
      code,
      { field: entry.name, value: said(given) },
      { field: entry.name, expected: expectedAnswer(entry) }
    )
  );

/** One choice, by its id or written in: `{ other: 'Cellar' }` where the field takes one. */
function chosen(entry, given) {
  const { choices = [], allow_other: takesOther } = entry.field;
  if (isOther(given) && takesOther) return { other: { label: given.other } };
  if (!choices.some(({ value }) => value === given)) throw wrong('not_choice', entry, given);
  return { choice: { value: given } };
}

function choiceValue(entry, given, key) {
  if (key === 'choices' && !Array.isArray(given)) throw wrong('not_choice', entry, given);
  const picked = [given].flat().map((one) => chosen(entry, one));
  return normalizeFieldValue(entry.field, {
    [key]: picked.flatMap(({ choice }) => choice ?? []),
    other: picked.flatMap(({ other }) => other ?? []),
  });
}

function scalar(entry, given, code, holds) {
  if (!holds(given)) throw wrong(code, entry, given);
  return given;
}
const isText = (value) => typeof value === 'string';
const isValid = (field) => (value) => isText(value) && !validateFieldValue(field, value);

const READ = {
  TextField: (entry, given) => scalar(entry, given, 'not_text', isText),
  NumericField: (entry, given) => scalar(entry, given, 'not_number', Number.isFinite),
  DateField: (entry, given) => scalar(entry, given, 'not_date', isValid(entry.field)),
  TimeField: (entry, given) => scalar(entry, given, 'not_time', isValid(entry.field)),
  StatusField: (entry, given) => scalar(entry, given, 'not_choice', isValid(entry.field)),
  SingleChoiceField: (entry, given) => choiceValue(entry, given, 'choice'),
  BooleanField: (entry, given) => choiceValue(entry, given, 'choice'),
  MultiChoiceField: (entry, given) => choiceValue(entry, given, 'choices'),
};

/**
 * @param {{ name: string, field: object }} entry a field a command can answer
 * @param {unknown} given as `plainAnswer` gives it; null or an empty text empties the answer
 * @returns {unknown} the answer as the form keeps it
 */
export function checkedAnswer(entry, given) {
  if (given == null || given === '') return normalizeFieldValue(entry.field, null);
  return READ[entry.field.type](entry, given);
}

/** Why the form doesn't accept the answer it holds, or null. `reason`: core's own words for it. */
export function answerIssue(entry, value, reason) {
  const { name, field } = entry;
  const issue = (code, params = {}, more = {}) =>
    formIssue(code, { field: name, ...params }, { field: name, ...more });
  if (field.type === 'NumericField' && typeof value === 'number') {
    const { min, max } = field;
    if (field.format === 'integer' && !Number.isInteger(value)) return issue('not_whole');
    if (min != null && value < min) return issue('too_low', { limit: min }, { min });
    if (max != null && value > max) return issue('too_high', { limit: max }, { max });
  }
  if (field.type === 'TextField' && field.pattern && validateFieldValue(field, value))
    return issue('wrong_format', {}, expectedAnswer(entry).format ? expectedAnswer(entry) : {});
  return reason ? issue('invalid_value', { reason }) : null;
}
