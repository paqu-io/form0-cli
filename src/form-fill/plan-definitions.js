import { BUILDING_PLAN_COMMANDS } from 'form0-core';
import { FORM_COMMANDS } from './definitions.js';

/**
 * The commands of a form with a building plan (2026-12-26): the form's and core's, in one list.
 * Three are about both, by what they name: `inspect`, `set` and `clear`; `answer` goes to whichever
 * asked. The rest of core's are as they are, marked `plan`: core checks and carries them out.
 */

const ELEMENT = { name: 'element', type: 'element', bare: true };
const given = (command, name) =>
  BUILDING_PLAN_COMMANDS.find((entry) => entry.name === command).arguments.find(
    (argument) => argument.name === name
  );

const BOTH = {
  inspect: ([what, name]) => [
    { ...what, choices: [...what.choices, 'floors', 'plan', 'fields'] },
    name,
  ],
  set: (takes) => [ELEMENT, ...takes, given('set', 'anchor')],
  clear: (takes) => [ELEMENT, ...takes],
};
const SHARED = new Set(['inspect', 'set', 'answer']);

const WITH_PLAN = Object.freeze([
  ...FORM_COMMANDS.map((definition) => {
    const both = BOTH[definition.name];
    return both ? { ...definition, arguments: both(definition.arguments), both: true } : definition;
  }),
  ...BUILDING_PLAN_COMMANDS.filter(({ name }) => !SHARED.has(name)).map((definition) => ({
    ...definition,
    plan: true,
  })),
]);

/** @param {object | null} plan `readFormPlan`'s */
export const commandsFor = (plan) => (plan ? WITH_PLAN : FORM_COMMANDS);
