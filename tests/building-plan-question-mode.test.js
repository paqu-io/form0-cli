import test from 'node:test';
import assert from 'node:assert/strict';
import {
  closeQuestion,
  frameQuestion,
  openQuestion,
  questionPillBox,
  questionPointer,
} from '../src/server/static/building-plan-question-mode.js';
import {
  findQuestionDock,
  registerQuestionDock,
} from '../src/server/static/building-plan-question-dock.js';
import { VIEW_MOTION_MS } from '../src/server/static/building-plan-view-motion.js';

// G34 (2026-12-15), as in form0-react: a plan question docks on the preview's canvas showing its
// floor; the canvas sets the selection aside, pans what the question names above the card, only
// pans while it is open, and goes back to where it was once it is answered.

const ctx = { measureText: (text) => ({ width: text.length * 7 }), save() {}, restore() {} };
const wallMark = (y) => ({
  kind: 'wall',
  id: 'w1',
  label: 'W1',
  state: 'kept',
  polygons: [
    [
      { x: 100, y },
      { x: 300, y },
      { x: 300, y: y + 10 },
      { x: 100, y: y + 10 },
    ],
  ],
  tag: { at: { x: 200, y: y + 10 }, normal: { x: 0, y: 1 } },
});
function planCanvas(marks, pan = { x: 0, y: 0 }) {
  return {
    canvas: { width: 600, height: 400, style: {} },
    ctx,
    zoomLevel: 1,
    panOffset: { ...pan },
    question: { marks },
    walls: [{ id: 'w1' }],
    selectedWallId: 'w1',
    render() {},
    updateCursor() {},
  };
}

test('the canvas pans what a question names above the card, then goes back', () => {
  const canvas = planCanvas([wallMark(300)], { x: 5, y: 7 });
  openQuestion(canvas);
  assert.equal(canvas.selectedWallId, null);
  frameQuestion(canvas, 150);
  // The name's pill reaches 336; the area above the card ends at 400 - 150 - 16.
  assert.deepEqual(canvas.panOffset, { x: 5, y: 7 - (336 + 7 - 234) });
  closeQuestion(canvas);
  assert.deepEqual(canvas.panOffset, { x: 5, y: 7 });
  assert.equal(canvas.selectedWallId, 'w1');
});

test('it eases there and back rather than jumping (hand test 2026-12-16)', (t) => {
  const frames = new Map();
  let next = 0;
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++next, callback);
    return next;
  };
  globalThis.cancelAnimationFrame = (id) => frames.delete(id);
  t.after(() => {
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
  });
  const runFrame = (time) => {
    const due = [...frames.values()];
    frames.clear();
    for (const callback of due) callback(time);
  };
  const canvas = planCanvas([wallMark(300)], { x: 5, y: 7 });
  openQuestion(canvas);
  frameQuestion(canvas, 150);
  const end = 7 - (336 + 7 - 234);
  assert.deepEqual(canvas.panOffset, { x: 5, y: 7 });
  runFrame(0);
  runFrame(VIEW_MOTION_MS / 2);
  assert.ok(canvas.panOffset.y < 7 && canvas.panOffset.y > end, String(canvas.panOffset.y));
  runFrame(VIEW_MOTION_MS);
  assert.deepEqual(canvas.panOffset, { x: 5, y: end });
  closeQuestion(canvas);
  runFrame(0);
  runFrame(VIEW_MOTION_MS);
  assert.deepEqual(canvas.panOffset, { x: 5, y: 7 });
  assert.equal(frames.size, 0);
});

test('a drag pans and nothing else while it is open', () => {
  const canvas = planCanvas([wallMark(50)]);
  openQuestion(canvas);
  const at = (x, y) => ({ button: 0, pointerId: 1, clientX: x, clientY: y, preventDefault() {} });
  assert.equal(questionPointer(canvas, 'down', at(10, 10)), true);
  assert.equal(questionPointer(canvas, 'move', at(40, 30)), true);
  assert.equal(questionPointer(canvas, 'up', at(40, 30)), true);
  assert.deepEqual(canvas.panOffset, { x: 30, y: 20 });
  closeQuestion(canvas);
  assert.equal(questionPointer(canvas, 'down', at(10, 10)), false);
});

test("a name's pill stands off the edge along its normal", () => {
  const box = questionPillBox(ctx, wallMark(0), 1);
  assert.deepEqual(box.centre, { x: 200, y: 26 });
});

test('a question docks on the last canvas mounted that shows its floor and is on screen', () => {
  const element = (width) => ({
    isConnected: true,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height: width ? 300 : 0 }),
  });
  const dock = (floorId, width = 400) =>
    registerQuestionDock({
      floorId: () => floorId,
      element: () => element(width),
      open() {},
      frame() {},
      close() {},
    });
  const first = dock('f1');
  const second = dock('f1');
  const hidden = dock('f2', 0);
  try {
    assert.equal(findQuestionDock({ floorId: 'f1' })?.id, second.id);
    assert.equal(findQuestionDock({ floorId: 'f1' }, first.id)?.id, first.id);
    assert.equal(findQuestionDock({ floorId: 'f2' }), null);
    assert.equal(findQuestionDock({ floorId: null }), null);
  } finally {
    for (const entry of [first, second, hidden]) entry.unregister();
  }
});
