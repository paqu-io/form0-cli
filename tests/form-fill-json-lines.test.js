import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { formFillCommand } from '../src/commands/form-fill.js';
import { FORM_COMMANDS } from '../src/form-fill/definitions.js';
import { describedCommands } from '../src/form-fill/described-commands.js';
import { commandsFor } from '../src/form-fill/plan-definitions.js';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR, surveySchema, surveyWithPlan, surveyWithRooms } from './helpers/form-fill.js';
import { inFolder, readJson, startScript } from './helpers/json-lines.js';

// `form0 form fill --jsonl`: commands and answers as JSON, one on each line.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);

test('a script fills a form in, answers its question, saves it and opens it again', () =>
  inFolder(surveySchema(), async (at) => {
    const script = await startScript(at('form.json'));
    const { status, problems, overview, ...more } = script.opened;
    assert.deepEqual([status, problems, overview.form, more], ['unchanged', 1, 'Survey', {}]);

    assert.deepEqual(await script.ask({ command: 'set', values: { reference: '0012' } }), {
      command: 'set',
      status: 'applied',
      problems: 0,
      changed: [{ kind: 'form', what: [{ field: 'reference', from: null, to: '0012' }] }],
    });
    const asked = await script.ask({ command: 'set', values: { outcome: 'follow_up' } });
    assert.equal(asked.status, 'needs_answer');
    const { id: question, choices } = asked.question;
    const waiting = await script.ask({ command: 'save', to: at('a.json') });
    assert.deepEqual([waiting.status, codes(waiting)], ['needs_answer', ['answer_first']]);
    const note = await script.ask({ command: 'answer', question, choice: choices[1].id });
    assert.equal(note.question.input, true);
    const text = 'the  west wall';
    const answered = await script.ask({ command: 'answer', choice: 'keep', text });
    assert.deepEqual([answered.status, 'question' in answered], ['applied', false]);
    await script.ask({ command: 'set', values: { notes: 'a "b"' } });
    const saved = await script.ask({ command: 'save', to: at('a.json') });
    assert.deepEqual([saved.status, saved.saved], ['applied', at('a.json')]);
    assert.deepEqual(await script.end({ command: 'exit' }), {
      last: { command: 'exit', status: 'unchanged', problems: 0, unsavedChanges: false },
      code: 0,
    });
    assert.equal((await readJson(at('a.json'))).form_values.route, text);

    const again = await startScript(at('form.json'), { open: at('a.json') });
    const { field } = await again.ask({ command: 'inspect', name: 'notes' });
    assert.equal(field.value, 'a "b"');
    assert.equal((await again.end()).code, 0);
  }));

test('rows go by the ids of the record, and what was asked for is there also when empty', () =>
  inFolder(surveyWithRooms(), async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    assert.deepEqual((await ask({ command: 'inspect', name: 'rooms' })).rows.rows, []);
    assert.equal((await ask({ command: 'inspect', what: 'last' })).last, null);
    const values = { room: 'Hall', state: 'good' };
    const { row } = await ask({ command: 'add_row', list: 'rooms', values });
    assert.equal(row.list, 'rooms');
    const closed = await ask({ command: 'save_row' });
    assert.deepEqual([closed.closed.id, 'row' in closed], [row.id, false]);
    const { last } = await ask({ command: 'inspect', what: 'last' });
    assert.deepEqual([last.command, 'hidden' in last], ['save_row', false]);
    await ask({ command: 'set', values: { reference: 'A' } });
    assert.deepEqual((await ask({ command: 'inspect', what: 'problems' })).toFix, []);
    await ask({ command: 'save', to: at('a.json') });
    await end();
    const { survey_rooms: rooms } = (await readJson(at('a.json'))).form_values;
    assert.equal(rooms[0].id, row.id);
  }));

test('a plan is drawn in metres, or in lengths with their unit', () =>
  inFolder(surveyWithPlan(), async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    await ask({ command: 'add_floor', values: FLOOR });
    const rectangle = { x: 0, y: 0, width: 5, height: '420 cm' };
    const { id: room, created } = await ask({ command: 'add_room', rectangle });
    const { element } = await ask({ command: 'inspect', name: room });
    assert.deepEqual([element.width, element.height], [5, 4.2]);
    const { id: wall } = created.find(({ kind }) => kind === 'wall');
    const door = await ask({ command: 'add_door', wall, width: 0.8 });
    // A door has an id for the wall it is seen on, and one of its own.
    for (const id of [door.id, door.created[0].id]) {
      const read = await ask({ command: 'inspect', name: id });
      assert.deepEqual([read.element.kind, read.element.width], ['door', 0.8]);
    }
    await end();
  }));

test("a line that isn't a command is refused, and the next one is read", () =>
  inFolder(surveySchema(), async (at) => {
    const { send, ask, end } = await startScript(at('form.json'));
    const refused = async (line, code) => {
      const answer = await send(line);
      assert.deepEqual([answer.status, answer.problems, codes(answer)], ['refused', 1, [code]]);
      return answer;
    };
    await refused('set reference A', 'not_json');
    for (const line of ['["set","reference","A"]', 'null', '7', '{}', '{"command":["set"]}'])
      await refused(line, 'no_command');
    assert.equal((await refused('{"command":"nope"}', 'unknown_command')).command, 'nope');
    await refused('{"command":"exit","now":true}', 'unknown_argument');
    await refused('{"command":"help","name":"nope"}', 'unknown_command');
    await refused('{"command":"help","name":7}', 'invalid_argument');
    // Empty lines are passed over, and a line can end as in Windows.
    const answer = await send('\n  \n{"command":"set","values":{"reference":"A"}}\r');
    assert.equal(answer.status, 'applied');
    assert.equal((await ask({ command: 'save', to: at('a.json') })).status, 'applied');
    assert.equal((await end()).code, 0);
  }));

test('the last line says whether changes are lost, and so does the exit code', () =>
  inFolder(surveySchema(), async (at) => {
    for (const command of [null, { command: 'exit' }]) {
      const { ask, end } = await startScript(at('form.json'));
      await ask({ command: 'set', values: { checked: 3 } });
      const { last, code } = await end(command);
      assert.deepEqual([last.command, last.unsavedChanges, code], ['exit', true, 1]);
    }
    const draft = await startScript(at('form.json'));
    await draft.ask({ command: 'set', values: { checked: 3 } });
    await draft.ask({ command: 'save', to: at('draft.json'), draft: true });
    const { last, code } = await draft.end();
    assert.deepEqual([last.problems, last.unsavedChanges, code], [1, false, 0]);
  }));

test("a form that can't be opened says why on its only line", () =>
  inFolder(surveySchema(), async (at) => {
    const answerTo = async (schema, options) => {
      const lines = [];
      const output = { write: (line) => lines.push(JSON.parse(line)) };
      await formFillCommand(schema, { ...options, jsonl: true, output });
      assert.deepEqual([lines.length, lines[0].status, process.exitCode], [1, 'refused', 1]);
      process.exitCode = 0;
      return codes(lines[0]);
    };
    assert.deepEqual(await answerTo(at('none.json')), ['cannot_start']);
    assert.deepEqual(await answerTo(at('form.json'), { open: at('none.json') }), ['cannot_open']);
  }));

test('help gives every command as data, with what it takes and how that is written', () =>
  inFolder(surveyWithPlan(), async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    const { status, commands, types } = await ask({ command: 'help' });
    assert.equal(status, 'unchanged');
    const names = commands.map(({ name }) => name);
    assert.deepEqual(names.slice(-2), ['help', 'exit']);
    for (const name of ['set', 'add_row', 'save', 'add_room', 'undo']) assert(names.includes(name));
    for (const { arguments: takes } of commands)
      for (const { type } of takes) assert(types[type], type);
    const one = await ask({ command: 'help', name: 'save' });
    assert.deepEqual(
      one.commands.map(({ name }) => name),
      ['save']
    );
    assert.deepEqual(Object.keys(one.types), ['text', 'yesNo']);
    await end();
  }));

test('every command and all it takes is described, without what is only about typing', () => {
  const shown = ['name', 'type', 'description', 'required', 'choices', 'words', 'min', 'above'];
  for (const definitions of [FORM_COMMANDS, commandsFor({})])
    for (const { name, description, arguments: takes } of describedCommands(definitions).commands) {
      assert(description, name);
      for (const argument of takes) {
        assert(argument.description, `${name} ${argument.name}`);
        for (const key of Object.keys(argument)) assert(shown.includes(key), key);
      }
    }
});

const PATIENCE = { timeout: 20_000 };
test('the program writes only JSON, and ends at exit though its input stays open', PATIENCE, () =>
  inFolder(surveySchema(), async (at) => {
    const form0 = fileURLToPath(new URL('../bin/form0.js', import.meta.url));
    const child = spawn(
      process.execPath,
      [form0, 'form', 'fill', at('form.json'), '--jsonl'],
      PATIENCE
    );
    let printed = '';
    child.stdout.on('data', (text) => (printed += text));
    // An event whose code fails, which the engine also logs.
    child.stdin.write('{"command":"set","values":{"broken":"A"}}\n{"command":"exit"}\n');
    const [code] = await once(child, 'close');
    const answers = printed.trimEnd().split('\n').map(JSON.parse);
    assert.deepEqual([answers.length, codes(answers[1]), code], [3, ['form_failed'], 1]);
  })
);
