import { openTypedForm } from '../../../form-fill/typed-form.js';
import { t } from '../../../utils/i18n.js';
import { colors } from '../../../utils/theme.js';

const LEAVES = new Set(['exit', 'quit', 'q']);

/**
 * The shell's `fill [record]` (2026-12-27): the form that is loaded, filled in by the commands of
 * `form0 form fill`. While it is on, every line is one of them.
 */
export class FillManager {
  /**
   * @param {object} schemaManager
   * @param {{ refreshPrompt: Function }} shell
   */
  constructor(schemaManager, shell) {
    this.schemaManager = schemaManager;
    this.shell = shell;
    this.active = false;
    this.form = null;
    this.running = Promise.resolve();
  }

  /** From when `fill` is typed: a line that follows waits until the form is open. */
  isActive() {
    return this.active;
  }

  /** Which rows are open, for the prompt. */
  openRows() {
    return this.form?.openRows() ?? '';
  }

  complete(line) {
    return this.form ? this.form.complete(line) : [[], line];
  }

  /** The shell gives a line without waiting for the one before, as when several are pasted. */
  inTurn(work) {
    const done = this.running.then(work);
    this.running = done.catch(() => {});
    return done;
  }

  /** @param {string[]} args the file of a saved record or draft to go on with, if any */
  async enter([recordPath] = []) {
    const schema = this.schemaManager.getCurrentSchema();
    if (!schema) {
      console.log(colors.error(t('common.noSchemaLoaded')));
      return;
    }
    this.active = true;
    await this.inTurn(async () => {
      try {
        const columns = () => process.stdout.columns;
        this.form = await openTypedForm(structuredClone(schema), { recordPath, columns });
        const opened = await this.form.start();
        console.log(colors.accent1(t('interactive.fill.entered', { form: schema.form.name })));
        console.log(opened);
        console.log(colors.textMuted(t('formFill.hint')));
      } catch (error) {
        this.close();
        console.log(colors.error(t('formFill.cannotStart', { message: error.message })));
      }
    });
    this.shell.refreshPrompt(false);
  }

  async handleCommand(line) {
    const isTaken = await this.inTurn(async () => {
      if (!this.form) return false;
      if (LEAVES.has(line.trim())) this.exit();
      else console.log(await this.form.run(line));
      return true;
    });
    // The form didn't open, or a line before this one left it: it is the shell's again.
    if (!isTaken) await this.shell.commandHandler.handleCommand(line);
    this.shell.refreshPrompt(false);
  }

  /** Leaves, unless there is something to save, which is said once. */
  exit() {
    if (this.staysForUnsaved()) return;
    this.close();
    console.log(colors.success(t('interactive.fill.exited')));
  }

  /**
   * Whether to stay, having said that changes aren't saved; not the second time in a row.
   * @param {string} [before] what ends the prompt's line, after a key such as Ctrl+C
   */
  staysForUnsaved(before = '') {
    const isTold = this.form?.tellsUnsaved() ?? false;
    if (isTold) console.log(before + colors.warning(t('formFill.unsaved')));
    return isTold;
  }

  /** The shell ends, and can't wait. */
  end() {
    if (this.form?.commands.hasUnsavedChanges())
      console.log(`\n${colors.warning(t('formFill.notSaved'))}`);
    this.close();
  }

  close() {
    this.form?.dispose();
    this.form = null;
    this.active = false;
  }
}
