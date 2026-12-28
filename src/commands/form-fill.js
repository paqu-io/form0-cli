import { createInterface } from 'node:readline';
import fs from 'fs-extra';
import { answerJsonLines, jsonLine } from '../form-fill/json-lines.js';
import { openForm } from '../form-fill/open-form.js';
import { silenceLogs } from '../form-fill/quiet.js';
import { openTypedForm } from '../form-fill/typed-form.js';
import { t } from '../utils/i18n.js';
import { colors } from '../utils/theme.js';

/**
 * `form0 form fill <schema>`: fills a form in by typed commands, one line at a time, each with its
 * answer. Lines can also be piped in. For a script, `jsonl`: commands and answers as JSON, one on
 * each line; the exit code is then 1 when changes are lost, as when the form can't open.
 * @param {string} schemaPath
 * @param {{ open?: string, jsonl?: boolean, input?: NodeJS.ReadableStream,
 *   output?: NodeJS.WritableStream }} [options] `open`: a saved record or draft to go on with
 */
export async function formFillCommand(schemaPath, options = {}) {
  const {
    jsonl = false,
    open: recordPath,
    input = process.stdin,
    output = process.stdout,
  } = options;
  const restoreLogs = silenceLogs();
  let opened;
  try {
    const authored = await fs.readJson(schemaPath);
    // A script has no short ids: the plan's drawings number what is in them.
    opened = jsonl
      ? await openForm(authored, { recordPath })
      : // As wide as the terminal is then.
        await openTypedForm(authored, { recordPath, columns: () => output.columns });
  } catch (error) {
    restoreLogs();
    const { message, issues = [{ code: 'cannot_start', message }] } = error;
    if (jsonl) output.write(jsonLine({ status: 'refused', issues }));
    console.error(colors.error(t('formFill.cannotStart', { message })));
    process.exitCode = 1;
    return;
  }
  try {
    if (!jsonl) await converse(opened, { input, output });
    else if (!(await answerJsonLines(opened.commands, { input, output }))) process.exitCode = 1;
  } finally {
    (opened.session ?? opened).dispose();
    restoreLogs();
  }
}

/** Reads lines, and shows what each one did, until one of them, or what ends them, leaves the form. */
async function converse(form, { input, output }) {
  const { hasUnsavedChanges } = form.commands;
  const say = (text) => output.write(`${text}\n`);
  /** Says which row is open: `rooms #1 / cracks #4> `. */
  const promptNow = () => `${form.openRows() || t('formFill.prompt')}> `;

  /** Whether to leave. A person with unsaved changes is told once; piped lines have just ended. */
  const leaves = () => {
    if (input.isTTY) {
      const isTold = form.tellsUnsaved();
      if (isTold) say(colors.warning(t('formFill.unsaved')));
      return !isTold;
    }
    if (hasUnsavedChanges()) say(colors.warning(t('formFill.notSaved')));
    return true;
  };

  let terminal = null;
  let history = [];
  async function readLines() {
    // Only now: lines that come before anyone reads them would be lost.
    terminal = createInterface({
      input,
      output: input.isTTY ? output : undefined,
      completer: form.complete,
      history,
    });
    let ended = false;
    terminal.once('close', () => (ended = true));
    terminal.on('history', (lines) => (history = [...lines]));
    // Piped lines can end while the last of them is still being carried out.
    const prompt = () => {
      if (ended) return;
      terminal.setPrompt(promptNow());
      terminal.prompt();
    };
    prompt();
    for await (const typed of terminal) {
      const line = typed.trim();
      if (line === 'exit' && leaves()) return;
      if (line && line !== 'exit') {
        if (!input.isTTY) say(`${promptNow()}${line}`);
        say(await form.run(typed));
      }
      prompt();
    }
    // Ctrl+D or Ctrl+C, which end the terminal's reading with its line; or no more piped lines.
    if (input.isTTY) say('');
    if (!leaves()) await readLines();
  }

  try {
    say(await form.start());
    say(colors.textMuted(t('formFill.hint')));
    await readLines();
  } finally {
    terminal?.close();
  }
}
