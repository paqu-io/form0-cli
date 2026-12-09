// Optional pointer-driven gate: wall gestures in the CLI preview (a shared face dragged and the
// floor cancelled, Split and Rejoin from the toolbar, a partition's Split, a snapped realignment).
import assert from 'node:assert/strict';
import {
  cancelRow,
  canvasBox,
  clickPlan,
  command,
  dragPlan,
  openRow,
  runScenarios,
} from './building-plan-preview/harness.mjs';
import { edited, planOf, sharedSeed } from './building-plan-preview/seeds.mjs';

const faceCounts = (plan) => plan.floors[0].rooms.map((room) => room.faces.length);
const corners = (plan) => plan.floors[0].rooms[0].vertices.map(({ x, y }) => [x, y]);

await runScenarios([
  {
    label: 'shared face gestures change the neighbour atomically and floor Cancel restores both',
    initial: () => sharedSeed(),
    async run(page) {
      const before = planOf((await openRow(page, 0)).state);
      const box = await canvasBox(page);
      let operations = 0;
      page.on('request', (request) => {
        if (
          request.url().endsWith('/api/preview-events') &&
          request.postDataJSON()?.action === 'building-plan-operation'
        )
          operations++;
      });
      await page.keyboard.down('Alt');
      await page.mouse.move(box.x + 80, box.y + 60);
      await page.mouse.down();
      await page.mouse.move(box.x + 80, box.y + 70, { steps: 8 });
      assert.equal(
        operations,
        0,
        'A preview must not send accepted geometry or run form evaluation.'
      );
      const result = await command(page, 'building-plan-operation', () => page.mouse.up());
      await page.keyboard.up('Alt');
      assert.ok(planOf(result.state).floors[0].rooms[1].vertices.length > 4);
      assert.equal(operations, 1);
      assert.equal(result.scopes.length, 2, 'Dragging must not open a child editor.');
      await page.getByRole('button', { name: 'Draw Room', exact: true }).click();
      await page.mouse.move(box.x + 20, box.y + 20);
      await page.mouse.down();
      await page.mouse.move(box.x + 60, box.y + 40, { steps: 6 });
      await page.mouse.up();
      await page.locator('.building-plan-conflict').waitFor({ state: 'visible' });
      assert.equal(
        operations,
        1,
        'An overlapping room must retain the valid layout and inline conflict without submitting an operation.'
      );
      assert.deepEqual(planOf((await cancelRow(page, 0)).state), before);
    },
  },
  {
    label: 'explicit Split and Rejoin preserve shared rows and exact placement',
    initial: () => sharedSeed(),
    async run(page) {
      await openRow(page, 0);
      // W3.1 at x 3.5: one cut through both rooms' faces.
      let plan = await clickPlan(page, 'Split', [70, 60], true);
      assert.deepEqual(faceCounts(plan), [6, 6]);
      assert.equal(plan.floors[0].walls.length, 10);
      plan = await clickPlan(page, 'Rejoin', [70, 60]);
      assert.deepEqual(faceCounts(plan), [5, 5]);
      const split = page.getByRole('button', { name: 'Split', exact: true });
      await split.click();
      let box = await canvasBox(page);
      await page.mouse.move(box.x + 40, box.y);
      await page.mouse.down();
      await page.keyboard.press('Escape');
      await page.mouse.up();
      assert.equal(await split.getAttribute('aria-pressed'), 'false', 'Escape leaves Split.');
      await split.click();
      box = await canvasBox(page);
      await page.mouse.move(box.x + 40, box.y);
      await page.getByLabel('Split distance [m]', { exact: true }).fill('2.25');
      const exact = await command(page, 'building-plan-operation', () =>
        page.getByRole('button', { name: 'Split at distance', exact: true }).click()
      );
      plan = planOf(exact.state);
      assert.ok(plan.floors[0].rooms[0].vertices.some((v) => v.x === 2.25 && v.y === 0));
      assert.equal(plan.floors[0].rooms[0].faces.length, 6);
      await cancelRow(page, 0);
    },
  },
  {
    label: 'split partition gestures and magnetic Rejoin',
    initial: () =>
      edited(sharedSeed(), (apply, floor) =>
        apply({
          type: 'create_wall',
          floorId: floor.id,
          roomId: floor.rooms[0].id,
          vertices: [
            { x: 1, y: 1 },
            { x: 4, y: 1 },
          ],
        })
      ),
    async run(page) {
      await openRow(page, 0);
      const free = (plan) => plan.floors[0].rooms[0].faces.filter((face) => face.freePath).length;
      await clickPlan(page, 'Split', [40, 20]);
      await page.getByRole('button', { name: 'Select / Move / Resize', exact: true }).click();
      assert.equal(free(await dragPlan(page, [60, 20], [66, 32], true)), 3);
      assert.equal(free(await dragPlan(page, [60, 32], [60, 21])), 2);
      assert.equal(free(await clickPlan(page, 'Rejoin', [40, 20])), 1);
      await cancelRow(page, 0);
    },
  },
  ...['x', 'y'].map((axis) => ({
    label: `stationary extension realignment and Rejoin (${axis})`,
    // The top-left Bedroom's left wall (x) or top wall (y) split: one piece moves out with Alt,
    // then a plain drag snaps it back into line; Rejoin joins the pieces again.
    initial: () =>
      edited(sharedSeed(), (apply, floor) =>
        apply({
          type: 'split_face',
          floorId: floor.id,
          faceId: floor.rooms[0].faces[axis === 'x' ? 4 : 0].id,
          offset: axis === 'x' ? 1.5 : 2,
        })
      ),
    async run(page) {
      const original = planOf((await openRow(page, 0)).state);
      const [start, moved, snapped] =
        axis === 'x'
          ? [
              [0, 45],
              [12, 45],
              [2, 45],
            ]
          : [
              [20, 0],
              [20, 12],
              [20, 2],
            ];
      await dragPlan(page, start, moved, true);
      const aligned = await dragPlan(page, moved, snapped);
      assert.deepEqual(corners(aligned), corners(original));
      assert.equal(aligned.floors[0].rooms[0].faces.length, 6);
      const joined = await clickPlan(page, 'Rejoin', axis === 'x' ? [0, 30] : [40, 0]);
      assert.equal(joined.floors[0].rooms[0].faces.length, 5);
      await cancelRow(page, 0);
    },
  })),
]);
