import test from 'node:test';
import assert from 'node:assert/strict';
import { shortChanges } from '../src/form-fill/form-changes.js';
import { setLocale } from '../src/utils/i18n.js';
import { formByCommands, surveyWithRooms } from './helpers/form-fill.js';

// Rows by commands: each edited open, one inside the other, and in the form once it is saved.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);
const open = (record) => formByCommands(surveyWithRooms(), { record });
const copy = (value) => JSON.parse(JSON.stringify(value));
/** `field: [from, to]` of the form, or of a row by its id. */
const changes = ({ changed }, row) =>
  Object.fromEntries(
    changed
      .filter(({ id }) => id === row)
      .flatMap(({ what }) => what.map(({ field, from, to }) => [field, [from, to]]))
  );

/** A form with a kitchen in it, with one crack. */
async function withKitchen() {
  const form = await open();
  const { run } = form;
  const { row: room } = await run({
    command: 'add_row',
    list: 'rooms',
    values: { room: 'Kitchen' },
  });
  const { row: crack } = await run({ command: 'add_row', list: 'cracks', values: { width: 2.5 } });
  await run({ command: 'save_row' });
  await run({ command: 'save_row' });
  return { ...form, room: room.id, crack: crack.id };
}

test('a row added with nothing says what it asks, and stays open until it can be saved', async () => {
  const { run, session } = await open();
  const added = await run({ command: 'add_row', list: 'rooms' });
  assert.equal(added.status, 'applied');
  assert.deepEqual(added.created, [{ kind: 'row', id: added.row.id, list: 'rooms' }]);
  assert.deepEqual(changes(added, added.row.id), { beds: [null, 1] });
  assert.equal(added.outline.row, added.row.id);
  assert.deepEqual(
    added.outline.parts[0].fields.map(({ field, list }) => field ?? list),
    ['room', 'beds', 'state', 'cracks']
  );
  assert.equal(added.problems, 1);

  const refused = await run({ command: 'save_row' });
  assert.equal(refused.status, 'refused');
  assert.deepEqual(codes(refused), ['required']);
  assert.deepEqual(refused.issues[0].rows, [added.row.id]);
  assert.deepEqual(refused.row, added.row);

  await run({ command: 'set', values: { room: 'Hall', beds: 2 } });
  const saved = await run({ command: 'save_row' });
  assert.equal(saved.status, 'applied');
  assert.deepEqual(saved.closed, { id: added.row.id, list: 'rooms', saved: true });
  assert.deepEqual(changes(saved), { all_beds: [0, 2] });
  assert.equal(saved.row, null);
  session.dispose();
});

test('a row can be added with its answers; a wrong one adds nothing', async () => {
  const { run, session } = await open();
  const wrong = { room: 'Hall', beds: 'two', reference: 'A', nowhere: 1 };
  const refused = await run({ command: 'add_row', list: 'rooms', values: wrong });
  assert.deepEqual(codes(refused), ['not_number', 'not_in_list', 'unknown_field']);
  assert.equal(refused.row, null);
  const added = await run({
    command: 'add_row',
    list: 'rooms',
    values: { room: 'Hall', beds: -1 },
  });
  assert.deepEqual(changes(added, added.row.id), { room: [null, 'Hall'], beds: [null, -1] });
  assert.equal(added.outline, undefined);
  assert.deepEqual(codes(added), ['too_low']);
  assert.deepEqual(codes(await run({ command: 'save_row' })), ['too_low']);
  session.dispose();
});

test("a row's own fields appear and go, and the form's can be answered meanwhile", async () => {
  const { run, session } = await open();
  const { row } = await run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  assert.deepEqual(codes(await run({ command: 'set', values: { why: 'x' } })), ['hidden_field']);
  const bad = await run({ command: 'set', values: { state: 'bad', reference: 'A' } });
  assert.deepEqual(bad.shown, [{ row: row.id, field: 'why', required: true }]);
  assert.deepEqual(changes(bad), { reference: [null, 'A'] });
  const good = await run({ command: 'clear', field: 'state' });
  assert.deepEqual(good.hidden, [{ row: row.id, field: 'why' }]);
  session.dispose();
});

test('rows inside rows: each saved into the one around it', async () => {
  const { run, session } = await open();
  assert.deepEqual(codes(await run({ command: 'add_row', list: 'cracks' })), ['no_row_for_list']);
  assert.deepEqual(codes(await run({ command: 'set', values: { width: 1 } })), ['no_open_row']);
  const { row: room } = await run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  const { row: crack } = await run({ command: 'add_row', list: 'cracks' });
  assert.equal(crack.list, 'cracks');
  assert.deepEqual(codes(await run({ command: 'add_row', list: 'rooms' })), ['row_open']);
  assert.deepEqual(codes(await run({ command: 'save' })), ['row_open']);
  // Both rows can be answered; the inner one is what `save_row` is about.
  await run({ command: 'set', values: { width: 3, beds: 4 } });
  assert.deepEqual((await run({ command: 'save_row' })).row, room);
  assert.equal((await run({ command: 'save_row' })).row, null);
  assert.deepEqual(codes(await run({ command: 'save_row' })), ['no_row_open']);
  const { rows } = await run({ command: 'inspect', name: 'cracks' });
  assert.deepEqual(rows.rows, [{ id: crack.id, within: [room.id], answers: { width: 3 } }]);
  session.dispose();
});

test('cancel puts a row back as it was, with those inside it, and drops a new one', async () => {
  const { run, session, room, crack } = await withKitchen();
  const opened = await run({ command: 'open_row', row: room });
  assert.equal(opened.status, 'applied');
  assert.equal(opened.outline.row, room);
  await run({ command: 'set', values: { beds: 5 } });
  await run({ command: 'remove_row', row: crack });
  const cancelled = await run({ command: 'cancel_row' });
  assert.deepEqual(cancelled.closed, { id: room, list: 'rooms', saved: false });
  assert.deepEqual(changes(cancelled, room), { beds: [5, 1] });
  assert.deepEqual(cancelled.created, [{ kind: 'row', id: crack, list: 'cracks' }]);

  await run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  const dropped = await run({ command: 'cancel_row' });
  assert.deepEqual(dropped.removed[0].answers, { room: 'Hall', beds: 1 });
  assert.equal((await run({ command: 'inspect', name: 'rooms' })).rows.rows.length, 1);
  session.dispose();
});

test('a row is removed with those inside it, unless it is open', async () => {
  const { run, session, room, crack } = await withKitchen();
  assert.deepEqual(codes(await run({ command: 'remove_row', row: crack })), ['open_outer_row']);
  assert.deepEqual(codes(await run({ command: 'open_row', row: crack })), ['open_outer_row']);
  assert.deepEqual(codes(await run({ command: 'open_row', row: 'nope' })), ['unknown_row']);
  await run({ command: 'open_row', row: room });
  assert.deepEqual(codes(await run({ command: 'remove_row', row: room })), ['row_is_open']);
  await run({ command: 'cancel_row' });
  const removed = await run({ command: 'remove_row', row: room });
  assert.deepEqual(
    removed.removed.map(({ id, answers }) => [id, answers]),
    [
      [room, { room: 'Kitchen', beds: 1 }],
      [crack, { width: 2.5 }],
    ]
  );
  assert.deepEqual(changes(removed), { all_beds: [1, 0] });
  session.dispose();
});

test('inspect reads where one is: the open row, or the form; and any row, list or field', async () => {
  const { run, session, room } = await withKitchen();
  const names = ({ outline }) =>
    outline.parts.flatMap(({ fields }) => fields.map(({ field, list }) => field ?? list));
  const form = await run({ command: 'inspect' });
  assert.ok(names(form).includes('rooms'));
  assert.deepEqual(
    form.outline.parts[0].fields.find(({ list }) => list === 'rooms'),
    { list: 'rooms', label: 'Rooms', count: 1 }
  );
  assert.equal((await run({ command: 'inspect', name: room })).outline.row, room);
  const unread = await run({ command: 'inspect', name: 'room' });
  assert.deepEqual([unread.field.value, unread.field.list], [null, 'rooms']);
  await run({ command: 'open_row', row: room });
  assert.equal((await run({ command: 'inspect' })).outline.row, room);
  assert.equal((await run({ command: 'inspect', what: 'outline' })).outline.form, 'Survey');
  assert.equal((await run({ command: 'inspect', name: 'room' })).field.value, 'Kitchen');
  assert.equal((await run({ command: 'inspect', name: 'rooms' })).rows.rows[0].open, true);
  session.dispose();
});

test('the problems of the open row are its own, and the form has all of them', async () => {
  const { run, session, written } = await open();
  await run({ command: 'add_row', list: 'rooms', values: { state: 'bad' } });
  const inRow = await run({ command: 'inspect', what: 'problems' });
  assert.deepEqual(
    inRow.toFix.map(({ field }) => field),
    ['room', 'why']
  );
  await run({ command: 'cancel_row' });
  const inForm = await run({ command: 'inspect', what: 'problems' });
  assert.deepEqual(
    inForm.toFix.map(({ field }) => field),
    ['reference']
  );
  assert.equal(written.size, 0);
  session.dispose();
});

test('of many rows only the first are listed, besides the one a command names', () => {
  const what = [{ field: 'beds', from: 1, to: 2 }];
  const rows = Array.from({ length: 12 }, (_, index) => ({
    kind: 'row',
    id: index,
    list: 'rooms',
  }));
  const all = {
    created: rows,
    changed: [{ kind: 'form', what }, ...rows.map((row) => ({ ...row, what }))],
    removed: rows.map((row) => ({ ...row, answers: { room: 'x'.repeat(200), beds: 1 } })),
    shown: [],
    hidden: [],
  };
  const { created, changed, removed } = shortChanges(all, { row: 11 });
  assert.deepEqual(
    created.map(({ id, count }) => id ?? { count }),
    [0, 1, 2, 3, 4, 5, 6, 7, 11, { count: 3 }]
  );
  assert.deepEqual([changed[0].kind, changed.length], ['form', 11]);
  assert.deepEqual(removed[0].answers, { beds: 1 });
});

test('a question asked in a row is answered there, before anything else', async () => {
  const schema = surveyWithRooms();
  schema.form.events.code += `
ON('change', 'state', function () {
  MESSAGEBOX({ title: 'Why?', message: 'Say why', buttons: [{ id: 'ok', label: 'OK' }], input: true },
    function (reply) { if (!reply.cancelled) SETVALUE('why', reply.input); });
});`;
  const { run, session } = await formByCommands(schema);
  const values = { state: 'bad', room: 'Hall' };
  const asked = await run({ command: 'add_row', list: 'rooms', values });
  assert.equal(asked.status, 'needs_answer');
  assert.deepEqual(asked.issues[0].fields, ['room']);
  assert.deepEqual(codes(await run({ command: 'cancel_row' })), ['answer_first']);
  const answered = await run({ command: 'answer', choice: 'ok', text: 'Damp' });
  assert.deepEqual(changes(answered, asked.row.id), { why: [null, 'Damp'] });
  assert.equal(answered.question, null);
  session.dispose();
});

test('a reopened record has its rows, each with what it said about itself', async () => {
  const first = await withKitchen();
  await first.run({ command: 'set', values: { reference: 'A' } });
  await first.run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  await first.run({ command: 'save_row' });
  await first.run({ command: 'save', to: 'a.json' });
  const record = copy(first.written.get('a.json'));
  first.session.dispose();
  const long = '2020-01-02T00:00:00.000Z';
  const [kitchen, hall] = record.form_values.survey_rooms;
  const said = { created_by: 'Ada', updated_by: 'Bob', latitude: 2.5 };
  for (const row of [kitchen, hall, kitchen.form_values.cracks[0]])
    Object.assign(row, said, { created_at_client: long, updated_at_client: long });

  const again = await open(record);
  await again.run({ command: 'open_row', row: kitchen.id });
  await again.run({ command: 'set', values: { beds: 7 } });
  await again.run({ command: 'save_row' });
  const saved = await again.run({ command: 'save', to: 'b.json' });
  assert.equal(saved.saved, 'b.json');
  const [changed, untouched] = again.written.get('b.json').form_values.survey_rooms;
  assert.equal(changed.form_values.beds, 7);
  assert.deepEqual(
    [changed.created_by, changed.created_at_client, changed.latitude],
    ['Ada', long, 2.5]
  );
  // It was changed here and now, by nobody the form knows.
  assert.equal(changed.updated_by ?? null, null);
  assert.notEqual(changed.updated_at_client, long);
  assert.deepEqual([untouched.updated_by, untouched.updated_at_client], ['Bob', long]);
  assert.equal(changed.form_values.cracks[0].updated_by, 'Bob');
  again.session.dispose();
});
