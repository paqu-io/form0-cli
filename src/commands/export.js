import { Command, CommanderError } from 'commander';
import { registerBotExport } from './export-bot.js';
import { registerIfcExport } from './export-ifc.js';

export function createExportCommand({ interactive = false } = {}) {
  const command = new Command('export').description('Export form0 data to exchange formats');
  if (interactive) command.exitOverride();
  registerIfcExport(command, interactive);
  registerBotExport(command, interactive);
  return command;
}

export async function runInteractiveExport(input) {
  const tokens = input.match(/(?:[^\s'"]+|"[^"]*"|'[^']*')+|['"]/g) ?? [];
  if (tokens.some((token) => token === '"' || token === "'")) {
    throw new Error('Close the quote around the export argument.');
  }
  const args = tokens.map((token) =>
    token.replace(/"([^"]*)"|'([^']*)'/g, (_, double, single) => double ?? single)
  );
  try {
    await createExportCommand({ interactive: true }).parseAsync(args, { from: 'user' });
  } catch (error) {
    // Commander has already printed the error or help text.
    if (!(error instanceof CommanderError)) throw error;
  }
}
