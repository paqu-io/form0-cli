import fs from 'fs-extra';
import { createAgentSession, DefaultResourceLoader } from '@earendil-works/pi-coding-agent';
import { AIModelAccess } from './model-access.js';

const isSelectedModel = (model) =>
  Boolean(model?.provider && model.id && model.provider !== 'unknown' && model.id !== 'unknown');

/** A tool's answer, as the model reads it. */
export const textResult = (value, isError = false) => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  isError,
});

function assistantResponse(messages) {
  const message = [...messages].reverse().find((candidate) => candidate.role === 'assistant');
  if (!message) return '';
  if (message.stopReason === 'error') {
    throw new Error(message.errorMessage || 'The selected provider could not complete the request');
  }
  if (!Array.isArray(message.content)) return '';
  return message.content
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('');
}

/**
 * A conversation with a model, over Pi, with only the tools it is given: none of Pi's own, nor any
 * file of the project. What it is about is its subclass's: the instructions, the tools, what goes
 * with a request, and `getCloudPolicy`.
 */
export class PiConversation {
  /**
   * @param {object} [options]
   * @param {string} [options.storageRoot]
   * @param {object} [options.modelRuntime]
   * @param {AIModelAccess} [options.models] another conversation's, to share its model
   */
  constructor({ storageRoot, modelRuntime, models } = {}) {
    this.models = models ?? new AIModelAccess({ storageRoot, runtime: modelRuntime });
    this.session = null;
    this.modelFallbackMessage = null;
  }

  get storageRoot() {
    return this.models.storageRoot;
  }
  get modelRuntime() {
    return this.models.runtime;
  }
  get settingsManager() {
    return this.models.settings;
  }
  get model() {
    return this.models.selected;
  }
  set model(model) {
    this.models.selected = model;
  }

  /**
   * Starts it, or goes on with the one `sessionManager` has. `models` are open by then.
   * @param {{ systemPrompt: string, tools: object[], sessionManager: object }} options
   */
  async start({ systemPrompt, tools, sessionManager }) {
    const resourceLoader = new DefaultResourceLoader({
      cwd: process.cwd(),
      agentDir: this.storageRoot,
      settingsManager: this.settingsManager,
      noExtensions: true,
      noSkills: true,
      noPromptTemplates: true,
      noThemes: true,
      noContextFiles: true,
      systemPrompt,
    });
    await resourceLoader.reload();
    const result = await createAgentSession({
      cwd: process.cwd(),
      agentDir: this.storageRoot,
      modelRuntime: this.modelRuntime,
      model: this.model,
      noTools: 'builtin',
      tools: tools.map(({ name }) => name),
      customTools: tools,
      resourceLoader,
      sessionManager,
      settingsManager: this.settingsManager,
    });
    this.session = result.session;
    this.model = isSelectedModel(result.session.model) ? result.session.model : null;
    this.modelFallbackMessage = result.modelFallbackMessage?.split('\n')[0] || null;
  }

  async hardenFiles() {
    await this.models.hardenFiles();
    const sessionFile = this.session?.sessionFile;
    if (sessionFile && (await fs.pathExists(sessionFile))) await fs.chmod(sessionFile, 0o600);
  }

  isCloudProvider(provider) {
    return this.models.isCloud(provider);
  }

  async listProviders() {
    return this.models.listProviders();
  }

  async refreshModels(providers) {
    return this.models.refresh(providers);
  }

  getSavedModelReference() {
    return this.models.savedReference();
  }

  takeModelFallbackMessage() {
    const message = this.modelFallbackMessage;
    this.modelFallbackMessage = null;
    return message;
  }

  async login(provider, type, interaction) {
    return this.models.login(provider, type, interaction);
  }

  /** Takes up the model that was selected in another conversation meanwhile. */
  async takeUpModel() {
    if (this.model && this.session && this.session.model !== this.model)
      await this.session.setModel(this.model);
  }

  async selectModel(reference) {
    const model = await this.models.find(reference, (provider) => {
      if (this.isCloudProvider(provider) && !this.getCloudPolicy().allowCloud)
        throw new Error('Cloud AI is disabled by this form schema');
    });
    await this.session.setModel(model, { persist: true });
    await this.models.keep();
    await this.hardenFiles();
    this.model = model;
    return model;
  }

  /** @param {string} sent all that goes with a request @throws when it can't be sent, saying why */
  checkRequest(sent) {
    if (!isSelectedModel(this.model))
      throw new Error(
        'No model is selected. Use /model <provider>/<model>; AI commands start with /. Use /providers and /login first if needed.'
      );
    const estimatedTokens = Math.ceil(sent.length / 4) + 8192;
    if (estimatedTokens > this.model.contextWindow) {
      throw new Error(
        `The complete form requires about ${estimatedTokens} tokens, above this model's ${this.model.contextWindow}-token context window`
      );
    }
    if (this.isCloudProvider() && !this.getCloudPolicy().allowCloud) {
      throw new Error('Cloud AI is disabled by this form schema; select a local model');
    }
  }

  /** Sends a request, waits for all that follows from it, and gives the text it ends with. */
  async send(prompt) {
    const firstResponseIndex = this.session.messages.length;
    await this.session.prompt(prompt);
    await this.session.waitForIdle();
    await this.hardenFiles();
    return assistantResponse(this.session.messages.slice(firstResponseIndex));
  }

  async abort() {
    await this.session?.abort();
  }

  async dispose() {
    if (this.session?.isStreaming) await this.session.abort();
    this.session?.dispose();
    await this.hardenFiles();
  }
}
