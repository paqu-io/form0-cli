import { isLongId } from './short-ids.js';

/** What every answer of `createRecordCommands` has, mostly with nothing in it. */
const STANDING = new Set([
  'command',
  'created',
  'changed',
  'removed',
  'shown',
  'hidden',
  'notices',
  'issues',
  'question',
  'row',
]);
const isNothing = (value) => value === null || (Array.isArray(value) && value.length === 0);

/**
 * An answer for a program or an AI, without its empty parts; what `inspect` was asked for stays,
 * empty or not.
 */
export function shortAnswer({ command, status, problems, last, ...rest }) {
  const parts = {
    command,
    status,
    problems,
    ...rest,
    ...(last === undefined ? {} : { last: last && shortAnswer(last) }),
  };
  return Object.fromEntries(
    Object.entries(parts).filter(([name, value]) => !(STANDING.has(name) && isNothing(value)))
  );
}

/** Where an answer has the id of a row or an element of the plan. */
const HAS_ID = new Set(['id', 'row', 'room', 'wall', 'within', 'sharedWith']);
/** What someone answered: a text there is never an id. */
const ANSWERED = new Set(['answers', 'value', 'values', 'from', 'to']);

/**
 * The same with `#3` for each id, as the terminal shows it. A question goes without its own: there is
 * one at a time.
 * @param {object} answer
 * @param {object} ids `createShortIds`'
 */
export function withShortIds(answer, ids) {
  // An issue has what the command gave in the place of an id, which can be any word.
  const isId = (value, inIssue) => !inIssue || ids.has(value) || isLongId(value);
  const shorten = (value, name, inIssue = false) => {
    if (ANSWERED.has(name) || value == null) return value;
    if (Array.isArray(value))
      return value.map((entry) => shorten(entry, name, inIssue || name === 'issues'));
    if (typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([key, part]) => [key, shorten(part, key, inIssue)])
      );
    if (typeof value === 'string' && ['message', 'reason'].includes(name)) return ids.inText(value);
    return HAS_ID.has(name) && isId(value, inIssue) ? ids.short(value) : value;
  };
  const { question, ...rest } = answer;
  if (!question) return shorten(answer);
  const { id, ...asked } = question;
  return { ...shorten(rest), question: asked };
}
