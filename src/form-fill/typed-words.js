import { formIssue, refusal } from './refusals.js';

/** The words of a typed line: with quotes around spaces, `name=value` pairs, and `--flags`. */

const WORD = /^\s*("(?:[^"\\]|\\.)*"|[^\s"]\S*)(?=\s|$)/;
const PAIR = /^\s*([A-Za-z_]\w*)=("(?:[^"\\]|\\.)*"|[^\s"]\S*|)(?=\s|$)/;
const OPEN_PAIR = /^\s*[A-Za-z_]\w*="/;
export const FLAG = /^\s*--([A-Za-z][\w-]*)(?:=|(?=\s|$))/;

const isQuoted = (text) => /^"(?:[^"\\]|\\.)*"$/.test(text);
/** A text without its quotes; `\"` in it is a quote. */
export const unquoted = (text) =>
  isQuoted(text) ? text.slice(1, -1).replace(/\\(["\\])/g, '$1') : text;

/** The next word of `rest`, without its quotes, and what follows it; null at the end. */
export function nextWord(rest) {
  if (!rest.trim()) return null;
  const found = WORD.exec(rest);
  if (!found) throw refusal(formIssue('open_quote'));
  return { word: unquoted(found[1]), rest: rest.slice(found[0].length) };
}

/** Whether a `name=value` comes next; one whose quote isn't closed is refused. */
export function startsPair(rest) {
  if (PAIR.test(rest)) return true;
  if (OPEN_PAIR.test(rest)) throw refusal(formIssue('open_quote'));
  return false;
}

/** The `name=value` pairs that come next, up to a flag, and what follows them. */
export function nextPairs(rest) {
  const pairs = [];
  while (rest.trim() && !FLAG.test(rest)) {
    if (!startsPair(rest)) {
      const { word } = nextWord(rest);
      const { name } = pairs.at(-1);
      throw refusal(formIssue('needs_quotes', { word, field: name }, { word }));
    }
    const [all, name, text] = PAIR.exec(rest);
    pairs.push({ name, text: unquoted(text) });
    rest = rest.slice(all.length);
  }
  return { pairs, rest };
}

/** `yes` or `no` after a flag, and what follows it; the flag alone says yes. */
export function yesNo(rest) {
  const next = FLAG.test(rest) || !rest.trim() || startsPair(rest) ? null : nextWord(rest);
  const value = { yes: true, no: false }[next?.word];
  return value === undefined ? { value: true, rest } : { value, rest: next.rest };
}
