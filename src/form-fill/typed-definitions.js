/**
 * How the commands of form0-core are typed (2026-12-27): what their definitions, plain data, don't
 * say. `bare`: an argument can be typed in its place, without its flag; so can every required one.
 * `givesWay`: choices that, typed in their place, are the form's own field, section or list of that
 * name when it has one. `rest`: it takes all that is left of the line, spaces and all. `asWord`: its
 * name without the dashes says yes too (`save draft`); in quotes it is a word as any other.
 */

/** The parts of the plan that `inspect` lists, whose names a list of the form can have too. */
export const PLAN_LISTS = ['floors', 'rooms', 'walls', 'doors', 'windows', 'columns', 'beams'];

const TYPED = {
  inspect: { what: { bare: true, givesWay: PLAN_LISTS }, name: { bare: true } },
  set: { element: { bare: true } },
  clear: { element: { bare: true } },
  draw: { element: { bare: true } },
  add_row: { element: { bare: true }, values: { bare: true } },
  answer: { text: { bare: true, rest: true } },
  save: { to: { bare: true }, draft: { asWord: true } },
  add_column: { room: { bare: true } },
  move: { by: { bare: true } },
  move_end: { by: { bare: true } },
  move_corner: { by: { bare: true } },
};

/** @param {object[]} definitions `createRecordCommands`' */
export const typedDefinitions = (definitions) =>
  definitions.map((definition) => ({
    ...definition,
    arguments: definition.arguments.map((argument) => ({
      ...argument,
      ...TYPED[definition.name]?.[argument.name],
    })),
  }));
