import { SessionManager } from '@earendil-works/pi-coding-agent';
import { getFormAICloudPolicy } from 'form0-core';
import { fillPrompt } from './fill-prompt.js';
import { formQuestions } from './form-questions.js';
import { commandsForAI, createFormTool } from './form-tool.js';
import { PiConversation } from './pi-conversation.js';

/**
 * The conversation about a record (2026-12-27): the AI fills in the form the person has open. It is
 * only in memory, since it holds answers.
 */
export class FormFillSession extends PiConversation {
  /**
   * @param {object} options
   * @param {object} options.authored the schema as its author wrote it
   * @param {object} options.form `openTypedForm`'s
   * @param {Function} options.ask `createFormTool`'s, as `confirm` and `show`
   * @param {object} [options.models] and the others of `PiConversation`
   */
  constructor({ authored, form, ask, confirm, show, ...access }) {
    super(access);
    this.authored = authored;
    this.form = form;
    this.tool = createFormTool({ form, ask, confirm, show });
  }

  async initialize() {
    if (!this.models.settings) await this.models.open();
    const { commands } = this.form;
    this.instructions = fillPrompt({
      form: this.authored.form,
      definitions: commandsForAI(commands.definitions),
      questions: await formQuestions(commands),
    });
    await this.newConversation();
    return this;
  }

  /** Starts it, or starts over: the form stays as it is. */
  async newConversation() {
    this.session?.dispose();
    await this.start({
      systemPrompt: this.instructions,
      tools: [this.tool],
      sessionManager: SessionManager.inMemory(process.cwd()),
    });
    await this.hardenFiles();
  }

  getStatus() {
    const { model } = this;
    return {
      selectedModel: model ? { provider: model.provider, id: model.id } : null,
      authentications: this.models.authentications(),
      cloudPolicy: { allowCloud: this.getCloudPolicy().allowCloud, requiresConsent: true },
      conversation: 'only in memory',
    };
  }

  getCloudPolicy() {
    return getFormAICloudPolicy(this.authored);
  }

  /** Whether a request can be sent now. @throws when it can't, saying why */
  preflight(request) {
    this.checkRequest(this.instructions + request);
    return request;
  }

  async prompt(request) {
    return this.send(this.preflight(request));
  }
}
