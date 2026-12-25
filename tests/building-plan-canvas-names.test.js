import test from 'node:test';
import assert from 'node:assert/strict';
import { BuildingPlanCanvas } from '../src/server/static/building-plan-canvas.js';

// The hand test of 2026-12-24, as on the web: a wall's name was painted with its wall, then the
// door of the next wall over it. Names go over every element.

/** A context whose text is 6 px a character, noting the text it draws. */
function recordingContext(texts) {
  return new Proxy(
    {},
    {
      get: (target, name) => {
        if (name in target) return target[name];
        if (name === 'measureText') return (text) => ({ width: String(text).length * 6 });
        if (name === 'fillText') return (text) => texts.push(text);
        return () => {};
      },
      set: (target, name, value) => ((target[name] = value), true),
    }
  );
}

test('every name is painted over the elements: a door does not cover the next wall’s name', () => {
  const drawn = [];
  const wall = {
    id: 'w',
    roomId: 'r',
    displayLabel: 'W8.1',
    points: [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ],
  };
  const c = Object.assign(Object.create(BuildingPlanCanvas.prototype), {
    ctx: recordingContext(drawn),
    canvas: { width: 800, height: 600 },
    zoomLevel: 1,
    panOffset: { x: 0, y: 0 },
    hasFloors: true,
    labelSettings: { walls: true },
    rooms: [],
    walls: [wall],
    beams: [{}],
    columns: [{}],
    drawBeam: () => drawn.push('beam'),
    drawColumn: () => drawn.push('column'),
    drawOpenings: () => drawn.push('door'),
    drawCornerControls: () => drawn.push('handles'),
  });
  for (const name of [
    'updateCutControls',
    'drawGrid',
    'drawPhysicalWalls',
    'drawAlignmentGuides',
    'drawEditingCuts',
  ])
    c[name] = () => {};
  c.render();
  assert.deepEqual(drawn, ['beam', 'column', 'door', 'W8.1', 'handles']);
  assert.ok(wall._labelRect, 'the wall still knows where its name is, for a click on it');
});
