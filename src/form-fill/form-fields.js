import { isFieldValueEmpty } from 'form0-core';

/** The types a command can answer; a photo or a signature needs more than a line of text. */
const ANSWERED = new Set([
  'TextField',
  'NumericField',
  'SingleChoiceField',
  'MultiChoiceField',
  'BooleanField',
  'DateField',
  'TimeField',
  'StatusField',
]);
/** What only shows a text, or is drawn. */
const NOT_ANSWERS = new Set(['BuildingPlanSection', 'LabelField', 'TitleField']);

/**
 * The form's fields, sections and lists (its repeatable sections), without those of its plan. Each
 * says the sections it is in, outermost first, and the `list` whose rows have it: null for the
 * form's own. A name is used once in the whole form. `plan`: the form's own building plan, the
 * first if it has several; one inside a row isn't drawn by commands yet.
 * @param {object} form the schema's `form`
 * @returns {{ elements: object[], fields: Map<string, object>, sections: Map<string, object>,
 *   lists: Map<string, object>, plan: object | null }} `elements`: fields, lists and the plan, in the
 *   form's order
 */
export function readFormFields(form) {
  const fields = new Map();
  const sections = new Map();
  const lists = new Map();
  const elements = [];
  let plan = null;
  const visit = (children, within, list) => {
    for (const field of children || []) {
      const { data_name: name, label, key } = field;
      const entry = { name, label, field, sections: within, list };
      if (field.type === 'Section') {
        sections.set(name, entry);
        visit(field.elements, [...within, name], list);
      } else if (field.type === 'RepeatableSection') {
        lists.set(name, { ...entry, key: key?.trim() ? key : name });
        elements.push(lists.get(name));
        visit(field.elements, [], name);
      } else if (field.type === 'BuildingPlanSection' && list === null && !plan) {
        plan = entry;
        elements.push(entry);
      } else if (!NOT_ANSWERS.has(field.type)) {
        fields.set(name, entry);
        elements.push(entry);
      }
    }
  };
  visit(form.elements, [], null);
  if (form.status_field?.enabled) visit([form.status_field], [], null);
  return { elements, fields, sections, lists, plan };
}

/** Whether a record (the form or a row) asks a field now: no section around it is hidden either. */
export const isShown = ({ name, sections }, { visible = {} }) =>
  [...sections, name].every((part) => visible[part] !== false);

export const canAnswer = ({ field }) => ANSWERED.has(field.type);
export const isFilledByForm = ({ name, field }, { read_only: readOnly = {} }) =>
  field.type === 'CalculatedField' || readOnly[name] === true;

/** An answer as a command gives it: a choice by its id, one written in as `{ other }`. */
export function plainAnswer({ field }, value) {
  // A form saves a status nobody chose as its first one.
  if (value == null && field.type === 'StatusField') return field.default_value ?? null;
  if (value == null || value === '') return null;
  if (typeof value !== 'object') return value;
  const others = (value.other || []).map(({ label }) => ({ other: label }));
  if (Array.isArray(value.choice)) return value.choice[0]?.value ?? others[0] ?? null;
  if (Array.isArray(value.choices)) {
    const chosen = [...value.choices.map((entry) => entry.value), ...others];
    return chosen.length ? chosen : null;
  }
  if (isFieldValueEmpty(field, value)) return null;
  return canAnswer({ field }) ? value : { attached: Array.isArray(value) ? value.length : 1 };
}

/** A field in a list: enough to know what it is, whether it is answered and whether it must be. */
export function fieldLine(entry, state) {
  const { name, label, field } = entry;
  return {
    field: name,
    label,
    value: plainAnswer(entry, state.values[name]),
    ...(state.required?.[name] ? { required: true } : {}),
    ...(isFilledByForm(entry, state) ? { readOnly: true } : {}),
    ...(canAnswer(entry) || field.type === 'CalculatedField' ? {} : { notHere: true }),
  };
}

/** What a field takes, for whoever is to answer it. */
export function expectedAnswer({ field }) {
  const { type, choices, allow_other: other, min, max, format } = field;
  return {
    type,
    ...(choices ? { choices: choices.map(({ value, label }) => ({ value, label })) } : {}),
    ...(other ? { other: true } : {}),
    ...(min != null ? { min } : {}),
    ...(max != null ? { max } : {}),
    ...(type === 'NumericField' && format === 'integer' ? { integer: true } : {}),
    ...(field.pattern_description ? { format: field.pattern_description } : {}),
  };
}

/** One field in full. */
export const fieldView = (entry, state) => ({
  ...fieldLine(entry, state),
  ...(isShown(entry, state) ? {} : { hidden: true }),
  ...expectedAnswer(entry),
  ...(entry.field.description ? { description: entry.field.description } : {}),
});
