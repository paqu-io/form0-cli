import { isDeepStrictEqual } from 'node:util';
import { isFilledByForm, isShown, plainAnswer } from './form-fields.js';

/**
 * What a command changed in the form and its rows: never the whole form, and short however large it
 * is, as the plan's answers (form0-core, `commands/answer-summary.js`). `inspect last` has all.
 */

/** As many answers, or rows, are listed besides those the command named: calculated ones, mostly. */
const LISTED = 8;
const LONG_TEXT = 100;

/** What a record of `list` shows `now` and didn't `then`; a section stands for what is in it. */
function appeared(form, list, then, now) {
  const isNew = (entry) => entry.list === list && isShown(entry, now) && !isShown(entry, then);
  const newSections = [...form.sections.values()].filter(isNew);
  const names = new Set(newSections.map(({ name }) => name));
  const isOutermost = (entry) => !entry.sections.some((name) => names.has(name));
  const inside = (name) =>
    form.elements.filter((entry) => entry.sections.includes(name) && isShown(entry, now));
  return {
    sections: newSections.filter(isOutermost).map(({ name }) => ({ name, elements: inside(name) })),
    elements: form.elements.filter((entry) => isNew(entry) && isOutermost(entry)),
  };
}

/** The same, as an answer tells it. */
function shownAndHidden(form, list, before, after) {
  const came = appeared(form, list, before, after);
  const went = appeared(form, list, after, before);
  const isRequired = ({ name }) => after.required?.[name] === true;
  const kindOf = ({ name }) => {
    if (name === form.plan?.name) return 'plan';
    return form.lists.has(name) ? 'list' : 'field';
  };
  const named = (entry) => ({ [kindOf(entry)]: entry.name });
  return {
    shown: [
      ...came.sections.map(({ name, elements }) => ({
        section: name,
        count: elements.length,
        required: elements.filter(isRequired).length,
      })),
      ...came.elements.map((entry) => ({
        ...named(entry),
        ...(isRequired(entry) ? { required: true } : {}),
        ...(isFilledByForm(entry, after) ? { readOnly: true } : {}),
      })),
    ],
    hidden: [
      ...went.sections.map(({ name, elements }) => ({ section: name, count: elements.length })),
      ...went.elements.map(named),
    ],
  };
}

const EMPTY = { values: {} };

function differences(form, list, before, after) {
  return [...form.fields.values()].flatMap((entry) => {
    if (entry.list !== list) return [];
    const from = plainAnswer(entry, before.values?.[entry.name]);
    const to = plainAnswer(entry, after.values?.[entry.name]);
    return isDeepStrictEqual(from, to) ? [] : [{ field: entry.name, from, to }];
  });
}

/** The answers a row has, by field. */
export const rowAnswers = (form, { list, record }) =>
  Object.fromEntries(
    differences(form, list, EMPTY, record).map(({ field, to: value }) => [field, value])
  );

/**
 * @param {object} form `readFormFields`'
 * @param {object} before the form then, and `after` it, as `createFormView`'s `now` gives them
 * @returns {{ created: object[], changed: object[], removed: object[], shown: object[],
 *   hidden: object[] }} all of it; a new row's answers are in `changed`, a removed one's with it
 */
export function formChanges(form, before, after) {
  const then = new Map(before.rows.map((row) => [row.key, row]));
  const now = new Map(after.rows.map((row) => [row.key, row]));
  const named = ({ id, list }) => ({ kind: 'row', id, list });
  const stayedOpen = after.open.filter(({ key }) => before.open.some((row) => row.key === key));
  const asked = [
    shownAndHidden(form, null, before.state, after.state),
    ...stayedOpen.map(({ id, key, list, record }) => {
      const { shown, hidden } = shownAndHidden(form, list, then.get(key).record, record);
      const inRow = (entry) => ({ row: id, ...entry });
      return { shown: shown.map(inRow), hidden: hidden.map(inRow) };
    }),
  ];
  return {
    created: after.rows.filter(({ key }) => !then.has(key)).map(named),
    changed: [
      { kind: 'form', what: differences(form, null, before.state, after.state) },
      ...after.rows.map((row) => ({
        ...named(row),
        what: differences(form, row.list, then.get(row.key)?.record ?? EMPTY, row.record),
      })),
    ].filter(({ what }) => what.length),
    removed: before.rows
      .filter(({ key }) => !now.has(key))
      .map((row) => ({ ...named(row), answers: rowAnswers(form, row) })),
    shown: asked.flatMap(({ shown }) => shown),
    hidden: asked.flatMap(({ hidden }) => hidden),
  };
}

const isShort = (value) => (JSON.stringify(value) ?? '').length <= LONG_TEXT;

/** The first of a list, those that `isNamed` picks besides, and how many are left. */
function few(entries, isNamed, counted = {}) {
  const left = entries.filter((entry) => !isNamed(entry)).slice(LISTED);
  return [
    ...entries.filter((entry) => !left.includes(entry)),
    ...(left.length ? [{ ...counted, count: left.length }] : []),
  ];
}

/** The same, short: a long text is only named, and of many answers or rows only the first listed. */
export function shortChanges({ created, changed, removed, ...asked }, { fields = [], row } = {}) {
  const isNamed = (entry) => entry.kind === 'form' || (row != null && entry.id === row);
  const difference = ({ field, from, to, count }) => {
    if (count) return { count };
    return isShort(from) && isShort(to) ? { field, from, to } : { field };
  };
  const listed = (entries) => few(entries, isNamed, { kind: 'row' });
  return {
    created: listed(created),
    changed: listed(changed).map((entry) =>
      entry.what
        ? {
            ...entry,
            what: few(entry.what, ({ field }) => fields.includes(field)).map(difference),
          }
        : entry
    ),
    removed: listed(removed).map((entry) => {
      if (!entry.answers) return entry;
      const answers = Object.entries(entry.answers).filter(([, value]) => isShort(value));
      return { ...entry, answers: Object.fromEntries(answers.slice(0, LISTED)) };
    }),
    ...asked,
  };
}
