import test from 'node:test';
import assert from 'node:assert/strict';
import {
  drawDoorSwing,
  drawWindowSwing,
  flipSelectedOpening,
  openingFlipState,
  updateOpeningFlipButtons,
} from '../src/server/static/building-plan-opening-swing.js';

// Door swing, the CLI (aligned 2026-12-17, the basic version): its door band as before, plus
// the leaf open square to the wall from the hinge jamb on the face of the side it opens to, the
// door's width long, and a thin quarter arc to the other jamb, from core's swing in the drawn
// door's frame. "Flip hinge" and "Flip side" in the toolbar, always there, disabled with a title
// saying why unless a door is selected in a canvas that edits; no shortcuts (the CLI has none).
// Windows (aligned 2026-12-17): the same over a window's band, a single casement's sash the
// window's width long, a double casement's two half sashes meeting in the middle, where a light
// line crosses its band (drawn either way, so a double reads apart); the sashes only with the
// Settings' "Window swings" on (off by default). The same buttons flip a selected window while
// it is on; a double casement's Flip hinge stays disabled, its title saying why.

/** Records solid two-point lines (with their colour) and arcs. */
function recordingContext() {
  const lines = [];
  const colours = [];
  const arcs = [];
  let path = [];
  return {
    lines,
    colours,
    arcs,
    strokeStyle: '',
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
      if (path.length !== 2) return;
      lines.push(path);
      colours.push(this.strokeStyle);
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

const windowGeometry = {
  startPoint: { x: 0, y: 0 },
  endPoint: { x: 120, y: 0 },
  perpendicular: { x: 0, y: 1 },
};
const drawWindow = (swing, showSwing = true) => {
  const ctx = recordingContext();
  drawWindowSwing(ctx, windowGeometry, {
    swing,
    thickness: 20,
    color: '#1c7ed6',
    gap: '#ffffff',
    pixel: 1,
    showSwing,
  });
  return ctx;
};
const linesOf = (ctx) => ctx.lines.map((line) => line.map(round));
// A double casement's line across its band at the middle, face to face.
const MEETING = [
  { x: 60, y: -10 },
  { x: 60, y: 10 },
];

test("a single casement's sash and quarter arc, as a door's leaf", () => {
  const ctx = drawWindow({ hinge: 'end', side: 1, sashes: 1 });
  assert.deepEqual(linesOf(ctx), [
    [
      { x: 120, y: 10 },
      { x: 120, y: 130 },
    ],
  ]);
  assert.deepEqual(ctx.arcs.map(arcOf), [
    {
      centre: { x: 120, y: 10 },
      radius: 120,
      start: { x: 120, y: 130 },
      end: { x: 0, y: 10 },
      turn: 0.5,
    },
  ]);
  assert.deepEqual(ctx.colours, ['#1c7ed6']);
});

test('a double casement: the light line across its band, two half sashes meeting there', () => {
  const ctx = drawWindow({ hinge: null, side: -1, sashes: 2 });
  assert.deepEqual(linesOf(ctx), [
    MEETING,
    [
      { x: 0, y: -10 },
      { x: 0, y: -70 },
    ],
    [
      { x: 120, y: -10 },
      { x: 120, y: -70 },
    ],
  ]);
  assert.deepEqual(ctx.colours, ['#ffffff', '#1c7ed6', '#1c7ed6']);
  assert.deepEqual(
    ctx.arcs.map(arcOf).map(({ radius, end, turn }) => ({ radius, end, turn })),
    [
      { radius: 60, end: { x: 60, y: -10 }, turn: 0.5 },
      { radius: 60, end: { x: 60, y: -10 }, turn: 0.5 },
    ]
  );
});

test('window swings off: no sash nor arc; a double casement keeps its line', () => {
  const single = drawWindow({ hinge: 'start', side: 1, sashes: 1 }, false);
  assert.deepEqual([single.lines, single.arcs], [[], []]);
  const double = drawWindow({ hinge: null, side: 1, sashes: 2 }, false);
  assert.deepEqual([linesOf(double), double.arcs], [[MEETING], []]);
  const none = drawWindow(null);
  assert.deepEqual([none.lines, none.arcs], [[], []]);
});

/**
 * A canvas as the CLI's holds it: one selected door, or (`window`) one selected window, with
 * the Settings' "Window swings" on unless said.
 */
function canvasWith(overrides = {}, window = null) {
  const calls = [];
  return {
    mode: 'select',
    readOnly: false,
    selectedDoorId: window ? null : 'face-1:door-1',
    doors: [{ id: 'face-1:door-1', swing: { hinge: 'start', side: 1 } }],
    selectedWindowId: window ? 'face-1:window-1' : null,
    windows: window ? [{ id: 'face-1:window-1', swing: window }] : [],
    windowSwing: true,
    calls,
    controller: {
      canEdit: () => true,
      flipDoor: async (id, which) => calls.push(['door', id, which]) && { id, which },
      flipWindow: async (id, which) => calls.push(['window', id, which]) && { id, which },
    },
    ...overrides,
  };
}
const SINGLE = { hinge: 'start', side: 1, sashes: 1 };
const DOUBLE = { hinge: null, side: 1, sashes: 2 };
const both = (canvas) => ({
  hinge: openingFlipState(canvas, 'hinge'),
  swing: openingFlipState(canvas, 'swing'),
});

test('the buttons are enabled on a selected door in a canvas that edits, disabled otherwise', () => {
  assert.deepEqual(openingFlipState(canvasWith(), 'hinge'), { enabled: true, reason: null });
  const reason = (overrides) => openingFlipState(canvasWith(overrides), 'swing').reason;
  const select = 'Select a door or window first';
  assert.equal(reason({ selectedDoorId: null }), select);
  assert.equal(reason({ mode: 'door' }), select);
  assert.equal(reason({ readOnly: true }), "Doors and windows can't be changed here");
  assert.equal(
    reason({ controller: { canEdit: () => false, flipDoor() {}, flipWindow() {} } }),
    "Doors and windows can't be changed here"
  );
  assert.equal(reason({ doors: [{ id: 'face-1:door-1' }] }), select, 'a door with no swing');
});

test('on a selected window: both while window swings show; a double casement not its hinge', () => {
  const on = { enabled: true, reason: null };
  assert.deepEqual(both(canvasWith({}, SINGLE)), { hinge: on, swing: on });
  const off = { enabled: false, reason: 'Window swings are off in Settings' };
  assert.deepEqual(both(canvasWith({ windowSwing: false }, SINGLE)), { hinge: off, swing: off });
  assert.deepEqual(both(canvasWith({}, DOUBLE)), {
    hinge: { enabled: false, reason: 'A double casement hinges on both sides' },
    swing: on,
  });
});

test("the toolbar's two buttons follow, titled for the selected door or window", () => {
  const button = () => ({ disabled: false, title: '' });
  const buttons = () => ({ hinge: button(), swing: button() });
  const canvas = canvasWith({ openingFlipButtons: buttons() });
  updateOpeningFlipButtons(canvas);
  assert.deepEqual(canvas.openingFlipButtons, {
    hinge: { disabled: false, title: "Flip the selected door's hinge side" },
    swing: { disabled: false, title: 'Flip the side the selected door opens to' },
  });
  canvas.selectedDoorId = null;
  updateOpeningFlipButtons(canvas);
  assert.deepEqual(canvas.openingFlipButtons, {
    hinge: { disabled: true, title: 'Select a door or window first' },
    swing: { disabled: true, title: 'Select a door or window first' },
  });
  const single = canvasWith({ openingFlipButtons: buttons() }, SINGLE);
  updateOpeningFlipButtons(single);
  assert.deepEqual(single.openingFlipButtons, {
    hinge: { disabled: false, title: "Flip the selected window's hinge side" },
    swing: { disabled: false, title: 'Flip the side the selected window opens to' },
  });
  const double = canvasWith({ openingFlipButtons: buttons() }, DOUBLE);
  updateOpeningFlipButtons(double);
  assert.deepEqual(double.openingFlipButtons.hinge, {
    disabled: true,
    title: 'A double casement hinges on both sides',
  });
});

test('a flip asks core, where enabled: flipDoor or flipWindow', async () => {
  const door = canvasWith();
  assert.deepEqual(await flipSelectedOpening(door, 'hinge'), {
    id: 'face-1:door-1',
    which: 'hinge',
  });
  assert.equal(await flipSelectedOpening(canvasWith({ readOnly: true }), 'swing'), null);
  const window = canvasWith({}, SINGLE);
  await flipSelectedOpening(window, 'swing');
  const double = canvasWith({}, DOUBLE);
  assert.equal(await flipSelectedOpening(double, 'hinge'), null);
  await flipSelectedOpening(double, 'swing');
  const hidden = canvasWith({ windowSwing: false }, SINGLE);
  assert.equal(await flipSelectedOpening(hidden, 'swing'), null);
  assert.deepEqual(
    [door.calls, window.calls, double.calls, hidden.calls],
    [
      [['door', 'face-1:door-1', 'hinge']],
      [['window', 'face-1:window-1', 'swing']],
      [['window', 'face-1:window-1', 'swing']],
      [],
    ]
  );
});
