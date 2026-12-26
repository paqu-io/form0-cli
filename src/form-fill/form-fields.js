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
/** What holds other fields, or only shows a text. */
const NOT_ANSWERS = new Set([
  'Section',
  'RepeatableSection',
  'BuildingPlanSection',
  'LabelField',
  'TitleField',
]);

/**
 * The form's own fields, in order, without those of its rows and its plan.
 * @param {object} form the schema's `form`
 * @returns {{ fields: Map<string, { name: string, field: object, sections: string[] }>,
 *   sections: Map<string, { name: string, label: string, sections: string[] }> }} each with the
 *   sections it is in, outermost first
 */
export function readFormFields(form) {
  const fields = new Map();
  const sections = new Map();
  const visit = (elements, within) => {
    for (const field of elements || []) {
      const name = field.data_name;
      if (field.type === 'Section') {
        sections.set(name, { name, label: field.label, sections: within });
        visit(field.elements, [...within, name]);
      } else if (!NOT_ANSWERS.has(field.type)) fields.set(name, { name, field, sections: within });
    }
  };
  visit(form.elements, []);
  const status = form.status_field;
  if (status?.enabled)
    fields.set(status.data_name, { name: status.data_name, field: status, sections: [] });
  return { fields, sections };
}

/** Whether a field or a section is asked now: neither it nor a section around it is hidden. */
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
  const { name, field } = entry;
  return {
    field: name,
    label: field.label,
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
