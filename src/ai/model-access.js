import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { ModelRuntime, SettingsManager } from '@earendil-works/pi-coding-agent';
import { discoverOllamaModels, ollamaModelsConfig } from './ollama-models.js';

export const LOCAL_PROVIDERS = new Set(['ollama', 'llama.cpp', 'llamacpp']);

const messageOf = (error) => (error instanceof Error ? error.message : String(error));

/**
 * The AI providers and models there are, how one signs in to them, and the model that is selected:
 * what every conversation needs, whatever it is about. Kept in one folder that only the user can
 * read, and the same for all forms.
 */
export class AIModelAccess {
  /**
   * @param {object} [options]
   * @param {string} [options.storageRoot]
   * @param {object} [options.runtime] Pi's `ModelRuntime`; made on `open` if not given
   */
  constructor({ storageRoot, runtime } = {}) {
    this.storageRoot = storageRoot || path.join(os.homedir(), '.form0-cli', 'ai');
    this.runtime = runtime;
    this.settings = null;
    this.selected = null;
  }

  /** Reads what is stored, and finds a local Ollama the first time. */
  async open() {
    await fs.ensureDir(this.storageRoot, 0o700);
    await fs.chmod(this.storageRoot, 0o700);
    const modelsPath = path.join(this.storageRoot, 'models.json');
    if (!(await fs.pathExists(modelsPath))) {
      const ollamaModels = await discoverOllamaModels();
      if (ollamaModels.length > 0) {
        await fs.writeJson(modelsPath, ollamaModelsConfig(ollamaModels), {
          spaces: 2,
          mode: 0o600,
        });
      }
    }
    this.runtime ||= await ModelRuntime.create({
      authPath: path.join(this.storageRoot, 'auth.json'),
      modelsPath,
      modelsStorePath: path.join(this.storageRoot, 'models-cache.json'),
    });
    this.settings = SettingsManager.create(process.cwd(), this.storageRoot, {
      projectTrusted: false,
    });
    if (!this.settings.getGlobalSettings().compaction) this.settings.setCompactionEnabled(true);
  }

  async hardenFiles() {
    for (const name of ['auth.json', 'models.json', 'models-cache.json', 'settings.json']) {
      const file = path.join(this.storageRoot, name);
      if (await fs.pathExists(file)) await fs.chmod(file, 0o600);
    }
  }

  /** Writes the settings that wait to be written. */
  async keep() {
    await this.settings?.flush();
    await this.hardenFiles();
  }

  isCloud(provider = this.selected?.provider) {
    return provider ? !LOCAL_PROVIDERS.has(provider.toLowerCase()) : true;
  }

  listProviders() {
    return this.runtime.getProviders().map((provider) => ({
      id: provider.id,
      name: provider.name || provider.id,
      authTypes: Object.keys(provider.auth),
      auth: this.runtime.getProviderAuthStatus(provider.id),
      models: this.runtime.getModels(provider.id).map((model) => model.id),
    }));
  }

  /** The providers one has signed in to, without any credential. */
  authentications() {
    return this.runtime
      .getProviders()
      .map((provider) => {
        const status = this.runtime.getProviderAuthStatus(provider.id);
        if (!status.configured) return null;
        return {
          provider: provider.id,
          type: this.runtime.isUsingOAuth(provider.id) ? 'oauth' : 'api_key',
          source: status.source || 'configured',
          label: status.label || null,
          subscription: this.runtime.isUsingSubscription(provider.id),
        };
      })
      .filter(Boolean);
  }

  async refresh(providers) {
    try {
      const result = await this.runtime.refresh({
        ...(providers ? { providers } : {}),
        allowNetwork: true,
      });
      return {
        aborted: result.aborted,
        errors: [...result.errors].map(([provider, error]) => ({
          provider,
          message: messageOf(error),
        })),
      };
    } catch (error) {
      const provider = providers?.length === 1 ? providers[0] : 'provider';
      return { aborted: false, errors: [{ provider, message: messageOf(error) }] };
    } finally {
      await this.hardenFiles();
    }
  }

  async login(provider, type, interaction) {
    try {
      return await this.runtime.login(provider, type, interaction, {
        getDeviceId: () => this.settings.getOrCreateDeviceId(),
      });
    } finally {
      await this.keep();
    }
  }

  /** The one selected last, as `<provider>/<model>`, also when it is no longer there. */
  savedReference() {
    const provider = this.settings?.getDefaultProvider();
    const model = this.settings?.getDefaultModel();
    return provider && model ? `${provider}/${model}` : null;
  }

  /**
   * A model by its name, looked for once more at its provider when it isn't known.
   * @param {string} reference `<provider>/<model>`
   * @param {(provider: string) => void} [allow] throws for a provider that can't be used
   */
  async find(reference, allow) {
    const separator = reference.indexOf('/');
    if (separator < 1) throw new Error('Use <provider>/<model>');
    const provider = reference.slice(0, separator);
    const modelId = reference.slice(separator + 1);
    allow?.(provider);
    let model = this.runtime.getModel(provider, modelId);
    if (!model) {
      await this.refresh([provider]);
      model = this.runtime.getModel(provider, modelId);
    }
    if (!model) throw new Error(`Unknown model: ${reference}`);
    return model;
  }
}
