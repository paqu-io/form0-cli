import { isYes } from './ai-texts.js';

/** What the person can read while a question is open, as the form's own commands do. */
const READS = /^\/(inspect|draw)(\s|$)/;

const stopped = () => Object.assign(new Error('Request cancelled'), { name: 'AbortError' });
const valueText = (value) =>
  [value]
    .flat()
    .map((one) => one?.other ?? one?.attached ?? String(one))
    .join(', ');

/**
 * What the AI's tool asks and shows the person while a request is carried out (`createFormTool`).
 * @param {object} manager the AI mode
 * @param {object} form `openTypedForm`'s
 * @param {(answer: object) => void} note is told each answer
 */
export function createFormPerson(manager, form, note) {
  /** One line of the person's; `/cancel` stops the AI here too. */
  async function put(message, signal) {
    for (;;) {
      const typed = String(await manager.ask(message, { signal })).trim();
      if (typed === '/cancel') {
        manager.requests.cancel();
        throw stopped();
      }
      if (!READS.test(typed)) return typed;
      manager.writeLines([await form.run(typed.slice(1))]);
    }
  }

  return {
    show({ line, text, full }) {
      note(full);
      manager.requests.aside(() => {
        if (line) manager.write(`  ${line}`, 'accent');
        manager.writeLines(text.split('\n').map((part) => `  ${part}`));
      });
    },

    /** @returns {Promise<{ choice: string, text?: string }>} as typed after `answer` */
    async ask({ title, message, choices, input }, signal) {
      const offered = choices.map(({ id }) => `${id}${input ? ' …' : ''}`);
      const asked = [title, message].filter(Boolean).join('. ');
      for (;;) {
        const typed = await put(`${asked} [${[...offered, 'cancel'].join(', ')}]`, signal);
        const line = typed.replace(/^\/?answer(\s+|$)/, '');
        if (!line) continue;
        try {
          const { choice, text } = form.read(`answer ${line}`);
          return text === undefined ? { choice } : { choice, text };
        } catch (error) {
          if (!error.issues) throw error;
          manager.write(error.message, 'warning');
        }
      }
    },

    async confirm({ id, list }, signal) {
      const { answer } = await form.give({ command: 'inspect', name: list });
      const row = answer.rows?.rows.find((entry) => entry.id === id);
      const told = Object.values(row?.answers ?? {})
        .map(valueText)
        .join(', ');
      const about = told ? ` (${told})` : '';
      return isYes(
        await put(`Remove ${list} ${id}${about}? Nothing brings it back. (y/N)`, signal)
      );
    },
  };
}
