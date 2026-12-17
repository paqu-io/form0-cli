import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingPlanCanvas } from '../src/server/static/building-plan-canvas.js';

// An opening's handles (2026-12-17, found in the door swing hand test): they reach 10 screen
// pixels at any zoom (the web's `px`), the nearest handle in reach wins, a press that moves less
// than 3 screen pixels edits nothing, a resize follows the pointer's movement and a move keeps
// the point grabbed under the pointer, as the web's. Before, a 0.9 m door (18 units at zoom 1)
// clicked in its middle grabbed its start handle (9 units away, within 10 units at any zoom),
// and the least pointer move put its start under the pointer: 0.9 m became 0.45 m.

/** A 100-unit wall along x, holding one 18-unit door from 20 to 38 (0.9 m at 20 units a metre). */
function canvas(zoomLevel = 1) {
  const door = { id: 'door-1', wallId: 'a', roomId: 'room-a', startRatio: 0.2, endRatio: 0.38 };
  return Object.assign(Object.create(BuildingPlanCanvas.prototype), {
    mode: 'select',
    gridSize: 20,
    zoomLevel,
    walls: [
      {
        id: 'a',
        roomId: 'room-a',
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
        ],
      },
    ],
    rooms: [],
    doors: [door],
    windows: [],
    selectedDoorId: 'door-1',
    selectedRoomId: 'room-a',
    controller: { getActiveRoomId: () => 'room-a' },
    getCanvasPoint: (point) => point,
    render() {},
    updateCursor() {},
    updateButtonStates() {},
    setHoverState() {},
  });
}
const at = (x) => ({ x, y: 0 });
const handle = (c, x) => c.findOpeningHandle(at(x))?.handle ?? null;

test("a door's middle is its centre handle, its ends its resize handles", () => {
  const c = canvas();
  assert.equal(handle(c, 29), 'center');
  assert.equal(handle(c, 26), 'center');
  assert.equal(handle(c, 22), 'start');
  assert.equal(handle(c, 37), 'end');
});

test('the handles reach 10 screen pixels at any zoom', () => {
  assert.equal(handle(canvas(1), 13), 'start');
  assert.equal(handle(canvas(4), 13), null);
  assert.equal(handle(canvas(4), 19), 'start');
});

/** Presses on the door at `from` with the handle there, then moves the pointer to each of `to`. */
function drag(c, from, ...to) {
  const hit = c.findOpeningHandle(at(from));
  c.grabOpening(hit, hit.handle === 'center' ? 'move' : hit.handle, at(from));
  for (const x of to) c.handleMouseMove(at(x));
  return c.openingDragState;
}
const round = (value) => Math.round(value * 1e6) / 1e6;

test('a press that moves less than 3 screen pixels edits nothing', () => {
  for (const from of [22, 29, 37]) {
    const state = drag(canvas(), from, from, from + 2);
    assert.equal(state.moved, false, `at ${from}`);
    assert.equal(state.preview, undefined, `at ${from}`);
  }
  const zoomed = drag(canvas(4), 22, 22.6);
  assert.equal(zoomed.moved, false, 'under 3 screen pixels at zoom 4');
});

test('a resize follows the pointer by as much as it moved', () => {
  const state = drag(canvas(), 22, 26, 32);
  assert.equal(state.moved, true);
  assert.deepEqual([round(state.preview.startRatio), round(state.preview.endRatio)], [0.3, 0.38]);
});

test('a move keeps the point grabbed under the pointer', () => {
  const state = drag(canvas(), 27, 31, 37);
  assert.equal(state.moved, true);
  assert.deepEqual([round(state.preview.startRatio), round(state.preview.endRatio)], [0.3, 0.48]);
});
