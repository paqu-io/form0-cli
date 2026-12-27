import { createInterface } from 'node:readline';
import fs from 'fs-extra';
import {
  createFormCommands,
  createFormSession,
  expandBuildingPlanSchema,
  validateSchema,
} from 'form0-core';
import { completeLine } from '../form-fill/complete-line.js';
import { helpText } from '../form-fill/help-text.js';
import { answerJsonLines, jsonLine } from '../form-fill/json-lines.js';
import { printedAnswer } from '../form-fill/print-answer.js';
import { createPlanPrinter } from '../form-fill/print-plan.js';
import { createRecordFiles, readRecordFile } from '../form-fill/record-file.js';
import { createShortIds } from '../form-fill/short-ids.js';
import { typedDefinitions } from '../form-fill/typed-definitions.js';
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

async function openForm(schemaPath, recordPath, picture) {
  const authored = await fs.readJson(schemaPath);
  ensureChoiceValuesForSchema(authored.form.elements || []);
  validateSchema(authored.form);
  const { schema } = expandBuildingPlanSchema(authored);
  const record = recordPath ? await readRecordFile(recordPath, schema.form) : null;
  const locale = getLocale();
  const session = await createFormSession({ schema, record, locale });
  const store = createRecordFiles(recordPath, record);
  const commands = createFormCommands({ schema, session, store, locale, picture });
  return { authored, session, commands };
}

/**
 * `form0 form fill <schema>`: fills a form in by typed commands, one line at a time, each with its
 * answer. Lines can also be piped in. For a script, `jsonl`: commands and answers as JSON, one on
 * each line; the exit code is then 1 when changes are lost, as when the form can't open.
 * @param {string} schemaPath
 * @param {{ open?: string, jsonl?: boolean, input?: NodeJS.ReadableStream,
 *   output?: NodeJS.WritableStream }} [options] `open`: a saved record or draft to go on with
 */
export async function formFillCommand(schemaPath, options = {}) {
  const { jsonl = false, input = process.stdin, output = process.stdout } = options;
  const say = (text) => output.write(`${text}\n`);
  const restoreLogs = silenceLogs();
  let ids = null;
  // A script has no short ids: the plan's drawings number what is in them.
  const picture = jsonl
    ? undefined
    : {
        /** As wide as the terminal is now. */
        get columns() {
          return output.columns;
        },
        markOf: ({ kind, id }) => ids.short(id, kind),
      };
  let opened;
  try {
    opened = await openForm(schemaPath, options.open, picture);
  } catch (error) {
    restoreLogs();
    const { message, issues = [{ code: 'cannot_start', message }] } = error;
    if (jsonl) output.write(jsonLine({ status: 'refused', issues }));
    console.error(colors.error(t('formFill.cannotStart', { message })));
    process.exitCode = 1;
    return;
  }
  const { authored, session, commands } = opened;
  const close = () => {
    session.dispose();
    restoreLogs();
  };
  if (jsonl) {
    const isSaved = await answerJsonLines(commands, { input, output }).finally(close);
    if (!isSaved) process.exitCode = 1;
    return;
  }

  const { form, plan, now, open, run, hasUnsavedChanges } = commands;
  const definitions = typedDefinitions(commands.definitions);
  ids = createShortIds(plan?.lists);
  const rowOf = (short) => now().rows.find(({ id }) => id === ids.long(short));
  const reading = {
    definitions,
    typeOf: (name) => form.fields.get(name)?.field.type,
    idOf: ids.long,
    isRow: (short) => rowOf(short) !== undefined,
    kindOf: (short) => rowOf(short)?.list ?? ids.kindOf(short),
    isName: (word) =>
      [form.fields, form.sections, form.lists, plan?.lists].some((names) => names?.has(word)),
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

  let isWarned = false;
  /** Whether to leave. A person with unsaved changes is told once; piped lines have just ended. */
  const leaves = () => {
    if (isWarned || !hasUnsavedChanges()) return true;
    say(colors.warning(t(`formFill.${input.isTTY ? 'unsaved' : 'notSaved'}`)));
    isWarned = input.isTTY === true;
    return !isWarned;
  };

  let terminal = null;
  let history = [];
  /** Reads lines until one of them, or what ends them, leaves the form. */
  async function converse() {
    // Only now: lines that come before anyone reads them would be lost.
    terminal = createInterface({
      input,
      output: input.isTTY ? output : undefined,
      completer: (line) => completeLine(line, { ...commands, definitions }, ids),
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
        isWarned = false;
        if (!input.isTTY) say(`${promptNow()}${line}`);
        if (/^help(\s|$)/.test(line)) say(helpText(definitions, line.slice(4), plan));
        else if (/^p(review)?$/.test(line)) say(formatSchemaPreviewLines(authored).join('\n'));
        else print(await asked(typed));
      }
      prompt();
    }
    // Ctrl+D or Ctrl+C, which end the terminal's reading with its line; or no more piped lines.
    if (input.isTTY) say('');
    if (!leaves()) await converse();
  }

  try {
    print(await open());
    say(colors.textMuted(t('formFill.hint')));
    await converse();
  } finally {
    terminal?.close();
    close();
  }
}
