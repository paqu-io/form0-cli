/**
 * The form's commands (2026-12-26), as data: the same shape as form0-core's
 * `BUILDING_PLAN_COMMANDS`, so that one typed line, one help and later an AI's tools are made from
 * both. What each does is said in the locale files (`formFill.commands.<name>`), by argument.
 *
 * Argument types: `oneOf` (`choices`), `name` (of a field or a section), `values` (answers by their
 * field's name), `text`. `bare`: it can be typed in its place, without its flag; so can every
 * required one. `rest`: typed, it takes all that is left of the line, spaces and all.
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
    name: 'answer',
    arguments: [
      { name: 'choice', type: 'text', required: true },
      { name: 'text', type: 'text', bare: true, rest: true },
      { name: 'question', type: 'text' },
    ],
  },
  { name: 'save', arguments: [{ name: 'to', type: 'text', bare: true }] },
]);

const isText = (value) => typeof value === 'string' && value !== '';
const TYPES = {
  oneOf: (value, { choices }) => choices.includes(value),
  name: isText,
  text: (value) => typeof value === 'string',
  values: (value) =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length > 0,
};

/** Whether an argument can take a value; one given as null counts as not given. */
export const takesValue = (argument, value) => TYPES[argument.type](value, argument);
