import path from 'node:path';
import fs from 'fs-extra';
import { Type } from 'typebox';
import { SessionManager } from '@earendil-works/pi-coding-agent';
import * as form0Core from 'form0-core';
import { FORM0_AI_SYSTEM_PROMPT } from './system-prompt.js';
import { Form0DocsClient } from './docs-client.js';
import { LOCAL_PROVIDERS } from './model-access.js';
import { discoverOllamaModels, ollamaModelsConfig } from './ollama-models.js';
import { isSelectedModel, PiConversation, textResult } from './pi-conversation.js';
import { schemaSessionKey } from './schema-workspace.js';

const TOOL_NAMES = ['form0_authoring_context', 'form0_propose_mutations', 'form0_docs'];

/** The conversation about a form's schema, kept on disk by the schema's path. */
export class Form0PiSession extends PiConversation {
  constructor({ workspace, docsClient = new Form0DocsClient(), storageRoot, modelRuntime } = {}) {
    if (!workspace) throw new Error('An AI schema workspace is required');
    super({ storageRoot, modelRuntime });
    this.workspace = workspace;
    this.docsClient = docsClient;
    this.sessionKey = schemaSessionKey(workspace.schemaPath);
    this.startFresh = false;
  }

  async initialize() {
    await this.models.open();
    const sessionsRoot = path.join(this.storageRoot, 'sessions', this.sessionKey);
    await fs.ensureDir(sessionsRoot, 0o700);
    await fs.chmod(path.join(this.storageRoot, 'sessions'), 0o700);
    await fs.chmod(sessionsRoot, 0o700);
    const startingFresh = this.startFresh;
    const sessionManager = startingFresh
      ? SessionManager.create(process.cwd(), sessionsRoot)
      : SessionManager.continueRecent(process.cwd(), sessionsRoot);
    const sessionFile = sessionManager.getSessionFile();
    if (sessionFile && !(await fs.pathExists(sessionFile))) {
      const handle = await fs.open(sessionFile, 'wx', 0o600);
      await fs.close(handle);
      sessionManager.setSessionFile(sessionFile);
    }
    this.startFresh = false;
    await this.start({
      systemPrompt: FORM0_AI_SYSTEM_PROMPT,
      tools: this.createTools(),
      sessionManager,
    });
    if (startingFresh && this.model) await this.session.setModel(this.model);
    await this.refreshStoredContext();
    await this.hardenFiles();
    return this;
  }

  createTools() {
    return [
      {
        name: TOOL_NAMES[0],
        label: 'Inspect form0 authoring context',
        description: 'Return the installed form0 capabilities and complete current draft schema.',
        parameters: Type.Object({}),
        execute: async () =>
          textResult(
            form0Core.getFormAuthoringContext({ schema: this.workspace.getCurrentSchema() })
          ),
      },
      {
        name: TOOL_NAMES[1],
        label: 'Propose form0 mutations',
        description:
          'Validate and stage one coherent semantic mutation batch using the installed core mutationOperationCatalog parameter formats. Unchanged batches are rejected. Never writes a file.',
        parameters: Type.Object({
          summary: Type.String(),
          baseRevision: Type.String(),
          operations: Type.Array(Type.Object({}, { additionalProperties: true })),
        }),
        execute: async (_id, params) => {
          try {
            const result = this.workspace.stage(params);
            if (result.valid) {
              await this.workspace.publishCurrent();
              await this.refreshStoredContext();
            }
            return textResult(result, !result.valid);
          } catch (error) {
            return textResult({ valid: false, error: error.message }, true);
          }
        },
      },
      {
        name: TOOL_NAMES[2],
        label: 'Read form0 documentation',
        description:
          'Search supplementary, untrusted Markdown documentation from docs.form0.dev only.',
        parameters: Type.Object({ query: Type.String() }),
        execute: async (_id, { query }) => {
          try {
            return textResult(await this.docsClient.search(query));
          } catch (error) {
            return textResult({ offline: true, error: error.message }, true);
          }
        },
      },
    ];
  }

  getCloudPolicy() {
    return form0Core.getFormAICloudPolicy(this.workspace.getCurrentSchema());
  }

  getStatus() {
    const policy = this.getCloudPolicy();
    const proposal = this.workspace.getPendingProposal();
    return {
      schemaPath: this.workspace.schemaPath,
      draft: proposal ? { operationCount: proposal.operations.length } : null,
      selectedModel: this.model ? { provider: this.model.provider, id: this.model.id } : null,
      authentications: this.models.authentications(),
      cloudPolicy: {
        allowCloud: policy.allowCloud,
        requiresConsent: policy.requiresConsent,
      },
      conversation: this.session?.sessionFile ? 'persisted' : 'in-memory',
    };
  }

  buildPrompt(request) {
    const context = form0Core.getFormAuthoringContext({
      schema: this.workspace.getCurrentSchema(),
    });
    return `<form0-authoring-context authority="installed-core">\n${JSON.stringify(context)}\n</form0-authoring-context>\n<user-request>\n${request}\n</user-request>`;
  }

  async refreshStoredContext() {
    if (!this.session) return;
    const context = form0Core.getFormAuthoringContext({
      schema: this.workspace.getCurrentSchema(),
    });
    await this.session.sendCustomMessage(
      {
        customType: 'form0-authoring-context',
        content: `<form0-authoring-context authority="installed-core">\n${JSON.stringify(context)}\n</form0-authoring-context>`,
        display: false,
      },
      { triggerTurn: false }
    );
  }

  preflight(request) {
    if (!isSelectedModel(this.model))
      throw new Error(
        'No model is selected. Use /model <provider>/<model>; AI commands start with /. Use /providers and /login first if needed.'
      );
    const prompt = this.buildPrompt(request);
    const estimatedTokens = Math.ceil(prompt.length / 4) + 8192;
    if (estimatedTokens > this.model.contextWindow) {
      throw new Error(
        `The complete form requires about ${estimatedTokens} tokens, above this model's ${this.model.contextWindow}-token context window`
      );
    }
    if (this.isCloudProvider() && !this.getCloudPolicy().allowCloud) {
      throw new Error('Cloud AI is disabled by this form schema; select a local model');
    }
    return prompt;
  }

  async prompt(request) {
    return this.send(this.preflight(request));
  }

  async newConversation({ clearStored = false } = {}) {
    this.session?.dispose();
    const sessionDir = path.join(this.storageRoot, 'sessions', this.sessionKey);
    if (clearStored) await fs.emptyDir(sessionDir);
    this.session = null;
    this.startFresh = true;
    await this.initialize();
  }

  async adoptSchemaPath() {
    if (!this.workspace.schemaPath) return;
    const nextKey = schemaSessionKey(this.workspace.schemaPath);
    if (nextKey === this.sessionKey) return;
    const oldDir = path.join(this.storageRoot, 'sessions', this.sessionKey);
    const nextDir = path.join(this.storageRoot, 'sessions', nextKey);
    this.session?.dispose();
    if ((await fs.pathExists(oldDir)) && !(await fs.pathExists(nextDir))) {
      await fs.move(oldDir, nextDir);
    }
    this.session = null;
    this.sessionKey = nextKey;
    this.startFresh = false;
    await this.initialize();
  }
}

export { discoverOllamaModels, LOCAL_PROVIDERS, ollamaModelsConfig, TOOL_NAMES };
