import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { Form0PiSession } from '../src/ai/pi-session.js';
import { AIManager } from '../src/commands/interactive/managers/ai-manager.js';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR, surveySchema, surveyWithDefects, surveyWithRooms } from './helpers/form-fill.js';
import { scriptModel, writeModelFiles } from './helpers/scripted-model.js';
import { shellWith, typed } from './helpers/shell.js';

// Filling in a form in the shell's AI mode (2026-12-27): the real shell and Pi, a script for the model.

setLocale('en');

/** A shell in a folder of its own; `answers`: what the person types when asked, in order. */
async function shellIn(t, schema) {
  const storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'form0-ai-mode-'));
  await writeModelFiles(storageRoot);
  const asked = [];
  const answers = [];
  const presentation = {
    write: (text) => console.log(text),
    writeLines: (lines) => lines.forEach((line) => console.log(line)),
    prompt: async ({ message }) => {
      asked.push(message.trim());
      assert.ok(answers.length > 0, `Nothing to answer: ${message}`);
      return answers.shift();
    },
  };
  const opened = shellWith(
    schema,
    (shell, schemaManager) =>
      new AIManager(
        schemaManager,
        { resetEngine() {} },
        { updateDevServerSchema() {}, previewSchema() {} },
        null,
        shell,
        {
          presentation,
          sessionFactory: (input) => new Form0PiSession({ ...input, storageRoot }),
        }
      )
  );
  const { shell } = opened;
  const ai = shell.aiManager;
  t.after(async () => {
    await ai.dispose();
    shell.fillManager.close();
    await fs.remove(storageRoot);
  });
  return {
    ...opened,
    ai,
    asked,
    answers,
    folder: storageRoot,
    type: (...lines) => typed(shell, ...lines),
    /** Selects a cloud model, before anything is filled in. */
    async select() {
      const model = ai.agent.modelRuntime
        .getModels('openai')
        .find(({ contextWindow }) => contextWindow >= 100_000);
      await ai.agent.selectModel(`openai/${model.id}`);
      return model;
    },
  };
}

test('/fill opens a record beside the schema, with consent asked once for a provider', async (t) => {
  const { ai, asked, answers, prompt, type, select } = await shellIn(t, surveySchema());
  await type('ai');
  await select();
  assert.equal(prompt(), 'form0(schema,ai)> ');

  answers.push('n');
  assert.match(await type('/fill'), /Filling in Survey[^]*Nothing is sent/);
  assert.match(asked[0], /^Send the form's questions, and the answers .* to openai/);
  assert.equal(prompt(), 'form0(fill,ai)> ');
  const sent = await scriptModel(ai.agent, [
    [{ command: 'set', values: { reference: 'A1' } }],
    'Reference A1.',
  ]);

  // Refused: the typed commands work, and a request asks again.
  assert.match(await type('/set checked 3'), /checked: none → 3/);
  answers.push('');
  await type('The reference is A1');
  assert.equal(sent.length, 0);
  answers.push('y');
  const printed = await type('The reference is A1');
  assert.match(
    printed,
    /set reference=A1\n[^]*reference: none → A1[^]*Reference A1\.[^]*Not saved yet/
  );
  assert.equal(asked.length, 3);

  // The record stays open under the schema, and so does the consent.
  assert.match(await type('/schema'), /The record stays open/);
  assert.equal(prompt(), 'form0(schema,ai)> ');
  assert.notEqual(ai.agent.constructor.name, 'FormFillSession');
  await type('/fill');
  assert.equal(prompt(), 'form0(fill,ai)> ');
  assert.match(await type('/inspect reference'), /A1/);
  assert.equal(asked.length, 3);
});

test('only the person saves, and each command goes with what one works on', async (t) => {
  const { ai, answers, folder, type, select } = await shellIn(t, surveySchema());
  await type('ai');
  await select();
  assert.match(await type('/save x.json'), /\/save is about a record/);
  answers.push('y');
  await type('/fill');
  assert.match(await type('/apply'), /\/apply is about the schema/);
  await scriptModel(ai.agent, [
    [{ command: 'save', to: path.join(folder, 'never.json') }],
    [{ command: 'set', values: { reference: 'A1' } }],
    'Done.',
  ]);
  await type('Fill it in and save');
  assert.ok(!(await fs.pathExists(path.join(folder, 'never.json'))));
  const file = path.join(folder, 'record.json');
  assert.match(await type(`/save ${file}`), /[Ss]aved/);
  assert.equal((await fs.readJson(file)).form_values.reference, 'A1');
  assert.match(await type('/status'), /no unsaved changes[^]*only in memory/);
  assert.match(await type('/privacy'), /Never sent: photos/);
  assert.match(await type('/help'), /\/schema[^]*add row|\/schema[^]*set/);
  assert.match(await type('/help set'), /set/);
});

test("the form's question goes to the person, who can read the form meanwhile", async (t) => {
  const { ai, asked, answers, type, select } = await shellIn(t, surveySchema());
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  const sent = await scriptModel(ai.agent, [
    [{ command: 'set', values: { outcome: 'follow_up' } }],
    'With a note, then.',
  ]);
  answers.push('/inspect outcome', 'nowhere', 'answer note', 'keep', 'keep by the door');
  await type('It needs a follow-up');
  assert.deepEqual(
    asked.slice(1).map((message) => message.split(' [')[0]),
    ['Review. Where?', 'Review. Where?', 'Review. Where?', 'Note. Which?', 'Note. Which?']
  );
  assert.match(await type('/inspect route'), /by the door/);
  assert.match(JSON.stringify(sent[1]), /by the door/);
});

test('/cancel at a question stops the AI, and the question stays', async (t) => {
  const { ai, answers, prompt, type, select } = await shellIn(t, surveySchema());
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  const sent = await scriptModel(ai.agent, [
    [
      { command: 'set', values: { outcome: 'follow_up' } },
      { command: 'set', values: { checked: 1 } },
    ],
    'Never said.',
  ]);
  answers.push('/cancel');
  assert.match(await type('It needs a follow-up'), /Request cancelled/);
  assert.equal(sent.length, 1);
  assert.equal(ai.isBusy(), false);
  assert.equal(prompt(), 'form0(fill,ai)> ');
  assert.match(await type('/set checked 2'), /Where\?/);
  assert.match(await type('/answer site'), /route: none → site/);
  assert.match(await type('/inspect checked'), /none/);
});

test('a row the AI removes is asked about, with what it says', async (t) => {
  const { ai, asked, answers, type, select } = await shellIn(t, surveyWithRooms());
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  await type('/add row rooms room=Hall');
  await type('/save row');
  await scriptModel(ai.agent, [
    [{ command: 'remove_row', row: '#1' }],
    'Kept.',
    [{ command: 'remove_row', row: '#1' }],
    'Gone.',
  ]);
  answers.push('n');
  assert.match(await type('Remove the hall'), /The person chose to keep it/);
  assert.match(asked.at(-1), /^Remove rooms #1 \(Hall, 1\)\? Nothing brings it back/);
  answers.push('yes');
  await type('Yes, remove it');
  assert.match(await type('/inspect rooms'), /no rows/i);
});

test('ai typed while filling goes on with the record, and /exit gives it back', async (t) => {
  const { ai, answers, prompt, type } = await shellIn(t, surveySchema());
  await type('fill');
  await type('set reference A1');
  answers.push('y');
  assert.match(await type('ai'), /Filling in the form with AI/);
  assert.equal(prompt(), 'form0(fill,ai)> ');
  assert.match(await type('/inspect reference'), /A1/);
  await type('/exit');
  assert.equal(ai.isActive(), false);
  assert.equal(prompt(), 'form0(fill)> ');
  assert.match(await type('inspect reference'), /A1/);
  assert.deepEqual(answers, []);
});

test('a record that is not saved is asked about before it is closed', async (t) => {
  const { asked, answers, prompt, type } = await shellIn(t, surveySchema());
  await type('ai');
  answers.push('y');
  await type('/fill');
  await type('/set reference A1');
  answers.push('n');
  assert.match(await type('/exit'), /Exit cancelled; the record stays open/);
  answers.push('n');
  await type('/fill new');
  assert.match(await type('/inspect reference'), /A1/);
  answers.push('y');
  await type('/fill new');
  assert.match(await type('/inspect reference'), /none/);
  await type('/exit');
  assert.equal(prompt(), 'form0> ');
  assert.equal(asked.length, 4);
});

test('a form that refuses the cloud is filled in without it', async (t) => {
  const schema = surveySchema();
  const { asked, type, select, ai } = await shellIn(t, schema);
  await type('ai');
  await select();
  schema.form.ai = { allowCloud: false };
  assert.match(await type('/fill'), /does not allow a cloud model/);
  assert.match(await type('/set reference A1'), /none → A1/);
  const sent = [];
  ai.agent.session.agent.streamFunction = () => sent.push(1);
  assert.match(await type('Fill in the rest'), /Cloud AI is disabled/);
  assert.deepEqual([asked, sent], [[], []]);
});

test('without a form that is saved there is nothing to fill in', async (t) => {
  const { prompt, type } = await shellIn(t, null);
  await type('ai');
  assert.match(await type('/fill'), /no form to fill in yet/);
  assert.equal(prompt(), 'form0(schema,ai)> ');
});

test('/undo takes back all that a request drew, and lists the answers that stay', async (t) => {
  const { ai, answers, type, select } = await shellIn(t, surveyWithDefects());
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  const rectangle = { x: 0, y: 0, width: 5, height: 4 };
  const sent = await scriptModel(ai.agent, [
    [
      { command: 'add_floor', values: FLOOR },
      { command: 'add_room', rectangle },
    ],
    'Drawn.',
    [
      { command: 'set', values: { reference: 'A1', checked: 2 } },
      { command: 'add_room', rectangle: { ...rectangle, x: 8 } },
      { command: 'add_row', list: 'defects', element: '#2', values: { defect_note: 'damp' } },
    ],
    [
      { command: 'move', element: '#7', by: { x: 1, y: 0 } },
      {
        command: 'add_row',
        list: 'defects',
        element: '#7',
        values: { defect_note: 'gone with it' },
      },
    ],
    'A second room.',
    'Seen.',
  ]);
  const plan = async () => {
    const { full } = await ai.shell.fillManager.form.give({ command: 'inspect', what: 'plan' });
    return JSON.stringify(full.plan?.rooms ?? null);
  };
  await type('Draw a room');
  const one = await plan();
  await type('Another one beside it, and the reference is A1');
  const two = await plan();
  await type('/set #2 room_elevation 0.2');

  // The typed command by itself, then the request.
  assert.doesNotMatch(await type('/undo'), /all that the request drew/);
  assert.equal(await plan(), two);
  const undone = await type('/undo');
  assert.match(undone, /Taken back, all that the request drew: move, add room/);
  assert.match(undone, /Removed: room #7/);
  const [, stays] = undone.split('Its answers stay:\n');
  assert.deepEqual(
    stays.split('\n').map((line) => line.trim()),
    [stays.match(/defects #\d+/)[0], 'reference: none → A1', 'checked: none → 2']
  );
  assert.equal(await plan(), one);
  assert.match(await type('/inspect reference'), /A1/);

  assert.match(await type('/redo'), /Drawn again, all that the request drew: add room, move/);
  assert.equal(await plan(), two);
  await type('/undo');
  await type('/undo');
  assert.equal(await plan(), 'null');
  assert.match(await type('/undo'), /othing/);

  // The AI is told that something changed, not what.
  await type('What now?');
  assert.match(JSON.stringify(sent.at(-1).messages.at(-1)), /The person used: set, undo, redo\./);
});
