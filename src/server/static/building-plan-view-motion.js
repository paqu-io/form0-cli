/**
 * As form0-react's `legacy/view-motion.js`: the plan canvas's view moved over a moment rather than at once (G34 hand test, 2026-12-16:
 * framing what a question names, and going back after it, jumped). The canvas's view is its
 * `zoomLevel` and `panOffset` (screen = plan × zoom + pan); a move eases there over
 * VIEW_MOTION_MS, at once when the system asks for less motion; any press, wheel or zoom stops it
 * where it is.
 */

export const VIEW_MOTION_MS = 300;

const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/**
 * The view a fraction `e` of the way from `from` to `to` (`{ zoom, pan }`): the zoom changes by the
 * same ratio at each step and the plan point under `anchor` (screen pixels) moves in a straight
 * line, so the move reads as one glide, not a pan and a zoom pulling apart.
 */
export function viewBetween(from, to, e, anchor) {
  const zoom = from.zoom * (to.zoom / from.zoom) ** e;
  const under = (view, axis) => (anchor[axis] - view.pan[axis]) / view.zoom;
  const pan = (axis) =>
    anchor[axis] - (under(from, axis) + (under(to, axis) - under(from, axis)) * e) * zoom;
  return { zoom, pan: { x: pan('x'), y: pan('y') } };
}

/** Where the view rests: a running move's end, else the view itself. */
export function restingView(canvas) {
  return canvas.viewMotion?.target || { zoom: canvas.zoomLevel, pan: { ...canvas.panOffset } };
}

/** Stops a running move where it is. */
export function stopViewMotion(canvas) {
  if (!canvas.viewMotion) return;
  globalThis.cancelAnimationFrame?.(canvas.viewMotion.frame);
  canvas.viewMotion = null;
}

function setView(canvas, { zoom, pan }) {
  canvas.zoomLevel = zoom;
  canvas.panOffset = { ...pan };
  canvas.notifyZoomChange?.();
  canvas.render();
}

/** Moves the view to `target` (`{ zoom, pan }`), eased. */
export function moveView(canvas, target) {
  stopViewMotion(canvas);
  const from = { zoom: canvas.zoomLevel, pan: { ...canvas.panOffset } };
  if (from.zoom === target.zoom && from.pan.x === target.pan.x && from.pan.y === target.pan.y)
    return;
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
  if (reduced || typeof globalThis.requestAnimationFrame !== 'function')
    return setView(canvas, target);
  const { width, height } = canvas.getViewSize?.() || canvas.canvas;
  const anchor = { x: width / 2, y: height / 2 };
  const motion = { target, frame: 0, start: null };
  const step = (time) => {
    motion.start ??= time;
    const t = Math.min(1, (time - motion.start) / VIEW_MOTION_MS);
    if (t === 1) {
      canvas.viewMotion = null;
      return setView(canvas, target);
    }
    setView(canvas, viewBetween(from, target, easeInOut(t), anchor));
    motion.frame = globalThis.requestAnimationFrame(step);
  };
  canvas.viewMotion = motion;
  motion.frame = globalThis.requestAnimationFrame(step);
}
