/**
 * The form's commands (2026-12-26), as data: the same shape as form0-core's
 * `BUILDING_PLAN_COMMANDS`, so that one typed line, one help and later an AI's tools are made from
 * both. What each does is said in the locale files (`formFill.commands.<name>`), by argument.
 *
 * Argument types: `oneOf` (`choices`), `name` (of a field, a section or a list, or a row's id),
 * `list` (its name), `row` (its id), `element` (of the plan: its id), `values` (answers by their
 * field's name), `text`, `yesNo` (typed, the flag alone says yes); core's own commands have more.
 * `bare`: it can be typed in its place, without its flag; so can every required one. `givesWay`:
 * choices that, typed in their place, are the form's own field, section or list of that name when it
 * has one. `rest`: typed, it takes all that is left of the line, spaces and all. `asWord`: its name
 * without the dashes says yes too (`save draft`); in quotes it is a word as any other.
 */
export const FORM_COMMANDS = Object.freeze([
  {
    name: 'inspect',
    arguments: [
      { name: 'what', type: 'oneOf', choices: ['outline', 'problems', 'last'], bare: true },
      { name: 'name', type: 'name', bare: true },
    ],
  },
  { name: 'set', arguments: [{ name: 'values', type: 'values', required: true }] },
  { name: 'clear', arguments: [{ name: 'field', type: 'name', required: true }] },
  {
    name: 'add_row',
    arguments: [
      { name: 'list', type: 'list', required: true },
      { name: 'values', type: 'values', bare: true },
    ],
  },
  { name: 'open_row', arguments: [{ name: 'row', type: 'row', required: true }] },
  { name: 'save_row', arguments: [] },
  { name: 'cancel_row', arguments: [] },
  { name: 'remove_row', arguments: [{ name: 'row', type: 'row', required: true }] },
  {
    name: 'answer',
    arguments: [
      { name: 'choice', type: 'text', required: true },
      { name: 'text', type: 'text', bare: true, rest: true },
      { name: 'question', type: 'text' },
    ],
  },
  {
    name: 'save',
    arguments: [
      { name: 'to', type: 'text', bare: true },
      { name: 'draft', type: 'yesNo', asWord: true },
    ],
  },
]);

const isText = (value) => typeof value === 'string' && value !== '';
/** A row can have a number for an id. */
const isId = (value) => isText(value) || Number.isFinite(value);
const TYPES = {
  oneOf: (value, { choices }) => choices.includes(value),
  name: isId,
  list: isText,
  row: isId,
  element: isText,
  text: (value) => typeof value === 'string',
  yesNo: (value) => typeof value === 'boolean',
  values: (value) =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0,
};

/** Whether an argument can take a value; one given as null counts as not given. */
export const takesValue = (argument, value) => TYPES[argument.type](value, argument);
