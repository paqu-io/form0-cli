import { createRecordEvaluator } from 'form0-core';
import { serializePreviewRecord } from '../server/express-server.js';
import { createPreviewSessionManager } from '../server/preview-events/editor.js';
import { rowKey } from './form-records.js';
import { detailsToKeep, withKeptDetails } from './record-details.js';

/**
 * One form being filled in, on the preview's own session (`server/preview-events/`): the same
 * engine, events, questions and saving as the form in the browser. Knows no command and prints
 * nothing.
 *
 * @param {object} options
 * @param {object} options.schema with its building plan expanded
 * @param {object | null} [options.record] a saved one, or a draft, to go on with
 * @param {string} [options.locale]
 */
export async function createFormSession({ schema, record = null, locale }) {
  let write = null;
  const manager = createPreviewSessionManager({
    // It lives as long as the terminal, not the browser's half hour.
    ttlMs: Infinity,
    draftsAsRecords: true,
    getSchema: () => schema,
    serializeRecord: (form, state, options) => serializePreviewRecord(form, state, options, true),
    storageAdapter: {
      load: async () => record && { record },
      save: async (_identity, saved) => write(withKeptDetails(saved.record, record, schema.form)),
    },
  });
  const evaluator = createRecordEvaluator({ schema, diagnostics: { console: false } });
  const questions = new Map();
  let notices = [];
  let state = null;
  let scopes = [];
  let sequence = 0;
  let planProblems = [];

  /** Keeps what a reply of the session brings: the form, its open rows, questions and alerts. */
  function receive(result) {
    if (result.state) ({ state, scopes } = result);
    for (const { scopeId } of result.retiredScopes ?? [])
      for (const [id, question] of questions)
        if (question.scopeId === scopeId) questions.delete(id);
    for (const { operation, params, scopeId, instancePath } of result.presentations ?? []) {
      if (operation === 'MESSAGEBOX')
        questions.set(params.requestId, { ...params, scopeId, instancePath });
      else notices.push({ title: params.title, message: params.message });
    }
    return result;
  }

  const started = receive(
    await manager.create({
      ...(record?.id != null ? { recordIdentity: record.id } : {}),
      ...(record ? { recordOptions: detailsToKeep(record) } : {}),
      state: { values: {}, repeatable: {} },
      configuration: { lifecycle: true, recordKind: record ? 'existing' : 'new' },
      locale,
    })
  );
  const { sessionId } = started;
  const at = (path) => scopes.find((scope) => rowKey(scope.instancePath) === rowKey(path));
  const send = async (action, more = {}, scope = at([])) =>
    receive(
      await manager.command({
        sessionId,
        sequence: ++sequence,
        scopeId: scope.scopeId,
        instancePath: scope.instancePath,
        action,
        ...more,
      })
    );

  return {
    /** What the form's own code did wrong while it opened. */
    issues: started.issues ?? [],
    state: () => state,
    /** The question to answer next, or null. */
    question: (id) => (id == null ? questions.values().next().value : questions.get(id)) ?? null,
    /** The alerts since this was last asked. */
    takeNotices() {
      const taken = notices;
      notices = [];
      return taken;
    },
    /** The rows being edited, outermost first: where each is. */
    openPaths: () =>
      scopes
        .map(({ instancePath }) => instancePath)
        .filter((path) => path.length)
        .sort((a, b) => a.length - b.length),
    /** Answers a field of the form, or of the open row at `path`. */
    update: (name, value, path = []) =>
      send('update', { fieldKey: name, values: { [name]: value } }, at(path)),
    /** Opens a row that is there, or a new one with what it starts with. */
    openRow: (path, row = null) =>
      send(
        'open-row',
        { parentScopeId: at(path.slice(0, -1))?.scopeId, ...(row && { row, recordKind: 'new' }) },
        { instancePath: path }
      ),
    /** Puts an open row in the form, checked as the form's own Save does. */
    acceptRow: (path) => send('accept-row', { intent: 'submit' }, at(path)),
    cancelRow: (path) => send('cancel', {}, at(path)),
    removeRow: (path) => send('remove-row', { affectedPath: path }, at(path.slice(0, -1))),
    /**
     * Runs one of core's commands on the building plan whose floors are in the list `planKey`.
     * @returns {Promise<{ answer?: object, issues: object[] }>} core's answer, or why there is none
     */
    async plan(planKey, planCommand) {
      const result = await send('building-plan-command', { planKey, planCommand });
      if (!result.planAnswer) return { issues: result.issues };
      planProblems = result.planProblems;
      return { answer: result.planAnswer, issues: [] };
    },
    /** What stopped the plan from being saved after its last command. */
    planProblems: () => planProblems,
    /** The elements that the plan's rows at `paths` are about, by the ids its commands take. */
    planElements: async (planKey, paths) =>
      (await send('building-plan-elements', { planKey, paths })).planElements ?? [],
    /** A question is answered once, even when what follows from it fails. */
    reply(id, response) {
      const question = questions.get(id);
      questions.delete(id);
      return send('ui-response', { requestId: id, response }, question);
    },
    /** All that stops the record from being saved now, in the form's order; runs no event. */
    async problems() {
      const { values, repeatable } = state;
      const checked = await evaluator.prepareSubmission(
        { values, repeatable },
        { intent: 'draft' }
      );
      return checked.validationSummary?.orderedIssues ?? [];
    },
    /**
     * Prepares the record as the form's own Save does, and hands it to `writeRecord`.
     * @param {(record: object) => Promise<void>} writeRecord
     * @param {{ draft?: boolean }} [options] `draft`: unfinished, so whatever is left to fix
     * @returns {Promise<object>} the preparation: `eligible` when the record was written
     */
    async save(writeRecord, { draft = false } = {}) {
      const prepared = await send('prepare', { intent: draft ? 'draft' : 'submit' });
      if (!prepared.eligible) return prepared;
      write = (saved) => writeRecord({ ...saved, draft });
      const { preparationId } = prepared;
      const { issues = [] } = await manager.persist({ sessionId, preparationId });
      return issues.length ? { ...prepared, eligible: false, issues } : prepared;
    },
    dispose: () => manager.disposeAll(),
  };
}
