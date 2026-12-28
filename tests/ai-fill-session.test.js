import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { FormFillSession } from '../src/ai/fill-session.js';
import { openTypedForm } from '../src/form-fill/typed-form.js';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR, surveySchema, surveyWithPlan } from './helpers/form-fill.js';
import { scriptModel, writeModelFiles } from './helpers/scripted-model.js';

// An AI fills in a form: a script for the model, and Pi's own loop (2026-12-27).

setLocale('en');

async function conversationOn(t, schema, turns, { ask = async () => ({ choice: 'cancel' }) } = {}) {
  const storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'form0-ai-fill-'));
  await writeModelFiles(storageRoot);
  const form = await openTypedForm(structuredClone(schema));
  await form.start();
  await form.run('set reference SECRET-ANSWER');
  const lines = [];
  const conversation = new FormFillSession({
    authored: schema,
    form,
    storageRoot,
    ask,
    confirm: async () => true,
    show: ({ line }) => lines.push(line),
  });
  t.after(async () => {
    await conversation.dispose();
    form.dispose();
    await fs.remove(storageRoot);
  });
  await conversation.initialize();
  const sent = turns && (await scriptModel(conversation, turns));
  return { conversation, form, sent, lines, storageRoot };
}
/** What the tool said, each as data, or the text of what Pi itself turned down. */
const results = ({ messages }) =>
  messages
    .filter(({ role }) => role === 'toolResult')
    .map(({ content: [{ text }] }) =>
      text.startsWith('{') ? JSON.parse(text) : { refusedByPi: text }
    );

test('a request becomes commands on the open form, in order, and a reply', async (t) => {
  const { conversation, form, sent, lines } = await conversationOn(t, surveyWithPlan(), [
    [{ command: 'add_floor', values: FLOOR }],
    // Two at once: the second needs what the first made.
    [
      { command: 'add_room', rectangle: { x: 0, y: 0, width: 5, height: '4 m' } },
      { command: 'set', element: '#2', values: { room_elevation: 0.1 } },
      { command: 'save' },
    ],
    [{ command: 'set', values: { checked: 2, safe: 'yes', notes: 'x' } }],
    'A room of 5 by 4 m.',
  ]);
  assert.equal(await conversation.prompt('Draw a room of 5 by 4'), 'A room of 5 by 4 m.');
  assert.deepEqual(lines.slice(0, 3), [
    lines[0],
    'add room --rectangle 0 0 5 4',
    'set #2 room_elevation=0.1',
  ]);
  const answers = results(sent.at(-1));
  assert.deepEqual(
    answers.map(({ status }) => status),
    ['applied', 'applied', 'applied', undefined, 'applied']
  );
  // `save` isn't among the commands it has.
  assert.match(answers[3].refusedByPi, /Validation failed[^]*command/);
  // The others are answered; `notes` is hidden.
  assert.equal(answers[4].issues[0].code, 'hidden_field');
  const { answer } = await form.give({ command: 'inspect', what: 'plan' });
  assert.equal(answer.plan.rooms[0].area, 20);
  assert.equal(form.commands.hasUnsavedChanges(), true);
});

test('the model has one tool, the questions of the form and no answer it did not read', async (t) => {
  const turns = [[{ command: 'inspect', name: 'reference' }], 'It is there.'];
  const { conversation, sent } = await conversationOn(t, surveySchema(), turns);
  await conversation.prompt('What is the reference?');
  const declared = sent[0].messages.flatMap(({ toolsAdded = [] }) => toolsAdded);
  assert.deepEqual(
    declared.map(({ name }) => name),
    ['form0_record_execute']
  );
  const first = JSON.stringify(sent[0]);
  assert.match(first, /follow_up/);
  assert.doesNotMatch(first, /SECRET-ANSWER/);
  assert.match(JSON.stringify(sent[1]), /SECRET-ANSWER/);
});

test('nothing of the conversation is kept on disk', async (t) => {
  const turns = [[{ command: 'inspect' }], 'Read.'];
  const { conversation, storageRoot } = await conversationOn(t, surveySchema(), turns);
  await conversation.prompt('MY-REQUEST');
  await conversation.dispose();
  const files = (await fs.readdir(storageRoot, { recursive: true, withFileTypes: true })).filter(
    (entry) => entry.isFile()
  );
  assert.ok(files.length > 0);
  for (const { parentPath, name } of files) {
    const text = await fs.readFile(path.join(parentPath, name), 'utf8');
    assert.doesNotMatch(text, /MY-REQUEST|SECRET-ANSWER/, name);
  }
  assert.ok(!(await fs.pathExists(path.join(storageRoot, 'sessions'))));
});

test('a form that refuses the cloud sends nothing to a cloud model', async (t) => {
  const schema = surveySchema();
  schema.form.elements[0].ai = { allowCloud: false };
  const { conversation } = await conversationOn(t, schema);
  const [model] = conversation.modelRuntime.getModels('openai');
  await assert.rejects(conversation.selectModel(`openai/${model.id}`), /Cloud AI is disabled/);
  conversation.model = model;
  await assert.rejects(conversation.prompt('Fill it in'), /Cloud AI is disabled|requires about/);
});

test('stopped while a question is open, the AI does no more and the question stays', async (t) => {
  const turns = [
    [
      { command: 'set', values: { outcome: 'follow_up' } },
      { command: 'set', values: { checked: 3 } },
    ],
    'Never said.',
  ];
  let conversation;
  const ask = (_question, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('stopped')));
      void conversation.abort();
    });
  const opened = await conversationOn(t, surveySchema(), turns, { ask });
  ({ conversation } = opened);
  await conversation.prompt('It needs a follow up').catch(() => {});
  const { form, sent } = opened;
  assert.equal(sent.length, 1);
  assert.equal(form.commands.question().message, 'Where?');
  const { answer } = await form.give({ command: 'inspect', name: 'checked' });
  assert.equal(answer.field.value, null);
});
