import { getFieldAIMetadata } from 'form0-core';

/** What an author tells an AI about answering a field; the rest is for making forms, or its host. */
const GUIDANCE = [
  'context',
  'instructions',
  'examples',
  'synonyms',
  'inferrable',
  'fillStrategy',
  'dependencies',
];

const withoutEmpty = (entry) =>
  Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined));

function guidanceOf(field) {
  const metadata = getFieldAIMetadata(field) ?? {};
  const given = Object.fromEntries(
    GUIDANCE.filter((name) => metadata[name] !== undefined).map((name) => [name, metadata[name]])
  );
  return Object.keys(given).length ? given : undefined;
}

/** A field of the plan, or of a list its author added to it. */
function planField(plan, name) {
  const field = plan.field(name) ?? {};
  return withoutEmpty({
    field: name,
    label: plan.labelOf(name),
    type: field.type,
    required: field.required === true ? true : undefined,
    unit: plan.fieldUnit(name) ? 'm' : undefined,
    choices: field.choices?.map(({ value, label }) => ({ value, label })),
    other: field.allow_other ? true : undefined,
    ai: guidanceOf(field),
  });
}

const PLAN_KINDS = ['floor', 'room', 'wall', 'door', 'window', 'column', 'beam', 'wall_beam'];

/**
 * All that a form can ask, hidden fields too, with what each takes and never an answer: what an AI
 * is told once, before it fills the form in (2026-12-27).
 * @param {object} commands `createRecordCommands`'
 */
export async function formQuestions({ form, plan, run }) {
  const fields = [];
  for (const { name, field, sections, list } of form.fields.values()) {
    const { field: read } = await run({ command: 'inspect', name });
    // What it is now is `inspect`'s to say, when it is asked.
    const { value, hidden, required, readOnly, ...asked } = read;
    fields.push(
      withoutEmpty({
        ...asked,
        list: list ?? undefined,
        section: sections.at(-1),
        required: field.required === true ? true : undefined,
        ai: guidanceOf(field),
      })
    );
  }
  const named = ({ name, label, list }) => withoutEmpty({ name, label, list: list ?? undefined });
  const questions = {
    sections: [...form.sections.values()].map(named),
    lists: [...form.lists.values()].map(named),
    fields,
  };
  if (!plan) return questions;
  const ofKind = (kind) => plan.fieldsOf(kind).map((name) => planField(plan, name));
  return {
    ...questions,
    plan: {
      name: plan.section.name,
      label: plan.section.label,
      fields: Object.fromEntries(PLAN_KINDS.map((kind) => [kind, ofKind(kind)])),
      lists: [...plan.lists].map(([name, { label, on }]) => ({
        name,
        label,
        on,
        fields: ofKind(name),
      })),
    },
  };
}
