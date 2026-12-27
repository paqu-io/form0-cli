import { BUILDING_PLAN_COMMANDS } from 'form0-core';
import { FORM_COMMANDS } from './definitions.js';
import { LISTED_KINDS } from './plan-kinds.js';

/**
 * The commands of a form with a building plan (2026-12-26): the form's and core's, in one list.
 * Three are about both, by what they name: `inspect`, `set` and `clear`; `answer` goes to whichever
 * asked. The rest of core's are as they are, marked `plan`: core checks and carries them out.
 */

const ELEMENT = {
  name: 'element',
  type: 'element',
  bare: true,
  description: "The element of the plan; without it, the fields are the form's.",
};
/** One of core's own arguments, as core describes it. */
const given = (command, name) =>
  BUILDING_PLAN_COMMANDS.find((entry) => entry.name === command).arguments.find(
    (argument) => argument.name === name
  );

/** A list of the form can have one of these names too; typed, it is the form's. */
const LISTED = ['floors', ...Object.keys(LISTED_KINDS)];
const BOTH = {
  inspect: ({ arguments: [what, name] }) => ({
    arguments: [
      {
        ...what,
        choices: [...what.choices, 'plan', 'fields', ...LISTED],
        givesWay: LISTED,
        description: `${what.description} floors: the floors of the building plan. plan: a floor with every element. fields: what set takes on an element, with its answers. rooms, walls, doors, windows, columns, beams: only those, of every floor, or of the floor, room or wall named.`,
      },
      {
        ...name,
        description:
          'What to read: a field, in full, a section, a list, the building plan, a row or an element of the plan.',
      },
      given('inspect', 'room'),
    ],
  }),
  set: ({ arguments: takes }) => ({
    description: 'Answers a field, or several, of the form or of an element of the plan.',
    arguments: [ELEMENT, ...takes, given('set', 'anchor'), given('set', 'room')],
  }),
  clear: ({ arguments: takes }) => ({ arguments: [ELEMENT, ...takes, given('set', 'room')] }),
};
/** What core's commands take in its place when typed, though they can do without it. */
const IN_PLACE = { add_column: ['room'], move: ['by'], move_end: ['by'], move_corner: ['by'] };
const typed = ({ name, arguments: takes }) =>
  takes.map((entry) => (IN_PLACE[name]?.includes(entry.name) ? { ...entry, bare: true } : entry));
const SHARED = new Set(['inspect', 'set', 'answer']);

const WITH_PLAN = Object.freeze([
  ...FORM_COMMANDS.map((definition) => {
    const both = BOTH[definition.name];
    return both ? { ...definition, ...both(definition), both: true } : definition;
  }),
  ...BUILDING_PLAN_COMMANDS.filter(({ name }) => !SHARED.has(name)).map((definition) => ({
    ...definition,
    arguments: typed(definition),
    plan: true,
  })),
]);

/** @param {object | null} plan `readFormPlan`'s */
export const commandsFor = (plan) => (plan ? WITH_PLAN : FORM_COMMANDS);
