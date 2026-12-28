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

  /** A row to remove, with what goes with it: its answers, and the rows of the lists inside it. */
  async function describeRow({ id, list }) {
    const { commands, ids } = form;
    // Read as the commands give it: what is only looked at here gets no short id.
    const rowsOf = async (name) =>
      (await commands.run({ command: 'inspect', name })).rows?.rows ?? [];
    const rowId = ids.long(id);
    const row = (await rowsOf(list)).find((entry) => entry.id === rowId);
    const inside = [];
    for (const name of [...commands.form.lists.keys(), ...(commands.plan?.lists.keys() ?? [])]) {
      const rows = await rowsOf(name);
      const count = rows.filter(({ within = [] }) => within.includes(rowId)).length;
      if (count > 0) inside.push(`${name} (${count})`);
    }
    const answers = Object.values(row?.answers ?? {}).map(valueText);
    return { answers: answers.join(', '), inside: inside.join(', ') };
  }

  return {
    show({ line, text, full }) {
      note(full);
      const isKept = full.issues.some(({ code }) => code === 'person_keeps');
      // What the AI only reads is for the AI: the person can read it with the same command.
      const isOnlyRead = full.command === 'inspect' && full.status === 'unchanged';
      const lines = isKept ? ['Kept: nothing is removed.'] : text.split('\n');
      manager.requests.aside(() => {
        if (line) manager.write(`  ${line}`, isOnlyRead ? 'muted' : 'accent');
        if (!isOnlyRead) manager.writeLines(lines.map((part) => `  ${part}`));
      });
    },

    /** @returns {Promise<{ choice: string, text?: string }>} as typed after `answer` */
    async ask({ title, message, choices, input }, signal, isShown = false) {
      const offered = choices.map(({ id }) => `${id}${input ? ' …' : ''}`);
      const asked = isShown ? 'Your answer' : [title, message].filter(Boolean).join('. ');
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
      const { answers, inside } = await describeRow({ id, list });
      const about = answers ? ` (${answers})` : '';
      const more = inside ? ` With all that is in it: ${inside}.` : '';
      return isYes(
        await put(`Remove ${list} ${id}${about}?${more} Nothing brings it back. (y/N)`, signal)
      );
    },
  };
}
