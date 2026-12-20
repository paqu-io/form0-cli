/**
 * Columns in the CLI preview (column placement, roadmap chunk 3, 2026-12-20): placed and dragged
 * through core's column snapping (`interaction.snapColumn`), as the web's are (form0-react
 * `column-placement.js`): flush inside, centred on a wall's midline (its guide drawn), flush with
 * the far face, corners, lining up, else the 1 cm step; inside its room and its walls, clear of
 * other columns, doors and windows. Alt: no pulls. A press that moves less than 3 screen pixels
 * doesn't move it. No one-way Shift move: Shift with the left button pans in the CLI.
 */

/** How far a press may move, in screen pixels, and still be a click. */
const CLICK_SLOP_PX = 3;
/** A column's width and depth when its row has none (metres). */
const DEFAULT_SIZE_M = 0.3;

/**
 * A column's centre as fractions of its room's box, not clamped: one standing in a wall has its
 * centre outside the box.
 * @param {{ x: number, y: number }} centre
 * @param {{ x: number, y: number, width: number, height: number } | null} rect
 */
export function columnRatios(centre, rect) {
  if (!rect?.width || !rect?.height) return { u: 0, v: 0 };
  return { u: (centre.x - rect.x) / rect.width, v: (centre.y - rect.y) / rect.height };
}

/**
 * Where a column's centre goes for `centre`, through core; null when it fits nowhere near.
 * @param {object} canvas the preview canvas (`controller`, `zoomLevel`, `lastPointerEvent`)
 * @param {{ x: number, y: number }} centre canvas units
 * @param {{ roomId: string, columnId?: string | null, width: number, height: number,
 *   from?: { x: number, y: number } | null }} column sizes in metres; `from`: where a dragged
 *   column last was
 */
export function snapColumnPoint(
  canvas,
  centre,
  { roomId, columnId = null, width, height, from = null }
) {
  const interaction = canvas.controller?.interaction;
  if (!interaction?.snapColumn) return centre;
  const snapped = interaction.snapColumn(centre, {
    roomId,
    columnId,
    width,
    height,
    from,
    zoom: canvas.zoomLevel,
    bypass: Boolean(canvas.lastPointerEvent?.altKey),
  });
  return snapped ? { x: snapped.x, y: snapped.y } : null;
}

/**
 * "Place Column" at `point`: in the room there, where core's snapping puts it.
 * @returns {Promise<object | null>} what `createColumn` returned, or null
 */
export async function placeColumn(canvas, point, { width, height, vertical }) {
  const room = canvas.findRoomAtPoint(point);
  const rect = room && canvas.getRoomRect(room.id);
  if (!rect) return null;
  const centre = snapColumnPoint(canvas, point, { roomId: room.id, width, height });
  if (!centre) return null;
  const { u, v } = columnRatios(centre, rect);
  return (
    (await canvas.controller?.createColumn?.(room.id, {
      centerU: u,
      centerV: v,
      width,
      height,
      vertical,
    })) || null
  );
}

/**
 * The column being dragged (`canvas.columnDragState`) follows `point`: its preview where core's
 * snapping puts it. Whether anything changed.
 */
export function dragColumn(canvas, point) {
  const state = canvas.columnDragState;
  const column = canvas.columns.find((entry) => entry.id === state.columnId);
  const rect = column && canvas.getRoomRect(column.roomId);
  if (!rect) return false;
  const moved = Math.hypot(point.x - state.pointerStart.x, point.y - state.pointerStart.y);
  if (!state.moved && moved * canvas.zoomLevel <= CLICK_SLOP_PX) return false;
  const centre = snapColumnPoint(
    canvas,
    { x: point.x + state.offsetX, y: point.y + state.offsetY },
    {
      roomId: column.roomId,
      columnId: column.id,
      width: column.width || DEFAULT_SIZE_M,
      height: column.height || DEFAULT_SIZE_M,
      from: state.lastCenter ?? null,
    }
  );
  if (!centre) return false;
  state.lastCenter = centre;
  const { u, v } = columnRatios(centre, rect);
  column.preview = { centerU: u, centerV: v };
  state.moved = true;
  return true;
}
