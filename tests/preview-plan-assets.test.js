import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/server/express-server.js';
import { buildingPlanAssets } from '../src/server/building-plan-assets.js';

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
