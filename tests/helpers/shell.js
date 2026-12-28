import { stripVTControlCharacters } from 'node:util';
import fs from 'fs-extra';
import { CommandHandler } from '../../src/commands/interactive/command-handler.js';
import { FillManager } from '../../src/commands/interactive/managers/fill-manager.js';
import { SchemaEditor } from '../../src/commands/interactive/managers/schema-editor.js';
import { ShellCore } from '../../src/commands/interactive/shell-core.js';

/** An AI mode that only turns itself on, and off with the first line. */
const switchOnly = (shell) => ({
  isActive: () => shell.aiMode,
  enter: async () => shell.setAIMode(true),
  handleCommand: async () => shell.setAIMode(false),
});

/**
 * A shell with a form loaded, without a terminal.
 * @param {object | null} schema
 * @param {(shell: ShellCore, schemaManager: object) => object} [aiMode] makes its AI mode
 */
export function shellWith(schema, aiMode = switchOnly) {
  const schemaManager = {
    schema,
    getCurrentSchema: () => schemaManager.schema,
    getCurrentSchemaPath: () => null,
    loadSchema: async (file) => void (schemaManager.schema = await fs.readJson(file)),
  };
  const shell = new ShellCore(schemaManager, {}, { cleanup() {} });
  shell.serverManager = { isServerRunning: () => false };
  shell.fillManager = new FillManager(schemaManager, shell);
  shell.schemaEditor = new SchemaEditor(schemaManager, {}, {}, {}, shell);
  shell.aiManager = aiMode(shell, schemaManager);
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
  return { shell, schemaManager, prompt };
}

/** What the shell prints while these lines are given, each without waiting for the one before. */
export async function typed(shell, ...lines) {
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
