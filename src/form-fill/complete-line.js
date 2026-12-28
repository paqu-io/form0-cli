import { completePlan, planFieldChoices } from './complete-plan.js';
import { KIND_WORDS } from './plan-kinds.js';
import { isShortId } from './short-ids.js';
import { PLAN_LISTS } from './typed-definitions.js';

const more = (name) => `${name} `;

/**
 * What the Tab key offers: the commands, then a command's own words, the fields and lists that can
 * be answered now, the rows and, after a field, its choices. What more follows ends with a space.
 * @param {string} line
 * @param {object} commands `createRecordCommands`'
 * @param {object} ids `createShortIds`'
 * @returns {[string[], string]} as `node:readline` takes them
 */
export function completeLine(line, { definitions, form, plan, question, now }, ids) {
  const words = line.trimStart().split(/\s+/);
  const typing = words.pop();
  const offer = (names) => [[...new Set(names)].filter((name) => name.startsWith(typing)), typing];
  const names = definitions.map(({ name }) => name.split('_'));

  // Still in the command's name: `add`, then `row`.
  const begun = names.filter((parts) => words.every((word, index) => word === parts[index]));
  const next = begun.filter((parts) => parts.length > words.length);
  if (next.length && !names.some((parts) => parts.join(' ') === words.join(' '))) {
    const parts = next.map((name) => more(name[words.length]));
    return offer(words.length ? parts : [...parts, 'preview', 'help', 'exit']);
  }

  const { rows, open } = now();
  const isReached = ({ list }) => list === null || open.some((row) => row.list === list);
  const reached = (entries) => [...entries.values()].filter(isReached).map(({ name }) => name);
  const choicesOf = (field) =>
    (form.fields.get(field)?.field.choices ?? []).map(({ value }) => value);
  const inside = open.at(-1)?.id;
  const closed = rows
    .filter(({ id, within }) => id != null && within.at(-1) === inside)
    .filter(({ key }) => !open.some((row) => row.key === key))
    .map(({ id }) => ids.short(id));
  const isOwnField = words[0] === 'set' && form.fields.has(words[1]);
  // `move wall` is a command of its own, `move column` isn't.
  const isCommand = names.some((parts) => parts.join(' ') === words.slice(0, 2).join(' '));
  const kindsOf = (word) => KIND_WORDS[word] ?? (plan.lists.has(word) ? [word] : null);
  const kinds = plan && !isOwnField && !isCommand ? kindsOf(words[1]) : null;
  if (kinds && ['inspect', 'draw', 'set', 'clear', 'remove', 'move'].includes(words[0])) {
    // `remove door`, then which one; after that as without the word.
    if (words.length === 2) return offer(ids.ofKinds(kinds).map(more));
    if (isShortId(words[2])) words.splice(1, 1);
  }
  const [command, second, ...rest] = words;
  const elements = plan ? ids.ofKinds() : [];
  const [drawing] = definitions
    .filter(({ name, plan: isOfPlan }) => isOfPlan && `${words.join('_')}_`.startsWith(`${name}_`))
    .sort((a, b) => b.name.length - a.name.length);
  if (drawing) {
    const given = words.slice(drawing.name.split('_').length);
    // `remove row`, `move wall`; and `remove #3` is about a row too.
    const longer = next.map((name) => more(name[words.length]));
    const own = given.length ? [] : [...longer, ...(command === 'remove' ? closed : [])];
    return offer([...own, ...completePlan(drawing, given, plan, ids)]);
  }
  if (['set', 'clear'].includes(command) && elements.includes(second)) {
    if (!rest.length) return offer(plan.fieldsOf(ids.kindOf(second)).map(more));
    return offer(command === 'set' && rest.length === 1 ? planFieldChoices(plan, rest[0]) : []);
  }
  if (rest.length === 0 && command === 'set')
    return offer(
      second
        ? choicesOf(second)
        : [...reached(form.fields), ...elements, ...(plan ? ['length', 'distance'] : [])].map(more)
    );
  if (command === 'add' && !rest.length) {
    const here = open.at(-1)?.list ?? null;
    const own = [...form.lists.values()].filter(({ list }) => list === here);
    return offer([...own.map(({ name }) => name), ...(plan?.lists.keys() ?? [])].map(more));
  }
  if (command === 'add' && !form.lists.has(rest[0]) && plan?.lists.has(rest[0])) {
    if (rest.length === 1) return offer(ids.ofKinds(plan.lists.get(rest[0]).on).map(more));
    return offer(plan.fieldsOf(rest[0]).map((name) => `${name}=`));
  }
  if (command === 'add') {
    const own = [...form.fields.values()].filter(({ list }) => list === rest[0]);
    return offer(own.map(({ name }) => `${name}=`));
  }
  if (['open', 'remove'].includes(command) && !rest.length) return offer(closed);
  if (command === 'inspect' && !rest.length && plan) {
    if (['fields', 'problems'].includes(second)) return offer(elements);
    if (second === 'plan') return offer(ids.ofKinds(['floor']));
    if (second !== 'floors' && PLAN_LISTS.includes(second))
      return offer(ids.ofKinds(['floor', 'room']));
  }
  if (second) return [[], typing];
  if (command === 'save') {
    const draft = typing.startsWith('-') ? '--draft ' : 'draft ';
    return offer([open.length ? 'row' : draft]);
  }
  if (command === 'answer')
    return offer([...(question()?.choices ?? []).map(({ id }) => id), 'cancel']);
  if (command === 'help') return offer(names.map((parts) => parts.join(' ')));
  if (command === 'clear') return offer([...reached(form.fields), ...elements]);
  if (command !== 'inspect') return [[], typing];
  const { choices } = definitions.find(({ name }) => name === 'inspect').arguments[0];
  return offer([
    ...choices,
    ...reached(form.sections),
    ...form.lists.keys(),
    ...reached(form.fields),
    ...closed,
    ...(plan ? [plan.section.name, ...plan.lists.keys(), ...elements] : []),
  ]);
}
