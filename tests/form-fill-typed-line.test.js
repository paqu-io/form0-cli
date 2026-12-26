import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { FORM_COMMANDS } from '../src/form-fill/definitions.js';
import { readTypedLine } from '../src/form-fill/typed-line.js';
import { completeLine } from '../src/form-fill/complete-line.js';
import { setLocale } from '../src/utils/i18n.js';

// A typed line as the command it is, plain data.

setLocale('en');
const TYPES = { count: 'NumericField', notes: 'TextField', areas: 'MultiChoiceField' };
const read = (line) =>
  readTypedLine(line, { definitions: FORM_COMMANDS, typeOf: (name) => TYPES[name] });
const refused = (line) => {
  try {
    return read(line);
  } catch ({ issues }) {
    return issues[0].code;
  }
};

test('set takes the rest of the line as it is, by the type of its field', () => {
  assert.deepEqual(read('set count 2'), { command: 'set', values: { count: 2 } });
  assert.deepEqual(read('set notes 0012').values, { notes: '0012' });
  assert.deepEqual(read('set notes Check the  "north" wall --to').values, {
    notes: 'Check the  "north" wall --to',
  });
  assert.deepEqual(read('set notes "  a \\"b\\" "').values, { notes: '  a "b" ' });
  assert.deepEqual(read('set areas hall, other:The attic').values, {
    areas: ['hall', { other: 'The attic' }],
  });
  assert.deepEqual(read('set count two').values, { count: 'two' });
});

test('set takes several answers', () => {
  assert.deepEqual(read('set count=2 notes="a  b" areas=hall,stores').values, {
    count: 2,
    notes: 'a  b',
    areas: ['hall', 'stores'],
  });
});

test('arguments go by name, by as much of it as is clear, or in their place', () => {
  assert.deepEqual(read('save my.json'), { command: 'save', to: 'my.json' });
  assert.deepEqual(read('save --to "my file.json"'), { command: 'save', to: 'my file.json' });
  assert.deepEqual(read('save --t=my.json'), { command: 'save', to: 'my.json' });
  assert.deepEqual(read('inspect problems'), { command: 'inspect', what: 'problems' });
  assert.deepEqual(read('inspect count'), { command: 'inspect', name: 'count' });
  assert.deepEqual(read('answer keep the  west wall'), {
    command: 'answer',
    choice: 'keep',
    text: 'the  west wall',
  });
  assert.deepEqual(read('dance now'), { command: 'dance' });
});

test('a line that cannot be read says why', () => {
  assert.equal(refused('set notes'), 'no_value');
  assert.equal(refused('set count=2 notes="a'), 'open_quote');
  assert.equal(refused('set notes="a'), 'open_quote');
  assert.equal(refused('set count=2 more'), 'unexpected_word');
  assert.equal(refused('save a b'), 'unexpected_word');
  assert.equal(refused('save --file a'), 'unknown_argument');
  assert.equal(refused('save --to'), 'no_value');
});

test('Tab offers commands, fields, choices and the replies to a question', () => {
  const entry = (choices) => ({ field: { choices } });
  const commands = {
    definitions: FORM_COMMANDS,
    form: {
      fields: new Map([
        ['outcome', entry([{ value: 'clear' }, { value: 'follow_up' }])],
        ['other', entry()],
      ]),
      sections: new Map([['details', {}]]),
    },
    question: () => ({ choices: [{ id: 'office' }] }),
  };
  const offered = (line) => completeLine(line, commands)[0];
  assert.deepEqual(offered('se'), ['set ']);
  assert.deepEqual(offered('set o'), ['outcome ', 'other ']);
  assert.deepEqual(offered('clear o'), ['outcome', 'other']);
  assert.deepEqual(offered('set outcome f'), ['follow_up']);
  assert.deepEqual(offered('answer '), ['office', 'cancel']);
  assert.deepEqual(offered('inspect de'), ['details']);
});

test('the four languages have the same texts, and every command is described', () => {
  const texts = (locale) =>
    JSON.parse(readFileSync(new URL(`../src/locales/${locale}.json`, import.meta.url))).formFill;
  const flat = (value, at = '') =>
    typeof value === 'string'
      ? [`${at} ${[...value.matchAll(/\{\w+\}/g)].map(([name]) => name).sort()}`]
      : Object.entries(value).flatMap(([key, part]) => flat(part, `${at}.${key}`));
  const english = flat(texts('en'));
  for (const locale of ['es', 'fr', 'it']) assert.deepEqual(flat(texts(locale)), english, locale);
  const { commands } = texts('en');
  for (const { name, arguments: takes } of FORM_COMMANDS)
    for (const key of ['description', ...takes.map((argument) => argument.name)])
      assert.ok(commands[name][key], `${name}.${key}`);
});
