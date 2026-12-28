import { clearLine, cursorTo } from 'node:readline';
import { terminalText } from './ai-texts.js';

const CANCELLED = '[AI] Request cancelled; queued follow-ups cleared.';

/**
 * The requests to the AI, one at a time: those typed meanwhile wait for their turn.
 * @param {object} manager the AI mode, which has the queue (`busy`, `queuedRequests`)
 */
export function createRequestQueue(manager) {
  let isCancelled = false;

  /** The prompt, which waits below while the AI works. */
  function clearPromptLine() {
    const { readline } = manager;
    if (!readline?.terminal || !readline.output) return;
    clearLine(readline.output, 0);
    cursorTo(readline.output, 0);
  }

  return {
    /** Writes something above the prompt, and gives the prompt back with what is being typed. */
    aside(write) {
      clearPromptLine();
      write();
      if (manager.busy) manager.shell.prompt?.();
    },

    add(request) {
      manager.queuedRequests.push(request);
      manager.write(`Queued follow-up (${manager.queuedRequests.length} pending).`, 'muted');
    },

    /** @param {string} initialRequest @param {(response: string) => void} showOutcome */
    async process(initialRequest, showOutcome) {
      manager.busy = true;
      isCancelled = false;
      manager.shell.setAIBusy(true);
      let request = initialRequest;
      let isTyped = true;
      let lastResponse = '';
      try {
        while (request) {
          if (!(await manager.models.ensureCloudConsent())) {
            manager.queuedRequests = [];
            return;
          }
          clearPromptLine();
          // The first one is there, just typed; one that waited may be far above.
          if (!isTyped) manager.write(`› ${request}`, 'accent');
          isTyped = false;
          const { model } = manager.agent;
          const modelReference = model ? ` with ${model.provider}/${model.id}` : '';
          manager.write(`[AI] Thinking${modelReference}…`, 'muted');
          manager.shell.prompt?.();
          const response = await manager.workNow().carryOut(request);
          lastResponse = response;
          clearPromptLine();
          if (isCancelled) {
            manager.write(CANCELLED, 'warning');
            return;
          }
          if (response) manager.write(terminalText(response));
          request = manager.queuedRequests.shift();
        }
        showOutcome(lastResponse);
      } catch (error) {
        clearPromptLine();
        manager.queuedRequests = [];
        if (isCancelled) {
          manager.write(CANCELLED, 'warning');
          return;
        }
        throw error;
      } finally {
        manager.busy = false;
        isCancelled = false;
        manager.shell.setAIBusy(false);
      }
    },

    cancel() {
      if (!manager.busy) {
        manager.write('No AI request is currently processing.', 'muted');
        return;
      }
      isCancelled = true;
      manager.queuedRequests = [];
      manager.write('[AI] Cancelling request…', 'warning');
      void manager.agent.abort().catch((error) => {
        isCancelled = false;
        manager.write(`❌ Could not cancel AI request: ${error.message}`, 'error');
      });
    },
  };
}
