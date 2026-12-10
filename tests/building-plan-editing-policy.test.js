import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBuildingPlanEditingPolicy } from 'form0-core/building-plan';
import { cliBuildingPlanEditingPolicy } from '../src/server/static/building-plan-editing-policy.js';

test("the CLI copies custom answers automatically by default; core's default stays off", () => {
  const core = normalizeBuildingPlanEditingPolicy();
  assert.equal(core.copyCustomAnswersAutomatically, false);
  assert.deepEqual(cliBuildingPlanEditingPolicy(), {
    ...core,
    copyCustomAnswersAutomatically: true,
  });
});

test('what Settings stored wins over the CLI default, copying off included', () => {
  const stored = {
    copyCustomAnswersAutomatically: false,
    inheritedChangePolicy: 'ask',
    sharedWallDrag: 'move_wall',
  };
  assert.deepEqual(cliBuildingPlanEditingPolicy(stored), {
    ...normalizeBuildingPlanEditingPolicy(),
    ...stored,
  });
  // A stored policy without the key takes the CLI default (Save writes every key).
  assert.equal(
    cliBuildingPlanEditingPolicy({ snapping: false }).copyCustomAnswersAutomatically,
    true
  );
});

test('an invalid stored value throws, so the page falls back to the CLI default', () => {
  assert.throws(
    () => cliBuildingPlanEditingPolicy({ copyCustomAnswersAutomatically: 'yes' }),
    /must be boolean/
  );
});
