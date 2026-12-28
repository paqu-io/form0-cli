/** The models a local Ollama has, none when it isn't running. */
export async function discoverOllamaModels(fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') return [];
  try {
    const response = await fetchImpl('http://127.0.0.1:11434/api/tags', {
      signal: AbortSignal.timeout(750),
    });
    if (!response.ok) return [];
    const body = await response.json();
    return (Array.isArray(body.models) ? body.models : [])
      .map((model) => model?.name)
      .filter((name) => typeof name === 'string' && name.length > 0);
  } catch {
    return [];
  }
}

/** Those as Pi's `models.json` has them. */
export function ollamaModelsConfig(modelIds) {
  return {
    providers: {
      ollama: {
        name: 'Ollama (local)',
        baseUrl: 'http://127.0.0.1:11434/v1',
        api: 'openai-completions',
        apiKey: 'ollama',
        models: modelIds.map((id) => ({ id })),
      },
    },
  };
}
