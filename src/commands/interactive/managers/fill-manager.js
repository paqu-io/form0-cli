import { describeChangedForm } from '../ai/changed-form.js';
import { openTypedForm } from '../../../form-fill/typed-form.js';
import { t } from '../../../utils/i18n.js';
import { colors } from '../../../utils/theme.js';

const LEAVES = new Set(['exit', 'quit', 'q']);
const columns = () => process.stdout.columns;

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
    /** The schema that the open form was made from, as its author wrote it. */
    this.authored = null;
    this.loaded = null;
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

  /**
   * Opens the form that is loaded, in place of the one that is open; that one stays if it can't be.
   * @param {string | null} [recordPath] a saved record or draft to go on with
   * @returns {Promise<string>} the form as it opens
   */
  async open(recordPath = null) {
    const schema = this.schemaManager.getCurrentSchema();
    if (!schema) throw new Error(t('interactive.fill.noForm'));
    const authored = structuredClone(schema);
    const form = await openTypedForm(authored, { recordPath, columns });
    const opened = await form.start();
    this.keep(form, authored, schema);
    return `${colors.accent1(t('interactive.fill.entered', { form: schema.form.name }))}\n${opened}`;
  }

  keep(form, authored, schema) {
    this.form?.dispose();
    Object.assign(this, { form, authored, loaded: JSON.stringify(schema), active: true });
  }

  /** Whether the form was changed since the record was opened on it. */
  isBehind() {
    if (!this.form) return false;
    return JSON.stringify(this.schemaManager.getCurrentSchema()) !== this.loaded;
  }

  /**
   * Has the open record go on with the form as it was changed; it stays as it is if it can't.
   * @returns {Promise<string[]>} what to say of it
   */
  follow() {
    return this.inTurn(async () => {
      const schema = this.schemaManager.getCurrentSchema();
      const authored = structuredClone(schema);
      const form = await openTypedForm(authored, { from: this.form, columns });
      const said = await form.start({ isKnown: true });
      const lines = await describeChangedForm(this.form, form);
      this.keep(form, authored, schema);
      return said ? [...lines, said] : lines;
    });
  }

  /** Runs a line on the open form. @returns {Promise<string>} its answer */
  run(line) {
    return this.inTurn(() => this.form.run(line));
  }

  /** @param {string[]} args the file of a saved record or draft to go on with, if any */
  async enter([recordPath] = []) {
    if (!this.schemaManager.getCurrentSchema()) {
      console.log(colors.error(t('common.noSchemaLoaded')));
      return;
    }
    this.active = true;
    await this.inTurn(async () => {
      try {
        console.log(await this.open(recordPath));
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
      if (line.trim() === 'ai') return true;
      if (LEAVES.has(line.trim())) this.exit();
      else console.log(await this.form.run(line));
      return true;
    });
    // On this record; what was typed before is done.
    if (isTaken && line.trim() === 'ai') await this.shell.aiManager.enter();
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
    this.authored = null;
    this.loaded = null;
    this.active = false;
  }
}
