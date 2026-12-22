/**
 * Which wall a press on the preview's canvas is on (2026-12-22), as the web's (form0-react
 * `wall-pick.js`). A stretch of a room's line covered by another wall's end has no row (core's
 * caps); core's `extentPoints` gives its wall's line over it. A selected wall lights up over that
 * line and is picked along it, the nearest line first. What is placed on a wall keeps to its row
 * (`findWallNearPoint`): a covered stretch holds no door or window.
 */

/** This close to its row (metres), a point still lies on it. */
const ON_ROW_M = 0.0005;

/** How far `point` lies from the line through `points`. */
function offLine(points, point) {
  let best = Infinity;
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const dx = points[index + 1].x - a.x;
    const dy = points[index + 1].y - a.y;
    const along = (point.x - a.x) * dx + (point.y - a.y) * dy;
    const t = dx || dy ? Math.max(0, Math.min(1, along / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(point.x - a.x - t * dx, point.y - a.y - t * dy));
  }
  return best;
}

/**
 * A wall's line over the covered stretches next to it; its own line while it is previewed.
 * @param {object} canvas the preview's canvas
 * @param {object} wall one of its walls
 * @returns {Array<{ x: number, y: number }>}
 */
export function litWallPoints(canvas, wall) {
  const points = canvas.getRenderedWallPoints(wall);
  return points === wall.points && wall.extentPoints?.length > 1 ? wall.extentPoints : points;
}

/**
 * The wall a press at `point` picks, or null.
 * @param {object} canvas the preview's canvas
 * @param {{ x: number, y: number }} point
 * @param {string | null} [roomId] only this room's walls
 */
export const pickWall = (canvas, point, roomId = null) =>
  canvas.findWallNearPoint(point, roomId, (wall) => litWallPoints(canvas, wall));

/**
 * The walls whose end handles a press at `point` can take: the selected one, whose handles are
 * drawn, then the wall the press is on. Another wall's handles aren't shown, so beside its end they
 * don't take a press on this one. Off every wall's line, any wall's.
 * @returns {Array<object>}
 */
export function handleWalls(canvas, point) {
  const walls = canvas.walls || [];
  const selected = walls.find((wall) => wall.id === canvas.selectedWallId);
  const picked = pickWall(canvas, point)?.wall;
  const rest = picked ? [picked] : walls;
  return [...(selected ? [selected] : []), ...rest.filter((wall) => wall !== selected)];
}

/**
 * Where on a wall's row a door or window pressed at `point` goes, or null: off the walls, or where
 * the nearest wall line is a covered stretch. A wall's name stands for its row.
 */
export function openingWallAt(canvas, point) {
  const pick = pickWall(canvas, point);
  if (!pick) return null;
  const row = canvas.getRenderedWallPoints(pick.wall);
  const near = ON_ROW_M * (canvas.gridSize || 20);
  if (!pick.onName && offLine(row, pick.closestPoint) > near) return null;
  return canvas.findWallNearPoint(point);
}
