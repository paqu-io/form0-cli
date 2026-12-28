import { formatSchemaPreviewLines } from '../utils/display-utils.js';
import { completeLine } from './complete-line.js';
import { helpText } from './help-text.js';
import { openForm } from './open-form.js';
import { printedAnswer } from './print-answer.js';
import { createPlanPrinter } from './print-plan.js';
import { quietly } from './quiet.js';
import { formIssue, refusal } from './refusals.js';
import { shortAnswer, withShortIds } from './short-answer.js';
import { createShortIds } from './short-ids.js';
import { typedDefinitions } from './typed-definitions.js';
import { readTypedLine } from './typed-line.js';
import { createPlanReader } from './typed-plan.js';
import { changeIds, longIds, writeTypedLine } from './write-line.js';

/**
 * A form being filled in by typed lines (2026-12-27): each is run, and answered with the text to
 * show. Whoever reads the lines and shows the text is the host: `form0 form fill`, the shell, or its
 * AI mode.
 * @param {object} authored the schema as its author wrote it
 * @param {object} [options]
 * @param {string | null} [options.recordPath] a saved record or draft to go on with
 * @param {object} [options.from] this same form as it was opened before its schema was changed: its
 *   answers go on, with the short ids
 * @param {() => number | undefined} [options.columns] how many characters fit in a line now
 */
export async function openTypedForm(authored, { recordPath = null, from, columns } = {}) {
  let ids = null;
  const picture = {
    get columns() {
      return columns?.();
    },
    markOf: ({ kind, id }) => ids.short(id, kind),
  };
  const opened = await quietly(() =>
    openForm(authored, { recordPath, from: from?.opened, picture })
  );
  const { session, commands } = opened;
  const { form, plan, now } = commands;
  const definitions = typedDefinitions(commands.definitions);
  ids = from ? from.ids.on(plan?.lists) : createShortIds(plan?.lists);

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
  const print = (answer) => printedAnswer(answer, ids, drawing);
  let isTold = false;

  const refused = (error) => {
    if (!error.issues) throw error;
    return { status: 'refused', ...error };
  };
  async function asked(line) {
    try {
      return await commands.run(readTypedLine(line, reading));
    } catch (error) {
      return refused(error);
    }
  }
  const shortOf = (id) =>
    now().rows.some((row) => row.id === id) || ids.has(id) ? ids.short(id) : id;
  const unknownId = (id) => {
    throw refusal(formIssue('unknown_id', { id }));
  };

  return {
    /** `openForm`'s, for the one that goes on with it. */
    opened,
    commands,
    ids,
    /** An answer of the commands, as it is shown. */
    print,
    /**
     * The form as it opens.
     * @param {{ isKnown?: boolean }} [options] `isKnown`: only what its own code says or asks
     * @returns {Promise<string>}
     */
    start: ({ isKnown = false } = {}) =>
      quietly(async () => {
        const { overview, ...said } = await commands.open();
        if (!isKnown) return print({ overview, ...said });
        return said.notices.length || said.issues.length || said.question ? print(said) : '';
      }),
    /** Runs a line: a command, `help` or `preview`. @returns {Promise<string>} */
    async run(typed) {
      isTold = false;
      const line = typed.trim();
      if (/^help(\s|$)/.test(line)) return helpText(definitions, line.slice(4), plan);
      if (/^p(review)?$/.test(line)) return formatSchemaPreviewLines(authored).join('\n');
      return quietly(async () => print(await asked(typed)));
    },
    /**
     * Runs a command given as data, with the short ids of what it names.
     * @param {object} command
     * @returns {Promise<{ answer: object, text: string, full: object }>} `answer`: as data, with short
     *   ids and without its empty parts; `text`: as it is shown; `full`: as the commands gave it
     */
    give: (command) =>
      quietly(async () => {
        let full;
        try {
          full = await commands.run(longIds(command, definitions, ids, unknownId));
        } catch (error) {
          const { issues } = refused(error);
          full = await commands.tell(command, 'refused', { issues });
        }
        // Shown first: that is what numbers the ids.
        const text = print(full);
        return { answer: withShortIds(shortAnswer(full), ids), text, full };
      }),
    /** A typed line as its command. @throws a refusal */
    read: (line) => readTypedLine(line, reading),
    /** Such a command, as it would be typed. */
    lineOf: (command) =>
      writeTypedLine(command, {
        definitions,
        plan,
        read: (line) => changeIds(readTypedLine(line, reading), definitions, shortOf),
      }),
    /** Which rows are open, outermost first: `rooms #1 / cracks #4`. */
    openRows: () =>
      now()
        .open.map(({ list, id }) => `${list} ${ids.short(id)}`)
        .join(' / '),
    /** Whether to tell, before leaving, that changes aren't saved: once, until another line is run. */
    tellsUnsaved() {
      isTold = !isTold && commands.hasUnsavedChanges();
      return isTold;
    },
    /** For Tab, as readline's `completer`. */
    complete: (line) => completeLine(line, { ...commands, definitions }, ids),
    dispose: () => session.dispose(),
  };
}
