import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewSessionManager } from '../src/server/preview-events/session-manager.js';
import { fixture, at, part } from './fixtures/building-plan-v2.js';

// The refusals unit (aligned 2026-12-16): core says a refusal in the plan's language, and the
// preview's server-side editor has the page's locale since G33, so a value the plan refuses comes
// back in it, as the page shows core's message. (The preview leaves out the plan's problems list
// on purpose; its refusals are core's.)

/** Opens the floor and its first room, types `height` as the room's clear height and blurs it. */
async function refusedHeight(request, height) {
  const f = fixture();
  const manager = createPreviewSessionManager({
    getSchema: () => f.schema,
    serializeRecord: (_schema, state) => state,
  });
  try {
    const started = await manager.create({
      state: f.record,
      configuration: { lifecycle: false, recordKind: 'existing' },
      ...request,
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
      values: { [field]: height },
      fieldKey: field,
    });
    const result = await command({
      action: 'building-plan-complete',
      scopeId,
      instancePath: path,
      fieldKey: field,
    });
    assert.equal(result.status, 'conflict');
    return result.issues[0].message;
  } finally {
    manager.disposeAll();
  }
}

test('a value the plan refuses comes back in the page’s language', async () => {
  assert.equal(
    await refusedHeight({ locale: 'fr', measurementSystem: 'imperial' }, -1),
    'Les dimensions d’un mur doivent être supérieures à zéro.'
  );
  assert.equal(
    await refusedHeight({ locale: 'it' }, 0),
    'Le dimensioni di una parete devono essere maggiori di zero.'
  );
  assert.equal(await refusedHeight({}, -1), "A wall's sizes must be above zero.");
});
