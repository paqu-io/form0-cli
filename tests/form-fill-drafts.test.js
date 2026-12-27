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
    assert.equal(await code(files.place({ draft: true })), 'finished_record');
    assert.equal(await code(files.place({ to: at('a.json'), draft: true })), 'finished_record');
    assert.equal(await files.place(), at('a.json'));
    await files.write(draft, await files.place({ to: at('b.json'), draft: true }));
    assert.equal(await files.place({ draft: true }), at('b.json'));
    assert.equal(await code(files.place({ to: at('a.json') })), 'file_exists');
    await files.write(finished, await files.place());
    assert.equal(await code(files.place({ draft: true })), 'finished_record');

    // As the browser keeps one.
    const raw = { raw_values: { reference: 'A' }, repeatable: {} };
    await writeFile(at('raw.json'), JSON.stringify(raw));
    const read = await readRecordFile(at('raw.json'), { id: 'survey-1' });
    const own = createRecordFiles(at('raw.json'), read);
    assert.equal(await own.place({ draft: true }), at('raw.json'));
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
