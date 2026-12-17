/**
 * The preview's Settings, "Building Plan Display" (windows, aligned 2026-12-17): how the plan is
 * drawn, not what it holds. One checkbox for now, "Window swings (sashes and arcs)", off by
 * default (as the web's `FormRenderer` `buildingPlanWindowSwing`), kept in the browser as the
 * labels are; the canvas draws windows' sashes and arcs, and flips a window, only with it on.
 */

export const DISPLAY_SETTINGS_STORAGE_KEY = 'form0-cli-building-plan-display';

export const DEFAULT_DISPLAY_SETTINGS = Object.freeze({ windowSwing: false });

/**
 * The stored display settings over the defaults; the defaults when nothing valid is stored.
 * @param {{ getItem: (key: string) => string | null }} storage the browser's `localStorage`
 * @returns {{ windowSwing: boolean }}
 */
export function loadDisplaySettings(storage) {
  try {
    const stored = JSON.parse(storage.getItem(DISPLAY_SETTINGS_STORAGE_KEY) || '{}');
    return { windowSwing: stored?.windowSwing === true };
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

/**
 * Keeps the display settings in the browser (nothing when storage is unavailable).
 * @param {{ setItem: (key: string, value: string) => void }} storage
 * @param {{ windowSwing: boolean }} settings
 */
export function persistDisplaySettings(storage, settings) {
  try {
    storage.setItem(
      DISPLAY_SETTINGS_STORAGE_KEY,
      JSON.stringify({ windowSwing: settings.windowSwing === true })
    );
  } catch {
    /* Preferences may be unavailable in private browsing. */
  }
}
