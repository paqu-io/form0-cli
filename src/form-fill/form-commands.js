import { isDeepStrictEqual } from 'node:util';
import { answerIssue, checkedAnswer } from './check-answer.js';
import { FORM_COMMANDS, takesValue } from './definitions.js';
import { formChanges, shortChanges } from './form-changes.js';
import { canAnswer, isFilledByForm, isShown, plainAnswer, readFormFields } from './form-fields.js';
import { createProblemWords, firstProblems } from './form-problems.js';
import { inspectForm } from './inspect-form.js';
import { formIssue, refusal } from './refusals.js';

const NOTHING = { changed: [], shown: [], hidden: [] };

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
 * done, `issues` say why; `needs_answer`: `question` is open), `changed` (the form's answers, before
 * and after), `shown` and `hidden` (fields and sections asked now, or no longer), `notices` (the
 * form's own alerts), `issues`, `question`, `problems` (how many things stop a save), and what
 * `inspect` read. **A form's question comes after its answer is kept**, unlike the plan's: with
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
  const wordProblems = createProblemWords(schema);
  let running = Promise.resolve();
  let last = null;

  const question = () => {
    const asked = session.question();
    if (!asked) return null;
    const { requestId, title, message, buttons, input } = asked;
    return { id: requestId, title, message, choices: buttons, input: input === true };
  };
  const answer = async (command, status, more = {}) => ({
    command: command?.command ?? null,
    status,
    ...NOTHING,
    notices: session.takeNotices(),
    issues: [],
    ...more,
    question: question(),
    problems: (await session.problems()).length,
  });

  /** What a command did, from the form before and after it. */
  function settle(command, before, { issues = [], stopped = false, ...more } = {}) {
    const changes = formChanges(form, before, session.state());
    const didNothing = Object.values(changes).every((list) => !list.length);
    let status = 'applied';
    if (question()) status = 'needs_answer';
    else if (didNothing && !more.saved) status = stopped ? 'refused' : 'unchanged';
    return answer(command, status, { ...changes, issues, ...more });
  }
  /** What the session refused, or the form's own code got wrong. */
  const sessionIssues = ({ issues = [] }) =>
    issues.map(({ message }) => formIssue('form_failed', { reason: message }));

  const named = (name) => {
    const entry = form.fields.get(name);
    if (!entry) return formIssue('unknown_field', { field: name }, { field: name });
    if (!canAnswer(entry) && !isFilledByForm(entry, session.state()))
      return formIssue('not_here', { field: name }, { field: name });
    return null;
  };
  /** Asked again for each answer: the one before it may show, hide or fill in this field. */
  const stopsNow = (entry) => {
    const params = [{ field: entry.name }, { field: entry.name }];
    if (!isShown(entry, session.state())) return formIssue('hidden_field', ...params);
    if (isFilledByForm(entry, session.state())) return formIssue('read_only_field', ...params);
    return null;
  };

  /** Answers fields one after the other, as a person does, up to the first that can't be. */
  async function set(command, values) {
    const issues = [];
    const answers = Object.entries(values).flatMap(([name, given]) => {
      const issue = named(name);
      if (issue) issues.push(issue);
      const entry = form.fields.get(name);
      if (issue || isFilledByForm(entry, session.state())) return issue ? [] : [{ entry }];
      try {
        return [{ entry, value: checkedAnswer(entry, given) }];
      } catch (error) {
        if (!error.issues) throw error;
        issues.push(...error.issues);
        return [];
      }
    });
    if (issues.length) throw refusal(...issues);

    const before = session.state();
    const notSet = [];
    let stopped = false;
    for (const { entry, value } of answers) {
      if (stopped || question()) {
        notSet.push(entry.name);
        continue;
      }
      const stop = stopsNow(entry);
      if (stop) {
        issues.push(stop);
        stopped = true;
        continue;
      }
      const now = session.state().values[entry.name];
      if (!isDeepStrictEqual(plainAnswer(entry, now), plainAnswer(entry, value))) {
        const failed = sessionIssues(await session.update(entry.name, value));
        issues.push(...failed);
        stopped = failed.length > 0;
      }
      const kept = answerIssue(entry, session.state().values[entry.name]);
      if (kept) issues.push(kept);
    }
    if (notSet.length)
      issues.push(formIssue('not_set', { fields: notSet.join(', ') }, { fields: notSet }));
    return settle(command, before, { issues, stopped });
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
    const before = session.state();
    const response = choice ? { value: choice.id, input: command.text } : { cancelled: true };
    const issues = sessionIssues(await session.reply(requestId, response));
    return settle(command, before, { issues, stopped: issues.length > 0 });
  }

  async function save(command) {
    const file = await files.place(command.to);
    const before = session.state();
    const result = await session.save((record) => files.write(file, record));
    if (result.eligible) return settle(command, before, { saved: file });
    const found = wordProblems(result.validationSummary?.orderedIssues ?? [], session.state());
    const issues = [...sessionIssues(result), ...firstProblems(found)];
    const settled = await settle(command, before, { issues });
    return settled.question ? settled : { ...settled, status: 'refused' };
  }

  async function inspect(command) {
    const state = session.state();
    const read =
      command.what === 'problems'
        ? { toFix: wordProblems(await session.problems(), state) }
        : inspectForm(command, { form, title: schema.form.name, state, last });
    return answer(command, 'unchanged', read);
  }

  const RUN = {
    inspect,
    set: (command) => set(command, command.values),
    clear: (command) => set(command, { [command.field]: null }),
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
    /** The form as it opens: its outline, and what its own code said or asked. */
    open: () =>
      inTurn(async () => {
        const state = session.state();
        const read = inspectForm({}, { form, title: schema.form.name, state });
        const issues = sessionIssues(session);
        return answer(null, question() ? 'needs_answer' : 'unchanged', { ...read, issues });
      }),
    /** Runs a command after those before it; a mistake in the command is an answer too. */
    run: (command) =>
      inTurn(async () => {
        const full = await execute(command).catch((error) => {
          if (!error.issues) throw error;
          return answer(command, 'refused', { issues: error.issues });
        });
        if (command?.command === 'inspect') return full;
        const { changed, shown, hidden, ...rest } = full;
        last = { command: full.command, status: full.status, changed, shown, hidden };
        const named = [command?.field, ...Object.keys(command?.values ?? {})];
        return { ...rest, ...shortChanges(last, named) };
      }),
  };
}
