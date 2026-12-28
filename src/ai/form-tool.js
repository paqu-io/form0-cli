import { Type } from 'typebox';
import { formIssue } from '../form-fill/refusals.js';
import { shortAnswer, withShortIds } from '../form-fill/short-answer.js';

export const FORM_TOOL_NAME = 'form0_record_execute';

/**
 * The commands that aren't the AI's (agreed 2026-12-27): saving is the person's, a question goes to
 * the person, and `undo` could take back what the person drew.
 */
const PERSONS = new Set(['save', 'answer', 'undo', 'redo']);
const READS = new Set(['inspect', 'draw']);

export const commandsForAI = (definitions) => definitions.filter(({ name }) => !PERSONS.has(name));

/**
 * The tool an AI fills in a form with: one command at a time, as plain data, on the form the person
 * has open.
 * @param {object} options
 * @param {object} options.form `openTypedForm`'s
 * @param {(question: object, signal?: AbortSignal, isShown?: boolean) =>
 *   Promise<{ choice: string, text?: string }>} options.ask puts a question of the form or the plan to
 *   the person; `cancel` closes it. `isShown`: it is in the answer that was just shown
 * @param {(row: { id: string, list: string }, signal?: AbortSignal) => Promise<boolean>}
 *   options.confirm whether the person lets a row go, which nothing brings back
 * @param {(done: { line: string | null, text: string, full: object }) => void} [options.show] each
 *   command as it would be typed (null for the person's reply), with its answer: as the terminal shows
 *   it, and as the commands gave it
 */
export function createFormTool({ form, ask, confirm, show = () => {} }) {
  const { commands, ids } = form;
  const names = commandsForAI(commands.definitions).map(({ name }) => name);

  /** The row a command removes for good, if any. What is drawn comes back with `/undo`. */
  function rowRemoved({ command, row, element }) {
    const id = command === 'remove_row' ? row : command === 'remove' ? element : null;
    if (typeof id !== 'string') return null;
    const inForm = commands.now().rows.find((entry) => entry.id === ids.long(id));
    const list = inForm?.list ?? ids.kindOf(id);
    return inForm || commands.plan?.lists.has(list) ? { id, list } : null;
  }

  async function carryOut(command, signal) {
    const steps = [];
    /** A refusal of the host's own, in the shape of the others. */
    const refuse = async (code) => {
      const issues = [formIssue(code, { command: command.command })];
      const refused = await commands.tell(command, 'refused', { issues });
      show({ line: form.lineOf(command), text: form.print(refused), full: refused });
      return [...steps, withShortIds(shortAnswer(refused), ids)];
    };
    const settleQuestion = async (isShown) => {
      for (let question; (question = commands.question()); ) {
        const reply = await ask(question, signal, isShown);
        signal?.throwIfAborted();
        const { answer, text, full } = await form.give({
          command: 'answer',
          question: question.id,
          ...reply,
        });
        show({ line: null, text, full });
        isShown = true;
        // Mistyped: it is asked again, and is nothing to the AI.
        if (answer.status === 'refused') continue;
        const { title, message } = question;
        steps.push({ asked: { title, message }, reply, ...answer });
      }
    };

    if (PERSONS.has(command.command)) return refuse('persons_only');
    const isRead = READS.has(command.command);
    // One the form opened with, or that a command of the person's left.
    if (!isRead) await settleQuestion(false);
    const row = rowRemoved(command);
    if (row && !(await confirm(row, signal))) return refuse('person_keeps');
    signal?.throwIfAborted();
    const { answer, text, full } = await form.give(command);
    show({ line: form.lineOf(command), text, full });
    steps.push(answer);
    if (!isRead) await settleQuestion(true);
    return steps;
  }

  return {
    name: FORM_TOOL_NAME,
    label: 'Fill in the form',
    description:
      'Carries out one command on the form the person has open, and gives its answer. The command is data, by the descriptions in your instructions: { "command": "set", "values": { "notes": "a b" } }.',
    parameters: Type.Object(
      { command: Type.Union(names.map((name) => Type.Literal(name))) },
      { additionalProperties: true }
    ),
    // Each command is about the form as the one before left it.
    executionMode: 'sequential',
    execute: async (_id, command, signal) => {
      const steps = await carryOut(command, signal);
      const result = steps.length > 1 ? { steps } : steps[0];
      const isError = steps.at(-1).status === 'refused';
      return { content: [{ type: 'text', text: JSON.stringify(result) }], isError };
    },
  };
}
