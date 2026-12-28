import { isShortId } from './short-ids.js';

/**
 * A command as it would be typed, to show one that was not: an AI's (2026-12-27). What
 * `readTypedLine` reads, the other way round. A length says its unit unless the form shows metres,
 * since a bare number is in the form's own.
 */

const TAKES_ID = new Set(['row', 'name', 'element', 'id']);
const PLACES = { point: ['x', 'y'], rectangle: ['x', 'y', 'width', 'height'] };

/** A number is in metres, as data. */
const METRES = /^\s*([-+]?\d+(?:\.\d+)?)\s*m?$/;

const quoted = (text) =>
  text === '' || /[\s"]|^--/.test(text) ? `"${text.replace(/["\\]/g, '\\$&')}"` : text;
const one = (value) => (value?.other != null ? `other:${value.other}` : String(value));

/**
 * @param {object} command with the short ids of what it names
 * @param {object} options
 * @param {object[]} options.definitions `typedDefinitions`'
 * @param {object | null} options.plan `readFormPlan`'s
 * @param {(line: string) => object} options.read a typed line as its command, with short ids
 */
export function writeTypedLine(command, { definitions, plan, read }) {
  const definition = definitions.find(({ name }) => name === command.command);
  if (!definition) return JSON.stringify(command);
  const { command: name, ...given } = command;
  const isOfPlan = definition.plan || given.element !== undefined;

  const metres = (value, unit) => {
    const [, number] = METRES.exec(value) ?? [];
    if (number === undefined) return String(value);
    return unit && unit.unit !== 'm' ? `${number}m` : number;
  };
  const length = (value) => metres(value, plan?.unit('length'));
  const places = (names, value) => names.map((part) => length(value?.[part])).join(' ');
  const answer = (field, value) => {
    if (value === null) return '';
    if (isOfPlan && plan?.fieldUnit(field)) return metres(value, plan.fieldUnit(field));
    return Array.isArray(value) ? value.map(one).join(',') : one(value);
  };
  function written({ type }, value) {
    if (type === 'length') return quoted(length(value));
    if (type === 'corners' && Array.isArray(value))
      return value.map((point) => places(PLACES.point, point)).join('; ');
    if (PLACES[type] && typeof value === 'object') return places(PLACES[type], value);
    return quoted(typeof value === 'object' ? JSON.stringify(value) : String(value));
  }

  /** `isFull`: each argument by its name, which can't be read in two ways. */
  function line(isFull, { command: _name, ...parts } = command) {
    const words = [name.replaceAll('_', ' ')];
    const named = [];
    for (const argument of definition.arguments) {
      const value = parts[argument.name];
      if (value === undefined) continue;
      const flag = `--${argument.name.replaceAll('_', '-')}`;
      if (argument.type === 'values') {
        const pairs = Object.entries(value ?? {});
        words.push(...pairs.map(([field, entry]) => `${field}=${quoted(answer(field, entry))}`));
      } else if (argument.type === 'yesNo') named.push(value ? flag : `${flag} no`);
      else if (!isFull && (argument.required || argument.bare))
        words.push(written(argument, value));
      else named.push(`${flag} ${written(argument, value)}`);
    }
    return [...words, ...named].join(' ');
  }

  // A name can be a command's own word too (`inspect rooms`): then it is said in full.
  const short = line(false);
  try {
    return line(true, read(short)) === line(true) ? short : line(true);
  } catch {
    return line(true);
  }
}

/**
 * A command's ids, each through `change`; the rest of it as it is.
 * @param {object} command
 * @param {object[]} definitions
 * @param {(id: string) => *} change
 */
export function changeIds(command, definitions, change) {
  const definition = definitions.find(({ name }) => name === command.command);
  const takesId = (name) =>
    TAKES_ID.has(definition?.arguments.find((argument) => argument.name === name)?.type);
  return Object.fromEntries(
    Object.entries(command).map(([name, value]) => [name, takesId(name) ? change(value) : value])
  );
}

/** For a command given with short ids: the real ones. `unknown` is called with one not shown yet. */
export const longIds = (command, definitions, ids, unknown) =>
  changeIds(command, definitions, (value) => {
    if (typeof value !== 'string' || !isShortId(value)) return value;
    return ids.long(value) ?? unknown(value);
  });
