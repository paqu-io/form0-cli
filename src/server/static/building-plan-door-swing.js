/**
 * Door swing in the CLI preview (aligned 2026-12-17, the basic version of the web's): the door's
 * leaf and swing drawn over its band, and "Flip hinge" and "Flip side" in the toolbar. The leaf
 * stands open square to the wall from the hinge jamb, on the face of the side it opens to, as long
 * as the door is wide, with a thin quarter arc to the other jamb; core gives the swing in the drawn
 * door's frame (`hinge`: its start or end point; `side`: along `perpendicular` or not). The two
 * buttons are always there, disabled with a title saying why unless a door is selected in a
 * canvas that edits; core flips (`flipDoor`, stored terms, the same from either room). No
 * shortcuts: the CLI has none for its tools (the web has Alt+Shift+H and F).
 */

export const DOOR_FLIPS = Object.freeze([
  { which: 'hinge', label: 'Flip hinge', title: "Flip the selected door's hinge side" },
  { which: 'swing', label: 'Flip side', title: 'Flip the side the selected door opens to' },
]);

const offset = (point, normal, distance) => ({
  x: point.x + normal.x * distance,
  y: point.y + normal.y * distance,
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
  const { startPoint, endPoint } = geometry;
  const width = Math.hypot(endPoint.x - startPoint.x, endPoint.y - startPoint.y);
  if (!swing || !(width > 0)) return;
  const n = { x: geometry.perpendicular.x * swing.side, y: geometry.perpendicular.y * swing.side };
  const [hinge, latch] = swing.hinge === 'end' ? [endPoint, startPoint] : [startPoint, endPoint];
  const pivot = offset(hinge, n, thickness / 2);
  const tip = offset(pivot, n, width);
  const jamb = offset(latch, n, thickness / 2);
  ctx.save();
  ctx.setLineDash([]);
  ctx.strokeStyle = color;
  ctx.lineCap = 'butt';
  ctx.lineWidth = 1.5 * pixel;
  ctx.beginPath();
  ctx.moveTo(pivot.x, pivot.y);
  ctx.lineTo(tip.x, tip.y);
  ctx.stroke();
  // The quarter from the leaf's tip to the latch jamb, the short way round.
  const from = Math.atan2(tip.y - pivot.y, tip.x - pivot.x);
  const to = Math.atan2(jamb.y - pivot.y, jamb.x - pivot.x);
  const turn = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  ctx.lineWidth = 0.75 * pixel;
  ctx.beginPath();
  ctx.arc(pivot.x, pivot.y, width, from, to, turn < 0);
  ctx.stroke();
  ctx.restore();
}

/** The selected door, when it can be flipped: one with a swing, Select on. */
function selectedDoor(canvas) {
  if (canvas.mode !== 'select' || !canvas.selectedDoorId) return null;
  const door = (canvas.doors || []).find((entry) => entry.id === canvas.selectedDoorId);
  return door?.swing ? door : null;
}

/**
 * Whether the flip buttons work now, and why not.
 * @param {object} canvas the CLI's canvas
 * @returns {{ enabled: boolean, reason: string | null }}
 */
export function doorFlipState(canvas) {
  const controller = canvas?.controller;
  if (typeof controller?.flipDoor !== 'function' || !controller.canEdit?.() || canvas.readOnly)
    return { enabled: false, reason: "Doors can't be changed here" };
  if (!selectedDoor(canvas)) return { enabled: false, reason: 'Select a door first' };
  return { enabled: true, reason: null };
}

/**
 * Sets the toolbar's two buttons (`canvas.doorFlipButtons`, by `which`) from the state.
 * @param {object} canvas the CLI's canvas
 */
export function updateDoorFlipButtons(canvas) {
  const buttons = canvas.doorFlipButtons;
  if (!buttons) return;
  const { enabled, reason } = doorFlipState(canvas);
  for (const { which, title } of DOOR_FLIPS) {
    if (!buttons[which]) continue;
    buttons[which].disabled = !enabled;
    buttons[which].title = enabled ? title : reason;
  }
}

/**
 * Flips the selected door's hinge side (`hinge`) or the side it opens to (`swing`); null when
 * the buttons are disabled.
 * @param {object} canvas the CLI's canvas
 * @param {'hinge' | 'swing'} which
 */
export async function flipSelectedDoor(canvas, which) {
  if (!doorFlipState(canvas).enabled) return null;
  return canvas.controller.flipDoor(canvas.selectedDoorId, which);
}

/**
 * The toolbar's two buttons, made with `make(label)` (the canvas's own toolbar button), wired to
 * flip; kept on `canvas.doorFlipButtons`.
 * @param {object} canvas the CLI's canvas
 * @param {(label: string) => HTMLButtonElement} make
 * @returns {HTMLButtonElement[]}
 */
export function createDoorFlipButtons(canvas, make) {
  canvas.doorFlipButtons = {};
  return DOOR_FLIPS.map(({ which, label }) => {
    const button = make(label);
    button.dataset.planDoorFlip = which;
    button.addEventListener('click', () => flipSelectedDoor(canvas, which));
    canvas.doorFlipButtons[which] = button;
    return button;
  });
}
