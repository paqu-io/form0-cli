import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewSessionManager } from '../src/server/preview-events/session-manager.js';
import { createPreviewEventUI } from '../src/server/static/preview-event-ui.js';
import { createSharedBuildingPlanController } from '../src/server/static/building-plan-shared-controller.js';
import {
  createBuildingPlanSession,
  readBuildingPlanRecord,
  writeBuildingPlanRecord,
} from 'form0-core';
import { fixture, at, part } from './fixtures/building-plan-v2.js';

// One sentence once (aligned 2026-12-17): core refuses a room's clear height at 0 once per wall
// with one sentence, and the preview printed every copy, in its error banner one per line and,
// on the plan panel, only the first sentence. Each distinct sentence now shows once. A door on
// the room's own wall adds the opening's sentence, as at the hand test.

const ZERO = 'Les dimensions d’un mur doivent être supérieures à zéro.';
const OPENING = 'L’allège et la hauteur de l’ouverture doivent tenir dans la hauteur de son mur.';

/** The shared fixture with a door on a wall of the first room that it doesn't share. */
function withDoor() {
  const f = fixture();
  const domain = createBuildingPlanSession({
    snapshot: readBuildingPlanRecord({ meta: f.meta, record: f.record }),
    properties: f.meta.properties,
  });
  const room = domain.getSnapshot().floors[0].rooms[0];
  const { wallId } = room.faces.find((face) => face.id !== f.faceId);
  const door = domain.apply({
    type: 'create_opening',
    floorId: f.floorId,
    kind: 'door',
    wallId,
    offset: 1,
    width: 0.9,
    height: 2.1,
  });
  assert.equal(door.status, 'applied');
  const record = writeBuildingPlanRecord({
    meta: f.meta,
    record: f.record,
    plan: domain.getSnapshot(),
  });
  return { ...f, record };
}

/** The preview session's own conflict for the first room's clear height typed 0, in French. */
async function refusedZero() {
  const f = withDoor();
  const manager = createPreviewSessionManager({
    getSchema: () => f.schema,
    serializeRecord: (_schema, state) => state,
  });
  try {
    const started = await manager.create({
      state: f.record,
      configuration: { lifecycle: false, recordKind: 'existing' },
      locale: 'fr',
    });
    let sequence = 0;
    const command = (body) =>
      manager.command({ sessionId: started.sessionId, sequence: ++sequence, ...body });
    let path = [];
    let scopeId = started.scopes[0].scopeId;
    for (const key of ['floors', 'rooms']) {
      const rows = at(f.record, path).repeatable[f.nodes[key].preferredKey];
      path = [...path, part(f.nodes[key].preferredKey, rows[0])];
      const opened = await command({
        action: 'open-row',
        instancePath: path,
        parentScopeId: scopeId,
      });
      scopeId = opened.scopes.find((scope) => scope.instancePath.length === path.length).scopeId;
    }
    const field = f.nodes.rooms.fieldsByOriginalDataName.room_structural_clear_height.dataName;
    await command({
      action: 'update',
      scopeId,
      instancePath: path,
      values: { [field]: 0 },
      fieldKey: field,
    });
    const result = await command({
      action: 'building-plan-complete',
      scopeId,
      instancePath: path,
      fieldKey: field,
    });
    assert.equal(result.status, 'conflict');
    // The case: one sentence many times, and a second one.
    assert.ok(result.issues.filter((issue) => issue.message === ZERO).length > 1);
    assert.ok(result.issues.some((issue) => issue.message === OPENING));
    return { f, result };
  } finally {
    manager.disposeAll();
  }
}

/** Every distinct sentence of the refusal in `text`, each once. */
function eachOnce(text, issues) {
  const sentences = new Set(issues.map((issue) => issue.message));
  assert.ok(sentences.has(ZERO));
  for (const sentence of sentences) assert.equal(text.split(sentence).length - 1, 1, text);
}

test('the error banner says each sentence of a refusal once', async (context) => {
  const { result } = await refusedZero();
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: () => null };
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  });
  const shown = [];
  const ui = createPreviewEventUI({
    client: { resolvePath: () => [], getScopes: () => [], request: async () => result },
    renderer: { getFieldInstanceRegistry: () => new Map(), formatContextPath: () => 'root' },
    stateManager: {},
    showError: (message) => shown.push(message),
  });
  await ui.update({ values: {}, repeatable: {} });
  assert.equal(shown.length, 1);
  eachOnce(shown[0], result.issues);
});

test('the plan panel’s line says every sentence of a refusal, each once', async () => {
  const { f, result } = await refusedZero();
  const previousDocument = globalThis.document;
  let controller;
  try {
    globalThis.document = { createElement: () => ({ dataset: {}, setAttribute() {} }) };
    controller = createSharedBuildingPlanController(
      { activeRepeatableState: f.record.repeatable, presentation: { locale: 'fr' } },
      {},
      f.schema.form.elements[0],
      [],
      f.meta
    );
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  controller.reportIssues(result.issues);
  eachOnce(controller.conflictElement.textContent, result.issues);
  assert.equal(controller.conflictElement.hidden, false);
});
