/**
 * A typed text as its field's answer: `2` for a number field is a number and for a text field the
 * text "2". What doesn't read as the field's type is left as typed, for the command to refuse.
 */

const OTHER = /^other:\s*(.+)$/s;
const oneChoice = (text) => {
  const [, label] = OTHER.exec(text) ?? [];
  return label ? { other: label } : text;
};
const READ = {
  NumericField: (text) => (Number.isFinite(Number(text)) ? Number(text) : text),
  SingleChoiceField: oneChoice,
  // hall, stores, other:Cellar
  MultiChoiceField: (text) =>
    text
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map(oneChoice),
};

/** @param {string | undefined} type the field's; undefined when there is no such field */
export const typedAnswer = (type, text) =>
  text.trim() !== '' && READ[type] ? READ[type](text.trim()) : text;
