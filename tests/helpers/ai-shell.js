import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { Form0PiSession } from '../../src/ai/pi-session.js';
import { AIManager } from '../../src/commands/interactive/managers/ai-manager.js';
import { writeModelFiles } from './scripted-model.js';
import { shellWith, typed } from './shell.js';

/** A shell in a folder of its own; `answers`: what the person types when asked, in order. */
export async function shellIn(t, schema) {
  const storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'form0-ai-mode-'));
  await writeModelFiles(storageRoot);
  const asked = [];
  const answers = [];
  const presentation = {
    write: (text) => console.log(text),
    writeLines: (lines) => lines.forEach((line) => console.log(line)),
    prompt: async ({ message }) => {
      asked.push(message.trim());
      assert.ok(answers.length > 0, `Nothing to answer: ${message}`);
      return answers.shift();
    },
  };
  const opened = shellWith(
    schema,
    (shell, schemaManager) =>
      new AIManager(
        schemaManager,
        { resetEngine() {} },
        { updateDevServerSchema() {}, previewSchema() {} },
        null,
        shell,
        {
          presentation,
          sessionFactory: (input) => new Form0PiSession({ ...input, storageRoot }),
        }
      )
  );
  const { shell } = opened;
  const ai = shell.aiManager;
  t.after(async () => {
    await ai.dispose();
    shell.fillManager.close();
    await fs.remove(storageRoot);
  });
  return {
    ...opened,
    ai,
    asked,
    answers,
    folder: storageRoot,
    type: (...lines) => typed(shell, ...lines),
    /** Selects a cloud model, before anything is filled in. */
    async select() {
      const model = ai.agent.modelRuntime
        .getModels('openai')
        .find(({ contextWindow }) => contextWindow >= 100_000);
      await ai.agent.selectModel(`openai/${model.id}`);
      return model;
    },
  };
}
