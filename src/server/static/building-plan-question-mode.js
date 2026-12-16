/**
 * The plan canvas while a plan question is open on it (G34, 2026-12-15), as form0-react's: the
 * question docks at the bottom of the canvas (`operation-handlers/ui-operations.js`), the canvas
 * draws what it names, sets the selection aside, and only pans (a drag) and zooms (the wheel); it
 * pans so what the question names sits above the card, and goes back to where it was once the
 * question is answered; both moves ease (`building-plan-view-motion.js`).
 */
import { BUILDING_PLAN_ZOOM_LIMITS } from 'form0-core/building-plan';
import { moveView, restingView, stopViewMotion } from './building-plan-view-motion.js';

const SELECTION_KEYS = [
  'selectedRoomId',
  'selectedWallId',
  'selectedDoorId',
  'selectedWindowId',
  'selectedColumnId',
  'selectedBeamId',
];
const COLLECTION_OF = {
  selectedRoomId: 'rooms',
  selectedWallId: 'walls',
  selectedDoorId: 'doors',
  selectedWindowId: 'windows',
  selectedColumnId: 'columns',
  selectedBeamId: 'beams',
};
// Kept by the edit, the accent over a light accent; removed, dashed error over a light error.
const COLOURS = {
  accent: '#2356d8',
  error: '#c4291c',
  keptFill: '#dce4f9',
  removedFill: '#f7e3e1',
  text: '#ffffff',
};
// A name's pill, in screen pixels.
const FONT_SIZE = 12;
const PILL_HEIGHT = 20;
const PILL_PADDING = 8;
const PILL_GAP = 6;
// What framing keeps clear around the marks and their names, in screen pixels.
const FRAME_MARGIN = 16;

const font = (pixel) => `600 ${FONT_SIZE * pixel}px Inter, system-ui, sans-serif`;
const viewSize = (canvas) =>
  canvas.getViewSize?.() || { width: canvas.canvas.width, height: canvas.canvas.height };

/** A mark's pill: its box, centred off `tag.at` along `tag.normal` so it clears the edge. */
export function questionPillBox(ctx, mark, pixel) {
  ctx.save();
  ctx.font = font(pixel);
  const width = ctx.measureText(mark.label).width + PILL_PADDING * 2 * pixel;
  ctx.restore();
  const height = PILL_HEIGHT * pixel;
  const { at, normal } = mark.tag;
  const reach =
    PILL_GAP * pixel + (Math.abs(normal.x) * width) / 2 + (Math.abs(normal.y) * height) / 2;
  const centre = { x: at.x + normal.x * reach, y: at.y + normal.y * reach };
  return { x: centre.x - width / 2, y: centre.y - height / 2, width, height, centre };
}

/** Opens question mode: the view and the selection kept to go back to. */
export function openQuestion(canvas) {
  if (canvas.questionView) return;
  // Still going back after a question: the view to keep is where that move ends.
  const resting = restingView(canvas);
  stopViewMotion(canvas);
  canvas.questionView = {
    zoom: resting.zoom,
    pan: { ...resting.pan },
    selection: SELECTION_KEYS.map((key) => [key, canvas[key]]),
  };
  for (const key of SELECTION_KEYS) canvas[key] = null;
  canvas.hoverState = null;
  if (canvas.canvas) canvas.canvas.style.cursor = 'grab';
  canvas.render();
}

/** Closes question mode: the view as it was, the selection back where its elements remain. */
export function closeQuestion(canvas) {
  const kept = canvas.questionView;
  if (!kept) return;
  canvas.questionView = null;
  canvas.questionPan = null;
  for (const [key, id] of kept.selection) {
    const collection = canvas[COLLECTION_OF[key]] || [];
    if (id && !canvas[key] && collection.some((entry) => entry.id === id)) canvas[key] = id;
  }
  canvas.updateCursor?.();
  canvas.updateButtonStates?.();
  canvas.render();
  moveView(canvas, { zoom: kept.zoom, pan: kept.pan });
}

function marksBounds(canvas, zoom) {
  const marks = canvas.question?.marks || [];
  if (!marks.length || !canvas.ctx) return null;
  const points = marks.flatMap((mark) => {
    const box = mark.label ? questionPillBox(canvas.ctx, mark, 1 / zoom) : null;
    return [
      ...mark.polygons.flat(),
      ...(box
        ? [
            { x: box.x, y: box.y },
            { x: box.x + box.width, y: box.y + box.height },
          ]
        : []),
    ];
  });
  const xs = points.map((point) => point.x * zoom);
  const ys = points.map((point) => point.y * zoom);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

/**
 * Pans so what the question names sits above the card (`inset`: the card's height and its gap,
 * in screen pixels), the least it can; zooms out only when it doesn't fit there.
 */
export function frameQuestion(canvas, inset) {
  if (!canvas.questionView) return;
  const { width, height } = viewSize(canvas);
  const area = {
    left: FRAME_MARGIN,
    top: FRAME_MARGIN,
    right: width - FRAME_MARGIN,
    bottom: height - inset - FRAME_MARGIN,
  };
  if (!(area.right - area.left > 40) || !(area.bottom - area.top > 40)) return;
  // From where a move already under way ends (framing again as the card settles).
  const base = restingView(canvas);
  let zoom = base.zoom;
  let bounds = marksBounds(canvas, zoom);
  if (!bounds) return;
  const fit = Math.min(
    (area.right - area.left) / Math.max(bounds.right - bounds.left, 1),
    (area.bottom - area.top) / Math.max(bounds.bottom - bounds.top, 1)
  );
  const pan = { ...base.pan };
  if (fit < 1) {
    zoom = Math.max(BUILDING_PLAN_ZOOM_LIMITS.min, zoom * fit * 0.98);
    bounds = marksBounds(canvas, zoom);
    pan.x = (area.left + area.right) / 2 - (bounds.left + bounds.right) / 2;
    pan.y = (area.top + area.bottom) / 2 - (bounds.top + bounds.bottom) / 2;
  } else {
    const shift = (low, high, from, min, max) =>
      low + from < min ? min - (low + from) : high + from > max ? max - (high + from) : 0;
    pan.x += shift(bounds.left, bounds.right, pan.x, area.left, area.right);
    pan.y += shift(bounds.top, bounds.bottom, pan.y, area.top, area.bottom);
  }
  moveView(canvas, { zoom, pan });
}

/**
 * The pointer while a question is open: a drag pans, nothing else. Returns true when it took the
 * event.
 * @param {'down' | 'move' | 'up'} phase
 */
export function questionPointer(canvas, phase, event) {
  if (phase === 'down') {
    if (!canvas.questionView || canvas.questionPan) return Boolean(canvas.questionView);
    if (event.button !== 0 && event.button !== 1) return true;
    event.preventDefault();
    canvas.questionPan = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      offset: { ...canvas.panOffset },
    };
    canvas.canvas.setPointerCapture?.(event.pointerId);
    canvas.canvas.style.cursor = 'grabbing';
    return true;
  }
  const pan = canvas.questionPan;
  if (phase === 'move') {
    if (!pan) return Boolean(canvas.questionView);
    if (event.pointerId !== pan.pointerId) return true;
    canvas.panOffset = {
      x: pan.offset.x + event.clientX - pan.start.x,
      y: pan.offset.y + event.clientY - pan.start.y,
    };
    canvas.render();
    return true;
  }
  if (!pan) return Boolean(canvas.questionView);
  if (event.pointerId !== pan.pointerId) return true;
  canvas.questionPan = null;
  canvas.canvas.releasePointerCapture?.(event.pointerId);
  if (canvas.questionView) canvas.canvas.style.cursor = 'grab';
  else canvas.updateCursor?.();
  return true;
}

function outline(ctx, polygons) {
  ctx.beginPath();
  for (const polygon of polygons) {
    polygon.forEach((point, index) =>
      index === 0 ? ctx.moveTo(point.x, point.y) : ctx.lineTo(point.x, point.y)
    );
    ctx.closePath();
  }
}

/** Draws the open question's marks over the plan, then their names. */
export function drawQuestion(canvas) {
  const marks = canvas.question?.marks;
  const ctx = canvas.ctx;
  if (!marks?.length || !ctx) return;
  const pixel = 1 / (canvas.zoomLevel || 1);
  for (const mark of marks) {
    const removed = mark.state === 'removed';
    ctx.save();
    outline(ctx, mark.polygons);
    ctx.fillStyle = removed ? COLOURS.removedFill : COLOURS.keptFill;
    ctx.fill();
    ctx.lineWidth = 2 * pixel;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = removed ? COLOURS.error : COLOURS.accent;
    ctx.setLineDash(removed ? [6 * pixel, 4 * pixel] : []);
    ctx.stroke();
    ctx.restore();
  }
  for (const mark of marks) {
    if (!mark.label) continue;
    const box = questionPillBox(ctx, mark, pixel);
    const radius = box.height / 2;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(box.x + radius, box.y);
    ctx.arcTo(box.x + box.width, box.y, box.x + box.width, box.y + box.height, radius);
    ctx.arcTo(box.x + box.width, box.y + box.height, box.x, box.y + box.height, radius);
    ctx.arcTo(box.x, box.y + box.height, box.x, box.y, radius);
    ctx.arcTo(box.x, box.y, box.x + box.width, box.y, radius);
    ctx.closePath();
    ctx.fillStyle = mark.state === 'removed' ? COLOURS.error : COLOURS.accent;
    ctx.fill();
    ctx.font = font(pixel);
    ctx.fillStyle = COLOURS.text;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mark.label, box.centre.x, box.centre.y + 0.5 * pixel);
    ctx.restore();
  }
}
