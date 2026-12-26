import { createInterface } from 'node:readline';
import fs from 'fs-extra';
import { expandBuildingPlanSchema, validateSchema } from 'form0-core';
import { completeLine } from '../form-fill/complete-line.js';
import { createFormCommands } from '../form-fill/form-commands.js';
import { createFormSession } from '../form-fill/form-session.js';
import { helpText } from '../form-fill/help-text.js';
import { printedAnswer } from '../form-fill/print-answer.js';
import { createPlanPrinter } from '../form-fill/print-plan.js';
import { createRecordFiles, readRecordFile } from '../form-fill/record-file.js';
import { createShortIds } from '../form-fill/short-ids.js';
import { readTypedLine } from '../form-fill/typed-line.js';
import { createPlanReader } from '../form-fill/typed-plan.js';
import { ensureChoiceValuesForSchema } from '../utils/ensure-choice-values.js';
import { formatSchemaPreviewLines } from '../utils/display-utils.js';
import { getLocale, t } from '../utils/i18n.js';
import { colors } from '../utils/theme.js';

/** Core and the form's own code log to the console, which here is the conversation. */
function silenceLogs() {
  const kept = ['log', 'info', 'debug'].map((level) => [level, console[level]]);
  for (const [level] of kept) console[level] = () => {};
  return () => kept.forEach(([level, write]) => (console[level] = write));
}

async function openForm(schemaPath, recordPath) {
  const authored = await fs.readJson(schemaPath);
  ensureChoiceValuesForSchema(authored.form.elements || []);
  validateSchema(authored.form);
  const { schema } = expandBuildingPlanSchema(authored);
  const record = recordPath ? await readRecordFile(recordPath, schema.form) : null;
  const session = await createFormSession({ schema, record, locale: getLocale() });
  const commands = createFormCommands({ schema, session, files: createRecordFiles(recordPath) });
  return { authored, session, commands };
}

/**
 * `form0 form fill <schema>`: fills a form in by typed commands, one line at a time, each with its
 * answer. Lines can also be piped in.
 * @param {string} schemaPath
 * @param {{ open?: string, input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} [options]
 *   `open`: a saved record or draft to go on with
 */
export async function formFillCommand(schemaPath, options = {}) {
  const { input = process.stdin, output = process.stdout } = options;
  const say = (text) => output.write(`${text}\n`);
  const restoreLogs = silenceLogs();
  let opened;
  try {
    opened = await openForm(schemaPath, options.open);
  } catch (error) {
    restoreLogs();
    console.error(colors.error(t('formFill.cannotStart', { message: error.message })));
    process.exitCode = 1;
    return;
  }
  const { authored, session, commands } = opened;
  const { definitions, form, plan, now, open, run } = commands;
  const ids = createShortIds();
  const rowOf = (short) => now().rows.find(({ id }) => id === ids.long(short));
  const reading = {
    definitions,
    typeOf: (name) => form.fields.get(name)?.field.type,
    idOf: ids.long,
    isRow: (short) => rowOf(short) !== undefined,
    kindOf: (short) => rowOf(short)?.list ?? ids.kindOf(short),
    isName: (word) => [form.fields, form.sections, form.lists].some((names) => names.has(word)),
    plan: plan && createPlanReader(plan),
  };
  const drawing = plan && createPlanPrinter(plan, ids);
  const print = (answer) => say(printedAnswer(answer, ids, drawing));
  const asked = async (line) => {
    try {
      return await run(readTypedLine(line, reading));
    } catch (error) {
      if (!error.issues) throw error;
      return { status: 'refused', ...error };
    }
  };

  /** Says which row is open: `rooms #1 / cracks #4> `. */
  const promptNow = () => {
    const rows = now().open.map(({ list, id }) => `${list} ${ids.short(id)}`);
    return `${rows.join(' / ') || t('formFill.prompt')}> `;
  };

  let terminal = null;
  try {
    print(await open());
    say(colors.textMuted(t('formFill.hint')));
    // Only now: lines that come before anyone reads them would be lost.
    terminal = createInterface({
      input,
      output: input.isTTY ? output : undefined,
      completer: (line) => completeLine(line, commands, ids),
    });
    let ended = false;
    terminal.once('close', () => (ended = true));
    // Piped lines can end while the last of them is still being carried out.
    const prompt = () => {
      if (ended) return;
      terminal.setPrompt(promptNow());
      terminal.prompt();
    };
    prompt();
    for await (const typed of terminal) {
      const line = typed.trim();
      if (line === 'exit') break;
      if (line && !input.isTTY) say(`${promptNow()}${line}`);
      if (/^help(\s|$)/.test(line)) say(helpText(definitions, line.slice(4), plan));
      else if (/^p(review)?$/.test(line)) say(formatSchemaPreviewLines(authored).join('\n'));
      else if (line) print(await asked(typed));
      prompt();
    }
  } finally {
    terminal?.close();
    session.dispose();
    restoreLogs();
  }
}
