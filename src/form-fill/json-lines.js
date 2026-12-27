import { createInterface } from 'node:readline';
import { argumentIssues } from './check-command.js';
import { describedCommands } from './described-commands.js';
import { formIssue } from './refusals.js';

/** The commands about the conversation, beside those of the form. */
const HELP = {
  name: 'help',
  description: 'Lists the commands with what they take, or tells about one.',
  arguments: [{ name: 'name', type: 'text', description: "The command's name." }],
};
const EXIT = {
  name: 'exit',
  description:
    'Ends the session, as the end of the input does. The last line says in unsavedChanges whether changes are lost.',
  arguments: [],
};

/** What every answer of `form-commands.js` has, mostly with nothing in it. */
const STANDING = new Set([
  'command',
  'created',
  'changed',
  'removed',
  'shown',
  'hidden',
  'notices',
  'issues',
  'question',
  'row',
]);
const isNothing = (value) => value === null || (Array.isArray(value) && value.length === 0);

/** An answer without its empty parts; what `inspect` was asked for stays, empty or not. */
function shortAnswer({ command, status, problems, last, ...rest }) {
  const parts = {
    command,
    status,
    problems,
    ...rest,
    ...(last === undefined ? {} : { last: last && shortAnswer(last) }),
  };
  return Object.fromEntries(
    Object.entries(parts).filter(([name, value]) => !(STANDING.has(name) && isNothing(value)))
  );
}

/** A line as the command it is, or the issue with it. */
function readLine(line) {
  let command;
  try {
    command = JSON.parse(line);
  } catch (error) {
    return { issue: formIssue('not_json', { reason: error.message }) };
  }
  if (typeof command?.command === 'string') return { command };
  const example = JSON.stringify({ command: HELP.name });
  return { issue: formIssue('no_command', { example }) };
}

/** An answer as its line. */
export const jsonLine = (answer) => `${JSON.stringify(shortAnswer(answer))}\n`;

/**
 * The commands for a script (`--jsonl`, 2026-12-26): one on each line as JSON, with one line back
 * for each, in order. The first line back is the form as it opens; the last one, after `exit` or the
 * end of the input, says whether changes are lost. Ids are the record's own, lengths metres.
 * @param {object} commands `createFormCommands`'
 * @param {{ input: NodeJS.ReadableStream, output: NodeJS.WritableStream }} streams
 * @returns {Promise<boolean>} whether all that was changed is saved
 */
export async function answerJsonLines(commands, { input, output }) {
  const { definitions, open, run, tell, hasUnsavedChanges } = commands;
  const all = [...definitions, HELP, EXIT];
  const say = (answer) => output.write(jsonLine(answer));

  function help(command) {
    const { name } = command;
    const asked = name == null ? all : all.filter((definition) => definition.name === name);
    if (asked.length) return tell(command, 'unchanged', describedCommands(asked));
    const more = { commands: all.map((definition) => definition.name) };
    return tell(command, 'refused', {
      issues: [formIssue('unknown_command', { command: name }, more)],
    });
  }

  say(await open());
  // Only now: lines that come before anyone reads them would be lost.
  const lines = createInterface({ input, crlfDelay: Infinity, terminal: false });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const { command, issue } = readLine(line);
      const own = [HELP, EXIT].find(({ name }) => name === command?.command);
      const issues = issue ? [issue] : own ? argumentIssues(own, command) : [];
      if (issues.length) say(await tell(command, 'refused', { issues }));
      else if (own === EXIT) break;
      else say(await (own ? help(command) : run(command)));
    }
  } finally {
    // The script can leave its end open, which would keep the program waiting.
    lines.close();
  }
  const unsavedChanges = hasUnsavedChanges();
  say(await tell({ command: EXIT.name }, 'unchanged', { unsavedChanges }));
  return !unsavedChanges;
}
