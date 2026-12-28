import { formatSchemaPreviewLines } from '../utils/display-utils.js';
import { completeLine } from './complete-line.js';
import { helpText } from './help-text.js';
import { openForm } from './open-form.js';
import { printedAnswer } from './print-answer.js';
import { createPlanPrinter } from './print-plan.js';
import { quietly } from './quiet.js';
import { createShortIds } from './short-ids.js';
import { typedDefinitions } from './typed-definitions.js';
import { readTypedLine } from './typed-line.js';
import { createPlanReader } from './typed-plan.js';

/**
 * A form being filled in by typed lines (2026-12-27): each is run, and answered with the text to
 * show. Whoever reads the lines and shows the text is the host: `form0 form fill`, the shell, or its
 * AI mode.
 * @param {object} authored the schema as its author wrote it
 * @param {{ recordPath?: string | null, columns?: () => number | undefined }} [options] `columns`:
 *   how many characters fit in a line now
 */
export async function openTypedForm(authored, { recordPath = null, columns } = {}) {
  let ids = null;
  const picture = {
    get columns() {
      return columns?.();
    },
    markOf: ({ kind, id }) => ids.short(id, kind),
  };
  const { session, commands } = await quietly(() => openForm(authored, { recordPath, picture }));
  const { form, plan, now } = commands;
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
  const print = (answer) => printedAnswer(answer, ids, drawing);
  let isTold = false;

  async function asked(line) {
    try {
      return await commands.run(readTypedLine(line, reading));
    } catch (error) {
      if (!error.issues) throw error;
      return { status: 'refused', ...error };
    }
  }

  return {
    commands,
    ids,
    /** An answer of the commands, as it is shown. */
    print,
    /** The form as it opens. @returns {Promise<string>} */
    start: () => quietly(async () => print(await commands.open())),
    /** Runs a line: a command, `help` or `preview`. @returns {Promise<string>} */
    async run(typed) {
      isTold = false;
      const line = typed.trim();
      if (/^help(\s|$)/.test(line)) return helpText(definitions, line.slice(4), plan);
      if (/^p(review)?$/.test(line)) return formatSchemaPreviewLines(authored).join('\n');
      return quietly(async () => print(await asked(typed)));
    },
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
