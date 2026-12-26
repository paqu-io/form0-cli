const more = (name) => `${name} `;

/**
 * What the Tab key offers: the commands, then a command's own words, the form's fields and, after a
 * field, its choices. What more follows ends with a space.
 * @param {string} line
 * @param {{ definitions: object[], form: object, question: () => object | null }} commands
 * @returns {[string[], string]} as `node:readline` takes them
 */
export function completeLine(line, { definitions, form, question }) {
  const words = line.trimStart().split(/\s+/);
  const typing = words.at(-1);
  const offer = (names) => [names.filter((name) => name.startsWith(typing)), typing];
  if (words.length === 1)
    return offer([...definitions.map(({ name }) => more(name.split('_')[0])), 'help', 'exit']);
  const [command, field] = words;
  if (words.length === 3 && command === 'set')
    return offer((form.fields.get(field)?.field.choices ?? []).map(({ value }) => value));
  if (words.length > 2) return [[], typing];
  if (command === 'answer')
    return offer([...(question()?.choices ?? []).map(({ id }) => id), 'cancel']);
  if (command === 'help') return offer(definitions.map(({ name }) => name));
  const fields = [...form.fields.keys()];
  if (command === 'inspect') {
    const { choices } = definitions.find(({ name }) => name === 'inspect').arguments[0];
    return offer([...choices, ...form.sections.keys(), ...fields]);
  }
  if (command === 'set') return offer(fields.map(more));
  return command === 'clear' ? offer(fields) : [[], typing];
}
