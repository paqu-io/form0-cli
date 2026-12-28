import { colors } from '../../../utils/theme.js';
import { PlainAIConsole } from '../../../ai/console.js';
import { AISchemaWorkspace, createEmptyFormSchema } from '../../../ai/schema-workspace.js';
import { Form0PiSession } from '../../../ai/pi-session.js';
import { FormFillSession } from '../../../ai/fill-session.js';
import {
  AI_FILL_HELP_COMMANDS,
  AI_HELP_COMMANDS,
  FILL_PRIVACY_LINES,
  formatAIHelpLines,
  formatAIStatusLines,
  formatAuthPrompt,
  formatPrivacyLines,
} from '../ai/ai-texts.js';
import { createFillCommands } from '../ai/fill-commands.js';
import { createModelCommands } from '../ai/model-commands.js';
import { createRequestQueue } from '../ai/request-queue.js';
import { createSchemaCommands } from '../ai/schema-commands.js';

const COMMANDS_ALLOWED_WHILE_BUSY = new Set(['help', 'status', 'privacy', 'cancel']);

/** What is only about a schema, and the first words of what is only about a record. */
const FOR_SCHEMA = new Set(['load', 'validate', 'json', 'diff', 'apply', 'discard']);
const FOR_RECORD = new Set(['save', 'set', 'inspect', 'draw', 'add', 'open', 'remove', 'move']);

function isCommandAllowedWhileBusy(command, args) {
  if (command === 'cancel') return args[0] !== 'row';
  if (COMMANDS_ALLOWED_WHILE_BUSY.has(command)) return true;
  return command === 'serve' && ['status', 'stop'].includes(args[0]);
}

/**
 * The shell's AI mode: what is typed is a request, unless it starts with `/`. One works on the form's
 * schema or fills in a record of it, each with a conversation of its own (`agent`: the one now). Its
 * parts are in `../ai/`: the models and consent, the queue of requests, and what one does with each.
 */
export class AIManager {
  constructor(schemaManager, engineRunner, serverManager, readline, shell, options = {}) {
    this.schemaManager = schemaManager;
    this.engineRunner = engineRunner;
    this.serverManager = serverManager;
    this.readline = readline;
    this.shell = shell;
    this.sessionFactory = options.sessionFactory || ((input) => new Form0PiSession(input));
    this.fillSessionFactory = options.fillSessionFactory || ((input) => new FormFillSession(input));
    this.presentation = options.presentation || new PlainAIConsole({ readline });
    this.active = false;
    this.workspace = null;
    this.agent = null;
    this.schemaAgent = null;
    /** `schema` or `fill`. */
    this.working = 'schema';
    this.busy = false;
    this.queuedRequests = [];
    this.models = createModelCommands(this);
    this.requests = createRequestQueue(this);
    this.schema = createSchemaCommands(this);
    this.fill = createFillCommands(this);
    this.commands = {
      ...this.models.commands,
      serve: this.schema.commands.serve,
      fill: (args) => this.fill.open(args),
      schema: () => this.goToSchema(),
      help: (args) => this.showHelp(args),
      status: () => this.showStatus(),
      privacy: () => this.showPrivacy(),
      new: () => this.startConversation(),
      cancel: () => this.requests.cancel(),
      exit: () => this.exit(),
      quit: () => this.exit(),
      q: () => this.exit(),
    };
    this.schemaCommands = {
      ...this.schema.commands,
      clear: () => this.startConversation({ clearStored: true }),
    };
  }

  isActive() {
    return this.active;
  }

  isBusy() {
    return this.busy;
  }

  /** Changes what one works on, with its conversation; the model stays the one selected. */
  async workOn(working, agent) {
    this.working = working;
    this.agent = agent;
    await agent?.takeUpModel?.();
    this.shell.refreshPrompt?.(false);
  }

  async goToSchema() {
    if (this.working === 'schema') {
      this.write('You are working on the schema already.', 'muted');
      return;
    }
    await this.workOn('schema', this.schemaAgent);
    this.write('Working on the schema.', 'header');
    this.write('The record stays open; /fill goes back to it.', 'muted');
  }

  write(message, tone) {
    this.presentation.write(message, tone ? { tone } : undefined);
  }

  writeLines(lines) {
    this.presentation.writeLines(lines);
  }

  async ask(message, { signal, type = 'text', options = [] } = {}) {
    return this.presentation.prompt({ message: formatAuthPrompt(message), signal, type, options });
  }

  authInteraction() {
    return this.models.authInteraction();
  }

  createWorkspace(schema, schemaPath) {
    return new AISchemaWorkspace({
      schema,
      schemaPath,
      onPreview: async (previewSchema, meta) =>
        this.serverManager.previewSchema(previewSchema, meta),
      onCommit: async (_schema, committedPath) => {
        await this.schemaManager.loadSchema(committedPath);
        this.engineRunner.resetEngine();
        this.serverManager.updateDevServerSchema();
      },
    });
  }

  async createAgent(workspace) {
    const agent = this.sessionFactory({ workspace });
    try {
      await agent.initialize();
      return agent;
    } catch (error) {
      await agent.dispose?.();
      throw error;
    }
  }

  async enter() {
    if (this.active) return;
    if (process.env.FORM0_AI_DISABLED === '1') {
      this.write('[AI] AI authoring is disabled in this environment.', 'warning');
      this.write(
        'Download your workspace and run form0 locally to use AI. Authenticate with your provider on your own computer.',
        'muted'
      );
      return;
    }
    const workspace = this.createWorkspace(
      this.schemaManager.getCurrentSchema() || createEmptyFormSchema(),
      this.schemaManager.getCurrentSchemaPath()
    );
    try {
      const agent = await this.createAgent(workspace);
      this.workspace = workspace;
      this.agent = agent;
      this.schemaAgent = agent;
      this.working = 'schema';
      this.active = true;
      this.shell.setAIMode(true);
      await this.fill.enter();
      if (this.working === 'fill') return;
      this.write('[PREVIEW] Enter AI authoring mode', 'header');
      this.write('The complete form schema is supplied to the selected model.', 'muted');
      this.write('Unprefixed input is sent to AI. Commands always start with /.', 'muted');
      this.write('Type a request, or /help for available commands.', 'muted');
      const fallback = agent.takeModelFallbackMessage?.();
      if (fallback) this.write(`[AI] ${fallback}`, 'warning');
    } catch (error) {
      await this.dispose();
      this.active = false;
      this.shell.setAIMode(false);
      throw error;
    }
  }

  async exit() {
    if (!(await this.fill.mayLeave())) {
      this.write('Exit cancelled; the record stays open.', 'muted');
      return false;
    }
    if (!(await this.schema.leave())) return false;
    const hadRecord = this.fill.isOpen();
    await this.dispose();
    this.shell.setAIMode(false);
    const closed = hadRecord && !this.fill.isOpen() ? ' The record is closed.' : '';
    console.log(colors.success(`Left the AI mode.${closed}`));
    return true;
  }

  async dispose() {
    await this.fill.close();
    await (this.schemaAgent ?? this.agent)?.dispose();
    this.models.forgetFillConsent();
    this.working = 'schema';
    this.busy = false;
    this.queuedRequests = [];
    this.active = false;
  }

  async showHelp(args = []) {
    if (this.working === 'fill') {
      if (args.length > 0) return this.fill.help(args);
      this.write('Filling in a form with AI', 'header');
      this.write('Unprefixed input is sent to AI. Commands always start with /.', 'muted');
      this.writeLines(formatAIHelpLines(AI_FILL_HELP_COMMANDS).map((line) => colors.text(line)));
      this.write('The commands of the form, each with a / before it here:', 'header');
      return this.fill.help([]);
    }
    this.write('AI authoring commands', 'header');
    this.write('Unprefixed input is sent to AI. Commands always start with /.', 'muted');
    this.writeLines(formatAIHelpLines().map((line) => colors.text(line)));
  }

  showPrivacy() {
    this.write('Effective AI privacy policy', 'header');
    const policy = this.agent.getCloudPolicy();
    this.writeLines(
      this.working === 'fill'
        ? formatPrivacyLines({ ...policy, requiresConsent: true }, FILL_PRIVACY_LINES)
        : formatPrivacyLines(policy)
    );
  }

  showStatus() {
    const lines = formatAIStatusLines({
      ...this.agent.getStatus(),
      ...(this.working === 'fill' ? { about: this.fill.status() } : {}),
      activity: this.busy ? 'processing' : 'idle',
      queuedRequestCount: this.queuedRequests.length,
    });
    this.write(this.working === 'fill' ? 'AI filling status' : 'AI authoring status', 'header');
    this.writeLines(lines.map((line) => colors.text(line)));
  }

  async startConversation({ clearStored = false } = {}) {
    await this.agent.newConversation(clearStored ? { clearStored } : undefined);
    this.write(
      clearStored ? 'Removed stored conversation history.' : 'Started a new conversation.',
      'success'
    );
  }

  async handleLoadCommand(args) {
    return this.schema.commands.load(args);
  }

  async handleCommand(input) {
    const [rawCommand, ...args] = input.trim().split(/\s+/);
    const command = rawCommand.startsWith('/') ? rawCommand.slice(1).toLowerCase() : null;
    if (!command) {
      if (this.busy) this.requests.add(input);
      else await this.requests.process(input, this.workNow().showOutcome);
      return;
    }
    if (this.busy && !isCommandAllowedWhileBusy(command, args)) {
      throw new Error(
        `AI is processing. Wait for it to finish or use /cancel; ${rawCommand} is unavailable while busy.`
      );
    }
    await this.runCommand(command, args, input.trim().slice(1));
  }

  workNow() {
    return this.working === 'fill' ? this.fill : this.schema;
  }

  /** One of the AI mode's own, or of what one works on. */
  async runCommand(command, args, line) {
    const isRow = command === 'cancel' && args[0] === 'row' && this.working === 'fill';
    if (Object.hasOwn(this.commands, command) && !isRow) return this.commands[command](args);
    if (this.working === 'fill') {
      if (FOR_SCHEMA.has(command))
        throw new Error(`/${command} is about the schema. Go to it with /schema.`);
      return this.fill.run(line);
    }
    if (Object.hasOwn(this.schemaCommands, command)) return this.schemaCommands[command](args);
    if (FOR_RECORD.has(command))
      throw new Error(`/${command} is about a record. Open one with /fill.`);
    throw new Error(`Unknown AI command: /${command}`);
  }

  /** For Tab, where it knows what can follow. */
  complete(line) {
    return this.working === 'fill' && line.trimStart().startsWith('/')
      ? this.fill.complete(line)
      : null;
  }
}

export { AI_HELP_COMMANDS, formatAIHelpLines, formatAIStatusLines, formatAuthPrompt };
