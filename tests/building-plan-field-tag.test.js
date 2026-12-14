import test from 'node:test';
import assert from 'node:assert/strict';
import { FormRenderer } from '../src/server/static/form-renderer.js';

// The preview's tags say what the web and mobile renderers say (2026-12-13): where the field sits
// (Whole wall, Shared wall, Room side only on a wall side, Exterior) and where its value comes
// from (Floor default, This side…), or Reset in its place when it can be reset.

/** An element with just what the presentation uses; `[data-x]` selectors match `dataset.x`. */
function element() {
  return {
    dataset: {},
    style: {},
    attributes: {},
    children: [],
    hidden: false,
    textContent: '',
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    prepend(child) {
      this.children.unshift(child);
    },
    remove() {
      this.removed = true;
    },
    querySelector(selector) {
      const key = selector.slice(6, -1).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      for (const child of this.children) {
        if (!child.removed && child.dataset?.[key]) return child;
        const found = child.querySelector?.(selector);
        if (found) return found;
      }
      return null;
    },
  };
}

function present(state) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element };
  try {
    const container = element();
    FormRenderer.prototype.updateBuildingPlanFieldPresentation.call({}, {}, container, [], state);
    const group = container.querySelector('[data-building-plan-source]');
    if (!group) return null;
    const reset = group.querySelector('[data-building-plan-reset]');
    return {
      text: group.querySelector('[data-source-label]').textContent,
      reset: !reset.hidden,
    };
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

const floor = { scope: 'floor', mode: 'inherit' };

test('a whole-wall field says Whole wall or Shared wall, and where its value comes from', () => {
  assert.deepEqual(present({ scope: 'physical_wall', source: floor, inheritable: true }), {
    text: 'Whole wall · Floor default',
    reset: false,
  });
  assert.deepEqual(
    present({
      scope: 'physical_wall',
      source: floor,
      inheritable: true,
      sharedWith: [{ roomId: 'r2', name: 'Kitchen' }],
    }),
    { text: 'Shared wall · Floor default', reset: false }
  );
  // Set on the wall: Reset in place of the source.
  assert.deepEqual(
    present({
      scope: 'physical_wall',
      source: { scope: 'physical_wall', mode: 'override' },
      inheritable: true,
    }),
    { text: 'Whole wall', reset: true }
  );
});

test('only a wall side says Room side; a side’s own answer comes from this side', () => {
  assert.deepEqual(
    present({ scope: 'wall_face', source: { scope: 'wall_face', mode: 'override' } }),
    { text: 'Room side · This side', reset: false }
  );
  assert.deepEqual(
    present({
      scope: 'wall_face',
      outside: true,
      source: { scope: 'schema', mode: 'inherit' },
      inheritable: true,
    }),
    { text: 'Exterior · Form default', reset: false }
  );
  // A room's own field following the floor (its elevation) sits on no side.
  assert.deepEqual(present({ scope: 'node', source: floor, inheritable: true }), {
    text: 'Floor default',
    reset: false,
  });
  // A floor's default for its walls: nothing to say.
  assert.equal(present({ scope: 'physical_wall', source: null }), null);
});
