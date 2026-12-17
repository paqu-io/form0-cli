import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DISPLAY_SETTINGS_STORAGE_KEY,
  loadDisplaySettings,
  persistDisplaySettings,
} from '../src/server/static/building-plan-display-settings.js';

// The preview's Settings, "Building Plan Display" (windows, aligned 2026-12-17): one checkbox,
// "Window swings (sashes and arcs)", off by default, kept in the browser as the labels are.

/** A browser storage holding `stored` under the key. */
function storage(stored) {
  const items = new Map(stored === undefined ? [] : [[DISPLAY_SETTINGS_STORAGE_KEY, stored]]);
  return {
    items,
    getItem: (key) => (items.has(key) ? items.get(key) : null),
    setItem: (key, value) => items.set(key, String(value)),
  };
}

test('window swings are off by default', () => {
  assert.deepEqual(DEFAULT_DISPLAY_SETTINGS, { windowSwing: false });
  assert.deepEqual(loadDisplaySettings(storage()), { windowSwing: false });
});

test('kept between visits; anything else stored reads as the default', () => {
  assert.deepEqual(loadDisplaySettings(storage('{"windowSwing":true}')), { windowSwing: true });
  assert.deepEqual(loadDisplaySettings(storage('{"windowSwing":"yes"}')), { windowSwing: false });
  assert.deepEqual(loadDisplaySettings(storage('not json')), { windowSwing: false });
  const throwing = {
    getItem() {
      throw new Error('private browsing');
    },
  };
  assert.deepEqual(loadDisplaySettings(throwing), { windowSwing: false });
  const kept = storage();
  persistDisplaySettings(kept, { windowSwing: true });
  assert.equal(kept.items.get(DISPLAY_SETTINGS_STORAGE_KEY), '{"windowSwing":true}');
  assert.deepEqual(loadDisplaySettings(kept), { windowSwing: true });
});
