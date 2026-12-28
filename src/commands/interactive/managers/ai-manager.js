import { colors } from '../../../utils/theme.js';
import { PlainAIConsole } from '../../../ai/console.js';
import { AISchemaWorkspace, createEmptyFormSchema } from '../../../ai/schema-workspace.js';
import { Form0PiSession } from '../../../ai/pi-session.js';
import {
  AI_HELP_COMMANDS,
  formatAIHelpLines,
  formatAIStatusLines,
  formatAuthPrompt,
  formatPrivacyLines,
} from '../ai/ai-texts.js';
import { createModelCommands } from '../ai/model-commands.js';
import { createRequestQueue } from '../ai/request-queue.js';
import { createSchemaCommands } from '../ai/schema-commands.js';

const COMMANDS_ALLOWED_WHILE_BUSY = new Set(['help', 'status', 'privacy', 'cancel']);

function isCommandAllowedWhileBusy(command, args) {
  if (COMMANDS_ALLOWED_WHILE_BUSY.has(command)) return true;
  return command === 'serve' && ['status', 'stop'].includes(args[0]);
}

/**
 * The shell's AI mode: what is typed is a request, unless it starts with `/`. Its parts are in
 * `../ai/`: the models and consent, the queue of requests, and what one does with a schema.
 */
export class AIManager {
  constructor(schemaManager, engineRunner, serverManager, readline, shell, options = {}) {
    this.schemaManager = schemaManager;
    this.engineRunner = engineRunner;
    this.serverManager = serverManager;
    this.readline = readline;
    this.shell = shell;
    this.sessionFactory = options.sessionFactory || ((input) => new Form0PiSession(input));
    this.presentation = options.presentation || new PlainAIConsole({ readline });
    this.active = false;
    this.workspace = null;
    this.agent = null;
    this.busy = false;
    this.queuedRequests = [];
    this.models = createModelCommands(this);
    this.requests = createRequestQueue(this);
    this.schema = createSchemaCommands(this);
    this.commands = {
      ...this.models.commands,
      ...this.schema.commands,
      help: () => this.showHelp(),
      status: () => this.showStatus(),
      privacy: () => this.showPrivacy(),
      new: () => this.startConversation(),
      clear: () => this.startConversation({ clearStored: true }),
      cancel: () => this.requests.cancel(),
      exit: () => this.exit(),
      quit: () => this.exit(),
      q: () => this.exit(),
    };
  }

  isActive() {
    return this.active;
  }

  isBusy() {
    return this.busy;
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
      this.active = true;
      this.shell.setAIMode(true);
      this.write('[PREVIEW] Enter AI authoring mode', 'header');
      this.write('The complete form schema is supplied to the selected model.', 'muted');
      this.write('Unprefixed input is sent to AI. Commands always start with /.', 'muted');
      this.write('Type a request, or /help for available commands.', 'muted');
      const fallback = this.agent.takeModelFallbackMessage?.();
      if (fallback) this.write(`[AI] ${fallback}`, 'warning');
    } catch (error) {
      await this.agent?.dispose?.();
      this.active = false;
      this.shell.setAIMode(false);
      throw error;
    }
  }

  async exit() {
    if (!(await this.schema.leave())) return false;
    await this.dispose();
    this.shell.setAIMode(false);
    console.log(colors.success('Exited AI authoring mode.'));
    return true;
  }

  async dispose() {
    await this.agent?.dispose();
    this.busy = false;
    this.queuedRequests = [];
    this.active = false;
  }

  showHelp() {
    this.write('AI authoring commands', 'header');
    this.write('Unprefixed input is sent to AI. Commands always start with /.', 'muted');
    this.writeLines(formatAIHelpLines().map((line) => colors.text(line)));
  }

  showPrivacy() {
    this.write('Effective AI privacy policy', 'header');
    this.writeLines(formatPrivacyLines(this.agent.getCloudPolicy()));
  }

  showStatus() {
    const lines = formatAIStatusLines({
      ...this.agent.getStatus(),
      activity: this.busy ? 'processing' : 'idle',
      queuedRequestCount: this.queuedRequests.length,
    });
    this.write('AI authoring status', 'header');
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
      else await this.requests.process(input, this.schema.showOutcome);
      return;
    }
    if (this.busy && !isCommandAllowedWhileBusy(command, args)) {
      throw new Error(
        `AI is processing. Wait for it to finish or use /cancel; ${rawCommand} is unavailable while busy.`
      );
    }
    if (!Object.hasOwn(this.commands, command)) throw new Error(`Unknown AI command: /${command}`);
    await this.commands[command](args);
  }
}

export { AI_HELP_COMMANDS, formatAIHelpLines, formatAIStatusLines, formatAuthPrompt };
