/**
 * A typed text as its field's answer: `2` for a number field is a number and for a text field the
 * text "2". A choice can be typed by its label too, as the form shows it. What doesn't read as the
 * field's type is left as typed, for the command to refuse.
 */

const OTHER = /^other:\s*(.+)$/s;
const alike = (text) => text.trim().toLowerCase();

/** The value of the choice a text is the value or the label of, when it is of only one. */
function chosen({ choices = [] }, text) {
  if (choices.some(({ value }) => value === text)) return text;
  const named = choices.filter(({ label }) => label != null && alike(label) === alike(text));
  return named.length === 1 ? named[0].value : null;
}
const oneChoice = (field, text) => {
  const [, label] = OTHER.exec(text) ?? [];
  return label ? { other: label } : (chosen(field, text) ?? text);
};
const READ = {
  NumericField: (_field, text) => (Number.isFinite(Number(text)) ? Number(text) : text),
  SingleChoiceField: oneChoice,
  BooleanField: oneChoice,
  StatusField: oneChoice,
  // hall, stores, other:Cellar; a label can have a comma of its own.
  MultiChoiceField: (field, text) =>
    chosen(field, text) !== null
      ? [chosen(field, text)]
      : text
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean)
          .map((part) => oneChoice(field, part)),
};

/** @param {object | undefined} field undefined when there is no such field */
export const typedAnswer = (field, text) =>
  text.trim() !== '' && READ[field?.type] ? READ[field.type](field, text.trim()) : text;
