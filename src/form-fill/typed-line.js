import { takesValue } from './definitions.js';
import { formIssue, refusal } from './refusals.js';
import { isShortId } from './short-ids.js';
import { typedAnswer } from './typed-answers.js';

/**
 * A typed line as a command, plain data, by the commands' own definitions (`definitions.js`):
 *
 *   set survey_reference 0012          one answer: the rest of the line, as it is
 *   set rooms_checked=2 notes="a b"    several
 *   save --to record.json              an argument by its name, or as much of it as is clear (--t)
 *   answer office                      or in its place
 *   open row #3, or open #3            a row by its short id
 */

const WORD = /^\s*("(?:[^"\\]|\\.)*"|[^\s"]\S*)(?=\s|$)/;
const PAIR = /^\s*([A-Za-z_]\w*)=("(?:[^"\\]|\\.)*"|[^\s"]\S*|)(?=\s|$)/;
const OPEN_PAIR = /^\s*[A-Za-z_]\w*="/;
const FLAG = /^\s*--([A-Za-z][\w-]*)(?:=|(?=\s|$))/;

const isQuoted = (text) => /^"(?:[^"\\]|\\.)*"$/.test(text);
/** A text without its quotes; `\"` in it is a quote. */
export const unquoted = (text) =>
  isQuoted(text) ? text.slice(1, -1).replace(/\\(["\\])/g, '$1') : text;

/** The next word of `rest`, without its quotes, and what follows it; null at the end. */
function nextWord(rest) {
  if (!rest.trim()) return null;
  const found = WORD.exec(rest);
  if (!found) throw refusal(formIssue('open_quote'));
  return { word: unquoted(found[1]), rest: rest.slice(found[0].length) };
}

/** The definition a line starts with: `add_row` is typed `add row`. */
function commandOf(typed, definitions) {
  // Only a row has a `#`, so `remove #3` is clear without saying so.
  const line = typed.trim().replace(/^(open|remove)(?=\s+#)/, '$1 row');
  const words = line.split(/\s+/);
  const fits = ({ name }) => name.split('_').every((part, index) => part === words[index]);
  const [definition] = definitions
    .filter(fits)
    .sort((a, b) => b.name.split('_').length - a.name.split('_').length);
  const count = definition?.name.split('_').length ?? 0;
  const rest = line.replace(new RegExp(`^(?:\\S+\\s*){${count}}`), '');
  return { definition, words, rest };
}

function flagged(name, { arguments: takes }) {
  const typed = name.replaceAll('-', '_');
  const exact = takes.find((argument) => argument.name === typed);
  const close = takes.filter((argument) => argument.name.startsWith(typed));
  if (exact || close.length === 1) return exact ?? close[0];
  throw refusal(formIssue('unknown_argument', { argument: `--${name}` }, { argument: name }));
}

/** `name=value` pairs, or one field's name and the rest of the line. */
function typedValues(rest, typeOf) {
  const values = {};
  if (!PAIR.test(rest)) {
    if (OPEN_PAIR.test(rest)) throw refusal(formIssue('open_quote'));
    const field = nextWord(rest);
    const text = field.rest.trim();
    if (!text) throw refusal(formIssue('no_value', { field: field.word }, { field: field.word }));
    return { [field.word]: typedAnswer(typeOf(field.word), unquoted(text)) };
  }
  while (rest.trim()) {
    const found = PAIR.exec(rest);
    if (!found) {
      if (OPEN_PAIR.test(rest)) throw refusal(formIssue('open_quote'));
      const { word } = nextWord(rest);
      throw refusal(formIssue('unexpected_word', { word }, { word }));
    }
    const [all, field, text] = found;
    values[field] = typedAnswer(typeOf(field), unquoted(text));
    rest = rest.slice(all.length);
  }
  return values;
}

/**
 * @param {string} line
 * @param {object} options
 * @param {object[]} options.definitions the commands there are
 * @param {(field: string) => string | undefined} options.typeOf a field's type, by its name
 * @param {(short: string) => string | number | undefined} options.idOf the real id of `#3`
 * @returns {{ command: string }} with its arguments, not yet checked
 * @throws a refusal: a flag the command doesn't have, a quote left open, a word too many
 */
export function readTypedLine(line, { definitions, typeOf, idOf }) {
  const { definition, words, rest: start } = commandOf(line, definitions);
  if (!definition) return { command: words[0] };
  const command = { command: definition.name };
  const free = () =>
    definition.arguments.filter(
      ({ name, required, bare }) => (required || bare) && !Object.hasOwn(command, name)
    );
  const meant = ({ type }, word) => {
    if (!['row', 'name'].includes(type) || !isShortId(word)) return word;
    const id = idOf(word);
    if (id === undefined) throw refusal(formIssue('unknown_id', { id: word }));
    return id;
  };
  let rest = start;
  while (rest.trim()) {
    const flag = FLAG.exec(rest);
    if (flag) {
      const argument = flagged(flag[1], definition);
      const value = nextWord(rest.slice(flag[0].length));
      if (!value) throw refusal(formIssue('no_value', { field: `--${flag[1]}` }));
      command[argument.name] = meant(argument, value.word);
      rest = value.rest;
      continue;
    }
    const [next] = free();
    if (next?.type === 'values') {
      command[next.name] = typedValues(rest, typeOf);
      break;
    }
    if (next?.rest) {
      command[next.name] = unquoted(rest.trim());
      break;
    }
    const { word, rest: after } = nextWord(rest);
    const argument = free().find((entry) => takesValue(entry, word));
    if (!argument) throw refusal(formIssue('unexpected_word', { word }, { word }));
    command[argument.name] = meant(argument, word);
    rest = after;
  }
  return command;
}
