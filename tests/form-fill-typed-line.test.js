import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RECORD_COMMANDS } from 'form0-core';
import { createRecordFiles } from '../src/form-fill/record-file.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { typedDefinitions } from '../src/form-fill/typed-definitions.js';
import { typedAnswer } from '../src/form-fill/typed-answers.js';
import { readTypedLine } from '../src/form-fill/typed-line.js';
import { completeLine } from '../src/form-fill/complete-line.js';
import { setLocale } from '../src/utils/i18n.js';
import { formByCommands, surveyWithRooms } from './helpers/form-fill.js';

// A typed line as the command it is, plain data.

setLocale('en');
const [TO] = createRecordFiles().takes;
const COMMANDS = RECORD_COMMANDS.map((definition) =>
  definition.name === 'save'
    ? { ...definition, arguments: [TO, ...definition.arguments] }
    : definition
);
const TYPES = { count: 'NumericField', notes: 'TextField', areas: 'MultiChoiceField' };
const ids = createShortIds();
ids.short('a-1');
ids.short(7);
const read = (line) =>
  readTypedLine(line, {
    definitions: typedDefinitions(COMMANDS),
    fieldOf: (name) => TYPES[name] && { type: TYPES[name] },
    idOf: ids.long,
  });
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

test('a choice is typed by its value or by its label', () => {
  const choices = [
    { value: 'follow_up', label: 'Follow-up needed' },
    { value: 'later', label: 'Later, if any' },
    { value: 'Same', label: 'One' },
    { value: 'two', label: 'Same' },
    { value: 'x', label: 'Twice' },
    { value: 'y', label: 'twice' },
  ];
  const single = { type: 'SingleChoiceField', choices };
  const multiple = { type: 'MultiChoiceField', choices };
  for (const [text, value] of [
    ['follow_up', 'follow_up'],
    ['Follow-up needed', 'follow_up'],
    [' follow-up NEEDED ', 'follow_up'],
    ['Same', 'Same'],
    // Of two alike, the command says which there are.
    ['Twice', 'Twice'],
    ['nowhere', 'nowhere'],
    ['other: The attic', { other: 'The attic' }],
  ])
    assert.deepEqual(typedAnswer(single, text), value, text);
  assert.deepEqual(typedAnswer(multiple, 'Later, if any'), ['later']);
  assert.deepEqual(typedAnswer(multiple, 'follow-up needed, y, other:Attic'), [
    'follow_up',
    'y',
    { other: 'Attic' },
  ]);
  const yesNo = { type: 'BooleanField', choices: [{ value: 'yes', label: 'Sì' }] };
  assert.equal(typedAnswer(yesNo, 'sì'), 'yes');
  assert.equal(typedAnswer({ type: 'TextField' }, 'Same '), 'Same ');
  assert.equal(typedAnswer(undefined, 'Same'), 'Same');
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
  assert.deepEqual(read('save --draft'), { command: 'save', draft: true });
  assert.deepEqual(read('save draft'), { command: 'save', draft: true });
  for (const line of [
    'save --draft my.json',
    'save my.json --draft',
    'save --draft --to my.json',
    'save draft my.json',
    'save draft --to my.json',
  ])
    assert.deepEqual(read(line), { command: 'save', draft: true, to: 'my.json' }, line);
  // A file of that name can still be meant.
  for (const line of ['save "draft"', 'save --to draft'])
    assert.deepEqual(read(line), { command: 'save', to: 'draft' }, line);
  assert.deepEqual(read('save draft.json'), { command: 'save', to: 'draft.json' });
  assert.deepEqual(read('inspect problems'), { command: 'inspect', what: 'problems' });
  assert.deepEqual(read('inspect count'), { command: 'inspect', name: 'count' });
  assert.deepEqual(read('answer keep the  west wall'), {
    command: 'answer',
    choice: 'keep',
    text: 'the  west wall',
  });
  assert.deepEqual(read('dance now'), { command: 'dance' });
});

test('rows go by their short id, and one is added with its answers', () => {
  assert.deepEqual(read('open row #1'), { command: 'open_row', row: 'a-1' });
  assert.deepEqual(read('open #2'), { command: 'open_row', row: 7 });
  assert.deepEqual(read('remove #1'), { command: 'remove_row', row: 'a-1' });
  assert.deepEqual(read('inspect #1'), { command: 'inspect', name: 'a-1' });
  assert.deepEqual(read('open row a-1'), { command: 'open_row', row: 'a-1' });
  assert.deepEqual(read('set notes #1').values, { notes: '#1' });
  assert.deepEqual(read('save row'), { command: 'save_row' });
  assert.deepEqual(read('save rows.json'), { command: 'save', to: 'rows.json' });
  assert.deepEqual(read('add row rooms'), { command: 'add_row', list: 'rooms' });
  assert.deepEqual(read('add row rooms count=2 notes="a b"'), {
    command: 'add_row',
    list: 'rooms',
    values: { count: 2, notes: 'a b' },
  });
  assert.equal(refused('open #3'), 'unknown_id');
  assert.equal(ids.short('a-1'), '#1');
});

test('a line that cannot be read says why', () => {
  assert.equal(refused('set notes'), 'no_value');
  assert.equal(refused('set count=2 notes="a'), 'open_quote');
  assert.equal(refused('set notes="a'), 'open_quote');
  // What follows is most likely the rest of its answer.
  assert.equal(refused('set count=2 more'), 'needs_quotes');
  assert.equal(refused('save a b'), 'unexpected_word');
  assert.equal(refused('save --file a'), 'unknown_argument');
  assert.equal(refused('save --to'), 'no_value');
});

test('Tab offers commands, what can be answered now, rows and the replies to a question', async () => {
  const commands = await formByCommands(surveyWithRooms());
  const short = createShortIds();
  const offered = (line) => completeLine(line, commands, short)[0];
  assert.deepEqual(offered('se'), ['set ']);
  assert.deepEqual(offered('sa'), ['save ']);
  assert.deepEqual(offered('save -'), ['--draft ']);
  assert.deepEqual(offered('save d'), ['draft ']);
  assert.deepEqual(offered('add '), ['row ']);
  assert.deepEqual(offered('add row '), ['rooms ']);
  assert.deepEqual(offered('add row rooms b'), ['beds=']);
  assert.deepEqual(offered('set r'), ['reference ', 'route ']);
  assert.deepEqual(offered('clear a'), ['areas', 'arrived', 'all_beds']);
  assert.deepEqual(offered('set outcome f'), ['follow_up']);
  assert.deepEqual(offered('inspect la'), ['last', 'later']);

  const { row } = await commands.run({ command: 'add_row', list: 'rooms', values: { room: 'A' } });
  assert.deepEqual(offered('set be'), ['beds ']);
  assert.deepEqual(offered('add row '), ['cracks ']);
  assert.deepEqual(offered('open row '), []);
  assert.deepEqual(offered('save r'), ['row']);
  await commands.run({ command: 'save_row' });
  assert.deepEqual(offered('open row '), [short.short(row.id)]);
  assert.deepEqual(offered('remove row #'), ['#1']);
  await commands.run({ command: 'set', values: { outcome: 'follow_up' } });
  assert.deepEqual(offered('answer '), ['site', 'note', 'cancel']);
  commands.session.dispose();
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
  for (const { name, arguments: takes } of COMMANDS)
    for (const key of ['description', ...takes.map((argument) => argument.name)])
      assert.ok(commands[name][key], `${name}.${key}`);
});
