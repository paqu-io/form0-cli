import path from 'node:path';
import fs from 'fs-extra';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai';

/** Where Pi keeps its files, with a key for a provider that is never called. */
export async function writeModelFiles(storageRoot) {
  await fs.writeJson(path.join(storageRoot, 'auth.json'), {
    openai: { type: 'api_key', key: 'test-only-key' },
  });
  await fs.writeJson(path.join(storageRoot, 'models.json'), { providers: {} });
}

const NONE = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const said = (model, content) => ({
  role: 'assistant',
  content,
  api: model.api,
  provider: model.provider,
  model: model.id,
  timestamp: Date.now(),
  usage: { ...NONE, totalTokens: 0, cost: { ...NONE, total: 0 } },
});

/**
 * Selects a cloud model and puts a script in its place; Pi's own loop and the tools stay real.
 * @param {object} conversation a `PiConversation` that has started
 * @param {(Array<object> | string)[]} turns what the model says, one turn after the other: the
 *   commands it gives together, or the text it ends with
 * @returns {Promise<object[]>} what each turn was sent
 */
export async function scriptModel(conversation, turns) {
  const model = conversation.modelRuntime
    .getModels('openai')
    .find(({ contextWindow }) => contextWindow >= 100_000);
  await conversation.selectModel(`openai/${model.id}`);
  const sent = [];
  conversation.session.agent.streamFunction = (_model, context, { signal } = {}) => {
    const stream = createAssistantMessageEventStream();
    if (signal?.aborted) {
      // As a provider: stopped before anything is sent.
      const message = { ...said(model, []), stopReason: 'aborted' };
      stream.push({ type: 'error', reason: 'aborted', error: message });
      return stream;
    }
    sent.push(structuredClone(context));
    const turn = turns.shift() ?? 'Nothing more in the script.';
    const isText = typeof turn === 'string';
    const content = isText
      ? [{ type: 'text', text: turn }]
      : turn.map((command, index) => ({
          type: 'toolCall',
          id: `call-${sent.length}-${index}`,
          name: 'form0_record_execute',
          arguments: command,
        }));
    const stopReason = isText ? 'stop' : 'toolUse';
    stream.push({
      type: 'done',
      reason: stopReason,
      message: { ...said(model, content), stopReason },
    });
    return stream;
  };
  return sent;
}
