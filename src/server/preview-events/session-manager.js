import { createHash, randomUUID } from 'node:crypto';
import { copyEventData, createRecordEditor, failed, restoreRecord } from 'form0-core/session';
import { v7 as uuidv7 } from 'uuid';

const fingerprint = (schema) => createHash('sha256').update(JSON.stringify(schema)).digest('hex');

/** Bounded request-owned sessions; schema replacement and expiry are forced retirement. */
export function createPreviewSessionManager({
  getSchema,
  serializeRecord,
  maxSessions = 32,
  ttlMs = 30 * 60 * 1000,
  createEngine,
  submissionOptions,
  onResolveHiddenValue,
  storageAdapter,
  evaluationOptions,
  // A draft is prepared as a saved record is, not as the raw values the browser keeps.
  draftsAsRecords,
}) {
  const sessions = new Map();
  function dispose(id) {
    const session = sessions.get(id);
    for (const controller of session?.cancellations?.values() || []) controller.abort();
    session?.editor.dispose();
    sessions.delete(id);
  }
  function prune() {
    for (const [id, entry] of sessions) if (Date.now() - entry.touched > ttlMs) dispose(id);
  }
  return {
    async create(request) {
      prune();
      const schema = getSchema();
      if (!schema) throw new Error('No schema loaded.');
      const id = randomUUID();
      const identity =
        request.recordIdentity ??
        request.recordOptions?.mainRecordId ??
        (storageAdapter ? uuidv7() : undefined);
      const stored =
        storageAdapter && identity != null ? await storageAdapter.load(identity) : null;
      const editor = createRecordEditor({
        schema,
        initialState: stored?.record ? restoreRecord(schema, stored.record) : request.state,
        initialFreshness: stored?.freshness,
        submissionOptions,
        onResolveHiddenValue,
        evaluationOptions,
        draftsAsRecords,
        configuration: request.configuration,
        recordOptions: {
          ...request.recordOptions,
          ...(storageAdapter ? { mainRecordId: stored?.record?.id ?? identity } : {}),
        },
        serializeRecord: (state, options) => serializeRecord(schema, state, options),
        createEngine,
        locale: request.locale,
        measurementSystem: request.measurementSystem,
      });
      if (sessions.size >= maxSessions) dispose(sessions.keys().next().value);
      const session = {
        editor,
        identity: identity ?? id,
        fingerprint: fingerprint(schema),
        touched: Date.now(),
        sequence: 0,
        tail: Promise.resolve(),
        cache: new Map(),
        cacheSizes: new Map(),
        cacheBytes: 0,
        saving: new Set(),
        cancellations: new Map(),
        cancelled: new Set(),
      };
      sessions.set(id, session);
      const initial = await editor.ready;
      return {
        sessionId: id,
        sequence: 0,
        ...(storageAdapter ? { recordIdentity: identity } : {}),
        ...(await editor.command({ action: 'inspect', instancePath: [] })),
        ...initial,
      };
    },
    cancel(request) {
      const session = sessions.get(request.sessionId);
      if (!session || typeof request.requestId !== 'string' || request.requestId.length > 128)
        return failed('stale_preparation', 'No current cancellable preparation.');
      const controller = session.cancellations.get(request.requestId);
      if (controller) controller.abort();
      else {
        session.cancelled.add(request.requestId);
        while (session.cancelled.size > 32)
          session.cancelled.delete(session.cancelled.values().next().value);
      }
      return { status: 'cancelled', eligible: false, payload: null, issues: [] };
    },
    async persist(request) {
      const session = sessions.get(request.sessionId);
      if (!storageAdapter || !session || session.fingerprint !== fingerprint(getSchema()))
        return failed(
          'invalid_persistence',
          'This preview has no current persistence adapter session.'
        );
      if (session.persisting)
        return failed('save_in_progress', 'Persistence is already in progress.');
      session.persisting = true;
      const work = session.tail.then(() =>
        session.editor.persist(request.preparationId, (record, freshness) =>
          storageAdapter.save(session.identity, { record, freshness })
        )
      );
      session.tail = work.catch(() => {});
      try {
        return await work;
      } finally {
        session.persisting = false;
      }
    },
    command(request) {
      prune();
      const session = sessions.get(request.sessionId);
      if (!session)
        return Promise.resolve(failed('stale_generation', 'Preview session has ended.'));
      const schema = getSchema();
      if (!schema || session.fingerprint !== fingerprint(schema)) {
        dispose(request.sessionId);
        return Promise.resolve(failed('stale_generation', 'The active schema has changed.'));
      }
      session.touched = Date.now();
      const sequence = request.sequence;
      if (!Number.isSafeInteger(sequence) || sequence < 1)
        return Promise.resolve(
          failed('invalid_request', 'A positive request sequence is required.')
        );
      if (session.cache.has(sequence)) return session.cache.get(sequence).then(copyEventData);
      if (sequence !== session.sequence + 1)
        return Promise.resolve(failed('out_of_order', 'Preview requests must arrive in order.'));
      session.sequence = sequence;
      const saving = request.action === 'prepare' || request.action === 'accept-row';
      const abort = saving && request.requestId ? new AbortController() : null;
      if (abort) {
        if (typeof request.requestId !== 'string' || request.requestId.length > 128)
          return Promise.resolve(failed('invalid_request', 'requestId must be a bounded string.'));
        session.cancellations.set(request.requestId, abort);
        if (session.cancelled.delete(request.requestId)) abort.abort();
      }
      const target = request.scopeId || 'root';
      const busy = saving && session.saving.has(target);
      if (saving) session.saving.add(target);
      const work = session.tail
        .then(() =>
          sessions.get(request.sessionId) === session
            ? busy
              ? failed('save_in_progress', 'Save preparation is already in progress.')
              : storageAdapter && request.action === 'acknowledge'
                ? failed(
                    'persistence_required',
                    'The server adapter acknowledges successful persistence.'
                  )
                : session.editor.command({ ...request, signal: abort?.signal })
            : failed('stale_generation', 'Preview session has ended.')
        )
        .then((result) => {
          const response = { sessionId: request.sessionId, sequence, ...result };
          if (session.cache.has(sequence)) {
            const bytes = Buffer.byteLength(JSON.stringify(response));
            session.cacheSizes.set(sequence, bytes);
            session.cacheBytes += bytes;
            // Keep the latest replay, bounding older response retention by bytes as well as count.
            while (session.cache.size > 1 && session.cacheBytes > 8 * 1024 * 1024) {
              const oldest = session.cache.keys().next().value;
              session.cache.delete(oldest);
              session.cacheBytes -= session.cacheSizes.get(oldest) || 0;
              session.cacheSizes.delete(oldest);
            }
          }
          return response;
        })
        .finally(() => {
          if (saving && !busy) session.saving.delete(target);
          if (abort) session.cancellations.delete(request.requestId);
        });
      session.tail = work.catch(() => {});
      session.cache.set(sequence, work);
      while (session.cache.size > 32) {
        const oldest = session.cache.keys().next().value;
        session.cache.delete(oldest);
        session.cacheBytes -= session.cacheSizes.get(oldest) || 0;
        session.cacheSizes.delete(oldest);
      }
      return work.then(copyEventData);
    },
    dispose,
    disposeAll() {
      for (const id of sessions.keys()) dispose(id);
    },
  };
}
