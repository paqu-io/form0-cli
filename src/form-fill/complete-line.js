import { completePlan, planFieldChoices } from './complete-plan.js';

const more = (name) => `${name} `;

/**
 * What the Tab key offers: the commands, then a command's own words, the fields and lists that can
 * be answered now, the rows and, after a field, its choices. What more follows ends with a space.
 * @param {string} line
 * @param {object} commands `createFormCommands`'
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
  const [command, second, ...rest] = words;
  const elements = plan ? ids.ofKinds() : [];
  const drawing = definitions.find(
    ({ name, plan: isOfPlan }) => isOfPlan && `${words.join('_')}_`.startsWith(`${name}_`)
  );
  if (drawing) {
    const given = words.slice(drawing.name.split('_').length);
    // `remove #3` is about a row too.
    const own = command === 'remove' && !given.length ? ['row ', ...closed] : [];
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
    return offer(
      [...form.lists.values()].flatMap(({ name, list }) => (list === here ? more(name) : []))
    );
  }
  if (command === 'add') {
    const own = [...form.fields.values()].filter(({ list }) => list === rest[0]);
    return offer(own.map(({ name }) => `${name}=`));
  }
  if (['open', 'remove'].includes(command) && !rest.length) return offer(closed);
  if (command === 'inspect' && ['plan', 'fields', 'problems'].includes(second) && !rest.length)
    return offer(second === 'plan' ? ids.ofKinds(['floor']) : elements);
  if (second) return [[], typing];
  if (command === 'save') return offer(open.length ? ['row'] : []);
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
    ...(plan ? [plan.section.name, ...elements] : []),
  ]);
}
