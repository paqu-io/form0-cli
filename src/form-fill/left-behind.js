const isEmpty = (value) =>
  value == null || value === '' || (Array.isArray(value) && value.length === 0);

/**
 * What was answered in an element of the plan and in all that is in it, and is gone; of a list that is
 * gone, only its rows. An answer is known by where it is stored: a floor and a room can each have a
 * question of the same name.
 */
function* goneFromPlan(plan, isGone, record) {
  for (const [stored, value] of Object.entries(record.values ?? {}))
    if (isGone(stored) && !isEmpty(value)) yield { name: plan.answerNameOf(stored), key: 'count' };
  for (const [stored, rows] of Object.entries(record.repeatable ?? {}))
    for (const row of rows) {
      if (isGone(stored)) yield { name: plan.answerNameOf(stored), key: 'rows' };
      else yield* goneFromPlan(plan, isGone, row);
    }
}

/**
 * What was answered to questions that a form no longer has, or has in another place, since it was
 * changed (2026-12-27). It is told from the two forms: a row keeps such an answer until it is saved.
 * @param {object} before the commands (`createRecordCommands`) on the form as it was
 * @param {object} after those on the changed one
 * @returns {{ name: string, value?: *, count?: number, rows?: number }[]} `value`: the form's own
 *   answer; `count`: how many rows answered it; `rows`: how many a list had, with all that is in them
 */
export function leftBehind(before, after) {
  const { state, rows } = before.now();
  const found = new Map();
  const add = (name, key) => {
    const entry = found.get(name) ?? { name, [key]: 0 };
    entry[key] += 1;
    found.set(name, entry);
  };
  const { fields, lists } = before.form;
  const isGone = (name, all, now) => now.get(name)?.list !== all.get(name).list || !now.has(name);
  const isListGone = (name) =>
    name !== null &&
    (isGone(name, lists, after.form.lists) || isListGone(lists.get(name).list ?? null));

  for (const { list } of rows) if (isGone(list, lists, after.form.lists)) add(list, 'rows');
  for (const [name, { field, list }] of fields) {
    if (field.type === 'CalculatedField' || !isGone(name, fields, after.form.fields)) continue;
    if (list === null && !isEmpty(state.values[name]))
      found.set(name, { name, value: state.values[name] });
    if (list !== null && !isListGone(list))
      for (const row of rows)
        if (row.list === list && !isEmpty(row.record.values?.[name])) add(name, 'count');
  }

  const { plan } = before;
  if (!plan) return [...found.values()];
  const floors = state.repeatable?.[plan.key] ?? [];
  if (after.plan?.key !== plan.key) {
    if (floors.length > 0)
      found.set(plan.section.name, { name: plan.section.name, rows: floors.length });
    return [...found.values()];
  }
  const isStoredGone = (stored) =>
    plan.answerNameOf(stored) !== null && after.plan.answerNameOf(stored) === null;
  for (const floor of floors)
    for (const { name, key } of goneFromPlan(plan, isStoredGone, floor)) add(name, key);
  return [...found.values()];
}

/** The form's own fields, of those `isAbout` takes, that have another value now. */
function changedValues(before, after, isAbout) {
  const then = before.now().state.values;
  const now = after.now().state.values;
  return [...before.form.fields.values()]
    .filter(({ name, list, field }) => list === null && isAbout(field) && name in now)
    .map(({ name }) => ({ name, from: then[name], to: now[name] }))
    .filter(({ from, to }) => JSON.stringify(from ?? null) !== JSON.stringify(to ?? null));
}

const isCalculated = ({ type }) => type === 'CalculatedField';

/**
 * The form's answers that opening it again changed: its own code can, as it opens a record.
 * @returns {{ name: string, from: *, to: * }[]}
 */
export const changedOnOpening = (before, after) =>
  changedValues(before, after, (field) => !isCalculated(field));

/** What the form works out that comes to something else now: its calculation or its answers changed. */
export const changedCalculations = (before, after) => changedValues(before, after, isCalculated);
