import { isYes } from './ai-texts.js';
import { createDrawingHistory } from './drawing-history.js';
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
  /** The form that `agent` is about, and what was drawn on it here. */
  let filled = null;
  let history = null;
  /** What the person did since the AI's last turn, by the commands' names. */
  let news = [];
  /** Whether `ai` was typed while filling: then the record stays open when the AI is left. */
  let isShells = false;
  /** Whether it was said how this works, which is once until the AI is left. */
  let isIntroduced = false;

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
    history = null;
    news = [];
    await gone?.dispose();
  }

  /** The conversation about the record that is open now. */
  async function conversation() {
    if (agent && filled === form()) return agent;
    await letAgentGo();
    const opened = form();
    const drawings = createDrawingHistory(opened);
    const made = manager.fillSessionFactory({
      authored: records().authored,
      form: opened,
      models: manager.schemaAgent?.models,
      ...createFormPerson(manager, opened, drawings.note),
    });
    try {
      await made.initialize();
    } catch (error) {
      await made.dispose?.();
      throw error;
    }
    agent = made;
    filled = opened;
    history = drawings;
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

  /** The form was changed: the open record goes on with it, and a new conversation about it. */
  async function follow() {
    if (!isOpen() || !records().isBehind()) return;
    const hadConversation = agent !== null;
    try {
      manager.writeLines(await records().follow());
    } catch (error) {
      manager.write(
        `The open record stays on the form as it was, since it can't go on with the changed one: ${error.message}`,
        'warning'
      );
      return;
    }
    await letAgentGo();
    if (hadConversation) manager.write('The conversation about it starts over.', 'muted');
  }

  async function start() {
    await follow();
    const next = await conversation();
    await manager.workOn('fill', next);
    manager.write('[PREVIEW] Filling in the form with AI', 'header');
    if (isIntroduced) return askConsent();
    isIntroduced = true;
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

  const READS = new Set(['inspect', 'draw', 'help', 'preview', 'p']);
  async function run(line) {
    const [command] = line.split(/\s+/);
    if (!READS.has(command)) news.push(command);
    if (['undo', 'redo'].includes(line)) manager.writeLines([await history.step(line)]);
    else manager.writeLines([await history.around(() => records().run(line))]);
  }

  /** A request, with what the AI can't know: that the person changed something meanwhile. */
  async function carryOut(request) {
    const since = [...new Set(news)].join(', ');
    news = [];
    const told = since
      ? `<since-your-last-turn>The person used: ${since}. Read again what you rely on.</since-your-last-turn>\n${request}`
      : request;
    return history.around(() => agent.prompt(told), { isRequest: true });
  }

  return {
    open,
    run,
    carryOut,
    isOpen,
    mayClose,
    follow,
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
      isIntroduced = false;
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
