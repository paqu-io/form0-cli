import { typedAnswer } from './typed-answers.js';
import { FLAG, nextWord, startsPair } from './typed-words.js';

/**
 * What only the plan's commands take, as people type it: lengths, places and shapes. A bare number
 * is in the unit the form shows (`300` for a thickness is 300 mm); one with its unit is what it
 * says (`50 cm`, `12 ft 6 in`). Core reads the texts, and refuses what is no length.
 *
 *   --by 0.5        --by 0.5 0  or  0.5,0        --rect 0 0 6 4        --corners 0,0 6,0 6,4 0,4
 */

const BARE = /^[-+−]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/;
/** One length at the start of a line; `sign`: what is between a number and its decimals. */
const lengthAt = (sign) => {
  const number = `[-+−]?(?:\\d+(?:${sign}\\d+)?|${sign}\\d+)`;
  const feet = `${number}\\s*(?:ft|feet|')\\s*-?\\s*\\d+(?:\\.\\d+)?(?:\\s+\\d+/\\d+)?\\s*(?:inches|in|")`;
  const one = `${number}(?:\\s*(?:mm|cm|m|feet|ft|inches|in|'|"))?`;
  return new RegExp(`^\\s*(${feet}|${one})(?=[\\s,;]|$)`);
};
const ALONE = lengthAt('[.,]');
/** Between two of them a comma stands apart, so decimals need a point. */
const AMONG = lengthAt('\\.');

const NAMES = { point: ['x', 'y'], rectangle: ['x', 'y', 'width', 'height'] };

/** @param {object} plan `readFormPlan`'s */
export function createPlanReader(plan) {
  const withUnit = (text, unit) => (unit && BARE.test(text) ? `${text} ${unit.unit}` : text);
  const lengthUnit = plan.unit('length');

  /** `names`' lengths, one after the other; null when they aren't all there. */
  function places(names, rest) {
    const value = {};
    for (const [index, name] of names.entries()) {
      const next = index ? rest.replace(/^\s*,/, '') : rest;
      const found = AMONG.exec(next);
      if (!found) return null;
      rest = next.slice(found[0].length);
      value[name] = withUnit(found[1], lengthUnit);
    }
    return { value, rest };
  }
  function corners(rest) {
    const value = [];
    for (let next; (next = places(NAMES.point, rest)); value.push(next.value))
      rest = next.rest.replace(/^\s*;/, '');
    return value.length ? { value, rest } : null;
  }
  function yesNo(rest) {
    const next = FLAG.test(rest) || !rest.trim() || startsPair(rest) ? null : nextWord(rest);
    const value = { yes: true, no: false }[next?.word];
    // A flag alone says yes.
    return value === undefined ? { value: true, rest } : { value, rest: next.rest };
  }
  const READ = {
    length: (rest) => {
      const found = ALONE.exec(rest);
      return found && { value: withUnit(found[1], lengthUnit), rest: rest.slice(found[0].length) };
    },
    point: (rest) => places(NAMES.point, rest),
    rectangle: (rest) => places(NAMES.rectangle, rest),
    corners,
    yesNo,
  };

  return {
    reads: (type) => Object.hasOwn(READ, type),
    /** An argument at the start of `rest`; what is no length goes as typed, for core to refuse. */
    argument({ type }, rest) {
      const read = READ[type](rest);
      if (read) return read;
      const next = nextWord(rest);
      return next && { value: next.word, rest: next.rest };
    },
    /** An answer to one of the plan's fields. */
    answer(name, text) {
      const unit = plan.fieldUnit(name);
      return unit ? withUnit(text.trim(), unit) : typedAnswer(plan.field(name)?.type, text);
    },
  };
}
