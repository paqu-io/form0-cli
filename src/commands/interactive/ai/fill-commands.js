import { isYes } from './ai-texts.js';
import { createFormPerson } from './fill-person.js';

/** `/fill new`: another record, when one is open already. */
const NEW = 'new';

/**
 * Filling in a record in the AI mode (2026-12-27): the record that `fill` has open in the shell, or
 * one that `/fill` opens there, with a conversation of its own.
 * @param {object} manager the AI mode, with the shell's `fillManager`
 */
export function createFillCommands(manager) {
  let agent = null;
  /** The form that `agent` is about. */
  let filled = null;
  /** Whether `ai` was typed while filling: then the record stays open when the AI is left. */
  let isShells = false;

  const records = () => manager.shell?.fillManager;
  const isOpen = () => records()?.isActive() === true;
  const form = () => records().form;

  /** Whether the open record can go, asked when it has changes that aren't saved. */
  async function mayClose() {
    if (!isOpen() || !form()?.commands.hasUnsavedChanges()) return true;
    return isYes(
      await manager.ask('The record has changes that are not saved. Close it without them? (y/N)')
    );
  }

  async function letAgentGo() {
    const gone = agent;
    agent = null;
    filled = null;
    await gone?.dispose();
  }

  /** The conversation about the record that is open now. */
  async function conversation() {
    if (agent && filled === form()) return agent;
    await letAgentGo();
    const opened = form();
    const made = manager.fillSessionFactory({
      authored: records().authored,
      form: opened,
      models: manager.schemaAgent?.models,
      ...createFormPerson(manager, opened),
    });
    try {
      await made.initialize();
    } catch (error) {
      await made.dispose?.();
      throw error;
    }
    agent = made;
    filled = opened;
    return agent;
  }

  /** Asked on the way in, so that the first request doesn't wait for it. */
  async function askConsent() {
    const { model } = manager.agent;
    if (!model) {
      manager.write('No model is selected yet: /model, or /login first.', 'warning');
      return;
    }
    if (manager.agent.isCloudProvider() && !manager.agent.getCloudPolicy().allowCloud) {
      manager.write(
        'This form does not allow a cloud model. Select a local one with /model, or fill in the form with / commands.',
        'warning'
      );
      return;
    }
    if (await manager.models.ensureCloudConsent()) return;
    manager.write(
      'Nothing is sent. The / commands work without the AI; a request asks again.',
      'muted'
    );
  }

  async function start() {
    const next = await conversation();
    await manager.workOn('fill', next);
    manager.write('[PREVIEW] Filling in the form with AI', 'header');
    manager.write(
      "The model gets the form's questions, and the answers it reads or a command gives back; never photos or signatures.",
      'muted'
    );
    manager.write('Unprefixed input is sent to AI. Commands start with /: /set, /draw…', 'muted');
    manager.write('Only you can save, with /save. /schema goes to the form itself.', 'muted');
    await askConsent();
  }

  async function open(args) {
    const recordPath = args.join(' ');
    const isAnother = recordPath !== '';
    if (isOpen() && !isAnother) {
      if (manager.working === 'fill') {
        manager.write(`This record is open already; /fill ${NEW} opens another.`, 'muted');
        return;
      }
      await start();
      return;
    }
    if (manager.workspace?.getPendingProposal())
      manager.write('The form opens as last applied, without the pending proposal.', 'warning');
    if (!(await mayClose())) {
      manager.write('The record stays open.', 'muted');
      return;
    }
    const isNew = !isAnother || recordPath === NEW;
    manager.writeLines([await records().open(isNew ? null : recordPath)]);
    await start();
  }

  const run = async (line) => manager.writeLines([await records().run(line)]);

  return {
    open,
    run,
    isOpen,
    mayClose,
    /** `ai` typed in the shell's `fill` goes on with its record. */
    async enter() {
      isShells = isOpen();
      if (isShells) await start();
    },
    /** What is said when the requests are done. */
    showOutcome() {
      if (form().commands.hasUnsavedChanges())
        manager.write('Not saved yet: /save puts the record in a file.', 'muted');
    },
    /** Closes the record, unless it is the shell's to go on with, and ends the conversation. */
    async close({ always = false } = {}) {
      await letAgentGo();
      if (isOpen() && (always || !isShells)) records().close();
    },
    /** Whether the AI can be left: a record that `/fill` opened closes with it. */
    mayLeave: async () => isShells || mayClose(),
    status: () => {
      const { commands, openRows } = form();
      return [
        ['Form', records().authored.form.name],
        ['Record', commands.hasUnsavedChanges() ? 'changes not saved' : 'no unsaved changes'],
        ['Open row', openRows() || 'none'],
      ];
    },
    help: (args) => run(['help', ...args].join(' ')),
    complete: (line) => records().complete(line.replace(/^\s*\//, '')),
  };
}
