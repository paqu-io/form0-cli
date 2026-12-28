import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { CommandHandler } from '../src/commands/interactive/command-handler.js';
import { FillManager } from '../src/commands/interactive/managers/fill-manager.js';
import { SchemaEditor } from '../src/commands/interactive/managers/schema-editor.js';
import { ShellCore } from '../src/commands/interactive/shell-core.js';
import { setLocale } from '../src/utils/i18n.js';
import { surveySchema, surveyWithRooms } from './helpers/form-fill.js';

// `fill [record]` in the shell, and the prompts that say what one works on (2026-12-27).

setLocale('en');

/** A shell with a form loaded, and all it prints. */
function shellWith(schema) {
  const schemaManager = { getCurrentSchema: () => schema };
  const shell = new ShellCore(schemaManager, {}, { cleanup() {} });
  shell.serverManager = { isServerRunning: () => false };
  shell.fillManager = new FillManager(schemaManager, shell);
  shell.schemaEditor = new SchemaEditor(schemaManager, {}, {}, {}, shell);
  shell.aiManager = {
    isActive: () => shell.aiMode,
    enter: async () => shell.setAIMode(true),
    handleCommand: async () => shell.setAIMode(false),
  };
  shell.commandHandler = new CommandHandler(
    schemaManager,
    {},
    {},
    shell.serverManager,
    {},
    shell,
    shell.schemaEditor,
    shell.aiManager,
    shell.fillManager
  );
  const prompt = () => stripVTControlCharacters(shell.getPromptString());
  return { shell, prompt };
}

/** What the shell prints while these lines are given, each without waiting for the one before. */
async function typed(shell, ...lines) {
  const printed = [];
  const { log } = console;
  console.log = (line = '') => printed.push(stripVTControlCharacters(String(line)));
  try {
    await Promise.all(lines.map((line) => shell.commandHandler.handleCommand(line)));
  } finally {
    console.log = log;
  }
  return printed.join('\n');
}

test('the prompt says what one works on, then that the AI does', () => {
  const { shell, prompt } = shellWith(surveySchema());
  assert.equal(prompt(), 'form0> ');
  shell.setSchemaMode(true);
  assert.equal(prompt(), 'form0(schema)> ');
  shell.setAIMode(true);
  assert.equal(prompt(), 'form0(schema,ai)> ');
  shell.setAIBusy(true);
  shell.serverManager = { isServerRunning: () => true };
  assert.equal(prompt(), 'form0(server,schema,ai,busy)> ');
});

test('ai typed in the schema editor turns the AI on there, and leaving it goes back', async () => {
  const { shell, prompt } = shellWith(surveySchema());
  await typed(shell, 'schema edit');
  await typed(shell, 'ai');
  assert.equal(prompt(), 'form0(schema,ai)> ');
  await typed(shell, '/exit');
  assert.equal(prompt(), 'form0(schema)> ');
  await typed(shell, 'q');
  assert.equal(prompt(), 'form0> ');
});

test('a form is filled in with a row, the prompt saying which is open', async () => {
  const { shell, prompt } = shellWith(surveyWithRooms());
  const opened = await typed(shell, 'fill');
  assert.match(opened, /Filling in Survey\./);
  assert.equal(prompt(), 'form0(fill)> ');
  assert.match(await typed(shell, 'set reference A1'), /reference: .* → A1/);
  await typed(shell, 'add row rooms room=Hall');
  assert.equal(prompt(), 'form0(fill) rooms #1> ');
  await typed(shell, 'save row');
  assert.equal(prompt(), 'form0(fill)> ');
  assert.deepEqual(shell.complete('insp')[0], ['inspect ']);
  assert.match(await typed(shell, 'help'), /add row/);
});

test('leaving with changes that are not saved is told once', async () => {
  const { shell, prompt } = shellWith(surveySchema());
  await typed(shell, 'fill');
  await typed(shell, 'set reference A1');
  assert.match(await typed(shell, 'exit'), /changes that aren't saved/);
  assert.equal(prompt(), 'form0(fill)> ');
  await typed(shell, 'inspect');
  assert.match(await typed(shell, 'q'), /changes that aren't saved/);
  assert.match(await typed(shell, 'exit'), /Left the form/);
  assert.equal(prompt(), 'form0> ');
});

test('lines pasted at once are taken in order, from fill to the shell again', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-shell-fill-'));
  try {
    const file = path.join(folder, 'draft.json');
    const { shell, prompt } = shellWith(surveySchema());
    const lines = ['fill', 'set reference A1', `save --draft ${file}`, 'exit', `fill ${file}`];
    const printed = await typed(shell, ...lines);
    assert.doesNotMatch(printed, /Unknown command|aren't saved/);
    assert.equal(prompt(), 'form0(fill)> ');
    assert.match(await typed(shell, 'inspect reference'), /A1/);
    assert.equal(JSON.parse(await readFile(file, 'utf8')).draft, true);
    assert.match(await typed(shell, 'exit'), /Left the form/);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});

test('without a form, or with a record that is not one, the shell stays as it was', async () => {
  const none = shellWith(null);
  assert.match(await typed(none.shell, 'fill'), /No schema loaded/);
  assert.equal(none.prompt(), 'form0> ');
  const { shell, prompt } = shellWith(surveySchema());
  assert.match(
    await typed(shell, 'fill nowhere.json', 'nonsense'),
    /can't be filled in[^]*nonsense/
  );
  assert.equal(prompt(), 'form0> ');
});

test('the form of the shell is left as its author wrote it', async () => {
  const schema = surveyWithRooms();
  const before = structuredClone(schema);
  const { shell } = shellWith(schema);
  await typed(shell, 'fill');
  await typed(shell, 'set reference A1');
  shell.fillManager.close();
  assert.deepEqual(schema, before);
});
