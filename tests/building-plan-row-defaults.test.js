import test from 'node:test';
import assert from 'node:assert/strict';
import { readBuildingPlanRecord } from 'form0-core';
import { createPreviewSessionManager } from '../src/server/preview-events/session-manager.js';
import { fixture, part, at } from './fixtures/building-plan-v2.js';

// Current v2 acceptance replaces the archived pre-model canvas adapter contract.
// Each Add: the rows it opens first, and the node of its new row. A room's beams are added from
// the room; wall beams, like doors and windows, from one of the room's wall rows.
const adds = [
  ['rooms', ['floors'], 'rooms'],
  ['walls', ['floors', 'rooms'], 'walls'],
  ['columns', ['floors', 'rooms'], 'columns'],
  ['beams', ['floors', 'rooms'], 'beams'],
  ['doors', ['floors', 'rooms', 'walls'], 'face_doors'],
  ['windows', ['floors', 'rooms', 'walls'], 'face_windows'],
  ['wall beams', ['floors', 'rooms', 'walls'], 'face_beams'],
];
for (const mode of ['trusted', 'safe'])
  for (const [node, parents, viewKey] of adds)
    test(`Add ${node} owns generated geometry in its cancellable draft (${mode})`, async () => {
      const f = fixture();
      const manager = createPreviewSessionManager({
        getSchema: () => f.schema,
        serializeRecord: (_schema, state) => state,
        evaluationOptions: { security: { mode } },
      });
      try {
        const started = await manager.create({
          state: f.record,
          configuration: { lifecycle: true, recordKind: 'existing' },
        });
        let sequence = 0;
        const command = (request) =>
          manager.command({ sessionId: started.sessionId, sequence: ++sequence, ...request });
        let path = [],
          scopeId = started.scopes[0].scopeId,
          result;
        for (const key of parents) {
          const row = at(f.record, path).repeatable[f.nodes[key].preferredKey][0];
          path = [...path, part(f.nodes[key].preferredKey, row)];
          result = await command({
            action: 'open-row',
            instancePath: path,
            parentScopeId: scopeId,
          });
          assert.deepEqual(result.issues, []);
          scopeId = result.scopes.find(
            (scope) => scope.instancePath.length === path.length
          ).scopeId;
        }
        const before = readBuildingPlanRecord({ meta: f.meta, record: result.state });
        const view = f.nodes[viewKey];
        const childPath = [
          ...path,
          {
            repeatableKey: view.preferredKey,
            index: at(result.state, path).repeatable[view.preferredKey]?.length || 0,
            instanceId: 'new-' + viewKey,
            identity: 'id',
          },
        ];
        result = await command({
          action: 'open-row',
          instancePath: childPath,
          parentScopeId: scopeId,
          recordKind: 'new',
          row: { id: 'new-' + viewKey, values: {}, repeatable: {} },
        });
        assert.deepEqual(result.issues, []);
        const child = result.scopes.find((scope) => scope.instancePath.length === childPath.length);
        assert.ok(child);
        const plan = readBuildingPlanRecord({ meta: f.meta, record: result.state });
        const count = (plan) => {
          const floor = plan.floors[0];
          if (node === 'rooms' || node === 'walls') return floor[node].length;
          // A wall row's new rows live on the plan's walls: face_doors in each wall's doors.
          if (parents.includes('walls'))
            return floor.walls.flatMap((wall) => wall[viewKey.replace('face_', '')]).length;
          return floor.rooms[0][node].length;
        };
        assert.ok(count(plan) > count(before));
        assert.deepEqual(
          readBuildingPlanRecord({ meta: f.meta, record: result.committedState }),
          readBuildingPlanRecord({ meta: f.meta, record: f.record })
        );
        result = await command({
          action: 'cancel',
          instancePath: child.instancePath,
          scopeId: child.scopeId,
        });
        assert.deepEqual(result.issues, []);
        assert.deepEqual(readBuildingPlanRecord({ meta: f.meta, record: result.state }), before);
      } finally {
        manager.disposeAll();
      }
    });
