import { createFieldAnswers } from './answer-fields.js';
import { FORM_COMMANDS, takesValue } from './definitions.js';
import { formChanges, shortChanges } from './form-changes.js';
import { readFormFields } from './form-fields.js';
import { createProblemWords, firstProblems } from './form-problems.js';
import { createFormView, isInside } from './form-records.js';
import { inspectForm } from './inspect-form.js';
import { formIssue, refusal } from './refusals.js';
import { createRowCommands } from './row-commands.js';

const NOTHING = { created: [], changed: [], removed: [], shown: [], hidden: [] };
/** What the session itself refuses, rather than the form's own code. */
const NOT_POSSIBLE = new Set([
  'invalid_target',
  'invalid_request',
  'editor_already_open',
  'scope_closed',
  'readonly_scope',
  'readonly_field',
]);

/** A command against its definition: every argument that is wrong is said at once. */
function argumentIssues(definition, command) {
  const issues = [];
  for (const [name, value] of Object.entries(command)) {
    if (name === 'command' || value == null) continue;
    const argument = definition.arguments.find((entry) => entry.name === name);
    if (!argument)
      issues.push(formIssue('unknown_argument', { argument: name }, { argument: name }));
    else if (!takesValue(argument, value)) {
      const { choices } = argument;
      const more = { argument: name, ...(choices ? { choices } : {}) };
      const said = typeof value === 'string' ? value : JSON.stringify(value);
      issues.push(formIssue('invalid_argument', { argument: name, value: said }, more));
    }
  }
  for (const { name, required } of definition.arguments)
    if (required && command[name] == null)
      issues.push(formIssue('missing_argument', { argument: name }, { argument: name }));
  return issues;
}

/**
 * Commands on a form being filled in (2026-12-26): each is plain data (`{ command: 'set', values }`,
 * listed in `FORM_COMMANDS`), and so is its answer, in the shape of the plan's (form0-core,
 * `building-plan/commands/`). Turning a typed line into one and printing the answer is the
 * terminal's work; this knows neither, so it can move to form0-core with the session.
 *
 * An answer: `status` (`applied`; `unchanged`: nothing to do, or only read; `refused`: nothing was
 * done, `issues` say why; `needs_answer`: `question` is open), `created` and `removed` (rows),
 * `changed` (the answers of the form and of each row, before and after), `shown` and `hidden`
 * (fields, sections and lists asked now, or no longer), `notices` (the form's own alerts),
 * `issues`, `question`, `row` (the innermost open one, or null), `problems` (how many things stop
 * that row from being saved, or the form when none is open), and what `inspect` read. **A form's question comes after its answer is kept**, unlike the plan's: with
 * `needs_answer`, what is in `changed` is done.
 *
 * @param {object} options
 * @param {object} options.schema with its building plan expanded
 * @param {object} options.session `createFormSession`'s
 * @param {{ place: (to?: string) => Promise<string>, write: (file: string, record: object) => Promise<void> }}
 *   options.files where records go; `place` throws a refusal for a file that can't be written
 */
export function createFormCommands({ schema, session, files }) {
  const form = readFormFields(schema.form);
  const view = createFormView({ form, session });
  const wordProblems = createProblemWords(schema);
  let running = Promise.resolve();
  let last = null;

  const question = () => {
    const asked = session.question();
    if (!asked) return null;
    const { requestId, title, message, buttons, input } = asked;
    return { id: requestId, title, message, choices: buttons, input: input === true };
  };
  /** What stops the open row from being saved, or else the form. */
  async function problemsHere() {
    const { path } = view.here() ?? { path: [] };
    const found = await session.problems();
    return found.filter(({ instancePath = [] }) => isInside(instancePath, path));
  }
  async function answer(command, status, more = {}) {
    const here = view.here();
    return {
      command: command?.command ?? null,
      status,
      ...NOTHING,
      notices: session.takeNotices(),
      issues: [],
      ...more,
      question: question(),
      row: here && { id: here.id, list: here.list },
      problems: (await problemsHere()).length,
    };
  }

  /** What a command did, from the form before and after it. */
  function settle(command, before, { issues = [], stopped = false, ...more } = {}) {
    const after = view.now();
    const changes = formChanges(form, before, after);
    const opened = after.open.length > before.open.length;
    const didNothing = Object.values(changes).every((list) => !list.length) && !opened;
    let status = 'applied';
    if (question()) status = 'needs_answer';
    else if (didNothing && !more.saved && !more.closed) status = stopped ? 'refused' : 'unchanged';
    return answer(command, status, { ...changes, issues, ...more });
  }
  /** What the session refused, or the form's own code got wrong. */
  const sessionIssues = ({ issues = [], notificationIssues = [] }) =>
    [...issues, ...notificationIssues].map(({ code, message }) =>
      formIssue(NOT_POSSIBLE.has(code) ? 'not_possible' : 'form_failed', { reason: message })
    );
  /** The form or a row that wasn't saved: why, and what its own code did or asks meanwhile. */
  async function unsaved(command, before, result) {
    const found = wordProblems(result.validationSummary?.orderedIssues ?? [], session.state());
    const issues = [...sessionIssues(result), ...firstProblems(found)];
    const settled = await settle(command, before, { issues });
    return settled.question ? settled : { ...settled, status: 'refused' };
  }

  const context = { form, session, view, question, settle, sessionIssues, unsaved };
  const fields = createFieldAnswers(context);
  const rows = createRowCommands({ ...context, fields });

  async function set(command, values) {
    const answers = fields.check(values);
    const before = view.now();
    return settle(command, before, await fields.fill(answers));
  }

  async function reply(command) {
    const asked = session.question(command.question);
    if (!asked) throw refusal(formIssue('no_question'));
    const { requestId, buttons, input } = asked;
    const choice = buttons.find(({ id }) => id === command.choice);
    if (!choice && command.choice !== 'cancel') {
      const choices = buttons.map(({ id }) => id);
      const params = { choices: choices.join(', ') };
      throw refusal(formIssue('unknown_choice', params, { choices }));
    }
    if (choice && input && command.text == null) throw refusal(formIssue('missing_text'));
    if (command.text != null && !(choice && input)) throw refusal(formIssue('no_text'));
    const before = view.now();
    const response = choice ? { value: choice.id, input: command.text } : { cancelled: true };
    const issues = sessionIssues(await session.reply(requestId, response));
    return settle(command, before, { issues, stopped: issues.length > 0 });
  }

  async function save(command) {
    const here = view.here();
    if (here) {
      const { id, list } = here;
      throw refusal(formIssue('row_open', { list }, { row: id, list }));
    }
    const file = await files.place(command.to);
    const before = view.now();
    const result = await session.save((record) => files.write(file, record));
    return result.eligible
      ? settle(command, before, { saved: file })
      : unsaved(command, before, result);
  }

  const read = (command) =>
    inspectForm(command, { form, title: schema.form.name, now: view.now(), last });
  const inspect = async (command) =>
    answer(
      command,
      'unchanged',
      command.what === 'problems'
        ? { toFix: wordProblems(await problemsHere(), session.state()) }
        : read(command)
    );

  const RUN = {
    inspect,
    set: (command) => set(command, command.values),
    clear: (command) => set(command, { [command.field]: null }),
    ...rows,
    answer: reply,
    save,
  };

  async function execute(command) {
    const definition = FORM_COMMANDS.find(({ name }) => name === command?.command);
    if (!definition) {
      const commands = FORM_COMMANDS.map(({ name }) => name);
      const params = { command: String(command?.command ?? '') };
      throw refusal(formIssue('unknown_command', params, { commands }));
    }
    const issues = argumentIssues(definition, command);
    if (issues.length) throw refusal(...issues);
    if (question() && !['inspect', 'answer'].includes(command.command))
      return answer(command, 'needs_answer', { issues: [formIssue('answer_first')] });
    return RUN[command.command](command);
  }

  const inTurn = (work) => {
    const run = running.then(work);
    running = run.catch(() => {});
    return run;
  };

  return {
    definitions: FORM_COMMANDS,
    form,
    question,
    /** The rows of the form and those that are open, as `createFormView`'s. */
    now: view.now,
    /** The form as it opens: its outline, and what its own code said or asked. */
    open: () =>
      inTurn(async () => {
        const issues = sessionIssues(session);
        return answer(null, question() ? 'needs_answer' : 'unchanged', { ...read({}), issues });
      }),
    /** Runs a command after those before it; a mistake in the command is an answer too. */
    run: (command) =>
      inTurn(async () => {
        const full = await execute(command).catch((error) => {
          if (!error.issues) throw error;
          return answer(command, 'refused', { issues: error.issues });
        });
        if (command?.command === 'inspect') return full;
        const { created, changed, removed, shown, hidden, ...rest } = full;
        const { status } = full;
        last = { command: full.command, status, created, changed, removed, shown, hidden };
        const named = {
          fields: [command?.field, ...Object.keys(command?.values ?? {})],
          row: rest.closed?.id ?? rest.row?.id,
        };
        return { ...rest, ...shortChanges({ created, changed, removed, shown, hidden }, named) };
      }),
  };
}
