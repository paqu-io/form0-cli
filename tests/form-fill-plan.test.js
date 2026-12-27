import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/utils/i18n.js';
import { drawnForm, FLOOR, formByCommands, surveyWithPlan } from './helpers/form-fill.js';

// The form's building plan by commands, with the form's own: core's commands run on the form's
// session, and their answers come in the same shape. In metres; units are the terminal's.

setLocale('en');
const codes = ({ issues }) => issues.map(({ code }) => code);
const rectangle = { x: 0, y: 0, width: 5, height: 4 };

test('a plan is drawn, told element by element, and saved with the form', async () => {
  const { open, run, session, written } = await formByCommands(surveyWithPlan());
  const { overview } = await open();
  assert.deepEqual(
    overview.parts.find(({ plan }) => plan),
    { plan: 'drawing', label: 'Drawing', floors: 0, rooms: 0 }
  );

  const floor = await run({ command: 'add_floor', values: FLOOR });
  assert.equal(floor.status, 'applied');
  assert.deepEqual(
    floor.created.map(({ kind, id }) => [kind, id]),
    [['floor', floor.id]]
  );
  const room = await run({ command: 'add_room', rectangle });
  assert.deepEqual(
    room.created.map(({ kind }) => kind),
    ['room', 'wall', 'wall', 'wall', 'wall']
  );
  // The form's own reference is still to answer.
  assert.equal(room.problems, 1);
  await run({ command: 'set', values: { reference: '1' } });
  assert.equal((await run({ command: 'save' })).saved, 'record.json');
  const { form_values: saved } = written.get('record.json');
  const [, floors] = Object.entries(saved).find(([name]) => name.includes('floors'));
  assert.equal(floors.length, 1);
  session.dispose();

  const again = await formByCommands(surveyWithPlan(), { record: written.get('record.json') });
  assert.equal((await again.open()).problems, 0);
  const { floor: read } = await again.run({ command: 'inspect', name: 'drawing' });
  assert.deepEqual([read.id, read.rooms.length, read.rooms[0].id], [floor.id, 1, room.id]);
  // What was drawn before it was saved isn't undone after.
  assert.equal((await again.run({ command: 'undo' })).status, 'unchanged');
  again.session.dispose();
});

test("set, clear and inspect go by what they name: a field, a row or the plan's element", async () => {
  const { run, room, walls, session } = await drawnForm();
  const [wall] = walls;
  const set = await run({ command: 'set', element: wall.id, values: { wall_thickness: 0.35 } });
  assert.deepEqual(set.changed[0].what.at(-1), { field: 'thickness', from: 0.3, to: 0.35 });
  assert.equal((await run({ command: 'inspect', name: wall.id })).element.thickness, 0.35);
  const { fields } = await run({ command: 'inspect', what: 'fields', name: wall.id });
  assert.equal(fields.find(({ field }) => field === 'wall_thickness').value, 0.35);
  const cleared = await run({ command: 'clear', element: wall.id, field: 'wall_label' });
  assert.equal(cleared.command, 'clear');
  assert.deepEqual(cleared.changed[0].what, [{ field: 'wall_label', from: 'W1', to: null }]);

  // The same `set`, of the form's own field.
  const own = await run({ command: 'set', values: { checked: 2 } });
  assert.equal(own.changed[0].kind, 'form');
  // A row isn't answered by its id: it is opened.
  const { row } = await run({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  await run({ command: 'save_row' });
  assert.deepEqual(
    codes(await run({ command: 'set', element: row.id, values: { room: 'Attic' } })),
    ['open_to_set']
  );
  const { outline } = await run({ command: 'inspect', name: row.id });
  assert.equal(outline.row, row.id);
  assert.equal((await run({ command: 'inspect', name: room })).element.walls.length, 4);
  assert.deepEqual(codes(await run({ command: 'inspect', name: 'nowhere' })), ['unknown_name']);
  session.dispose();
});

test('one kind of element is listed by itself: of every floor, or of what is named', async () => {
  const { run, floor, room, walls, session } = await drawnForm();
  const { id: door } = await run({ command: 'add_door', wall: walls[0].id });
  const { id: upper } = await run({ command: 'add_floor', values: { floor_name: 'basement' } });
  const listed = async (what, name) => {
    const { listed: found } = await run({ command: 'inspect', what, name });
    return [
      found.kind,
      ...found.groups.map(({ of, elements }) => [of.kind, of.id, elements.map(({ id }) => id)]),
    ];
  };
  assert.deepEqual(await listed('doors'), ['door', ['floor', floor, [door]], ['floor', upper, []]]);
  assert.deepEqual(await listed('rooms', floor), ['room', ['floor', floor, [room]]]);
  const wallIds = walls.map(({ id }) => id);
  assert.deepEqual(await listed('walls', room), ['wall', ['room', room, wallIds]]);
  assert.deepEqual(await listed('windows', walls[0].id), ['window', ['wall', walls[0].id, []]]);
  session.dispose();
});

test('on a wall two rooms share, a door is set as the room named sees it', async () => {
  const { run, room, walls, session } = await drawnForm();
  const rectangle = { x: 5.2, y: 0, width: 3, height: 4 };
  const { id: next } = await run({ command: 'add_room', rectangle });
  const wall = walls.find(({ name }) => name === 'W2').id;
  const { id: element } = await run({ command: 'add_door', wall, offset: 1, width: 0.8 });
  const offset = async (from) => {
    const { sides } = (await run({ command: 'inspect', name: element })).element;
    return sides.find((side) => side.room === from).offset;
  };
  const move = { command: 'set', element, values: { door_offset: 0.5 } };
  const asked = await run(move);
  assert.deepEqual([asked.status, ...codes(asked)], ['refused', 'choose_side']);
  assert.deepEqual(asked.issues[0].rooms.toSorted(), [room, next].toSorted());
  assert.equal((await run({ ...move, room: next })).status, 'applied');
  assert.deepEqual([await offset(next), await offset(room)], [0.5, 2.7]);
  await run({ command: 'set_distance', element, from: 'left', length: 0.3, room });
  assert.equal(await offset(room), 0.3);

  const fields = async (more) =>
    (await run({ command: 'inspect', what: 'fields', name: element, ...more })).fields.map(
      ({ field }) => field
    );
  assert.equal((await fields()).includes('door_swing'), false);
  assert.equal((await fields({ room })).includes('door_swing'), true);
  const { status } = await run({ command: 'clear', element, field: 'door_swing', room });
  assert.equal(status, 'applied');
  for (const command of [
    { command: 'set', values: { reference: 'A' }, room },
    { command: 'clear', field: 'reference', room },
    { command: 'inspect', name: element, room },
  ])
    assert.deepEqual(codes(await run(command)), ['unknown_argument'], JSON.stringify(command));
  session.dispose();
});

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

test('undo takes back the last edit of the plan, whatever was answered in the form since', async () => {
  const { run, floor, walls, session } = await drawnForm();
  const { id } = await run({ command: 'add_door', wall: walls[0].id });
  await run({ command: 'set', values: { checked: 2 } });
  const undone = await run({ command: 'undo' });
  assert.deepEqual(
    undone.removed.map(({ kind, id: door }) => [kind, door]),
    [['door', id]]
  );
  assert.equal((await run({ command: 'inspect', name: 'checked' })).field.value, 2);
  assert.equal((await run({ command: 'redo' })).created[0].kind, 'door');
  const { last } = await run({ command: 'inspect', what: 'last' });
  assert.deepEqual([last.command, last.created[0].kind], ['redo', 'door']);

  // Nor does a save end it, refused or not.
  assert.equal((await run({ command: 'save' })).status, 'applied');
  assert.equal((await run({ command: 'undo' })).removed[0].kind, 'door');
  await run({ command: 'clear', element: floor, field: 'floor_structural_clear_height' });
  assert.equal((await run({ command: 'save' })).status, 'refused');
  const { status, problems } = await run({ command: 'undo' });
  assert.deepEqual([status, problems], ['applied', 0]);
  session.dispose();
});

test("a question of the plan's holds the form's commands until it is answered", async () => {
  const { run, room, walls, session } = await drawnForm();
  await run({ command: 'add_door', wall: walls[1].id });
  const shrink = { command: 'move_wall', wall: walls[2].id, by: -3.5 };
  const asked = await run(shrink);
  assert.equal(asked.status, 'needs_answer');
  assert.deepEqual(asked.changed, []);
  const held = await run({ command: 'set', values: { checked: 2 } });
  assert.deepEqual([held.status, codes(held)], ['needs_answer', ['answer_first']]);
  // A reply it doesn't have leaves it open.
  const wrong = await run({ command: 'answer', choice: 'maybe' });
  assert.deepEqual([wrong.status, wrong.question.id], ['refused', asked.question.id]);
  const kept = await run({ command: 'answer', choice: 'cancel' });
  assert.deepEqual([kept.status, kept.question], ['unchanged', null]);
  await run(shrink);
  const [choice] = asked.question.choices;
  const done = await run({ command: 'answer', choice: choice.id });
  assert.deepEqual([done.status, done.removed[0].kind], ['applied', 'door']);
  assert.equal((await run({ command: 'inspect', name: room })).element.height, 0.5);
  session.dispose();
});

test('inspect problems has the plan’s fields and what is wrong in the drawing, by element', async () => {
  const { run, floor, room, walls, session } = await drawnForm();
  const toFix = async (name) => (await run({ command: 'inspect', what: 'problems', name })).toFix;
  assert.deepEqual(await toFix(room), []);
  const emptied = {
    command: 'set',
    element: floor,
    values: { floor_structural_clear_height: null },
  };
  const { problems } = await run(emptied);
  const found = await toFix();
  const about = ({ field, count, elements }) => [field, count ?? elements.length];
  assert.deepEqual(found.map(about), [
    ['floor_structural_clear_height', 1],
    ['wall_height', 4],
    ['room_structural_clear_height', 1],
  ]);
  assert.deepEqual(found[1].elements[0], { kind: 'wall', id: walls[0].id, name: 'W1' });
  assert.equal(problems, 6);
  assert.deepEqual((await toFix(room)).map(about), [
    ['wall_height', 4],
    ['room_structural_clear_height', 1],
  ]);
  await run({ command: 'undo' });

  // A lintel band across a door: kept as asked, and not saved before it is fixed.
  await run({ command: 'add_door', wall: walls[0].id });
  const values = {
    floor_lintel_band: 'yes',
    floor_lintel_band_underside: 1.5,
    floor_lintel_band_depth: 0.3,
  };
  await run({ command: 'set', element: floor, values });
  assert.equal((await run({ command: 'answer', choice: 'keep' })).problems, 1);
  const [clash] = await toFix(walls[0].id);
  assert.deepEqual(
    clash.elements.map(({ kind }) => kind),
    ['door', 'wall_beam']
  );
  assert.deepEqual(await toFix(walls[2].id), []);
  const saved = await run({ command: 'save' });
  assert.deepEqual([saved.status, codes(saved)], ['refused', [clash.code]]);
  session.dispose();
});

test('the plan is drawn with a row open too, and as the form allows', async () => {
  const { run, room, session } = await drawnForm();
  await run({ command: 'add_row', list: 'rooms' });
  const moved = await run({ command: 'move', element: room, by: { x: 1, y: 0 } });
  assert.deepEqual([moved.status, moved.row.list], ['applied', 'rooms']);
  await run({ command: 'cancel_row' });
  assert.equal((await run({ command: 'inspect', name: room })).element.x, 1);
  session.dispose();

  for (const [property, code] of [
    ['read_only', 'read_only_field'],
    ['hidden', 'hidden_field'],
  ]) {
    const schema = surveyWithPlan();
    const section = schema.form.elements.at(-1);
    if (property === 'hidden') section.visible = false;
    else section.read_only = true;
    const form = await formByCommands(schema);
    assert.deepEqual(codes(await form.run({ command: 'add_floor' })), [code]);
    form.session.dispose();
  }
});

test("the plan's mistakes are answers, and a form without a plan has none of its commands", async () => {
  const { run, definitions, session } = await drawnForm();
  assert.ok(definitions.some(({ name }) => name === 'add_room'));
  for (const [command, code] of [
    [{ command: 'add_door' }, 'missing_argument'],
    [{ command: 'move_wall', wall: 'x', by: 1 }, 'unknown_element'],
    [{ command: 'inspect', what: 'fields' }, 'missing_argument'],
    [{ command: 'add_room' }, 'choose_argument'],
    [{ command: 'set', element: 'x', values: { room_name: 'a' } }, 'unknown_element'],
  ])
    assert.deepEqual(codes(await run(command)), [code], command.command);
  session.dispose();
  const plain = await formByCommands();
  assert.deepEqual(codes(await plain.run({ command: 'add_room', rectangle })), ['unknown_command']);
  assert.ok(!plain.definitions.some(({ plan }) => plan));
  plain.session.dispose();
});
