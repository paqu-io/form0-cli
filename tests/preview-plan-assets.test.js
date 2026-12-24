import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import express from 'express';
import { createApp } from '../src/server/express-server.js';
import { buildingPlanAssets, serveBuildingPlanAssets } from '../src/server/building-plan-assets.js';

// Each page load fetches every plan module, and a reload revalidates each one, so the limit is
// counted in page loads: 25 a minute, whatever the number of modules core has.
test('the plan modules serve ten page loads in a row, under a limit of 25 page loads a minute', async () => {
  const app = createApp(
    () => null,
    () => null,
    process.cwd()
  );
  const server = await new Promise((resolve) => {
    const value = app.listen(0, '127.0.0.1', () => resolve(value));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const routes = [...buildingPlanAssets().keys()];
  try {
    for (let load = 1; load <= 10; load++)
      for (const route of routes) {
        const response = await fetch(`${base}${route}`);
        await response.arrayBuffer();
        assert.equal(response.status, 200, `page load ${load}: ${route}`);
      }
    const response = await fetch(`${base}${routes[0]}`);
    await response.arrayBuffer();
    assert.match(
      response.headers.get('ratelimit-policy'),
      new RegExp(`; q=${routes.length * 25};`)
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

// pnpm keeps every package under `node_modules/.pnpm/`; Express answers 404 for a file whose path
// has a folder starting with a dot, unless it is above the root it is given.
test('the plan modules load from a package under a folder starting with a dot, as pnpm keeps them', async () => {
  const project = mkdtempSync(path.join(tmpdir(), 'form0-dot-folder-'));
  const source = path.join(
    project,
    'node_modules/.pnpm/form0-core@1.0.0/node_modules/form0-core/src'
  );
  mkdirSync(path.join(source, 'building-plan'), { recursive: true });
  writeFileSync(path.join(source, 'index.js'), '');
  writeFileSync(path.join(source, 'building-plan/browser.js'), "export * from './walls.js';\n");
  writeFileSync(path.join(source, 'building-plan/walls.js'), 'export const walls = 4;\n');
  const app = express();
  serveBuildingPlanAssets(
    app,
    buildingPlanAssets(pathToFileURL(path.join(source, 'index.js')).href)
  );
  const server = await new Promise((resolve) => {
    const value = app.listen(0, '127.0.0.1', () => resolve(value));
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}/form0-core/modules/building-plan`;
    for (const [name, text] of [
      ['browser.js', "export * from './walls.js';\n"],
      ['walls.js', 'export const walls = 4;\n'],
    ]) {
      const response = await fetch(`${base}/${name}`);
      const body = await response.text();
      assert.equal(response.status, 200, name);
      assert.match(response.headers.get('content-type'), /javascript/);
      assert.equal(body, text);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(project, { recursive: true, force: true });
  }
});
