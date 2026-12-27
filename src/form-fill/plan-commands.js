import { isFilledByForm, isShown } from './form-fields.js';
import { LISTED_KINDS, kindName } from './plan-kinds.js';
import { formIssue, refusal } from './refusals.js';

const ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}(:|$)/;
/** As many elements are named in one problem that they share. */
const NAMED = 8;

/**
 * The form's building plan by commands: core's (`BUILDING_PLAN_COMMANDS`), run on the session, with
 * their answers in the form's. A plan's question comes before anything is done; the form's after.
 * @param {object} context
 * @param {object | null} context.plan `readFormPlan`'s; without one, every command is the form's
 */
export function createPlanCommands({ plan, session, view, sessionIssues }) {
  let question = null;

  async function ask(command) {
    const { answer, ...failed } = await session.plan(plan.key, command);
    if (!answer) throw refusal(...sessionIssues(failed));
    return answer;
  }
  async function read(asked) {
    const answer = await ask({ command: 'inspect', ...asked });
    if (answer.issues.length) throw refusal(...answer.issues);
    return answer;
  }
  /** The elements of one kind: of every floor, or of the floor, room or wall named. */
  async function listed(what, name) {
    /** Those of a view; `beams` are also the ones on the walls, all a wall has. */
    const elementsIn = ({ [what]: elements, wallBeams = [] }) =>
      what === 'beams'
        ? [...(elements ?? []), ...wallBeams.map((beam) => ({ ...beam, kind: 'wall_beam' }))]
        : elements;
    const wholeFloor = async ({ id, name: called }) => ({
      of: { kind: 'floor', id, name: called },
      elements: elementsIn((await read({ what: 'plan', floor: id })).plan),
    });
    const { element } = name == null ? {} : await read({ element: name });
    if (element && element.kind !== 'floor') {
      const { kind, id, name: called } = element;
      const isPlace = ['room', 'wall', 'free_wall'].includes(kind);
      const elements = isPlace ? elementsIn(element) : null;
      if (!elements)
        throw refusal(formIssue('not_listed', { kinds: kindName(LISTED_KINDS[what], 2) }));
      return { kind: LISTED_KINDS[what], groups: [{ of: { kind, id, name: called }, elements }] };
    }
    const floors = element ? [element] : (await read({ what: 'floors' })).floors;
    const groups = [];
    for (const floor of floors) groups.push(await wholeFloor(floor));
    return { kind: LISTED_KINDS[what], groups };
  }
  const isHere = () => plan !== null && isShown(plan.section, view.now().state);

  /** The findings on one field, alike, as one problem with the elements it is about. */
  function alike(found) {
    const groups = new Map();
    for (const { finding, element } of found) {
      const { kind, fieldName, message } = finding;
      const field = fieldName && plan.nameOf(fieldName);
      const key = JSON.stringify([kind, field, message]);
      if (!groups.has(key)) groups.set(key, { kind, field, message, elements: [] });
      const { within, ...named } = element ?? {};
      groups.get(key).elements.push(element && named);
    }
    return [...groups.values()].map(({ kind, field, message, elements: all }) => {
      const issue =
        kind === 'required'
          ? formIssue('required', { field }, { field })
          : { code: kind ?? 'invalid_value', message: field ? `${field}: ${message}` : message };
      const label = field && plan.labelOf(field);
      return {
        ...issue,
        ...(label ? { label } : {}),
        ...(all.length > NAMED
          ? { count: all.length, kind: all[0]?.kind }
          : { elements: all.filter(Boolean) }),
      };
    });
  }

  return {
    question: () => question,
    /** Whether the plan has the element a command names; a row's id is the form's. */
    names: (id) =>
      plan !== null &&
      typeof id === 'string' &&
      ID.test(id) &&
      !view.now().rows.some((row) => row.id === id),
    isInPlan: ({ instancePath = [] }) =>
      plan !== null && instancePath[0]?.repeatableKey === plan.key,

    /** Opens the plan with the form. @returns {Promise<object[]>} why it can't be */
    async start() {
      if (!plan) return [];
      return (await session.plan(plan.key, { command: 'inspect', what: 'floors' })).issues;
    },

    /** @returns core's answer; refused here when the form hides the plan or only shows it */
    async run(command) {
      const { state } = view.now();
      const { section } = plan;
      const about = [{ field: section.name }, { field: section.name }];
      if (!isShown(section, state)) throw refusal(formIssue('hidden_field', ...about));
      if (isFilledByForm(section, state)) throw refusal(formIssue('read_only_field', ...about));
      const answer = await ask(command);
      ({ question } = answer);
      return answer;
    },

    /** What `inspect` reads of the plan: by what is asked, or by the element or the plan named. */
    async inspect({ what, name, room }) {
      if (what in LISTED_KINDS) return { listed: await listed(what, name) };
      const floorOutline = async (floor) => ({ floor: (await read({ floor })).outline });
      if (what === 'last') return { last: (await read({ what })).last };
      if (what === 'fields') return { fields: (await read({ what, element: name, room })).fields };
      if (what === 'plan') return { plan: (await read({ what, floor: name })).plan };
      if (what !== 'floors' && name !== plan.section.name) {
        const { element } = await read({ element: name });
        return element.kind === 'floor' ? floorOutline(name) : { element };
      }
      const { floors } = await read({ what: 'floors' });
      return what === 'floors' || floors.length !== 1 ? { floors } : floorOutline(floors[0].id);
    },

    /** How many things stop the plan itself from being saved, besides its fields' own. */
    problemCount: () => (isHere() ? session.planProblems().length : 0),
    /**
     * All that stops it: the findings of the record's own check, alike ones together, and core's
     * problems, such as a window that reaches into a lintel band.
     * @param {object[]} findings those in the plan's rows
     * @param {string | null} about only those of this element
     */
    async problems(findings, about) {
      if (!isHere()) return [];
      const paths = findings.map(({ instancePath }) => instancePath);
      const elements = paths.length ? await session.planElements(plan.key, paths) : [];
      const found = findings
        .map((finding, index) => ({ finding, element: elements[index] ?? null }))
        .filter(
          ({ element }) => about == null || element?.within.includes(about) || element?.id === about
        );
      const own =
        about == null
          ? session.planProblems()
          : (await read({ what: 'problems', element: about })).problems;
      return [
        ...alike(found),
        ...own.map(({ code, message, elements: named }) => ({ code, message, elements: named })),
      ];
    },
  };
}
