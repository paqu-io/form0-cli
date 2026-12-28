import { t } from '../utils/i18n.js';

const CALCULATION = /^calculation:/;
const CALCULATED = /^CalculatedField:/;

/** A place in a form as a person knows it: the field's name, and which of its attributes. */
function readerName(schema, reference) {
  if (reference === 'form.events.code') return t('interactive.schemaEdit.formEvents');
  if (CALCULATED.test(reference)) return `${reference.replace(CALCULATED, '')} (calculate)`;
  let [value, name, attribute] = [schema, null, null];
  for (const part of reference.match(/[^.[\]]+/g)) {
    value = value?.[part];
    if (value?.data_name) [name, attribute] = [value.data_name, null];
    else attribute ??= name && part;
  }
  return name ? `${name} (${attribute})` : reference;
}

/** What still reads a field, a line for each reader. */
export const readerLines = (schema, references) => [
  ...new Set(references.map((reference) => `  • ${readerName(schema, reference)}`)),
];

/** What core says of a form, a line for each thing, with the field it is about. */
export function diagnosticLines(diagnostics) {
  return diagnostics.map(({ source, message }) => {
    let where = '';
    if (CALCULATION.test(source)) where = `${source.replace(CALCULATION, '')}: `;
    else if (source === 'form-events') where = `${t('interactive.schemaEdit.formEvents')}: `;
    return `  • ${where}${message}`;
  });
}
