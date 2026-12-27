import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { createRecordFiles, readRecordFile } from '../src/form-fill/record-file.js';
import { setLocale } from '../src/utils/i18n.js';
import { surveySchema, surveyWithRooms } from './helpers/form-fill.js';

// `form0 form fill` from the first line to the file it leaves.

setLocale('en');
async function inFolder(work) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-form-fill-'));
  try {
    await writeFile(path.join(folder, 'form.json'), JSON.stringify(surveySchema()));
    await work((name) => path.join(folder, name), folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
async function typed(schema, lines, options = {}) {
  let printed = '';
  const output = new Writable({
    write(chunk, _encoding, done) {
      printed += chunk;
      done();
    },
  });
  const input = Readable.from([lines.map((line) => `${line}\n`).join('')]);
  await formFillCommand(schema, { ...options, input, output });
  return stripVTControlCharacters(printed);
}
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const code = (promise) =>
  promise.then(
    () => null,
    ({ issues }) => issues?.[0].code
  );

test('a form is filled in, saved, opened again and saved to the same file', () =>
  inFolder(async (at, folder) => {
    const printed = await typed(at('form.json'), [
      'set outcome follow_up',
      'answer note',
      'answer keep the  west wall',
      `save ${at('a.json')}`,
      'set reference=0012 notes="a b"',
      `save ${at('a.json')}`,
      'help set',
      'preview',
      'p',
      'exit',
      'set reference never',
    ]);
    assert.match(printed, /outcome: none → follow_up/);
    assert.match(printed, /Now visible: later \(2 fields\)/);
    assert.match(printed, /answer site +On site/);
    assert.match(printed, /! reference is required\. {2}Reference/);
    assert.match(printed, /Saved to .*a\.json/);
    assert.match(printed, /set <field> <value>/);
    // Every field with its type, those not asked now too.
    assert.equal(printed.match(/└─ TextField route \[route\]/g).length, 2);
    assert.doesNotMatch(printed, /EVENT HANDLER|never|weren't saved/);
    const first = await json(at('a.json'));
    assert.equal(first.form_values.reference, '0012');
    assert.equal(first.form_values.route, 'the  west wall');

    await typed(at('form.json'), ['set checked 7', 'save'], { open: at('a.json') });
    const second = await json(at('a.json'));
    assert.deepEqual([second.id, second.form_values.checked], [first.id, 7]);
    assert.deepEqual((await readdir(folder)).sort(), ['a.json', 'form.json']);
  }));

test('rows are typed by their short id, and the prompt says which one is open', () =>
  inFolder(async (at) => {
    await writeFile(at('form.json'), JSON.stringify(surveyWithRooms()));
    const printed = await typed(at('form.json'), [
      'add row rooms room="Living room" state=good',
      'add row cracks',
      'set width 2.5',
      'save row',
      'save row',
      'inspect rooms',
      'open #2',
      'remove #1',
      'set reference A',
      `save ${at('a.json')}`,
    ]);
    assert.match(printed, /Added: rooms #1/);
    assert.match(printed, /rooms #1 \/ cracks #2> set width 2\.5\n/);
    assert.match(printed, /cracks #2 is in rooms #1 now, which is still open/);
    assert.match(printed, /rooms #1 is in the form now/);
    assert.match(printed, /\n {4}#1 {2}Living room, 1, good\n/);
    assert.match(printed, /open that one first\. {2}#1/);
    assert.match(printed, /Removed: rooms #1 {2}\(Living room, 1, good\)/);
    assert.deepEqual((await json(at('a.json'))).form_values.survey_rooms, []);
  }));

test('no other file is written over', () =>
  inFolder(async (at) => {
    await writeFile(at('b.json'), 'mine');
    const printed = await typed(at('form.json'), ['set reference A', `save ${at('b.json')}`]);
    assert.match(printed, /b\.json already exists/);
    assert.match(printed, /The last changes weren't saved\.\n$/);
    assert.equal(await readFile(at('b.json'), 'utf8'), 'mine');
    assert.equal(await code(createRecordFiles().place()), 'no_file');
    const files = createRecordFiles();
    assert.equal(await code(files.write({}, at('none/c.json'))), 'cannot_write');
    assert.equal(await code(files.place()), 'no_file');
  }));

test("a file that isn't a record of this form isn't opened", () =>
  inFolder(async (at) => {
    const form = { id: 'survey-1' };
    await writeFile(at('other.json'), JSON.stringify({ form_id: 'x', form_values: {} }));
    assert.equal(await code(readRecordFile(at('form.json'), form)), 'not_a_record');
    assert.equal(await code(readRecordFile(at('none.json'), form)), 'cannot_open');
    assert.equal(await code(readRecordFile(at('other.json'), form)), 'other_form');
    assert.equal(await typed(at('form.json'), [], { open: at('other.json') }), '');
    assert.equal(process.exitCode, 1);
    process.exitCode = 0;
  }));
