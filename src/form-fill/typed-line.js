import { KIND_WORDS, kindName } from './plan-kinds.js';
import { formIssue, refusal } from './refusals.js';
import { isShortId } from './short-ids.js';
import { typedAnswer } from './typed-answers.js';
import { FLAG, nextPairs, nextWord, startsPair, unquoted, yesNo } from './typed-words.js';

/**
 * A typed line as a command, plain data, by the commands' definitions (`typed-definitions.js`):
 *
 *   set survey_reference 0012          one answer: the rest of the line, as it is
 *   set rooms_checked=2 notes="a b"    several
 *   set #4 wall_thickness 300          of an element of the plan
 *   save --to record.json              an argument by its name, or as much of it as is clear (--t)
 *   save draft                         the same as --draft
 *   move wall #4 0.5                   or in its place
 *   remove #3                          a row or an element of the plan, by its short id
 *   remove door #3                     with what it is before it, as the answers show it
 */

/** What an id names; `#3:#9` is a door as the wall #3 sees it. */
const TAKES_ID = new Set(['row', 'name', 'element', 'id']);
const KIND_AND_ID = /^\s*(free\s+wall|wall\s+beam|[A-Za-z_]\w*)\s+(#\d+(?::#\d+)?)(?=\s|$)/;

/** The definition a line starts with: `add_row` is typed `add row`. */
function commandOf(typed, { definitions, fieldOf, isRow, kindOf, plan }) {
  let line = typed.trim();
  const [, id] = /^(?:open|remove)\s+(?:(?!row\s)\w+\s+){0,2}(#\S+)/.exec(line) ?? [];
  // `remove #3` goes by what #3 is; only a row is opened.
  if (id && (!plan || line.startsWith('open') || isRow(id))) line = line.replace(/^\w+/, '$& row');
  const words = line.split(/\s+/);
  const fits = ({ name }) => name.split('_').every((part, index) => part === words[index]);
  // `set length 3` is about the form's own field of that name.
  const isField = words[0] === 'set' && fieldOf(words[1]) && !isShortId(words[2] ?? '');
  // `move wall #8 1 0`: one inside a room moves as a column does.
  const isFree = line.startsWith('move ') && kindOf(words[2]) === 'free_wall';
  const isOther = ({ name, plan: ofPlan }) =>
    (isField && ofPlan) || (isFree && name === 'move_wall');
  const [definition] = definitions
    .filter((entry) => fits(entry) && !isOther(entry))
    .sort((a, b) => b.name.split('_').length - a.name.split('_').length);
  const count = definition?.name.split('_').length ?? 0;
  const rest = line.replace(new RegExp(`^(?:\\S+\\s*){${count}}`), '');
  return { definition, words, rest };
}

/** The argument a flag names, or null. */
function flagged(name, { arguments: takes }) {
  const typed = name.replaceAll('-', '_');
  const exact = takes.find((argument) => argument.name === typed);
  const close = takes.filter((argument) => argument.name.startsWith(typed));
  return exact ?? (close.length === 1 ? close[0] : null);
}

/** `name=value` pairs, or one field's name and the rest of the line. */
function typedValues(rest, readAnswer, endsAt) {
  if (startsPair(rest)) {
    const { pairs, rest: after } = nextPairs(rest);
    const values = pairs.map(({ name, text }) => [name, readAnswer(name, text)]);
    return { value: Object.fromEntries(values), rest: after };
  }
  const field = nextWord(rest);
  const end = endsAt(field.rest);
  const text = field.rest.slice(0, end).trim();
  if (!text) throw refusal(formIssue('no_value', { field: field.word }, { field: field.word }));
  const value = { [field.word]: readAnswer(field.word, unquoted(text)) };
  return { value, rest: field.rest.slice(end) };
}

/** What a command takes, as it is typed by name. */
const flagsOf = ({ arguments: takes }) =>
  takes.filter(({ type }) => type !== 'values').map(({ name }) => `--${name.replaceAll('_', '-')}`);

/** The argument whose name comes next as a word of its own, if it can be said so: `save draft`. */
const saidAsWord = (rest, { arguments: takes }, command) =>
  takes.find(
    ({ name, asWord }) =>
      asWord && !Object.hasOwn(command, name) && new RegExp(`^\\s*${name}(?=\\s|$)`).test(rest)
  );

/** Whether a word can stand for an argument, in its place. */
function canBe({ type, choices, givesWay = [] }, word, isName) {
  if (type === 'oneOf') return choices.includes(word) && !(givesWay.includes(word) && isName(word));
  return type !== 'element' || isShortId(word);
}

/**
 * @param {string} line
 * @param {object} options
 * @param {object[]} options.definitions the commands there are, as `typedDefinitions` gives them
 * @param {(name: string) => object | undefined} options.fieldOf a field of the form, by its name
 * @param {(short: string) => string | number | undefined} options.idOf the real id of `#3`
 * @param {(short: string) => boolean} [options.isRow] whether `#3` is a row of the form
 * @param {(short: string) => string | undefined} [options.kindOf] what `#3` is: an element's kind, or
 *   a row's list
 * @param {(word: string) => boolean} [options.isName] whether the form has a field, a section or a
 *   list of that name
 * @param {object | null} [options.plan] `createPlanReader`'s, when the form has a building plan
 * @returns {{ command: string }} with its arguments, not yet checked
 * @throws a refusal: a flag the command doesn't have, a quote left open, a word too many
 */
export function readTypedLine(line, options) {
  const { definitions, fieldOf, idOf, plan } = options;
  const { isRow = () => true, kindOf = () => undefined, isName = () => false } = options;
  const {
    definition,
    words,
    rest: start,
  } = commandOf(line, {
    definitions,
    fieldOf,
    isRow,
    kindOf: (word) => (isShortId(word ?? '') ? kindOf(word) : undefined),
    plan,
  });
  if (!definition) return { command: words[0] };
  const command = { command: definition.name };
  const isOfPlan = () => definition.plan || command.element !== undefined;
  const readAnswer = (field, text) =>
    isOfPlan() ? plan.answer(field, text) : typedAnswer(fieldOf(field), text);
  /** Where a text that goes to the end of the line stops: at a flag, for the plan's fields. */
  const endsAt = (rest) => {
    if (!isOfPlan()) return rest.length;
    const flags = [...rest.matchAll(/\s--([A-Za-z][\w-]*)/g)];
    return flags.find(([, name]) => flagged(name, definition))?.index ?? rest.length;
  };

  /** The rest of a line from an id on, when what it is of is typed before it: `door #7`. */
  function fromId(rest, takes) {
    const [, word, id] = KIND_AND_ID.exec(rest) ?? [];
    const kind = id && kindOf(id);
    const isOwnField =
      takes.some(({ type }) => type === 'values') && fieldOf(word) && !plan?.hasList(command.list);
    // `add row defects #2`: the list it must have comes first.
    const comesFirst = takes[0]?.required && !TAKES_ID.has(takes[0].type);
    if (!kind || isOwnField || comesFirst || !takes.some(({ type }) => TAKES_ID.has(type)))
      return rest;
    const named = word.replace(/\s+/, ' ');
    let fits = KIND_WORDS[named]?.includes(kind) ?? (isName(word) ? word === kind : null);
    if (word === 'row') fits = isRow(id) || isName(kind);
    if (fits === null) return rest;
    if (!fits) {
      const told = isRow(id) ? kind : kindName(kind);
      throw refusal(formIssue('other_kind', { id, kind: told }, { kind }));
    }
    return rest.slice(rest.indexOf(id));
  }

  function read(argument, rest) {
    if (argument.type === 'values') return typedValues(rest, readAnswer, endsAt);
    if (argument.rest) return { value: unquoted(rest.trim()), rest: '' };
    if (argument.type === 'yesNo') return yesNo(rest);
    if (plan?.reads(argument.type)) return plan.argument(argument, rest);
    const next = nextWord(rest);
    if (!next || !TAKES_ID.has(argument.type) || !isShortId(next.word))
      return next && { value: next.word, rest: next.rest };
    const id = idOf(next.word);
    if (id === undefined) throw refusal(formIssue('unknown_id', { id: next.word }));
    return { value: id, rest: next.rest };
  }

  let rest = start;
  while (rest.trim()) {
    const said = saidAsWord(rest, definition, command);
    if (said) {
      command[said.name] = true;
      rest = rest.trimStart().slice(said.name.length);
      continue;
    }
    const flag = FLAG.exec(rest);
    let argument;
    if (flag) {
      argument = flagged(flag[1], definition);
      const name = `--${flag[1]}`;
      if (!argument) {
        const takes = flagsOf(definition);
        throw refusal(formIssue('unknown_argument', { argument: name }, { argument: name, takes }));
      }
      rest = fromId(rest.slice(flag[0].length), [argument]);
      if (!rest.trim() && argument.type !== 'yesNo')
        throw refusal(formIssue('no_value', { field: name }));
    } else {
      const free = definition.arguments.filter(
        ({ name, type, required, bare }) =>
          (required || bare || type === 'values') && !Object.hasOwn(command, name)
      );
      rest = fromId(rest, free);
      const values = free.find(({ type }) => type === 'values');
      if (values && startsPair(rest)) argument = values;
      else if (free[0]?.rest) [argument] = free;
      else {
        const { word } = nextWord(rest);
        // One it must have, given a word that isn't a choice: the check says which there are.
        const [next] = free;
        const isChosen = next?.type === 'oneOf' && next.required && !next.givesWay;
        argument = isChosen ? next : free.find((entry) => canBe(entry, word, isName));
        if (!argument) throw refusal(formIssue('unexpected_word', { word }, { word }));
      }
    }
    const given = read(argument, rest);
    command[argument.name] = given.value;
    rest = given.rest;
  }
  return command;
}
