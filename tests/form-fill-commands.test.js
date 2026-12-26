import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/utils/i18n.js';
import { formByCommands, surveySchema, surveyWithRooms } from './helpers/form-fill.js';

// The form's commands as data: what each answers, and what it leaves alone when it refuses.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);
const changes = ({ changed }) =>
  Object.fromEntries(
    changed.flatMap(({ what }) => what.map(({ field, from, to }) => [field, [from, to]]))
  );

test('a form opens in short, with how many things stop a save; inspect has its fields', async () => {
  const { open, run, session } = await formByCommands(surveyWithRooms());
  const { status, overview, problems, question } = await open();
  assert.equal(status, 'unchanged');
  const { outline } = await run({ command: 'inspect' });
  assert.equal(outline.form, 'Survey');
  const [{ section, fields }] = outline.parts;
  assert.equal(section, null);
  const own = fields.filter(({ list }) => !list);
  assert.deepEqual(overview, {
    form: 'Survey',
    parts: [
      { fields: own.length, required: 1 },
      { list: 'rooms', label: 'Rooms', count: 0 },
    ],
  });
  assert.deepEqual(fields[0], {
    field: 'reference',
    label: 'Reference',
    value: null,
    required: true,
  });
  assert.equal(fields.find(({ field }) => field === 'doubled').readOnly, true);
  assert.equal(fields.find(({ field }) => field === 'photos').notHere, true);
  assert.equal(fields.at(-1).value, 'open');
  assert.ok(!fields.some(({ field }) => field === 'notes'));
  assert.equal(problems, 1);
  assert.equal(question, null);
  session.dispose();
});

test('set answers with the change, before and after, and what the form worked out', async () => {
  const { run, session } = await formByCommands();
  const answer = await run({ command: 'set', values: { checked: 3 } });
  assert.equal(answer.status, 'applied');
  assert.deepEqual(changes(answer), { checked: [null, 3], doubled: [0, 6] });
  assert.equal((await run({ command: 'set', values: { checked: 3 } })).status, 'unchanged');
  session.dispose();
});

test('set takes every type of field, by its plain value', async () => {
  const { run, session } = await formByCommands();
  const values = {
    reference: '0012',
    outcome: { other: 'Later' },
    areas: ['hall', { other: 'Attic' }],
    checked: 0,
    safe: 'no',
    visited: '2026-12-26',
    arrived: '14:30',
    status: 'done',
  };
  const answer = await run({ command: 'set', values });
  assert.deepEqual(codes(answer), []);
  const { outline } = await run({ command: 'inspect' });
  const now = Object.fromEntries(outline.parts[0].fields.map(({ field, value }) => [field, value]));
  for (const [name, value] of Object.entries(values)) assert.deepEqual(now[name], value, name);
  assert.deepEqual(answer.notices, [{ title: 'Visited', message: 'Thank you' }]);
  const cleared = await run({ command: 'clear', field: 'status' });
  assert.deepEqual(changes(cleared), { status: ['done', 'open'] });
  session.dispose();
});

test('what a field cannot hold is refused, all of it at once, and nothing is set', async () => {
  const { run, session } = await formByCommands();
  const wrong = {
    reference: 12,
    outcome: 'maybe',
    areas: ['hall', 'roof'],
    checked: 'three',
    safe: { other: 'perhaps' },
    visited: '2026-02-30',
    arrived: '25:00',
    status: 'gone',
    photos: 'a.jpg',
    nowhere: 1,
  };
  const answer = await run({ command: 'set', values: { checked: 1, ...wrong } });
  assert.equal(answer.status, 'refused');
  assert.deepEqual(codes(answer), [
    'not_number',
    'not_text',
    'not_choice',
    'not_choice',
    'not_choice',
    'not_date',
    'not_time',
    'not_choice',
    'not_here',
    'unknown_field',
  ]);
  assert.deepEqual(answer.issues[2].expected.choices[0], { value: 'clear', label: 'The clear' });
  assert.equal(session.state().values.checked, null);
  session.dispose();
});

test('a number out of its range is kept, with an issue, and stops the save', async () => {
  const { run, written, session } = await formByCommands();
  const answer = await run({ command: 'set', values: { reference: 'A', checked: -1 } });
  assert.equal(answer.status, 'applied');
  assert.deepEqual(codes(answer), ['too_low']);
  assert.equal(answer.problems, 1);
  const refused = await run({ command: 'save' });
  assert.equal(refused.status, 'refused');
  assert.deepEqual(codes(refused), ['too_low']);
  assert.equal(written.size, 0);
  assert.deepEqual(codes(await run({ command: 'set', values: { checked: 2.5 } })), ['not_whole']);
  assert.deepEqual(codes(await run({ command: 'set', values: { checked: 11 } })), ['too_high']);
  session.dispose();
});

test("a form's question comes after its answer is kept, and holds the other commands", async () => {
  const { run, session } = await formByCommands();
  const asked = await run({ command: 'set', values: { outcome: 'follow_up', checked: 4 } });
  assert.equal(asked.status, 'needs_answer');
  assert.deepEqual(changes(asked), { outcome: [null, 'follow_up'] });
  assert.deepEqual(asked.shown, [{ section: 'later', count: 2, required: 1 }]);
  assert.deepEqual(asked.issues[0].fields, ['checked']);
  assert.deepEqual(asked.question.choices, [
    { id: 'site', label: 'On site' },
    { id: 'note', label: 'With a note' },
  ]);

  const held = await run({ command: 'set', values: { checked: 4 } });
  assert.equal(held.status, 'needs_answer');
  assert.deepEqual(codes(held), ['answer_first']);
  assert.equal((await run({ command: 'inspect' })).status, 'unchanged');
  assert.deepEqual(codes(await run({ command: 'answer', choice: 'roof' })), ['unknown_choice']);
  assert.deepEqual(codes(await run({ command: 'answer', choice: 'site', text: 'x' })), ['no_text']);

  const next = await run({ command: 'answer', choice: 'note' });
  assert.equal(next.question.input, true);
  assert.deepEqual(codes(await run({ command: 'answer', choice: 'keep' })), ['missing_text']);
  const kept = await run({ command: 'answer', choice: 'keep', text: 'the  west wall' });
  assert.equal(kept.status, 'applied');
  assert.deepEqual(changes(kept), { route: [null, 'the  west wall'] });
  assert.deepEqual(codes(await run({ command: 'answer', choice: 'keep' })), ['no_question']);
  session.dispose();
});

test('a question can be closed without an answer', async () => {
  const { run, session } = await formByCommands();
  await run({ command: 'set', values: { outcome: 'follow_up' } });
  const closed = await run({ command: 'answer', choice: 'cancel' });
  assert.equal(closed.status, 'unchanged');
  assert.equal(closed.question, null);
  session.dispose();
});

test('a hidden field and one the form fills in are refused; clearing hides again', async () => {
  const { run, session } = await formByCommands();
  assert.deepEqual(codes(await run({ command: 'set', values: { notes: 'x' } })), ['hidden_field']);
  assert.deepEqual(codes(await run({ command: 'set', values: { doubled: 1 } })), [
    'read_only_field',
  ]);
  await run({ command: 'set', values: { outcome: 'follow_up' } });
  await run({ command: 'answer', choice: 'site' });
  const cleared = await run({ command: 'clear', field: 'outcome' });
  assert.deepEqual(changes(cleared), { outcome: ['follow_up', null] });
  assert.deepEqual(cleared.hidden, [{ section: 'later', count: 2 }]);
  const partly = await run({ command: 'set', values: { checked: 1, notes: 'x', safe: 'yes' } });
  assert.equal(partly.status, 'applied');
  assert.deepEqual(codes(partly), ['hidden_field', 'not_set']);
  assert.deepEqual(partly.issues[1].fields, ['safe']);
  session.dispose();
});

test("a failure of the form's own code is said, and the answer stays", async () => {
  const { run, session } = await formByCommands();
  const answer = await run({ command: 'set', values: { broken: 'x' } });
  assert.deepEqual(codes(answer), ['form_failed']);
  assert.match(answer.issues[0].message, /no such luck/);
  assert.equal(session.state().values.broken, 'x');
  session.dispose();
});

test('inspect reads a field, a section, the problems and the last command', async () => {
  const { run, session } = await formByCommands();
  const { field } = await run({ command: 'inspect', name: 'checked' });
  assert.deepEqual(
    [field.type, field.min, field.max, field.integer],
    ['NumericField', 0, 10, true]
  );
  assert.equal((await run({ command: 'inspect', name: 'notes' })).field.hidden, true);
  assert.deepEqual(codes(await run({ command: 'inspect', name: 'later' })), ['hidden_field']);
  assert.deepEqual(codes(await run({ command: 'inspect', name: 'nowhere' })), ['unknown_name']);
  const { toFix } = await run({ command: 'inspect', what: 'problems' });
  assert.deepEqual(toFix[0].code, 'required');
  assert.equal(toFix[0].label, 'Reference');
  assert.equal((await run({ command: 'inspect', what: 'last' })).last, null);
  const long = 'a'.repeat(200);
  const short = await run({ command: 'set', values: { reference: long } });
  assert.deepEqual(short.changed[0].what, [{ field: 'reference' }]);
  const { last } = await run({ command: 'inspect', what: 'last' });
  assert.equal(last.changed[0].what[0].to, long);
  session.dispose();
});

test('a mistake in the command is an answer too', async () => {
  const { run, session } = await formByCommands();
  assert.deepEqual(codes(await run({ command: 'dance' })), ['unknown_command']);
  assert.deepEqual(codes(await run(undefined)), ['unknown_command']);
  assert.deepEqual(codes(await run({ command: 'set' })), ['missing_argument']);
  assert.deepEqual(codes(await run({ command: 'set', values: 'x', by: 1 })), [
    'invalid_argument',
    'unknown_argument',
  ]);
  session.dispose();
});

test('save writes the record, and a reopened one keeps what it said about itself', async () => {
  const first = await formByCommands();
  await first.run({ command: 'set', values: { reference: 'A', areas: ['hall'], status: 'done' } });
  const saved = await first.run({ command: 'save', to: 'a.json' });
  assert.deepEqual([saved.status, saved.saved], ['applied', 'a.json']);
  const record = JSON.parse(JSON.stringify(first.written.get('a.json')));
  assert.equal(record.form_id, 'survey-1');
  assert.equal(record['@status'], 'done');
  first.session.dispose();

  Object.assign(record, {
    created_at_client: '2020-01-01T00:00:00.000Z',
    created_by: 'Ada',
    project_id: 'p1',
    version: 3,
  });
  const again = await formByCommands(surveySchema(), { record });
  await again.run({ command: 'set', values: { checked: 5 } });
  await again.run({ command: 'save', to: 'a.json' });
  const kept = again.written.get('a.json');
  for (const name of ['id', 'created_at_client', 'created_by', 'project_id', 'version', '@status'])
    assert.equal(kept[name], record[name], name);
  assert.notEqual(kept.updated_at_client, record.updated_at_client);
  assert.equal(kept.form_values.checked, 5);
  assert.equal(kept.form_values.reference, 'A');
  again.session.dispose();
});
