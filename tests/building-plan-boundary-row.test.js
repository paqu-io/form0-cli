import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuildingPlanRecord } from 'form0-core';
import { createPreviewSessionManager } from '../src/server/preview-events/session-manager.js';
import { fixture, part } from './fixtures/building-plan-v2.js';

// Removing a room's boundary row is refused (K1): the room's outline keeps its walls.
test('a preview session refuses removing a room boundary row', async () => {
  const f = fixture();
  const manager = createPreviewSessionManager({
    getSchema: () => f.schema,
    serializeRecord: (_schema, state) => state,
  });
  const started = await manager.create({
    state: f.record,
    configuration: { lifecycle: false, recordKind: 'existing' },
  });
  try {
    const path = [
      part(f.nodes.floors.preferredKey, started.state.repeatable[f.nodes.floors.preferredKey][0]),
    ];
    let sequence = 0;
    const command = (request) =>
      manager.command({
        sessionId: started.sessionId,
        sequence: ++sequence,
        instancePath: path,
        ...request,
      });
    let result = await command({ action: 'open-row', parentScopeId: started.scopes[0].scopeId });
    const scopeId = result.scopes.find((scope) => scope.instancePath.length === 1).scopeId;
    const floor = readBuildingPlanRecord({ meta: f.meta, record: result.state }).floors[0];
    result = await command({
      scopeId,
      action: 'building-plan-operation',
      operation: { type: 'remove_face', floorId: floor.id, faceId: floor.rooms[0].faces[0].id },
    });
    assert.equal(result.issues?.[0]?.code, 'boundary_row_required', JSON.stringify(result.issues));
  } finally {
    manager.dispose?.(started.sessionId);
  }
});
