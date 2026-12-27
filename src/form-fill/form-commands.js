import { createFieldAnswers } from './answer-fields.js';
import { argumentIssues, refuseGiven } from './check-command.js';
import { formChanges, shortChanges } from './form-changes.js';
import { readFormFields } from './form-fields.js';
import { readFormPlan } from './form-plan.js';
import { createProblemWords, firstProblems } from './form-problems.js';
import { createFormView, isInside } from './form-records.js';
import { inspectForm, overviewOf } from './inspect-form.js';
import { createPlanCommands } from './plan-commands.js';
import { commandsFor } from './plan-definitions.js';
import { LISTED_KINDS } from './plan-kinds.js';
import { formIssue, refusal } from './refusals.js';
import { createRowCommands } from './row-commands.js';
import { createUnsavedChanges } from './unsaved-changes.js';

const NOTHING = { created: [], changed: [], removed: [], shown: [], hidden: [] };
/** What the session itself refuses, rather than the form's own code. */
const NOT_POSSIBLE = new Set([
  'invalid_target',
  'invalid_request',
  'editor_already_open',
  'scope_closed',
  'readonly_scope',
  'readonly_field',
  'building_plan_failed',
]);

/** The changes of the form with those of its plan, which core has shortened already. */
const withDrawn = ({ drawn, ...answer }, changes) => ({
  ...answer,
  ...Object.fromEntries(
    Object.entries({ created: [], changed: [], removed: [], ...changes })
      .filter(([list]) => list in NOTHING)
      .map(([list, entries]) => [list, [...entries, ...answer[list]]])
  ),
});

/**
 * Commands on a form being filled in (2026-12-26): each is plain data (`{ command: 'set', values }`,
 * listed in its `definitions`), and so is its answer, in the shape of the plan's (form0-core,
 * `building-plan/commands/`), whose commands it passes on. Turning a typed line into one and printing the answer is the
 * terminal's work; this knows neither, so it can move to form0-core with the session.
 *
 * An answer: `status` (`applied`; `unchanged`: nothing to do, or only read; `refused`: nothing was
 * done, `issues` say why; `needs_answer`: `question` is open), `created` and `removed` (rows),
 * `changed` (the answers of the form and of each row, before and after), `shown` and `hidden`
 * (fields, sections and lists asked now, or no longer), `notices` (the form's own alerts),
 * `issues`, `question`, `row` (the innermost open one, or null), `problems` (how many things stop
 * that row from being saved, or the form when none is open), and what `inspect` read. The plan's
 * elements are in `created`, `changed` and `removed` too, by their `kind`, in metres. **A form's
 * question comes after its answer is kept**, unlike the plan's: with `needs_answer`, what is in
 * `changed` is done.
 *
 * @param {object} options
 * @param {object} options.schema with its building plan expanded
 * @param {object} options.session `createFormSession`'s
 * @param {{ place: (to?: string, options?: { draft: boolean }) => Promise<string>,
 *   write: (file: string, record: object) => Promise<void> }} options.files where records go; `place`
 *   throws a refusal for a file that can't be written
 */
export function createFormCommands({ schema, session, files }) {
  const form = readFormFields(schema.form);
  const plan = readFormPlan(schema, form.plan);
  const definitions = commandsFor(plan);
  const view = createFormView({ form, session });
  const wordProblems = createProblemWords(schema);
  const unsavedChanges = createUnsavedChanges({ form, plan, view });
  let running = Promise.resolve();
  let last = null;

  /** What the session refused, or the form's own code got wrong. */
  const sessionIssues = ({ issues = [], notificationIssues = [] }) =>
    [...issues, ...notificationIssues].map(({ code, message }) =>
      formIssue(NOT_POSSIBLE.has(code) ? 'not_possible' : 'form_failed', { reason: message })
    );
  const drawing = createPlanCommands({ plan, session, view, sessionIssues });
  const question = () => {
    const asked = session.question();
    if (!asked) return drawing.question();
    const { requestId, title, message, buttons, input } = asked;
    return { id: requestId, title, message, choices: buttons, input: input === true };
  };
  /** What stops the open row from being saved, or else the form. */
  async function problemsHere() {
    const { path } = view.here() ?? { path: [] };
    const found = await session.problems();
    return found.filter(({ instancePath = [] }) => isInside(instancePath, path));
  }
  /** Those, as they are told, with the plan's own when no row is open; or an element's only. */
  async function toFix(found, about = null) {
    const inPlan = found.filter(drawing.isInPlan);
    const others = found.filter((finding) => !inPlan.includes(finding));
    const ofPlan = view.here() ? [] : await drawing.problems(inPlan, about);
    return about == null ? [...wordProblems(others, session.state()), ...ofPlan] : ofPlan;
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
      problems: (await problemsHere()).length + (here ? 0 : drawing.problemCount()),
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
  /** The form or a row that wasn't saved: why, and what its own code did or asks meanwhile. */
  async function unsaved(command, before, result) {
    const found = await toFix(result.validationSummary?.orderedIssues ?? []);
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

  /** One of core's commands on the plan; the form can work out something of its own from the plan. */
  async function draw(command, asked = command) {
    const before = view.now();
    const { status, id, issues, created, changed, removed } = await drawing.run(asked);
    return answer(command, status, {
      ...formChanges(form, before, view.now()),
      issues,
      ...(id ? { id } : {}),
      drawn: { created, changed, removed },
    });
  }

  /** `set` and `clear`: in the form and its open rows, or in an element of the plan. */
  function setIn(command, values) {
    const { element, anchor, room } = command;
    if (element == null) {
      refuseGiven(command, ['anchor', 'room']);
      return set(command, values);
    }
    if (view.now().rows.some(({ id }) => id === element))
      throw refusal(formIssue('open_to_set', {}, { row: element }));
    return draw(command, { command: 'set', element, values, anchor, room });
  }

  async function reply(command) {
    if (!session.question() && drawing.question())
      return draw({ ...command, question: command.question ?? drawing.question().id });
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
    const draft = command.draft === true;
    const file = await files.place(command.to, { draft });
    // Its fields' own problems stop the form's save; these, as a floor's save in the browser.
    if (!draft && drawing.problemCount())
      throw refusal(...firstProblems(await toFix(await problemsHere())));
    const before = view.now();
    const result = await session.save((record) => files.write(file, record), { draft });
    if (!result.eligible) return unsaved(command, before, result);
    unsavedChanges.settle();
    return settle(command, before, { saved: file, ...(draft ? { draft } : {}) });
  }

  const read = (command) =>
    inspectForm(command, { form, plan, title: schema.form.name, now: view.now(), last });
  async function inspect(command) {
    const { what, name } = command;
    if (what !== 'fields') refuseGiven(command, ['room']);
    if (what === 'problems')
      return answer(command, 'unchanged', { toFix: await toFix(await problemsHere(), name) });
    const isOfPlan =
      ['floors', 'plan', 'fields'].includes(what) ||
      what in LISTED_KINDS ||
      (plan && name === plan.section.name) ||
      drawing.names(name);
    if (isOfPlan) return answer(command, 'unchanged', await drawing.inspect(command));
    const asked = read(command);
    if (what !== 'last' || !last?.drawn) return answer(command, 'unchanged', asked);
    const drawn = (await drawing.inspect({ what })).last;
    return answer(command, 'unchanged', { last: withDrawn(last, drawn) });
  }

  const RUN = {
    inspect,
    set: (command) => setIn(command, command.values),
    clear: (command) => setIn(command, { [command.field]: null }),
    ...rows,
    answer: reply,
    save,
  };

  async function execute(command) {
    const definition = definitions.find(({ name }) => name === command?.command);
    if (!definition) {
      const commands = definitions.map(({ name }) => name);
      const params = { command: String(command?.command ?? '') };
      throw refusal(formIssue('unknown_command', params, { commands }));
    }
    // Core checks what its own commands take.
    const issues = definition.plan ? [] : argumentIssues(definition, command);
    if (issues.length) throw refusal(...issues);
    if (question() && !['inspect', 'answer'].includes(command.command))
      return answer(command, 'needs_answer', { issues: [formIssue('answer_first')] });
    return definition.plan ? draw(command) : RUN[command.command](command);
  }

  const inTurn = (work) => {
    const run = running.then(work);
    running = run.catch(() => {});
    return run;
  };

  return {
    definitions,
    form,
    plan,
    question,
    /** The rows of the form and those that are open, as `createFormView`'s. */
    now: view.now,
    /** Whether something was answered or drawn since the form was opened or last saved. */
    hasUnsavedChanges: unsavedChanges.exist,
    /** The form as it opens: its sections and lists in short, and what its own code said or asked. */
    open: () =>
      inTurn(async () => {
        const issues = [...sessionIssues(session), ...(await drawing.start())];
        const status = question() ? 'needs_answer' : 'unchanged';
        unsavedChanges.settle();
        return answer(null, status, { overview: overviewOf(read({}).outline), issues });
      }),
    /** An answer of the host's own, about the form as it is: to a line it can't read, to `help`. */
    tell: (command, status, more) => inTurn(() => answer(command, status, more)),
    /** Runs a command after those before it; a mistake in the command is an answer too. */
    run: (command) =>
      inTurn(async () => {
        const full = await execute(command).catch((error) => {
          if (!error.issues) throw error;
          return answer(command, 'refused', { issues: error.issues });
        });
        if (command?.command === 'inspect') return full;
        const { created, changed, removed, shown, hidden, drawn, ...rest } = full;
        const { status } = full;
        const all = { created, changed, removed, shown, hidden };
        last = { command: full.command, status, ...all, ...(drawn ? { drawn: true } : {}) };
        const named = {
          fields: [command?.field, ...Object.keys(command?.values ?? {})],
          row: rest.closed?.id ?? rest.row?.id,
        };
        return withDrawn({ ...rest, ...shortChanges(all, named) }, drawn);
      }),
  };
}
