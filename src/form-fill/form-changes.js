import { isDeepStrictEqual } from 'node:util';
import { isFilledByForm, isShown, plainAnswer } from './form-fields.js';

/**
 * What a command changed in the form: never the whole form, and short however large it is, as the
 * plan's answers (form0-core, `commands/answer-summary.js`). `inspect last` has all of it.
 */

/** As many answers are listed besides those the command named: calculated ones, mostly. */
const LISTED = 8;
const LONG_TEXT = 100;

/** The fields and sections that `now` shows and `then` didn't; a section stands for its fields. */
function appeared({ fields, sections }, then, now) {
  const isNew = (entry) => isShown(entry, now) && !isShown(entry, then);
  const newSections = [...sections.values()].filter(isNew);
  const names = new Set(newSections.map(({ name }) => name));
  const outermost = newSections.filter((entry) => !entry.sections.some((name) => names.has(name)));
  const inside = (name) =>
    [...fields.values()].filter((entry) => entry.sections.includes(name) && isShown(entry, now));
  return {
    sections: outermost.map(({ name }) => ({ name, fields: inside(name) })),
    fields: [...fields.values()].filter(
      (entry) => isNew(entry) && !entry.sections.some((name) => names.has(name))
    ),
  };
}

/** @returns {{ changed: object[], shown: object[], hidden: object[] }} all of it */
export function formChanges(form, before, after) {
  const what = [...form.fields.values()].flatMap((entry) => {
    const from = plainAnswer(entry, before.values[entry.name]);
    const to = plainAnswer(entry, after.values[entry.name]);
    return isDeepStrictEqual(from, to) ? [] : [{ field: entry.name, from, to }];
  });
  const came = appeared(form, before, after);
  const went = appeared(form, after, before);
  const isRequired = ({ name }) => after.required?.[name] === true;
  return {
    changed: what.length ? [{ kind: 'form', what }] : [],
    shown: [
      ...came.sections.map(({ name, fields }) => ({
        section: name,
        count: fields.length,
        required: fields.filter(isRequired).length,
      })),
      ...came.fields.map((entry) => ({
        field: entry.name,
        ...(isRequired(entry) ? { required: true } : {}),
        ...(isFilledByForm(entry, after) ? { readOnly: true } : {}),
      })),
    ],
    hidden: [
      ...went.sections.map(({ name, fields }) => ({ section: name, count: fields.length })),
      ...went.fields.map(({ name }) => ({ field: name })),
    ],
  };
}

const isShort = (value) => (JSON.stringify(value) ?? '').length <= LONG_TEXT;

/** The same, short: a long text is only named, and of many answers only the first are listed. */
export function shortChanges({ changed, shown, hidden }, named = []) {
  const few = (what) => {
    const others = what.filter(({ field }) => !named.includes(field));
    const listed = what.filter((entry) => !others.slice(LISTED).includes(entry));
    const left = what.length - listed.length;
    return [
      ...listed.map(({ field, from, to }) =>
        isShort(from) && isShort(to) ? { field, from, to } : { field }
      ),
      ...(left ? [{ count: left }] : []),
    ];
  };
  return { changed: changed.map((entry) => ({ ...entry, what: few(entry.what) })), shown, hidden };
}
