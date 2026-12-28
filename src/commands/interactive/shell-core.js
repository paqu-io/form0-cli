import readline from 'readline';
import { READLINE_CONFIG } from '../../utils/constants.js';
import { showWelcomeBanner } from '../../utils/display-utils.js';
import { completer } from '../../utils/completion-utils.js';
import { loadConfig } from '../../utils/config.js';
import { colors } from '../../utils/theme.js';
import { t } from '../../utils/i18n.js';
import { ServerManager } from './managers/server-manager.js';
import { CommandHandler } from './command-handler.js';
import { resolveProjectConfig } from '../../utils/project-config.js';
import { SchemaEditor } from './managers/schema-editor.js';
import { FillManager } from './managers/fill-manager.js';
import { createPastedRequest } from './ai/pasted-request.js';
import { hasConfiguredAppDevServer } from '../../utils/app-dev-server.js';

/**
 * Manages the interactive shell core functionality
 */
export class ShellCore {
  constructor(schemaManager, engineRunner, fileWatcher, options = {}) {
    this.schemaManager = schemaManager;
    this.engineRunner = engineRunner;
    this.fileWatcher = fileWatcher;
    this.rl = null;
    this.serverManager = null;
    this.commandHandler = null;
    this.schemaEditor = null;
    this.fillManager = null;
    this.pasted = null;
    this.schemaMode = false;
    this.aiMode = false;
    this.aiBusy = false;
    this.promptHeld = false;
    this.options = options;
  }

  /**
   * Initialize the readline interface and managers
   */
  async initializeReadline() {
    this.rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: colors.brand('form0> '),
      completer: (line) => this.complete(line), // Enable tab completion
      history: [], // Enable command history (↑/↓ arrows)
      historySize: READLINE_CONFIG.historySize,
    });
    this.schemaManager.setReadlineInterface(this.rl);
    this.pasted = createPastedRequest(this.rl);

    // Initialize managers
    this.serverManager = new ServerManager(this.schemaManager, this.fileWatcher, this.rl, this);
    this.schemaEditor = new SchemaEditor(
      this.schemaManager,
      this.engineRunner,
      this.serverManager,
      this.rl,
      this
    );
    this.fillManager = new FillManager(this.schemaManager, this);
    const { AIManager } = await import('./managers/ai-manager.js');
    this.aiManager = new AIManager(
      this.schemaManager,
      this.engineRunner,
      this.serverManager,
      this.rl,
      this,
      this.options.ai || {}
    );
    // Pass shell reference to command handler for readline coordination
    this.commandHandler = new CommandHandler(
      this.schemaManager,
      this.engineRunner,
      this.fileWatcher,
      this.serverManager,
      this.rl,
      this, // Pass shell reference for readline coordination
      this.schemaEditor,
      this.aiManager,
      this.fillManager
    );

    // Set circular dependency for file watcher to access server manager
    this.fileWatcher.setServerManager(this.serverManager);

    // Set up initial SIGINT handler for readline
    this.rl.on('SIGINT', () => {
      if (this.serverManager.isServerRunning()) {
        // This should not happen since we override it in server mode
        return;
      }
      if (this.dropsPasted() || this.staysForUnsaved()) return;
      this.cleanup();
      console.log(colors.brandBold('\n' + t('interactive.goodbye')));
      process.exit(0);
    });
  }

  /**
   * Start the interactive shell
   */
  async start() {
    // Load configuration first
    await loadConfig();

    await this.initializeReadline();

    showWelcomeBanner();
    console.log(colors.brandBold(t('interactive.welcome')));
    console.log(colors.textSecondary(t('interactive.typeHelp') + '\n'));

    // Smart initialization: Auto-load schema or offer to initialize
    const { config } = await resolveProjectConfig(process.cwd());
    const isAppProject = hasConfiguredAppDevServer(config?.devServer);
    const schemaPromptOnStart =
      config?.cli && typeof config.cli.schemaPromptOnStart === 'boolean'
        ? config.cli.schemaPromptOnStart
        : true;

    if (this.options.schemaPath) {
      await this.schemaManager.loadSchema(this.options.schemaPath);
    } else if (this.options.initialAI) {
      // Direct AI authoring intentionally starts from the canonical in-memory empty form.
    } else if (!isAppProject && schemaPromptOnStart) {
      await this.schemaManager.smartInit();
    } else if (!isAppProject && !schemaPromptOnStart) {
      await this.schemaManager.smartInit({ allowPrompt: false });
    }

    this.rl.on('line', (input) => this.handleLine(input));

    this.rl.on('close', () => {
      this.cleanup();
      console.log(colors.brandBold('\n' + t('interactive.goodbye')));
      process.exit(0);
    });

    if (this.options.initialAI) {
      try {
        await this.aiManager.enter();
      } catch (error) {
        console.log(colors.error(`[AI] ${error.message}`));
      }
    }
    this.rl.prompt();
  }

  async handleLine(input) {
    // Pressing Enter is the signal that ends a prompt hold.
    this.promptHeld = false;
    const whole = this.pasted ? this.pasted.take(input) : input;
    this.refreshPrompt(false);
    const trimmed = whole?.trim();
    if (trimmed) {
      await this.commandHandler.handleCommand(trimmed);
    }
    if (!this.promptHeld) {
      // Commands can open or close rows without changing modes: draw the state after this line.
      this.refreshPrompt(false);
      // An AI request ends while the next line is being typed: the cursor stays where it is.
      this.rl.prompt(true);
    }
  }

  /**
   * Stop drawing the prompt until the next Enter. An app that shares the
   * terminal (Expo prints its QR code after the dev server starts) would
   * otherwise print its next line after "form0> ", which breaks a QR code.
   */
  holdPrompt() {
    this.promptHeld = true;
  }

  isPromptHeld() {
    return this.promptHeld === true;
  }

  releasePrompt() {
    this.promptHeld = false;
  }

  /**
   * Prompt the user (used by file watcher for re-prompting)
   */
  prompt() {
    if (this.rl) {
      this.refreshPrompt();
    }
  }

  /** Tab: the fill mode has commands of its own. */
  complete(line) {
    if (this.aiMode) return this.aiManager?.complete?.(line) ?? completer(line);
    return this.fillManager?.isActive() ? this.fillManager.complete(line) : completer(line);
  }

  /** Whether Ctrl+C is taken as a first try to leave: a record has changes that aren't saved. */
  staysForUnsaved() {
    if (!this.fillManager?.isActive() || !this.fillManager.staysForUnsaved('\n')) return false;
    this.rl.prompt();
    return true;
  }

  /** Whether Ctrl+C only drops a request that was pasted and not sent yet. */
  dropsPasted() {
    if (!this.pasted?.drop()) return false;
    this.rl.write(null, { ctrl: true, name: 'e' });
    this.rl.write(null, { ctrl: true, name: 'u' });
    console.log();
    this.refreshPrompt();
    return true;
  }

  setSchemaMode(enabled) {
    this.schemaMode = Boolean(enabled);
    this.refreshPrompt(false);
  }

  isSchemaMode() {
    return this.schemaMode;
  }

  setAIMode(enabled) {
    this.aiMode = Boolean(enabled);
    if (!this.aiMode) this.aiBusy = false;
    this.pasted?.setOn(this.aiMode);
    this.refreshPrompt(false);
  }

  setAIBusy(enabled) {
    this.aiBusy = Boolean(enabled);
    this.refreshPrompt(false);
  }

  getPromptString() {
    // More of a pasted request, which Enter sends.
    if (this.pasted?.isWaiting()) return colors.textMuted('… ');
    const parts = [];
    if (this.serverManager && this.serverManager.isServerRunning()) {
      parts.push('server');
    }
    // What one works on, then who does it.
    const isFilling = this.aiMode
      ? this.aiManager?.working === 'fill'
      : this.fillManager?.isActive() === true;
    if (isFilling) {
      parts.push('fill');
    } else if (this.schemaMode || this.aiMode) {
      parts.push('schema');
    }
    if (this.aiMode) {
      parts.push('ai');
    }
    if (this.aiBusy) {
      parts.push('busy');
    }

    if (parts.length === 0) {
      return colors.brand('form0> ');
    }

    const rows = isFilling ? this.fillManager.openRows() : '';
    return (
      colors.brand('form0') +
      colors.textSecondary(`(${parts.join(',')})${rows ? ` ${rows}` : ''}`) +
      colors.brand('> ')
    );
  }

  refreshPrompt(showPrompt = true) {
    if (!this.rl) {
      return;
    }
    this.rl.setPrompt(this.getPromptString());
    if (showPrompt && !this.promptHeld) {
      this.rl.prompt(true);
    }
  }

  /**
   * Cleanup resources on exit
   */
  cleanup() {
    if (this.serverManager) {
      this.serverManager.cleanup();
    }

    void this.aiManager?.dispose?.();
    this.fillManager?.end();

    this.fileWatcher.cleanup();
    this.pasted?.setOn(false);
    if (this.rl) {
      this.rl.close();
      this.rl = null;
    }
  }
}
