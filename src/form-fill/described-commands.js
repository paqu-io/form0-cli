/**
 * The commands as a program or an AI reads them (2026-12-26): what each does, what it takes, and how
 * a value of each type is written as data.
 */

/** Types of the form's commands and of core's, whose `id` is an element's. */
const TYPES = {
  oneOf: 'One of its choices.',
  name: 'The name of a field, a section or a list, or the id of a row or an element.',
  list: "A list's name.",
  row: "A row's id, as the answers give it.",
  element: "An element's id, as the answers give it.",
  id: "An element's id, as the answers give it.",
  text: 'A text.',
  yesNo: 'true or false.',
  values:
    'Answers by the name of their field: { "notes": "a b", "count": 2 }. A choice goes by its value, several as a list, one in other words as { "other": "a b" } where the field takes it. null empties an answer.',
  length: 'Metres, or a text with its unit: 4.2, "420 cm", "12 ft 6 in".',
  point: '{ "x": 0, "y": 0 }, each a length; y points down.',
  rectangle: '{ "x": 0, "y": 0, "width": 5, "height": 4 }, each a length; y points down.',
  corners: 'Three points or more, in a list.',
};
/** What is only about typing one (`definitions.js`), or about whose it is. */
const LEFT_OUT = new Set(['bare', 'givesWay', 'rest', 'asWord', 'plan', 'both']);

const kept = (entry) =>
  Object.fromEntries(Object.entries(entry).filter(([name]) => !LEFT_OUT.has(name)));

/**
 * @param {object[]} definitions
 * @returns {{ commands: object[], types: Record<string, string> }} `types`: those they take
 */
export function describedCommands(definitions) {
  const commands = definitions.map((definition) => ({
    ...kept(definition),
    arguments: definition.arguments.map(kept),
  }));
  const taken = new Set(commands.flatMap(({ arguments: takes }) => takes.map(({ type }) => type)));
  const types = Object.entries(TYPES).filter(([type]) => taken.has(type));
  return { commands, types: Object.fromEntries(types) };
}
