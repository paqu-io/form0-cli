import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/utils/i18n.js';
import { drawnForm } from './helpers/form-fill.js';

// What stands in a room of the form's plan, or on its walls: columns and beams, by commands.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);

test('columns are listed by floor and by room, and answered as any element', async () => {
  const { run, room, floor, walls, session } = await drawnForm();
  const { id } = await run({ command: 'add_column', room, at: { x: 2, y: 1.5 } });
  for (const name of [undefined, floor, room]) {
    const { listed } = await run({ command: 'inspect', what: 'columns', name });
    assert.deepEqual(
      listed.groups.flatMap(({ elements }) => elements.map((element) => element.id)),
      [id]
    );
  }
  // A wall has none of its own: a count of 0 would say that none stands against it.
  const wall = walls[0].id;
  const refused = await run({ command: 'inspect', what: 'columns', name: wall });
  assert.deepEqual([refused.status, ...codes(refused)], ['refused', 'not_listed']);

  const { status } = await run({ command: 'set', element: id, values: { column_label: 'P1' } });
  assert.equal(status, 'applied');
  await run({ command: 'set_distance', element: id, from: wall, length: 0.2 });
  const { element } = await run({ command: 'inspect', name: id });
  assert.deepEqual([element.kind, element.name], ['column', 'P1']);
  assert.equal((await run({ command: 'remove', element: id })).status, 'applied');
  session.dispose();
});

test('beams are listed with those on the walls, and a wall lists its own', async () => {
  const { run, room, floor, walls, session } = await drawnForm();
  const wall = walls[0].id;
  const across = { command: 'add_beam', room, start: { x: 0, y: 2 }, end: { x: 4, y: 2 } };
  const { id } = await run(across);
  const { id: onWall } = await run({ command: 'add_wall_beam', wall });
  const listed = async (name) => {
    const answer = await run({ command: 'inspect', what: 'beams', name });
    return answer.listed.groups.flatMap(({ elements }) => elements.map((one) => one.id));
  };
  for (const name of [undefined, floor, room]) assert.deepEqual(await listed(name), [id, onWall]);
  assert.deepEqual(await listed(wall), [onWall]);
  assert.deepEqual(await listed(walls[1].id), []);
  // A beam has no beams of its own.
  const refused = await run({ command: 'inspect', what: 'beams', name: id });
  assert.deepEqual([refused.status, ...codes(refused)], ['refused', 'not_listed']);

  const moved = await run({ command: 'move_end', element: id, end: 'end', by: { x: 1, y: 0 } });
  assert.deepEqual(
    moved.changed[0].what.map(({ field }) => field),
    ['end', 'length']
  );
  assert.equal((await run({ command: 'remove', element: onWall })).status, 'applied');
  assert.deepEqual(await listed(floor), [id]);
  session.dispose();
});
