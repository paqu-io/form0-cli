/**
 * Where a plan question is asked (G34, 2026-12-15), as in form0-react: docked at the bottom of a
 * canvas that shows the floor it is about, else in the centred dialog. Canvases register as they
 * mount (`building-plan-canvas.js`); the last one mounted that shows the floor and is on screen
 * takes it. The canvas that asked (the door cut) comes first.
 */

const docks = [];
let nextId = 1;

/**
 * @typedef {{
 *   floorId: () => string | null,
 *   element: () => HTMLElement | null,
 *   open: (focus: object) => void,
 *   frame: (inset: number) => void,
 *   close: () => void,
 * }} QuestionDock
 */

/**
 * @param {QuestionDock} dock `floorId`: the floor its plan shows (null: none, as in Front);
 *   `element`: its drawing area; `open`, `frame`, `close`: the question's life on it
 * @returns {{ id: number, unregister: () => void }}
 */
export function registerQuestionDock(dock) {
  const entry = { ...dock, id: nextId++ };
  docks.push(entry);
  return {
    id: entry.id,
    unregister() {
      const index = docks.indexOf(entry);
      if (index >= 0) docks.splice(index, 1);
    },
  };
}

function onScreen(element) {
  if (!element?.isConnected) return false;
  const box = element.getBoundingClientRect();
  return box.width > 0 && box.height > 0;
}

/**
 * The canvas to ask a plan question on, or null for the centred dialog.
 * @param {{ floorId?: string | null } | null | undefined} focus the question's `focus`
 * @param {number | null} [askedFrom] the dock of the canvas that asked
 * @returns {(QuestionDock & { id: number }) | null}
 */
export function findQuestionDock(focus, askedFrom = null) {
  const floorId = focus?.floorId ?? null;
  if (!floorId) return null;
  const shows = (dock) => dock.floorId() === floorId && onScreen(dock.element());
  const asking = docks.find((dock) => dock.id === askedFrom);
  if (asking && shows(asking)) return asking;
  for (let index = docks.length - 1; index >= 0; index -= 1)
    if (shows(docks[index])) return docks[index];
  return null;
}
