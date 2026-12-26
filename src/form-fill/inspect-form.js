import { rowAnswers } from './form-changes.js';
import { fieldLine, fieldView, isShown } from './form-fields.js';
import { formIssue, refusal } from './refusals.js';

/** What a record shows now, with its answers, by section and in the form's order. */
function partsOf(form, list, record, only = null, plan = null) {
  const parts = [];
  for (const entry of form.elements) {
    if (entry.list !== list || !isShown(entry, record)) continue;
    if (only && !entry.sections.includes(only)) continue;
    const section = entry.sections.at(-1) ?? null;
    if (parts.at(-1)?.section !== section)
      parts.push({
        section,
        ...(section ? { label: form.sections.get(section).label } : {}),
        fields: [],
      });
    const { name, label, key } = entry;
    let line = null;
    if (form.lists.has(name))
      line = { list: name, label, count: record.repeatable?.[key]?.length ?? 0 };
    else if (entry === form.plan) line = { plan: name, label, ...plan.counts(record) };
    else line = fieldLine(entry, record);
    parts.at(-1).fields.push(line);
  }
  return parts;
}

/**
 * An outline in short: how many fields each section has, how many of them are required, and the
 * lists and the plan. Those in no section are counted together, first.
 */
export function overviewOf({ form, parts }) {
  const sections = new Map([[null, { fields: 0, required: 0 }]]);
  const lines = [];
  for (const { section, label, fields } of parts) {
    if (!sections.has(section)) {
      sections.set(section, { section, label, fields: 0, required: 0 });
      lines.push(sections.get(section));
    }
    const counts = sections.get(section);
    for (const line of fields) {
      if (line.list || line.plan) lines.push(line);
      else {
        counts.fields += 1;
        counts.required += line.required ? 1 : 0;
      }
    }
  }
  const loose = sections.get(null);
  // A section can have only lists in it.
  const told = lines.filter(({ section, fields }) => !section || fields);
  return { form, parts: [...(loose.fields ? [loose] : []), ...told] };
}

/** A row's fields, open or not. */
export const rowOutline = (form, { id, list, record }) => ({
  row: id,
  list,
  label: form.lists.get(list).label,
  parts: partsOf(form, list, record),
});

/** As many answers tell one row of a list from another. */
const TELLING = 3;

/** What a row is about: the fields its author titles it by, or else the first ones answered. */
function telling(form, row) {
  const answers = rowAnswers(form, row);
  const { title_field: title } = form.lists.get(row.list).field;
  const titled = (title?.enabled === false ? [] : (title?.elements ?? [])).flatMap(
    (reference) =>
      [...form.fields.values()].find(({ name, field }) => [name, field.key].includes(reference))
        ?.name ?? []
  );
  const names = titled.some((name) => name in answers) ? titled : Object.keys(answers);
  const told = names.filter((name) => name in answers).slice(0, TELLING);
  return Object.fromEntries(told.map((name) => [name, answers[name]]));
}

/** The rows of a list: those of the row it is in, when that is open, or all there are. */
function rowsOf(form, list, { rows, open }) {
  const outer = open.find((row) => row.list === list.list);
  const listed = rows.filter(
    (row) => row.list === list.name && (!outer || row.within.at(-1) === outer.id)
  );
  return {
    list: list.name,
    label: list.label,
    rows: listed.map((row) => ({
      id: row.id,
      ...(row.within.length ? { within: row.within } : {}),
      ...(open.some(({ key }) => key === row.key) ? { open: true } : {}),
      answers: telling(form, row),
    })),
  };
}

/**
 * What `inspect` reads, added to its answer: `outline` (what the form asks, a row or a section),
 * `field` (one in full), `rows` (a list's), or `last` (all that the last command changed). With
 * nothing named, the innermost open row, or else the form.
 * @param {{ what?: string, name?: string | number }} asked
 * @param {object} options
 * @param {object | null} options.plan `readFormPlan`'s
 * @param {object} options.now as `createFormView`'s
 */
export function inspectForm({ what, name }, { form, plan, title, now, last }) {
  const { state, rows, open } = now;
  if (what === 'last') return { last };
  if (name == null) {
    const here = what ? null : open.at(-1);
    return {
      outline: here
        ? rowOutline(form, here)
        : { form: title, parts: partsOf(form, null, state, null, plan) },
    };
  }
  const row = rows.find(({ id }) => id === name);
  if (row) return { outline: rowOutline(form, row) };
  if (form.lists.has(name)) return { rows: rowsOf(form, form.lists.get(name), now) };

  const entry = form.fields.get(name) ?? form.sections.get(name);
  if (!entry) throw refusal(formIssue('unknown_name', { name }, { name }));
  const { list } = entry;
  const record = list === null ? state : open.find((opened) => opened.list === list)?.record;
  if (form.fields.has(name)) {
    // Without a row to read it from: what it is, as its author set it.
    const asSet = { values: {}, required: { [name]: entry.field.required === true } };
    return { field: { ...fieldView(entry, record ?? asSet), ...(list ? { list } : {}) } };
  }
  if (!record) throw refusal(formIssue('no_open_row', { field: name, list }, { list }));
  if (!isShown(entry, record))
    throw refusal(formIssue('hidden_field', { field: name }, { field: name }));
  const parts = partsOf(form, list, record, name, plan);
  return { outline: { ...(list ? { list } : { form: title }), parts } };
}
