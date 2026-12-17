import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doorFlipState,
  drawDoorSwing,
  flipSelectedDoor,
  updateDoorFlipButtons,
} from '../src/server/static/building-plan-door-swing.js';

// Door swing, the CLI (aligned 2026-12-17, the basic version): its door band as before, plus
// the leaf open square to the wall from the hinge jamb on the face of the side it opens to, the
// door's width long, and a thin quarter arc to the other jamb, from core's swing in the drawn
// door's frame. "Flip hinge" and "Flip side" in the toolbar, always there, disabled with a title
// saying why unless a door is selected in a canvas that edits; no shortcuts (the CLI has none).

/** Records solid two-point lines and arcs. */
function recordingContext() {
  const lines = [];
  const arcs = [];
  let path = [];
  return {
    lines,
    arcs,
    save() {},
    restore() {},
    setLineDash() {},
    beginPath() {
      path = [];
    },
    moveTo(x, y) {
      path.push({ x, y });
    },
    lineTo(x, y) {
      path.push({ x, y });
    },
    arc(x, y, radius, from, to, anticlockwise) {
      arcs.push({ x, y, radius, from, to, anticlockwise });
    },
    stroke() {
      if (path.length === 2) lines.push(path);
    },
  };
}

const geometry = {
  startPoint: { x: 0, y: 0 },
  endPoint: { x: 90, y: 0 },
  perpendicular: { x: 0, y: 1 },
};
const round = (point) => ({
  x: Math.round(point.x * 1e6) / 1e6 || 0,
  y: Math.round(point.y * 1e6) / 1e6 || 0,
});
const arcOf = ({ x, y, radius, from, to, anticlockwise }) => {
  const turn =
    (((anticlockwise ? from - to : to - from) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  return {
    centre: round({ x, y }),
    radius,
    end: round({ x: x + radius * Math.cos(to), y: y + radius * Math.sin(to) }),
    start: round({ x: x + radius * Math.cos(from), y: y + radius * Math.sin(from) }),
    turn: Math.round((turn / Math.PI) * 1e6) / 1e6,
  };
};
const draw = (swing) => {
  const ctx = recordingContext();
  drawDoorSwing(ctx, geometry, { swing, thickness: 20, color: '#333', pixel: 1 });
  return ctx;
};

test('the leaf and the quarter arc, from the hinge jamb on the side it opens to', () => {
  const ctx = draw({ hinge: 'start', side: 1 });
  assert.deepEqual(
    ctx.lines.map((line) => line.map(round)),
    [
      [
        { x: 0, y: 10 },
        { x: 0, y: 100 },
      ],
    ]
  );
  assert.deepEqual(ctx.arcs.map(arcOf), [
    {
      centre: { x: 0, y: 10 },
      radius: 90,
      start: { x: 0, y: 100 },
      end: { x: 90, y: 10 },
      turn: 0.5,
    },
  ]);
  const other = draw({ hinge: 'end', side: -1 });
  assert.deepEqual(
    other.lines.map((line) => line.map(round)),
    [
      [
        { x: 90, y: -10 },
        { x: 90, y: -100 },
      ],
    ]
  );
  for (const hinge of ['start', 'end'])
    for (const side of [1, -1])
      assert.equal(arcOf(draw({ hinge, side }).arcs[0]).turn, 0.5, `${hinge} ${side}`);
});

test('nothing without a swing', () => {
  const ctx = draw(null);
  assert.deepEqual([ctx.lines, ctx.arcs], [[], []]);
});

/** A canvas as the CLI's holds it: one selected door. */
function canvasWith(overrides = {}) {
  return {
    mode: 'select',
    readOnly: false,
    selectedDoorId: 'face-1:door-1',
    doors: [{ id: 'face-1:door-1', swing: { hinge: 'start', side: 1 } }],
    controller: {
      canEdit: () => true,
      flipDoor: async (id, which) => ({ id, which }),
    },
    ...overrides,
  };
}

test('the buttons are enabled on a selected door in a canvas that edits, disabled otherwise', () => {
  assert.deepEqual(doorFlipState(canvasWith()), { enabled: true, reason: null });
  const reason = (overrides) => doorFlipState(canvasWith(overrides)).reason;
  assert.equal(reason({ selectedDoorId: null }), 'Select a door first');
  assert.equal(reason({ mode: 'door' }), 'Select a door first');
  assert.equal(reason({ readOnly: true }), "Doors can't be changed here");
  assert.equal(
    reason({ controller: { canEdit: () => false, flipDoor() {} } }),
    "Doors can't be changed here"
  );
  assert.equal(
    reason({ doors: [{ id: 'face-1:door-1' }] }),
    'Select a door first',
    'a door the snapshot gives no swing'
  );
});

test("the toolbar's two buttons follow, titled", () => {
  const button = () => ({ disabled: false, title: '' });
  const canvas = canvasWith({ doorFlipButtons: { hinge: button(), swing: button() } });
  updateDoorFlipButtons(canvas);
  assert.deepEqual(canvas.doorFlipButtons, {
    hinge: { disabled: false, title: "Flip the selected door's hinge side" },
    swing: { disabled: false, title: 'Flip the side the selected door opens to' },
  });
  canvas.selectedDoorId = null;
  updateDoorFlipButtons(canvas);
  assert.deepEqual(canvas.doorFlipButtons, {
    hinge: { disabled: true, title: 'Select a door first' },
    swing: { disabled: true, title: 'Select a door first' },
  });
});

test('a flip asks core, where enabled', async () => {
  assert.deepEqual(await flipSelectedDoor(canvasWith(), 'hinge'), {
    id: 'face-1:door-1',
    which: 'hinge',
  });
  assert.equal(await flipSelectedDoor(canvasWith({ readOnly: true }), 'swing'), null);
});
