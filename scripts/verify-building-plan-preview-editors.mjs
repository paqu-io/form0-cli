// Optional pointer-driven gate: the CLI preview's editors around the plan (requiredness
// navigation, nested editor widths, edge pan, an opening cut's confirmation).
import assert from 'node:assert/strict';
import {
  canvasBox,
  command,
  openRow,
  row,
  runScenarios,
  settle,
} from './building-plan-preview/harness.mjs';
import { edited, key, name, nodes, planOf, sharedSeed } from './building-plan-preview/seeds.mjs';

const floorOf = (state) => state.repeatable[key('floors')][0];

await runScenarios([
  {
    label: 'physical requiredness navigates through existing floor, room, and wall editors',
    initial: () => sharedSeed(null),
    async run(page) {
      const prepared = await command(page, 'prepare', () => page.locator('#submit-btn').click());
      assert.equal(prepared.eligible, false);
      const issue = prepared.validationSummary.orderedIssues.find(
        (issue) => issue.fieldName === name('walls', 'wall_height')
      );
      assert.ok(
        issue?.canonical,
        'A physical finding needs an ordinary room-side navigation target.'
      );
      await page
        .locator('#preview-validation-findings button')
        .filter({ hasText: issue.fieldName })
        .first()
        .click();
      const input = row(page, issue.instancePath.at(-1).instanceId).locator(
        `[data-name="${issue.fieldName}"] input`
      );
      await input.waitFor({ state: 'visible' });
      await input.fill('3');
      const changed = await settle(page);
      assert.ok(changed.scopes.some((scope) => scope.instancePath.length === 3));
      const wallRow = floorOf(changed.state).repeatable[key('physical_walls')].find(
        (row) => row.id === issue.canonical.instancePath.at(-1).instanceId
      );
      const model = JSON.parse(wallRow.values[name('physical_walls', 'wall_model')]);
      const wall = planOf(changed.state).floors[0].walls.find((wall) => wall.id === model.id);
      assert.equal(wall.properties.wall_height, 3);
    },
  },
  {
    label: 'nested editors stay readable across desktop and compact window widths',
    initial: () => sharedSeed(),
    async run(page) {
      let result = await openRow(page, 0);
      assert.equal(
        await page
          .locator(`.repeatable-section[data-name="${nodes.physical_walls.dataName}"]`)
          .count(),
        0,
        'Canonical storage must not introduce separate floor-level editors.'
      );
      assert.equal(
        floorOf(result.state).repeatable[key('physical_walls')].length,
        planOf(result.state).floors[0].walls.length,
        'One stored row a wall.'
      );
      const roomRecord = floorOf(result.state).repeatable[key('rooms')][0];
      await openRow(page, roomRecord.id);
      const wallRecord = roomRecord.repeatable[key('walls')][0];
      result = await openRow(page, wallRecord.id);
      for (const node of ['face_doors', 'face_windows'])
        assert.equal(
          await row(page, wallRecord.id)
            .locator(`.repeatable-section[data-name="${nodes[node].dataName}"]`)
            .count(),
          1,
          'Doors and windows stay inside the ordinary room wall editor.'
        );
      const before = planOf(result.state);
      const input = row(page, wallRecord.id).locator(
        `[data-name="${name('walls', 'wall_height')}"] input`
      );
      for (const width of [1600, 1280, 1024, 768, 390]) {
        await page.setViewportSize({ width, height: 1000 });
        await input.scrollIntoViewIfNeeded();
        const sizes = await input.evaluate((input) => {
          const rect = (element) => {
            const box = element.getBoundingClientRect();
            return { width: box.width, y: box.y, bottom: box.bottom };
          };
          return {
            layout: rect(document.querySelector('.building-plan-layout')),
            canvas: rect(document.querySelector('.building-plan-canvas-panel')),
            detail: rect(document.querySelector('.building-plan-detail-panel')),
            input: rect(input),
            viewport: innerWidth,
            page: document.documentElement.scrollWidth,
          };
        });
        assert.ok(sizes.page <= sizes.viewport + 1, `No horizontal page overflow at ${width}px`);
        if (width >= 1200) {
          assert.ok(
            sizes.detail.width >= sizes.layout.width * 0.55,
            `The editor needs the larger desktop pane at ${width}px`
          );
          assert.ok(
            sizes.input.width >= 400,
            `Nested questions need a readable width at ${width}px`
          );
        } else {
          assert.ok(
            sizes.detail.width >= sizes.layout.width - 1,
            `Compact windows need a full-width editor at ${width}px`
          );
          assert.ok(
            sizes.detail.y >= sizes.canvas.bottom,
            `Place the editor below the canvas at ${width}px`
          );
          assert.ok(
            sizes.input.width >= 200,
            `Nested questions need a usable compact width at ${width}px`
          );
        }
      }
      assert.deepEqual(planOf((await settle(page)).state), before);
    },
  },
  {
    label: 'edge pan commits one drag',
    initial: () => sharedSeed(),
    async run(page) {
      const opened = await openRow(page, 0);
      const box = await canvasBox(page);
      let operations = 0;
      page.on('request', (request) => {
        if (
          request.url().endsWith('/api/preview-events') &&
          request.postDataJSON()?.action === 'building-plan-operation'
        )
          operations++;
      });
      await page.mouse.move(box.x + 40, box.y + 30);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width - 3, box.y + 30, { steps: 8 });
      await page.waitForTimeout(420);
      assert.equal(operations, 0, 'Panning at the edge sends nothing until the release.');
      const moved = await command(page, 'building-plan-operation', () => page.mouse.up());
      assert.equal(operations, 1);
      const x = (state) => planOf(state).floors[0].rooms[0].vertices[0].x;
      assert.ok(
        x(moved.state) - x(opened.state) > (box.width - 43) / 20,
        'Holding near the edge must continue moving through a panned viewport'
      );
    },
  },
  {
    label: 'opening cut confirmation cancels or removes with one reversible operation',
    // A door on the shared W3.1; the bottom-right Bedroom's left wall dragged 1 m right cuts it.
    initial: () =>
      edited(sharedSeed(), (apply, floor) =>
        apply({
          type: 'create_opening',
          floorId: floor.id,
          wallId: floor.rooms[0].faces[3].wallId,
          kind: 'door',
          offset: 0.5,
          width: 0.9,
          height: 2,
          values: { door_label: 'Shared door' },
        })
      ),
    async run(page) {
      const opened = await openRow(page, 0);
      const before = planOf(opened.state);
      const box = await canvasBox(page);
      let accept = false,
        prompts = 0;
      page.removeAllListeners('dialog');
      page.on('dialog', (dialog) => {
        prompts++;
        assert.match(dialog.message(), /Shared door/);
        return accept ? dialog.accept() : dialog.dismiss();
      });
      async function startCut() {
        await page.keyboard.down('Alt');
        await page.mouse.move(box.x + 60, box.y + 100);
        await page.mouse.down();
        await page.mouse.move(box.x + 80, box.y + 100, { steps: 8 });
      }
      await startCut();
      await page.mouse.up();
      await page.keyboard.up('Alt');
      await page.locator('.building-plan-conflict').waitFor({ state: 'visible' });
      assert.equal(prompts, 1);
      assert.deepEqual(planOf((await settle(page)).state), before);
      accept = true;
      await startCut();
      const result = await command(page, 'building-plan-operation', () => page.mouse.up());
      await page.keyboard.up('Alt');
      const after = planOf(result.state);
      assert.equal(prompts, 2);
      assert.equal(after.floors[0].walls.flatMap((wall) => wall.doors).length, 0);
      assert.equal(after.floors[0].rooms[1].vertices[0].x, 4);
      const undone = await command(page, 'building-plan-history', () =>
        page.getByRole('button', { name: 'Undo', exact: true }).click()
      );
      assert.deepEqual(planOf(undone.state), before);
    },
  },
]);
