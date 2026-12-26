import { fieldLine, fieldView, isShown } from './form-fields.js';
import { formIssue, refusal } from './refusals.js';

/** The fields asked now, with their answers, by section and in the form's order. */
function outline(form, title, state, only = null) {
  const parts = [];
  for (const entry of form.fields.values()) {
    if (!isShown(entry, state) || (only && !entry.sections.includes(only))) continue;
    const section = entry.sections.at(-1) ?? null;
    if (parts.at(-1)?.section !== section)
      parts.push({
        section,
        ...(section ? { label: form.sections.get(section).label } : {}),
        fields: [],
      });
    parts.at(-1).fields.push(fieldLine(entry, state));
  }
  return { form: title, parts };
}

/**
 * What `inspect` reads, added to its answer: `outline` (the form's fields, or a section's), `field`
 * (one in full), or `last` (all that the last command changed).
 */
export function inspectForm({ what, name }, { form, title, state, last }) {
  if (what === 'last') return { last };
  if (name == null) return { outline: outline(form, title, state) };
  const entry = form.fields.get(name);
  if (entry) return { field: fieldView(entry, state) };
  const section = form.sections.get(name);
  if (!section) throw refusal(formIssue('unknown_name', { name }, { name }));
  if (!isShown(section, state))
    throw refusal(formIssue('hidden_field', { field: name }, { field: name }));
  return { outline: outline(form, title, state, name) };
}
