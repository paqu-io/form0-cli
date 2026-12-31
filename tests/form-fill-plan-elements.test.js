import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { printedAnswer } from '../src/form-fill/print-answer.js';
import { createPlanPrinter } from '../src/form-fill/print-plan.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { setLocale } from '../src/utils/i18n.js';
import { drawnForm, surveyWithPlan } from './helpers/form-fill.js';

// What stands in a room of the form's plan, or on its walls: columns, beams
// and free walls, by commands. And the room's own corners.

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

test('free walls are listed with the walls, and said to be free', async () => {
  const { run, room, plan, floor, walls, session } = await drawnForm();
  const between = { start: { x: 3, y: 1 }, end: { x: 3, y: 3 } };
  const { id, created } = await run({ command: 'add_free_wall', room, ...between });
  assert.deepEqual([created[0].kind, created[0].id], ['free_wall', id]);
  const { id: door } = await run({ command: 'add_door', wall: id, offset: 0.5, width: 0.8 });
  const ids = createShortIds();
  const { read } = createPlanPrinter(plan, ids);
  const shown = async (what, name) =>
    stripVTControlCharacters(read(await run({ command: 'inspect', what, name })).join('\n'));
  ids.short(id);
  ids.short(door);
  assert.match(await shown('walls', floor), /: 5 walls\n[^]*#1 \S+  free wall, 2 m, /);
  assert.match(await shown(undefined, id), /^free wall #1 \S+  2 m, /);
  assert.match(await shown('doors', id), /^free wall #1 [^]*#2 .*, 0\.5 m from the start of #1$/);
  assert.equal(ids.kindOf('#1'), 'free_wall');

  const refused = await run({ command: 'move', element: walls[0].id, by: { x: 1, y: 0 } });
  assert.deepEqual([codes(refused), refused.issues[0].use], [['room_wall'], 'move_wall']);
  assert.equal((await run({ command: 'remove', element: id })).status, 'applied');
  session.dispose();
});

test('a corner moves with its two walls, and the change says where each was', async () => {
  const { run, plan, walls, session } = await drawnForm();
  const [{ id }] = walls;
  const { start } = (await run({ command: 'inspect', name: id })).element;
  const by = { x: -0.5, y: -0.5 };
  const moved = await run({ command: 'move_corner', wall: id, end: 'left', by });
  assert.equal(moved.status, 'applied', JSON.stringify(moved.issues));
  const ids = createShortIds();
  ids.short(id, 'wall');
  const printed = printedAnswer(moved, ids, createPlanPrinter(plan, ids));
  const text = stripVTControlCharacters(printed);
  const place = ({ x, y }) => `\\(${x}, ${y}\\)`;
  const to = { x: start.x - 0.5, y: start.y - 0.5 };
  assert.match(text, new RegExp(`wall #1 \\S+ start: ${place(start)} → ${place(to)}, `));
  // Two of the four walls, each at one end.
  assert.equal(text.match(/(start|end): \(/g).length, 2);

  const refused = await run({ command: 'move_end', element: id, end: 'start', by });
  assert.deepEqual([codes(refused), refused.issues[0].use], [['room_wall'], 'move_corner']);
  session.dispose();
});

test('a form in feet and inches shows its plan as its fields do', async () => {
  const schema = surveyWithPlan();
  schema.form.measurement_system = 'imperial';
  const { run, room, plan, walls, session } = await drawnForm(schema);
  const ids = createShortIds();
  const printer = createPlanPrinter(plan, ids);
  const plain = (text) => stripVTControlCharacters(text);
  const read = async (name) =>
    plain(printer.read(await run({ command: 'inspect', name })).join('\n'));

  assert.match(await read(room), /16' 4 7\/8" × 13' 1 1\/2", 215\.3 ft², at \(0", 0"\)/);
  assert.match(await read(walls[0].id), /^wall #\d+ \S+  16' 4 7\/8", (7 7\/8|11 13\/16)"/);
  const { id: door } = await run({
    command: 'add_door',
    wall: walls[0].id,
    offset: 0.6096,
    width: 0.9144,
    height: 2.032,
  });
  assert.match(await read(door), /3' 0" × 6' 8", 2' 0" from the left end of #\d+/);
  const changed = await run({
    command: 'set',
    element: walls[0].id,
    values: { wall_thickness: 0.123825 },
  });
  assert.match(plain(printedAnswer(changed, ids, printer)), /wall_thickness: .+" → 4 7\/8"/);
  session.dispose();
});
