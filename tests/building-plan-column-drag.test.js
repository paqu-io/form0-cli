import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingPlanCanvas } from '../src/server/static/building-plan-canvas.js';
import { BuildingPlanCanvasController } from 'form0-core';
import { fixture as planFixture } from './fixtures/building-plan-v2.js';

// Columns in the CLI preview go through core's column snapping, as the web's do (column
// placement, roadmap chunk 3, 2026-12-20): "Place Column" near a face lands flush inside it; a
// drag is pulled flush, centred on a wall's midline (its guide shown) or flush with the far face,
// and may stand in the wall (its room fractions past 0..1); a press that moves under 3 screen
// pixels doesn't move it; Alt: no pulls, still the 1 cm step. Before, the CLI clamped the centre
// to the room's box and put it on the nearest wall line.
//
// The fixture's first room is 0..5 × 0..3 m, its right wall 20 cm (x 5..5.2, its midline 5.1);
// 20 canvas units a metre, zoom 4 (a pull reaches 8 screen pixels: 10 cm).
const G = 20;
const px = (x, y) => ({ x: x * G, y: y * G, button: 0 });
const round = (value) => Math.round(value * 1e4) / 1e4;

function setup() {
  const f = planFixture();
  let record = f.record;
  const controller = new BuildingPlanCanvasController({
    meta: f.meta,
    readRecord: () => record,
    writeRecord: (next) => {
      record = next;
    },
  });
  const c = Object.assign(Object.create(BuildingPlanCanvas.prototype), {
    controller,
    mode: 'select',
    gridSize: G,
    zoomLevel: 4,
    walls: [],
    rooms: [],
    columns: [],
    beams: [],
    doors: [],
    windows: [],
    getCanvasPoint: (event) => event,
    render() {},
    updateCursor() {},
    updateButtonStates() {},
    setHoverState() {},
  });
  controller.subscribe((scene) => {
    c.walls = scene.walls;
    c.rooms = scene.rooms;
    c.columns = scene.columns || [];
    for (const column of c.columns) c.getColumnRenderInfo(column);
  });
  const room = () => controller.session.getSnapshot().floors[0].rooms[0];
  const positions = () =>
    room().columns.map(({ position }) => [round(position.x), round(position.y)]);
  return { c, controller, room, positions };
}
/** A column at (2.5, 1.5), then pressed at its centre, moved to each point, released at the last. */
async function drag(t, ...points) {
  await t.controller.createColumn(t.room().id, {
    centerU: 0.5,
    centerV: 0.5,
    width: 0.3,
    height: 0.3,
  });
  t.controller.interaction.begin();
  await t.c.handleMouseDown(px(2.5, 1.5));
  assert.ok(t.c.columnDragState, 'the press took the column');
  for (const point of points) t.c.handleMouseMove(point);
  const preview = t.c.columns[0]?.preview ? { ...t.c.columns[0].preview } : null;
  const guides = t.controller.interaction.getGuides();
  await t.c.handleMouseUp(points.at(-1));
  return { preview, guides };
}
const steps = (from, to, count = 20) =>
  Array.from({ length: count }, (_, i) =>
    px(
      from[0] + ((to[0] - from[0]) * (i + 1)) / count,
      from[1] + ((to[1] - from[1]) * (i + 1)) / count
    )
  );

test('"Place Column" near a face lands flush inside it', async () => {
  const t = setup();
  t.c.mode = 'draw-column';
  await t.c.handleMouseDown(px(4.9, 1.5));
  assert.deepEqual(t.positions(), [[4.85, 1.5]]);
});

test("dragged onto a wall's midline: centred, standing in the wall, its guide shown", async () => {
  const t = setup();
  const { preview, guides } = await drag(t, ...steps([2.5, 1.5], [5.105, 1.5]));
  assert.equal(round(preview.centerU), 1.02, 'its fraction past 1 (the centre in the wall)');
  assert.deepEqual(
    guides.map(({ from, to }) => [from, to].map(({ x, y }) => [round(x / G), round(y / G)])),
    [
      [
        [5.1, 0],
        [5.1, 3],
      ],
    ]
  );
  assert.deepEqual(t.positions(), [[5.1, 1.5]]);
});

test('a press that moves under 3 screen pixels does not move it', async () => {
  const t = setup();
  await drag(t, { x: 2.5 * G + 0.5, y: 1.5 * G, button: 0 }); // 2 screen pixels at zoom 4
  assert.deepEqual(t.positions(), [[2.5, 1.5]]);
});

test('Alt: no pulls, its sides still on the 1 cm step', async () => {
  const t = setup();
  t.c.lastPointerEvent = { altKey: true };
  await drag(t, ...steps([2.5, 1.5], [4.874, 1.5]));
  assert.deepEqual(t.positions(), [[4.87, 1.5]]);
  const pulled = setup();
  await drag(pulled, ...steps([2.5, 1.5], [4.874, 1.5]));
  assert.deepEqual(pulled.positions(), [[4.85, 1.5]], 'without Alt, flush with the face');
});
