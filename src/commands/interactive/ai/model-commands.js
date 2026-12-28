import { isYes } from './ai-texts.js';

/**
 * Choosing a provider and a model, signing in, and the consent to send a form to one in the cloud:
 * the same whatever the AI works on.
 * @param {object} manager the AI mode: its `agent` now, its `presentation`, `write`, `writeLines`, `ask`
 */
export function createModelCommands(manager) {
  // The cloud provider that the user agreed to, for as long as it stays the selected one.
  let consentedProvider = null;
  // Those that may be sent what a record says, until the AI is left or another form is loaded.
  const fillProviders = new Set();

  async function refreshCatalogs(providers) {
    if (typeof manager.agent?.refreshModels !== 'function') return;
    const result = await manager.agent.refreshModels(providers);
    if (result?.aborted) {
      manager.write('Model catalog refresh was cancelled; showing cached models.', 'warning');
    }
    for (const error of result?.errors || []) {
      manager.write(
        `Could not refresh ${error.provider} models; showing cached models: ${error.message}`,
        'warning'
      );
    }
  }

  function authInteraction() {
    return {
      prompt: async (prompt) =>
        manager.ask(prompt.message || prompt.label, {
          signal: prompt.signal,
          type: prompt.type === 'manual_code' ? 'text' : prompt.type,
          options: prompt.options,
        }),
      notify: (event) => {
        const message = event.message || event.url || JSON.stringify(event);
        manager.write(message, 'muted');
      },
    };
  }

  async function selectModel(reference) {
    const previous = manager.agent.model?.provider;
    const model = await manager.agent.selectModel(reference);
    if (model.provider !== previous) consentedProvider = null;
    manager.write(`Selected ${model.provider}/${model.id}`, 'success');
    return model;
  }

  async function pickModel() {
    await refreshCatalogs();
    const providers = await manager.agent.listProviders();
    const current = manager.agent.model
      ? `${manager.agent.model.provider}/${manager.agent.model.id}`
      : null;
    const items = providers.flatMap((provider) =>
      provider.models.map((model) => {
        const value = `${provider.id}/${model}`;
        const availability = provider.auth?.configured
          ? provider.auth.source || 'authenticated'
          : provider.authTypes.length > 0
            ? `login: ${provider.authTypes.join('/')}`
            : 'ambient authentication';
        return {
          value,
          label: `${value}${value === current ? ' (current)' : ''}`,
          description: `${provider.name} · ${availability}`,
        };
      })
    );
    const saved = manager.agent.getSavedModelReference?.();
    if (saved && !items.some((item) => item.value === saved)) {
      items.unshift({
        value: saved,
        label: `${saved} (saved, unavailable)`,
        description: 'Authenticate the provider or restore its model configuration',
      });
    }
    if (items.length === 0) throw new Error('No models are currently available');
    const reference = await manager.presentation.select({ title: 'Select a model', items });
    if (!reference) return null;
    return selectModel(reference);
  }

  async function login(providerId, authType) {
    const providers = await manager.agent.listProviders();
    let provider = providers.find((entry) => entry.id === providerId);
    if (providerId && !provider) throw new Error(`Unknown provider: ${providerId}`);
    if (!provider) {
      const loginProviders = providers.filter((entry) => entry.authTypes.length > 0);
      if (loginProviders.length === 0) throw new Error('No providers offer interactive login');
      const selectedProvider = await manager.presentation.select({
        title: 'Select an AI provider',
        items: loginProviders.map((entry) => ({
          value: entry.id,
          label: entry.name,
          description: entry.auth?.configured ? 'configured' : entry.authTypes.join(' / '),
        })),
      });
      if (!selectedProvider) return null;
      provider = providers.find((entry) => entry.id === selectedProvider);
    }
    if (!provider) throw new Error(`Unknown provider: ${providerId}`);
    if (authType && !provider.authTypes.includes(authType)) {
      throw new Error(
        `Unsupported authentication method for ${provider.id}: ${authType} (use ${provider.authTypes.join(' or ')})`
      );
    }
    if (!authType) {
      authType = await manager.presentation.select({
        title: `Authenticate with ${provider.name}`,
        items: provider.authTypes.map((type) => ({
          value: type,
          label: type === 'api_key' ? 'API key' : type,
          description: type === 'api_key' ? 'Stored privately and never echoed' : undefined,
        })),
      });
    }
    if (!authType) return null;
    await manager.agent.login(provider.id, authType, authInteraction());
    await refreshCatalogs([provider.id]);
    manager.write(`Authenticated ${provider.id}. Select a model with /model.`, 'success');
    return provider.id;
  }

  async function ensureCloudConsent() {
    if (!manager.agent.isCloudProvider()) return true;
    const policy = manager.agent.getCloudPolicy();
    if (!policy.allowCloud) throw new Error('Cloud AI is disabled by this form schema');
    const provider = manager.agent.model?.provider;
    // A schema is its author's; a record can be about others, so it is always asked.
    const isFilling = manager.working === 'fill';
    const isAgreed = isFilling
      ? !provider || fillProviders.has(provider)
      : !policy.requiresConsent || consentedProvider === provider;
    if (isAgreed) return true;
    const what = isFilling
      ? "the form's questions, and the answers the AI reads or is given,"
      : 'the complete schema';
    const answer = await manager.ask(`Send ${what} to ${provider} for this session? (y/N)`);
    if (!isYes(answer)) return false;
    if (isFilling) fillProviders.add(provider);
    else consentedProvider = provider;
    return true;
  }

  async function showProviders() {
    const providers = await manager.agent.listProviders();
    manager.writeLines(
      providers.map((provider) => {
        const auth = provider.auth?.configured
          ? 'configured'
          : provider.authTypes.join('/') || 'ambient';
        return `${provider.id}: ${provider.models.length} model(s), ${auth}`;
      })
    );
  }

  async function showModels(id) {
    if (!id) throw new Error('Usage: /models <provider>');
    const find = async () => (await manager.agent.listProviders()).find((entry) => entry.id === id);
    if (!(await find())) throw new Error(`Unknown provider: ${id}`);
    await refreshCatalogs([id]);
    const { models } = await find();
    manager.writeLines(models.length > 0 ? models : ['No models currently known.']);
  }

  return {
    authInteraction,
    ensureCloudConsent,
    /** Consent is asked for again: the AI works on another form. */
    forgetConsent() {
      consentedProvider = null;
      fillProviders.clear();
    },
    /** The same for records only. */
    forgetFillConsent: () => fillProviders.clear(),
    commands: {
      providers: showProviders,
      models: ([provider]) => showModels(provider),
      login: ([provider, method]) => login(provider, method),
      model: ([reference]) => (reference ? selectModel(reference) : pickModel()),
    },
  };
}
