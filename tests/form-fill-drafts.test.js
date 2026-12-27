import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { createRecordFiles, readRecordFile } from '../src/form-fill/record-file.js';
import { setLocale } from '../src/utils/i18n.js';
import {
  drawnForm,
  formByCommands,
  surveySchema,
  surveyWithPlan,
  surveyWithRooms,
} from './helpers/form-fill.js';

// Unfinished work: saved as a draft, gone on with, and not left behind by mistake.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);
const copy = (record) => JSON.parse(JSON.stringify(record));

async function inFolder(work) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-form-fill-'));
  try {
    await writeFile(path.join(folder, 'form.json'), JSON.stringify(surveySchema()));
    await work((name) => path.join(folder, name));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));

test('a draft is saved with what is left to fix, and finished later as the same record', async () => {
  const first = await formByCommands();
  await first.run({ command: 'set', values: { checked: 99, areas: ['hall'] } });
  assert.equal((await first.run({ command: 'save' })).status, 'refused');
  const kept = await first.run({ command: 'save', draft: true });
  assert.deepEqual([kept.status, kept.draft, kept.problems], ['applied', true, 2]);
  const draft = copy(first.written.get('record.json'));
  assert.deepEqual([draft.draft, draft.form_id], [true, 'survey-1']);
  assert.equal(draft.form_values.checked, 99);
  await first.run({ command: 'save', draft: true });
  assert.equal(first.written.get('record.json').id, draft.id);
  first.session.dispose();

  const again = await formByCommands(surveySchema(), { record: draft });
  assert.equal((await again.open()).problems, 2);
  assert.deepEqual((await again.run({ command: 'inspect', name: 'areas' })).field.value, ['hall']);
  await again.run({ command: 'set', values: { checked: 9, reference: 'A' } });
  const saved = await again.run({ command: 'save' });
  assert.deepEqual([saved.status, saved.draft], ['applied', undefined]);
  const record = again.written.get('record.json');
  assert.deepEqual([record.draft, record.id], [false, draft.id]);
  assert.equal(record.created_at_client, draft.created_at_client);
  again.session.dispose();
});

test("the form's own code is told that a draft is being saved", async () => {
  const schema = surveySchema();
  schema.form.events.code = `ON('save-record', function (event) {
    SETVALUE('notes', event.isDraft ? 'draft' : 'finished');
  });`;
  const { run, session, written } = await formByCommands(schema);
  await run({ command: 'save', draft: true });
  assert.equal(written.get('record.json').form_values.notes, 'draft');
  await run({ command: 'set', values: { reference: 'A' } });
  await run({ command: 'save' });
  assert.equal(written.get('record.json').form_values.notes, 'finished');
  session.dispose();
});

test('a draft keeps rows and an unfinished plan; an open row is saved or cancelled first', async () => {
  const { run, floor, walls, session, written } = await drawnForm();
  await run({ command: 'add_door', wall: walls[0].id });
  const band = {
    floor_lintel_band: 'yes',
    floor_lintel_band_underside: 1.5,
    floor_lintel_band_depth: 0.3,
  };
  await run({ command: 'set', element: floor, values: band });
  await run({ command: 'answer', choice: 'keep' });
  await run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  assert.deepEqual(codes(await run({ command: 'save', draft: true })), ['row_open']);
  await run({ command: 'save_row' });
  assert.equal((await run({ command: 'save' })).status, 'refused');
  assert.equal((await run({ command: 'save', draft: true })).status, 'applied');
  session.dispose();

  const record = copy(written.get('record.json'));
  const again = await formByCommands(surveyWithPlan(), { record });
  const opened = await again.open();
  assert.deepEqual([codes(opened), opened.problems], [[], 1]);
  const { listed } = await again.run({ command: 'inspect', what: 'doors' });
  assert.equal(listed.groups[0].elements.length, 1);
  assert.equal(again.now().rows.filter(({ list }) => list === 'rooms').length, 1);
  await again.run({ command: 'set', element: floor, values: { floor_lintel_band: 'no' } });
  assert.equal((await again.run({ command: 'save' })).status, 'applied');
  again.session.dispose();
});

test('what is unsaved: answers, rows and the plan, until saved, undone or answered back', async () => {
  const { run, hasUnsavedChanges, room, session } = await drawnForm();
  assert.equal(hasUnsavedChanges(), true);
  await run({ command: 'save', draft: true });
  assert.equal(hasUnsavedChanges(), false);
  await run({ command: 'inspect' });
  for (const [change, back] of [
    [
      { command: 'set', values: { checked: 3 } },
      { command: 'clear', field: 'checked' },
    ],
    [{ command: 'add_row', list: 'rooms' }, { command: 'cancel_row' }],
    [{ command: 'move', element: room, by: { x: 1, y: 0 } }, { command: 'undo' }],
    [{ command: 'set', element: room, values: { room_name: 'kitchen' } }, { command: 'undo' }],
  ]) {
    await run(change);
    assert.equal(hasUnsavedChanges(), true, change.command);
    await run(back);
    assert.equal(hasUnsavedChanges(), false, back.command);
  }
  session.dispose();

  const refused = await formByCommands(surveyWithRooms());
  await refused.open();
  assert.equal(refused.hasUnsavedChanges(), false);
  await refused.run({ command: 'set', values: { checked: 1 } });
  await refused.run({ command: 'save' });
  assert.equal(refused.hasUnsavedChanges(), true);
  refused.session.dispose();
});

test('a draft never takes the place of a finished record', () =>
  inFolder(async (at) => {
    const code = (work) =>
      work.then(
        () => null,
        ({ issues }) => issues[0].code
      );
    const finished = { form_values: {}, draft: false };
    const draft = { form_values: {}, draft: true };
    await writeFile(at('a.json'), JSON.stringify(finished));
    const files = createRecordFiles(at('a.json'), finished);
    assert.equal(await code(files.place(undefined, { draft: true })), 'finished_record');
    assert.equal(await code(files.place(at('a.json'), { draft: true })), 'finished_record');
    assert.equal(await files.place(), at('a.json'));
    await files.write(await files.place(at('b.json'), { draft: true }), draft);
    assert.equal(await files.place(undefined, { draft: true }), at('b.json'));
    assert.equal(await code(files.place(at('a.json'))), 'file_exists');
    await files.write(await files.place(), finished);
    assert.equal(await code(files.place(undefined, { draft: true })), 'finished_record');

    // As the browser keeps one.
    const raw = { raw_values: { reference: 'A' }, repeatable: {} };
    await writeFile(at('raw.json'), JSON.stringify(raw));
    const read = await readRecordFile(at('raw.json'), { id: 'survey-1' });
    const own = createRecordFiles(at('raw.json'), read);
    assert.equal(await own.place(undefined, { draft: true }), at('raw.json'));
    const { run, session, written } = await formByCommands(surveySchema(), { record: read });
    await run({ command: 'save' });
    assert.equal(written.get('record.json').form_values.reference, 'A');
    session.dispose();
  }));

/** `form0 form fill` in a terminal: `say` types, and waits until `answer` is printed after it. */
async function atTerminal(schema, talk, options = {}) {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode() {} });
  const output = Object.assign(new PassThrough(), { isTTY: true, columns: 200 });
  let printed = '';
  let waiting = null;
  output.on('data', (chunk) => {
    printed += stripVTControlCharacters(String(chunk));
    waiting?.();
  });
  const until = (answer, from) =>
    new Promise((resolve) => {
      waiting = () => answer.test(printed.slice(from)) && resolve(printed.slice(from));
      waiting();
    });
  const ended = formFillCommand(schema, { ...options, input, output });
  await until(/form> $/, 0);
  await talk((keys, answer = /form> $/) => {
    const from = printed.length;
    input.write(keys);
    return until(answer, from);
  }, ended);
  await ended;
  return printed;
}
const WARNING = /There are changes that aren't saved/;

test('leaving with unsaved changes warns once, by exit or by Ctrl+D', () =>
  inFolder(async (at) => {
    const printed = await atTerminal(at('form.json'), async (type, ended) => {
      await type('set checked 3\r');
      assert.match(await type('exit\r', /exit again\.\s+form> $/), WARNING);
      // Any other command, and it is told again.
      await type('inspect checked\r');
      assert.match(await type('\x04', /exit again\.\s+form> $/), WARNING);
      // What was typed before is still there with the Up key.
      assert.match(await type('\x1b[A', /inspect checked$/), /inspect checked/);
      await type('\r');
      assert.match(await type('exit\r', /exit again\.\s+form> $/), WARNING);
      await Promise.all([type('\x04', /\n/), ended]);
    });
    assert.equal(printed.split(WARNING).length - 1, 3);

    const saved = await atTerminal(at('form.json'), async (type, ended) => {
      await type('set checked 3\r');
      assert.match(await type(`save --draft ${at('d.json')}\r`), /Draft saved to .*d\.json/);
      await Promise.all([type('exit\r', /exit/), ended]);
    });
    assert.doesNotMatch(saved, WARNING);
    assert.equal((await json(at('d.json'))).draft, true);
  }));
