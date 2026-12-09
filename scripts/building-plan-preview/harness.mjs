// Shared setup of the CLI preview's pointer-driven checks (verify-building-plan-preview-*.mjs):
// a preview server, a browser, and the steps the scenarios share (the form and seeds: seeds.mjs).
// Optional gates: they reuse an existing Playwright and Chromium (FORM0_PLAYWRIGHT_MODULE,
// FORM0_CHROMIUM_EXECUTABLE). FORM0_BROWSER_SCENARIO runs the scenarios whose label contains it.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SAFE_SECURITY_CONFIG } from 'form0-core';
import { createApp } from '../../src/server/express-server.js';
import { createWebSocketServer } from '../../src/server/websocket.js';
import { key, name, planOf, schema } from './seeds.mjs';

export const settle = (page) =>
  page.evaluate(() => window.form0PreviewEvents.dispatch({ type: 'validate-record' }));
export const row = (page, id) => page.locator(`.repeatable-instance[data-instance-id="${id}"]`);
export const control = (item, action) =>
  item.locator(`:scope > .repeatable-instance-header [data-preview-row-action="${action}"]`);
/** The canvas's box, its origin moved to the plan's origin (20 px a metre at zoom 1). */
export async function canvasBox(page) {
  const canvas = page.locator('.building-plan-canvas');
  await canvas.scrollIntoViewIfNeeded();
  const box = await canvas.boundingBox();
  const offset = await canvas.evaluate((element) => {
    const matrix = element.getContext('2d').getTransform();
    return { x: matrix.e, y: matrix.f };
  });
  return { ...box, x: box.x + offset.x, y: box.y + offset.y };
}
/** Run `run`, then wait for the preview's reply to `action`; it must carry no issues. */
export async function command(page, action, run) {
  const response = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/preview-events') &&
      response.request().postDataJSON()?.action === action
  );
  response.catch(() => {}); // Report a failed click through its scenario, without an orphaned wait.
  await run();
  const result = await (await response).json();
  assert.deepEqual(result.issues || [], []);
  await settle(page);
  return result;
}
export const openRow = (page, id) =>
  command(page, 'open-row', () => control(row(page, id), 'edit').click());
export const cancelRow = (page, id) =>
  command(page, 'cancel', () => control(row(page, id), 'cancel').click());
/** A save must be eligible; the failure shows why not. */
export async function saveRow(page, item) {
  const saved = await command(page, 'accept-row', () => control(item, 'save').click());
  const { status, validationSummary, diagnostics, validationIssues, issues } = saved;
  assert.equal(
    saved.eligible,
    true,
    JSON.stringify({ status, validationSummary, diagnostics, validationIssues, issues })
  );
  return saved;
}
/** Draw with `tool` between two points given as fractions of the canvas. */
export async function draw(page, tool, start, end) {
  await page.getByRole('button', { name: tool, exact: true }).click();
  const box = await canvasBox(page);
  return command(page, 'building-plan-operation', async () => {
    await page.mouse.move(box.x + box.width * start[0], box.y + box.height * start[1]);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * end[0], box.y + box.height * end[1], { steps: 8 });
    await page.mouse.up();
  }).catch((error) => {
    throw new Error(`${tool}: ${error.message}`);
  });
}
/** Place with `tool` at a point: fractions of the canvas, or metres with `meters`. */
export async function place(page, tool, point, { meters = false } = {}) {
  await page.getByRole('button', { name: tool, exact: true }).click();
  const box = await canvasBox(page);
  return command(page, 'building-plan-operation', () =>
    page.mouse.click(
      box.x + (meters ? point[0] * 20 : box.width * point[0]),
      box.y + (meters ? point[1] * 20 : box.height * point[1])
    )
  ).catch((error) => {
    throw new Error(`${tool}: ${error.message}`);
  });
}
/** Drag between two canvas pixels from the plan's origin, Alt held with `alt`: the plan after. */
export async function dragPlan(page, from, to, alt = false) {
  const box = await canvasBox(page);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 8 });
  const result = await command(page, 'building-plan-operation', () => page.mouse.up());
  if (alt) await page.keyboard.up('Alt');
  return planOf(result.state);
}
/** Choose `tool`, then press and release at a canvas pixel, Alt held with `alt`: the plan after. */
export async function clickPlan(page, tool, point, alt = false) {
  await page.getByRole('button', { name: tool, exact: true }).click();
  const box = await canvasBox(page);
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(box.x + point[0], box.y + point[1]);
  await page.mouse.down();
  const result = await command(page, 'building-plan-operation', () => page.mouse.up());
  if (alt) await page.keyboard.up('Alt');
  return planOf(result.state);
}
/** Name the room 'bedroom', answer and save each of its walls, then save the room. */
export async function answerRoom(page, room) {
  const item = row(page, room.id);
  await openRow(page, room.id);
  await item.locator(`[data-name="${name('rooms', 'room_name')}"] select`).selectOption('bedroom');
  await settle(page);
  for (const wall of room.repeatable[key('walls')]) {
    const wallRow = row(page, wall.id);
    await openRow(page, wall.id);
    // The thickness is typed in millimetres.
    for (const [field, value] of [
      ['wall_label', 'Wall'],
      ['wall_height', '3'],
      ['wall_thickness', '200'],
    ])
      await wallRow.locator(`[data-name="${name('walls', field)}"] input`).fill(value);
    await settle(page);
    await saveRow(page, wallRow);
  }
  await saveRow(page, item);
}

async function runScenario(browser, server, lifecycle, { label, initial, readonly = false, run }) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  const result = { lifecycle, label, errors: [] };
  page.setDefaultTimeout(7000);
  page.on('pageerror', (error) => result.errors.push(error.stack || error.message));
  page.on('response', (response) => {
    if (response.status() === 429) result.errors.push(`HTTP 429: ${response.url()}`);
  });
  page.on('dialog', (dialog) => dialog.accept());
  await page.addInitScript(
    (config) => localStorage.setItem('form0-preview-events', JSON.stringify(config)),
    { lifecycle, recordKind: 'existing', readonly, fieldInteractions: [] }
  );
  try {
    const record = initial();
    await page.route('**/api/preview-session', async (route) => {
      const data = route.request().postDataJSON();
      data.state = record;
      await route.continue({ postData: JSON.stringify(data) });
    });
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.waitForFunction(() => window.form0PreviewEvents);
    await run(page, record);
    assert.deepEqual(result.errors, []);
    result.passed = true;
  } catch (error) {
    result.passed = false;
    result.failure = error.stack || error.message;
  } finally {
    await page.close();
  }
  return result;
}

/**
 * Run each scenario ({ label, initial: () => record, readonly, run(page, record) }) on a fresh
 * page, with the preview's lifecycle events off, then on; print one line a run.
 */
export async function runScenarios(scenarios) {
  const { chromium } = await import(process.env.FORM0_PLAYWRIGHT_MODULE || 'playwright');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'form0-building-plan-'));
  const safe = process.env.FORM0_PREVIEW_SAFE === '1';
  const app = createApp(
    () => schema,
    () => 'BuildingPlan fixture',
    directory,
    {
      diagnostics: false,
      engineOptions: safe ? { security: SAFE_SECURITY_CONFIG } : {},
    }
  );
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
  });
  const sockets = createWebSocketServer(
    server,
    () => schema,
    () => 'BuildingPlan fixture',
    {}
  );
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.FORM0_CHROMIUM_EXECUTABLE
      ? { executablePath: process.env.FORM0_CHROMIUM_EXECUTABLE }
      : {}),
  });
  const only = process.env.FORM0_BROWSER_SCENARIO;
  const results = [];
  try {
    for (const lifecycle of [false, true])
      for (const scenario of scenarios)
        if (!only || scenario.label.includes(only))
          results.push(await runScenario(browser, server, lifecycle, scenario));
  } finally {
    await browser.close();
    await new Promise((resolve) => sockets.wss.close(resolve));
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await rm(directory, { recursive: true });
  }
  for (const { passed, lifecycle, label, failure } of results)
    console.log(
      `${passed ? 'PASS' : 'FAIL'} ${label}${lifecycle ? ' (lifecycle events)' : ''}${failure ? `\n  ${failure}` : ''}`
    );
  const failed = results.filter((result) => !result.passed).length;
  console.log(
    `${results.length - failed} of ${results.length} passed${safe ? ' (SAFE mode)' : ''}`
  );
  if (failed) process.exitCode = 1;
}
