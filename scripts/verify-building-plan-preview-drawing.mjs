// Optional pointer-driven gate: drawing in the CLI preview (a new floor's geometry, a saved
// floor's auto-opened editor, a drag released outside the canvas, a read-only record).
import assert from 'node:assert/strict';
import {
  answerRoom,
  canvasBox,
  command,
  control,
  draw,
  place,
  row,
  runScenarios,
  saveRow,
  settle,
} from './building-plan-preview/harness.mjs';
import { key, name, seed } from './building-plan-preview/seeds.mjs';

const rooms = (state) => state.repeatable[key('floors')][0].repeatable[key('rooms')];
const corners = (room) => JSON.parse(room.values[name('rooms', 'room_vertices')]).vertices;

await runScenarios([
  {
    label: 'new canvas floor and child geometry cancel together',
    initial: () => ({ values: {}, repeatable: {} }),
    async run(page) {
      const created = await command(page, 'open-row', () =>
        page.getByRole('button', { name: 'Draw Floor', exact: true }).click()
      );
      const floor = created.state.repeatable[key('floors')][0];
      assert.ok(created.scopes.some((scope) => scope.instancePath.length === 1));
      const changed = await draw(page, 'Draw Room', [0.2, 0.2], [0.6, 0.6]);
      const room = rooms(changed.state)[0];
      assert.equal(room.repeatable[key('walls')].length, 4);
      await place(page, 'Place Column', [0.35, 0.35]);
      await draw(page, 'Draw Beam', [0.3, 0.3], [0.5, 0.4]);
      // Target the drawn wall itself: responsive canvas sizes must not turn viewport
      // fractions into a click several pixels away from the snapped room boundary.
      const [start, end] = corners(room);
      const alongWall = (ratio) => [
        start.x + (end.x - start.x) * ratio,
        start.y + (end.y - start.y) * ratio,
      ];
      await place(page, 'Place Door', alongWall(0.35), { meters: true });
      const withOpenings = await place(page, 'Place Window', alongWall(0.7), { meters: true });
      const completeRoom = rooms(withOpenings.state)[0];
      assert.equal(completeRoom.repeatable[key('columns')].length, 1);
      assert.equal(completeRoom.repeatable[key('beams')].length, 1);
      const walls = completeRoom.repeatable[key('walls')];
      const count = (node) =>
        walls.reduce((sum, wall) => sum + (wall.repeatable[key(node)]?.length || 0), 0);
      assert.equal(count('face_doors'), 1);
      assert.equal(count('face_windows'), 1);
      await command(page, 'cancel', () => control(row(page, floor.id), 'cancel').click());
      const cancelled = await settle(page);
      assert.equal(cancelled.state.repeatable[key('floors')]?.length || 0, 0);
      assert.equal(await page.locator('.repeatable-instance').count(), 0);
      assert.equal(
        await page.getByRole('button', { name: 'Draw Room', exact: true }).isDisabled(),
        true
      );
    },
  },
  {
    label: 'drawing auto-edits a saved floor, saves answers and preserves siblings',
    initial: seed,
    async run(page, before) {
      // Hold the first canvas operation: while it is pending, nothing else may write.
      let release, held;
      const blocked = new Promise((resolve) => {
        held = resolve;
      });
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      let holdFirstCanvas = true;
      await page.route('**/api/preview-events', async (route) => {
        if (
          holdFirstCanvas &&
          route.request().postDataJSON()?.action === 'building-plan-operation'
        ) {
          holdFirstCanvas = false;
          held();
          await gate;
        }
        await route.continue();
      });
      const drawing = draw(page, 'Draw Room', [0.2, 0.2], [0.6, 0.6]);
      drawing.catch(() => {});
      try {
        await Promise.race([blocked, drawing]);
        assert.equal(await control(row(page, 0), 'save').isDisabled(), true);
        assert.equal(await control(row(page, 0), 'cancel').isDisabled(), true);
        assert.equal(await page.locator('#submit-btn').isDisabled(), true);
        assert.equal(await page.locator('.building-plan-floor-tab').last().isDisabled(), true);
        assert.equal(
          await page.getByRole('button', { name: 'Draw Room', exact: true }).isDisabled(),
          true
        );
      } finally {
        release();
      }
      let changed = await drawing;
      assert.ok(changed.scopes.some((scope) => scope.instancePath.at(-1)?.instanceId === 0));
      assert.equal(rooms(changed.committedState).length, 0);
      changed = await draw(page, 'Draw Wall', [0.3, 0.4], [0.5, 0.4]);
      const room = rooms(changed.state)[0];
      assert.equal(room.repeatable[key('walls')].length, 5);
      assert.deepEqual(
        changed.state.repeatable[key('floors')][1].values,
        before.repeatable[key('floors')][1].values
      );
      await answerRoom(page, room);
      const saved = await saveRow(page, row(page, 0));
      assert.equal(rooms(saved.state).length, 1);
      await draw(page, 'Draw Room', [0.65, 0.2], [0.85, 0.5]);
      await command(page, 'cancel', () => control(row(page, 0), 'cancel').click());
      const cancelled = await settle(page);
      assert.equal(rooms(cancelled.state).length, 1);
      assert.equal(rooms(cancelled.state)[0].repeatable[key('walls')].length, 5);
      assert.equal(cancelled.state.repeatable[key('floors')][0].custom, 'floor metadata');
      assert.equal(cancelled.state.repeatable[key('floors')][1].custom, 'sibling metadata');
    },
  },
  {
    label: 'dragging remains active when released outside the canvas',
    initial: seed,
    async run(page) {
      const drawn = await draw(page, 'Draw Room', [0.2, 0.2], [0.6, 0.6]);
      const before = corners(rooms(drawn.state)[0])[0].x;
      await page.getByRole('button', { name: 'Select / Move / Resize', exact: true }).click();
      const box = await canvasBox(page);
      await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width + 20, box.y + box.height * 0.4, { steps: 12 });
      await page.mouse.up();
      const after = await settle(page);
      const x = corners(rooms(after.state)[0])[0].x;
      assert.ok(x > before, 'Releasing outside the canvas must commit the completed drag.');
    },
  },
  {
    label: 'record readonly disables all canvas writes',
    initial: seed,
    readonly: true,
    async run(page) {
      for (const tool of [
        'Draw Floor',
        'Draw Room',
        'Draw Wall',
        'Place Column',
        'Draw Beam',
        'Place Door',
        'Place Window',
      ])
        assert.equal(
          await page.getByRole('button', { name: tool, exact: true }).isDisabled(),
          true
        );
      assert.equal((await settle(page)).scopes.length, 1);
    },
  },
]);
