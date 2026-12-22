import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingPlanCanvas } from '../src/server/static/building-plan-canvas.js';

// A covered stretch of wall has no row (core's caps): a wall is picked along the line it lights up
// over (core's `extentPoints`), the nearest line first, as on the web (2026-12-22). Before, the
// click took the row that ends nearest, here another wall's, the Door tool put a door on that row,
// and the selected wall's red line stopped at its row's end.

const line = (...points) => points.map(([x, y]) => ({ x, y }));

function canvas({ rooms, walls, footprints = [], ...more }) {
  const calls = [];
  const c = Object.assign(Object.create(BuildingPlanCanvas.prototype), {
    mode: 'select',
    zoomLevel: 4,
    gridSize: 20,
    rooms,
    walls: walls.map((wall) => ({ ...wall, physicalWallId: `physical-${wall.id}` })),
    wallFootprints: footprints.map(([id, ...points]) => ({
      id: `physical-${id}`,
      polygons: [line(...points)],
    })),
    doors: [],
    windows: [],
    columns: [],
    beams: [],
    selectedRoomId: rooms[0].id,
    controller: {
      scope: { floorId: 'f', roomId: rooms[0].id },
      getActiveRoomId: () => rooms[0].id,
      focusWall: (id) => calls.push(`open ${id}`),
      focusRoom: (id) => calls.push(`open room ${id}`),
      createDoor: (id) => (calls.push(`door on ${id}`), { id: 'new-door' }),
      createWindow: (id) => (calls.push(`window on ${id}`), { id: 'new-window' }),
    },
    getCanvasPoint: (event) => ({ x: event.x, y: event.y }),
    cutAllowed: () => true,
    findRoomHandle: () => null,
    updateButtonStates() {},
    updateCursor() {},
    setHoverState() {},
    render() {},
    ...more,
  });
  return { c, calls };
}

// As the web's test, at the CLI's 20 units a metre: the example with W3 moved 0.6 m down, the inner
// corner at (56, 60), W3.1's last 4 units and W8.1's first 4 without a row.
const corner = (more) =>
  canvas({
    rooms: [
      { id: 'bedroom', vertices: line([0, 0], [100, 0], [100, 60], [56, 60], [56, 72], [0, 72]) },
    ],
    walls: [
      {
        id: 'W3.1',
        roomId: 'bedroom',
        points: line([100, 60], [60, 60]),
        extentPoints: line([100, 60], [56, 60]),
      },
      {
        id: 'W8.1',
        roomId: 'bedroom',
        points: line([56, 64], [56, 72]),
        extentPoints: line([56, 60], [56, 72]),
      },
      { id: 'W3', roomId: 'bedroom', points: line([56, 72], [0, 72]) },
    ],
    footprints: [
      ['W3.1', [56, 60], [100, 60], [100, 64], [56, 64]],
      ['W8.1', [56, 64], [60, 64], [60, 72], [56, 72]],
    ],
    ...more,
  });
// Room 2's top wall: 3.6 units (0.18 m) of W5 without a row, between W3.1's end and W5's. W2, the
// other room's wall, ends behind them.
const inLine = (more) =>
  canvas({
    rooms: [{ id: 'room-2', vertices: line([60, 64], [160, 64], [160, 124], [60, 124]) }],
    walls: [
      { id: 'W3.1', roomId: 'room-2', points: line([60, 64], [96.4, 64]) },
      {
        id: 'W5',
        roomId: 'room-2',
        points: line([100, 64], [160, 64]),
        extentPoints: line([96.4, 64], [160, 64]),
      },
      { id: 'W2', roomId: 'bedroom', points: line([96.4, 0], [96.4, 60]) },
    ],
    ...more,
  });
const press = async (c, x, y) => c.handleMouseDown({ x, y, button: 0 });

test('a click on a covered stretch selects its wall and opens that wall’s entry', async () => {
  for (const [make, x, y, wall] of [
    [corner, 57.6, 60, 'W3.1'],
    [corner, 56, 62.4, 'W8.1'],
    [inLine, 98, 64, 'W5'],
    [inLine, 97, 65, 'W5'],
    // Beside W3.1's end, whose handle isn't drawn: still W5's stretch.
    [inLine, 96.8, 64, 'W5'],
    [inLine, 95, 64, 'W3.1'],
  ]) {
    const { c, calls } = make();
    await press(c, x, y);
    assert.equal(c.selectedWallId, wall, `${x}, ${y}`);
    c.pendingFocus();
    assert.deepEqual(calls, [`open ${wall}`]);
  }
});

test('into the wall behind an inner corner, the wall with the nearer line', async () => {
  const { c } = corner();
  await press(c, 58.4, 60.8);
  assert.equal(c.selectedWallId, 'W3.1');
  await press(c, 56.8, 62.2);
  assert.equal(c.selectedWallId, 'W8.1');
});

test('a click on a wall’s row still selects that wall', async () => {
  const { c } = corner();
  for (const [x, y, wall] of [
    [80, 60, 'W3.1'],
    [80, 62.4, 'W3.1'],
    [56, 68, 'W8.1'],
    [28, 72, 'W3'],
  ]) {
    await press(c, x, y);
    assert.equal(c.selectedWallId, wall, `${x}, ${y}`);
  }
});

test('a drag from a covered stretch moves its wall, from its row', async () => {
  const { c } = inLine();
  await press(c, 98, 64);
  assert.equal(c.wallDragState.wallId, 'W5');
  assert.deepEqual(c.wallDragState.originalPoints, line([100, 64], [160, 64]));
});

test('the Pin tool pins a covered stretch’s wall', async () => {
  const { c } = inLine({ mode: 'pin' });
  await press(c, 98, 64);
  assert.equal(c.pinTarget, 'W5');
});

test('on a read-only canvas a click opens a covered stretch’s wall', async () => {
  const { c, calls } = inLine();
  c.controller.canEdit = () => false;
  await press(c, 98, 64);
  c.pendingFocus();
  assert.deepEqual(calls, ['open W5']);
});

for (const kind of ['door', 'window'])
  test(`the ${kind} tool places nothing on a covered stretch`, async () => {
    for (const [make, x, y] of [
      [corner, 57.6, 60],
      [corner, 56, 62.4],
      [inLine, 98, 64],
    ]) {
      const { c, calls } = make({ mode: `draw-${kind}` });
      await press(c, x, y);
      assert.deepEqual(calls, [], `${x}, ${y}`);
    }
    const { c, calls } = corner({ mode: `draw-${kind}` });
    await press(c, 80, 60);
    assert.deepEqual(calls.slice(0, 1), [`${kind} on W3.1`]);
  });

test('a point pulled onto a wall lands on its row', () => {
  const { c } = inLine();
  assert.deepEqual(c.snapPointToWall({ x: 99, y: 64 }).point, { x: 100, y: 64 });
});

/** The red line and end marks `drawWall` draws for a selected wall. */
function drawn(c, wall) {
  const strokes = [];
  const marks = [];
  let path = [];
  c.ctx = new Proxy(
    {},
    {
      get: (target, name) => {
        if (name in target) return target[name];
        if (name === 'beginPath') return () => (path = []);
        if (name === 'moveTo' || name === 'lineTo') return (x, y) => path.push([x, y]);
        if (name === 'rect') return (x, y, w, h) => marks.push([x + w / 2, y + h / 2]);
        if (name === 'stroke') return () => strokes.push({ path, color: target.strokeStyle });
        return () => {};
      },
      set: (target, name, value) => ((target[name] = value), true),
    }
  );
  c.shouldShowLabel = () => false;
  c.selectedWallId = wall.id;
  c.drawWall(wall);
  return {
    line: strokes.find((entry) => entry.color === '#d12d2d' && entry.path.length)?.path,
    marks,
  };
}

test('a selected wall’s red line and end marks run over its covered stretches', () => {
  const { c } = inLine();
  const wall = c.walls[1];
  assert.deepEqual(drawn(c, wall), {
    line: [
      [96.4, 64],
      [160, 64],
    ],
    marks: [
      [96.4, 64],
      [160, 64],
    ],
  });
  // While it is dragged, the line it is previewed on.
  wall.previewPoints = line([100, 70], [160, 70]);
  assert.deepEqual(drawn(c, wall).line, [
    [100, 70],
    [160, 70],
  ]);
});

test('a selected wall’s end mark is pressed where it is drawn', async () => {
  const { c } = inLine({ selectedWallId: 'W5' });
  assert.equal(c.findWallHandle({ x: 96.4, y: 64 }).wall.id, 'W5');
  // Its reach is 8 screen pixels at any zoom (2 units at zoom 4), as the web's.
  assert.equal(c.findWallHandle({ x: 98, y: 64 }).wall.id, 'W5');
  assert.equal(c.findWallHandle({ x: 99, y: 64 }), null);
});
