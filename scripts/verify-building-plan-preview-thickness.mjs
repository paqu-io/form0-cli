// Optional pointer-driven gate: the wall thickness field in the CLI preview, typed in millimetres
// (a Split piece's own thickness with Reset and nested Cancel; the room_face and midline anchors).
import assert from 'node:assert/strict';
import {
  cancelRow,
  command,
  control,
  openRow,
  row,
  runScenarios,
  settle,
} from './building-plan-preview/harness.mjs';
import { edited, key, name, nodes, planOf, sharedSeed } from './building-plan-preview/seeds.mjs';

const storage = nodes.walls.fields.find((field) => field.binding?.role === 'storage').dataName;
/** The plan's wall behind a room wall row. */
function wallOf(plan, roomIndex, wallRecord) {
  const floor = plan.floors[0];
  const faceId = JSON.parse(wallRecord.values[storage]).id;
  const face = floor.rooms[roomIndex].faces.find((face) => face.id === faceId);
  return floor.walls.find((wall) => wall.id === face.wallId);
}
const explicit = (wall) => wall.overrides?.wall_thickness;
/** The top-left Bedroom's face over the shared x 3..5 (its highest y there). */
const aFace = (plan) =>
  Math.max(...plan.floors[0].rooms[0].vertices.filter((v) => v.x > 3 + 1e-9).map((v) => v.y));
/** The bottom-right Bedroom's face over x 3..5 (its lowest y there). */
const bFace = (plan) =>
  Math.min(...plan.floors[0].rooms[1].vertices.filter((v) => v.x < 5 - 1e-9).map((v) => v.y));
const near = (a, b) => Math.abs(a - b) < 1e-9;

await runScenarios([
  {
    label: 'single thickness field edits a split piece with reset and nested Cancel',
    // The bottom-right Bedroom's W5 (x 5..8 at y 3.2) split at x 6.5: its row 1 is the first piece.
    initial: () =>
      edited(sharedSeed(), (apply, floor) =>
        apply({
          type: 'split_face',
          floorId: floor.id,
          faceId: floor.rooms[1].faces[1].id,
          offset: 1.5,
        })
      ),
    async run(page) {
      let result = await openRow(page, 0);
      const before = planOf(result.state);
      const room = result.state.repeatable[key('floors')][0].repeatable[key('rooms')][1];
      await openRow(page, room.id);
      await row(page, room.id)
        .locator(`[data-name="${name('rooms', 'room_name')}"] select`)
        .selectOption('bedroom');
      const [sibling, piece, otherPiece] = room.repeatable[key('walls')];
      const wallRow = row(page, piece.id);
      await openRow(page, piece.id);
      const field = wallRow.locator(`[data-name="${name('walls', 'wall_thickness')}"]`);
      assert.equal(await field.locator('input').count(), 1);
      await field.locator('input').fill('400');
      await field.locator('input').press('Tab');
      result = await settle(page);
      let plan = planOf(result.state);
      assert.equal(plan.floors[0].walls.length, before.floors[0].walls.length);
      assert.equal(explicit(wallOf(plan, 1, piece)), 0.4, 'the piece takes 400 mm');
      assert.equal(wallOf(plan, 1, otherPiece).properties.wall_thickness, 0.2);
      const rows =
        result.state.repeatable[key('floors')][0].repeatable[key('rooms')][1].repeatable[
          key('walls')
        ];
      assert.equal(
        rows.find((entry) => entry.id === sibling.id).values[name('walls', 'wall_thickness')],
        0.2
      );
      await command(page, 'building-plan-reset', () =>
        field.locator('[data-building-plan-reset]').click()
      );
      assert.equal(Number(await field.locator('input').inputValue()), 200, 'Reset shows 200 mm');
      await field.locator('input').fill('400');
      await field.locator('input').press('Tab');
      await command(page, 'accept-row', () => control(wallRow, 'save').click());
      plan = planOf((await cancelRow(page, room.id)).state);
      assert.ok(
        plan.floors[0].walls.every((wall) => explicit(wall) === undefined),
        'Cancel of the room drops the saved piece thickness'
      );
      await cancelRow(page, 0);
    },
  },
  ...['room_face', 'midline'].map((anchor) => ({
    label: `thickness anchor ${anchor} applies to ordinary row writes and nested Cancel`,
    initial: () => sharedSeed(),
    async run(page) {
      const opened = await openRow(page, 0);
      const before = planOf(opened.state);
      await page.getByRole('button', { name: 'Open settings', exact: true }).click();
      await page.locator('#settings-building-plan-thicknessAnchor').selectOption(anchor);
      await page.locator('.settings-modal-footer button.primary-button').click();
      assert.deepEqual((await settle(page)).state.repeatable, opened.state.repeatable);
      const roomRecord = opened.state.repeatable[key('floors')][0].repeatable[key('rooms')][0];
      await openRow(page, roomRecord.id);
      // The top-left Bedroom's row 3: the shared W3.1, from 200 to 400 mm.
      const wallRecord = roomRecord.repeatable[key('walls')][3];
      await openRow(page, wallRecord.id);
      const input = row(page, wallRecord.id).locator(
        `[data-name="${name('walls', 'wall_thickness')}"] input`
      );
      await input.fill('400');
      await input.press('Tab'); // The geometry follows when the field is left.
      const plan = planOf((await settle(page)).state);
      assert.equal(explicit(wallOf(plan, 0, wallRecord)), 0.4);
      const [a, b] = anchor === 'midline' ? [2.9, 3.3] : [3, 3.4];
      assert.ok(near(aFace(plan), a), `top-left Bedroom's face at ${aFace(plan)}, not ${a}`);
      assert.ok(near(bFace(plan), b), `bottom-right Bedroom's face at ${bFace(plan)}, not ${b}`);
      await cancelRow(page, wallRecord.id);
      assert.deepEqual(planOf((await settle(page)).state), before);
      await cancelRow(page, roomRecord.id);
      await cancelRow(page, 0);
    },
  })),
]);
