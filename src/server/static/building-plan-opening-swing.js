/**
 * Door swing in the CLI preview (aligned 2026-12-17, the basic version of the web's): the door's
 * leaf and swing drawn over its band, and "Flip hinge" and "Flip side" in the toolbar. The leaf
 * stands open square to the wall from the hinge jamb, on the face of the side it opens to, as long
 * as the door is wide, with a thin quarter arc to the other jamb; core gives the swing in the drawn
 * door's frame (`hinge`: its start or end point; `side`: along `perpendicular` or not). The two
 * buttons are always there, disabled with a title saying why unless a door is selected in a
 * canvas that edits; core flips (`flipDoor`, stored terms, the same from either room). No
 * shortcuts: the CLI has none for its tools (the web has Alt+Shift+H and F).
 *
 * Windows (aligned 2026-12-17): a single casement's sash as a door's leaf, a double casement's two
 * half sashes from both jambs meeting in the middle, where a light line crosses its band (drawn
 * either way, so a double reads apart); the sashes only with the Settings' "Window swings" on
 * (`canvas.windowSwing`, off by default). The same buttons flip a selected window while it is on
 * (`flipWindow`); a double casement's Flip hinge stays disabled, its title saying why.
 */

export const OPENING_FLIPS = Object.freeze([
  {
    which: 'hinge',
    label: 'Flip hinge',
    title: {
      door: "Flip the selected door's hinge side",
      window: "Flip the selected window's hinge side",
    },
  },
  {
    which: 'swing',
    label: 'Flip side',
    title: {
      door: 'Flip the side the selected door opens to',
      window: 'Flip the side the selected window opens to',
    },
  },
]);

const offset = (point, normal, distance) => ({
  x: point.x + normal.x * distance,
  y: point.y + normal.y * distance,
});

const segment = (ctx, from, to) => {
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
};

/** A leaf or sash from `hinge`, `length` long along `n`, and its quarter arc to `latch`. */
function drawLeaf(ctx, { hinge, latch, n, length, thickness, pixel }) {
  const pivot = offset(hinge, n, thickness / 2);
  const tip = offset(pivot, n, length);
  const jamb = offset(latch, n, thickness / 2);
  ctx.lineWidth = 1.5 * pixel;
  segment(ctx, pivot, tip);
  // The quarter from the leaf's tip to the latch jamb, the short way round.
  const from = Math.atan2(tip.y - pivot.y, tip.x - pivot.x);
  const to = Math.atan2(jamb.y - pivot.y, jamb.x - pivot.x);
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  ctx.lineWidth = 0.75 * pixel;
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, length, from, to, turn < 0);
  ctx.stroke();
}

const widthOf = ({ startPoint, endPoint }) =>
  Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y);

const swingNormal = (geometry, swing) => ({
  x: geometry.perpendicular.x * swing.side,
  y: geometry.perpendicular.y * swing.side,
});

/**
 * The leaf and its quarter arc; nothing without a swing.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ startPoint: {x:number,y:number}, endPoint: {x:number,y:number},
 *   perpendicular: {x:number,y:number} }} geometry
 * @param {{ swing?: { hinge: 'start' | 'end', side: 1 | -1 } | null, thickness?: number,
 *   color: string, pixel?: number }} options `thickness`: the wall's, canvas units; `pixel`: one
 *   screen pixel in canvas units
 */
export function drawDoorSwing(ctx, geometry, { swing, thickness = 0, color, pixel = 1 }) {
  const width = widthOf(geometry);
  if (!swing || !(width > 0)) return;
  const { startPoint, endPoint } = geometry;
  const [hinge, latch] = swing.hinge === 'end' ? [endPoint, startPoint] : [startPoint, endPoint];
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.lineCap = 'butt';
  drawLeaf(ctx, { hinge, latch, n: swingNormal(geometry, swing), length: width, thickness, pixel });
  ctx.restore();
}

/**
 * A window's sash or sashes and their quarter arcs (`showSwing`), and a double casement's light
 * line across the band at the middle (`gap`, drawn either way); nothing without a swing.
 * @param {CanvasRenderingContext2D} ctx
 * @param {{ startPoint: {x:number,y:number}, endPoint: {x:number,y:number},
 *   perpendicular: {x:number,y:number} }} geometry
 * @param {{ swing?: { hinge: 'start' | 'end' | null, side: 1 | -1, sashes: 1 | 2 } | null,
 *   thickness?: number, color: string, gap?: string, pixel?: number, showSwing?: boolean }}
 *   options as `drawDoorSwing`'s; `gap`: the double's line's colour, over the band's
 */
export function drawWindowSwing(
  ctx,
  geometry,
  { swing, thickness = 0, color, gap = '#ffffff', pixel = 1, showSwing = true }
) {
  const width = widthOf(geometry);
  if (!swing || !(width > 0)) return;
  const { startPoint, endPoint, perpendicular } = geometry;
  const middle = { x: (startPoint.x + endPoint.x) / 2, y: (startPoint.y + endPoint.y) / 2 };
  const double = swing.sashes === 2;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineCap = 'butt';
  if (double) {
    ctx.strokeStyle = gap;
    ctx.lineWidth = 2 * pixel;
    segment(
      ctx,
      offset(middle, perpendicular, -thickness / 2),
      offset(middle, perpendicular, thickness / 2)
    );
  }
  if (showSwing) {
    ctx.strokeStyle = color;
    const n = swingNormal(geometry, swing);
    const leaf = (hinge, latch, length) =>
      drawLeaf(ctx, { hinge, latch, n, length, thickness, pixel });
    if (double) {
      leaf(startPoint, middle, width / 2);
      leaf(endPoint, middle, width / 2);
    } else if (swing.hinge === 'end') leaf(endPoint, startPoint, width);
    else leaf(startPoint, endPoint, width);
  }
  ctx.restore();
}

/** The selected door, else window, with its kind, when it has a swing and Select is on. */
function selectedOpening(canvas) {
  if (canvas.mode !== 'select') return null;
  const [kind, list, id] = canvas.selectedDoorId
    ? ['door', canvas.doors, canvas.selectedDoorId]
    : ['window', canvas.windows, canvas.selectedWindowId];
  if (!id) return null;
  const opening = (list || []).find((entry) => entry.id === id);
  return opening?.swing ? { kind, opening } : null;
}

/**
 * Whether a flip button (`hinge` or `swing`) works now, and why not.
 * @param {object} canvas the CLI's canvas
 * @param {'hinge' | 'swing'} which
 * @returns {{ enabled: boolean, reason: string | null }}
 */
export function openingFlipState(canvas, which) {
  const controller = canvas?.controller;
  if (
    typeof controller?.flipDoor !== 'function' ||
    typeof controller.flipWindow !== 'function' ||
    !controller.canEdit?.() ||
    canvas.readOnly
  )
    return { enabled: false, reason: "Doors and windows can't be changed here" };
  const selected = selectedOpening(canvas);
  if (!selected) return { enabled: false, reason: 'Select a door or window first' };
  if (selected.kind === 'window' && canvas.windowSwing !== true)
    return { enabled: false, reason: 'Window swings are off in Settings' };
  if (which === 'hinge' && !selected.opening.swing.hinge)
    return { enabled: false, reason: 'A double casement hinges on both sides' };
  return { enabled: true, reason: null };
}

/**
 * Sets the toolbar's two buttons (`canvas.openingFlipButtons`, by `which`) from the state.
 * @param {object} canvas the CLI's canvas
 */
export function updateOpeningFlipButtons(canvas) {
  const buttons = canvas.openingFlipButtons;
  if (!buttons) return;
  const kind = selectedOpening(canvas)?.kind;
  for (const { which, title } of OPENING_FLIPS) {
    if (!buttons[which]) continue;
    const { enabled, reason } = openingFlipState(canvas, which);
    buttons[which].disabled = !enabled;
    buttons[which].title = enabled ? title[kind] : reason;
  }
}

/**
 * Flips the selected door's or window's hinge side (`hinge`) or the side it opens to (`swing`);
 * null when its button is disabled.
 * @param {object} canvas the CLI's canvas
 * @param {'hinge' | 'swing'} which
 */
export async function flipSelectedOpening(canvas, which) {
  if (!openingFlipState(canvas, which).enabled) return null;
  const { kind, opening } = selectedOpening(canvas);
  return canvas.controller[kind === 'door' ? 'flipDoor' : 'flipWindow'](opening.id, which);
}

/**
 * The toolbar's two buttons, made with `make(label)` (the canvas's own toolbar button), wired to
 * flip; kept on `canvas.openingFlipButtons`.
 * @param {object} canvas the CLI's canvas
 * @param {(label: string) => HTMLButtonElement} make
 * @returns {HTMLButtonElement[]}
 */
export function createOpeningFlipButtons(canvas, make) {
  canvas.openingFlipButtons = {};
  return OPENING_FLIPS.map(({ which, label }) => {
    const button = make(label);
    button.dataset.planOpeningFlip = which;
    button.addEventListener('click', () => flipSelectedOpening(canvas, which));
    canvas.openingFlipButtons[which] = button;
    return button;
  });
}
