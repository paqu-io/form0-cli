import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR } from './helpers/form-fill.js';
import { formFixture, inFolder, startScript } from './helpers/json-lines.js';

// The prototype's walkthroughs of a building plan (2026-12-26), as a script does them: it takes
// every id from an answer. Lengths are metres.

setLocale('en');
const buildingCondition = await formFixture('building-condition');
const codes = ({ issues }) => issues.map(({ code }) => code);
const sideIn = ({ sides }, room) => sides.find((side) => side.room === room);

/** The form with its own answers given and a floor in its plan; `work` draws on it, and ends it. */
const onFloor = (work) =>
  inFolder(buildingCondition, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    await ask({ command: 'set', values: { survey_reference: '1', survey_outcome: 'clear' } });
    const { id: floor } = await ask({ command: 'add_floor', values: FLOOR });
    const element = async (id) => (await ask({ command: 'inspect', name: id })).element;
    const run = async (command, more = {}) => {
      const answer = await ask({ command, ...more });
      assert.equal(answer.status, 'applied', JSON.stringify(answer));
      return answer;
    };
    const addRoom = async (x, y, width, height, more = {}) =>
      (await run('add_room', { rectangle: { x, y, width, height }, ...more })).id;
    /** The wall two rooms share, as the first of them sees it. */
    const sharedWall = async (room, other) =>
      (await element(room)).walls.find(({ sharedWith }) => sharedWith.includes(other)).id;
    await work({ at, ask, run, end, floor, element, addRoom, sharedWall });
  });

test('two floors; a door stays when a room is moved off its wall, and undo is that floor’s', () =>
  onFloor(async ({ at, ask, run, end, floor: ground, element, addRoom, sharedWall }) => {
    const own = { floor_name: 'upper_floor', floor_upper_number: 1, floor_elevation: 3.2 };
    const values = { ...FLOOR, ...own };
    const { id: upper } = await run('add_floor', { values });
    const above = await addRoom(0, 0, 3, 3, { floor: upper });
    const { floors } = await ask({ command: 'inspect', what: 'floors' });
    assert.deepEqual(
      floors.map(({ id, elevation, roomCount }) => [id, elevation, roomCount]),
      [
        [ground, 0, 0],
        [upper, 3.2, 1],
      ]
    );
    // With two floors, a new room needs to say which.
    const lost = { command: 'add_room', rectangle: { x: 0, y: 0, width: 5, height: 3 } };
    const { status, issues } = await ask(lost);
    assert.deepEqual(
      [status, issues[0].floors.toSorted()],
      ['refused', [ground, upper].toSorted()]
    );

    const still = await addRoom(0, 0, 5, 3, { floor: ground });
    const moving = await addRoom(3, 3.2, 5, 3, { floor: ground });
    const wall = await sharedWall(still, moving);
    const size = { offset: 0.4, width: 0.8, height: 2.05 };
    const { id: door } = await run('add_door', { wall, ...size });
    const { width, height, sides } = await element(door);
    assert.deepEqual([width, height, sides.length], [0.8, 2.05, 2]);
    assert.equal(sideIn({ sides }, still).offset, 0.4);

    await run('move_room', { room: moving, by: { x: 0, y: 2 } });
    assert.equal((await element(moving)).y, 5.2);
    const left = await element(door);
    assert.deepEqual([left.width, left.height, left.sides.length], [0.8, 2.05, 1]);
    assert.equal(sideIn(left, still).offset, 0.4);
    // Its id and the room's are the same as before the wall changed.
    await run('set', { element: door, values: { door_offset: 1 }, room: still });
    assert.equal(sideIn(await element(door), still).offset, 1);
    await run('undo');
    await run('undo');
    assert.equal((await element(moving)).y, 3.2);
    assert.equal(sideIn(await element(door), moving).room, moving);

    await run('save', { to: at('floors.json') });
    await end();
    const again = await startScript(at('form.json'), { open: at('floors.json') });
    const kept = await again.ask({ command: 'inspect', name: above });
    assert.deepEqual([kept.element.floor, kept.element.width], [upper, 3]);
    // What was done before the save can't be undone any more.
    assert.equal((await again.ask({ command: 'undo' })).status, 'unchanged');
    await again.end();
  }));

/** Two rooms side by side, with a wall of 0.2 m between them. */
const twoRooms = (work) =>
  onFloor(async (drawing) => {
    const a = await drawing.addRoom(0, 0, 5, 3);
    const b = await drawing.addRoom(5.2, 0, 4, 3);
    await work({ ...drawing, a, b, wall: await drawing.sharedWall(a, b) });
  });

test('a room is resized and its neighbour follows; a shared wall is moved', () =>
  twoRooms(async ({ run, end, element, a, b, wall }) => {
    await run('resize_room', { room: a, rectangle: { x: 0, y: 0, width: 5.5, height: 3.5 } });
    assert.equal((await element(b)).x, 5.7);
    await run('undo');
    await run('move_wall', { wall, by: 0.3 });
    assert.deepEqual([(await element(a)).width, (await element(b)).x], [5.3, 5.5]);
    await run('undo');
    assert.deepEqual([(await element(a)).width, (await element(b)).x], [5, 5.2]);
    await end();
  }));

test('a wall is split beside its door, not through it, and joined again', () =>
  twoRooms(async ({ ask, run, end, element, a, wall }) => {
    const size = { offset: 0.35, width: 0.8, height: 2 };
    const { id: door } = await run('add_door', { wall, ...size });
    const before = await element(a);
    const through = await ask({ command: 'split_wall', wall, offset: 0.6 });
    assert.deepEqual([through.status, codes(through)], ['refused', ['opening_crosses_cut']]);
    assert.deepEqual(await element(a), before);

    const { created } = await run('split_wall', { wall, offset: 1.8 });
    const { id: cut } = created.find(({ kind }) => kind === 'cut');
    assert.equal((await element(a)).walls.length, 5);
    assert.equal((await element(door)).width, 0.8);
    await run('rejoin_wall', { cut });
    assert.equal((await element(a)).walls.length, 4);
    await end();
  }));

test('a window is placed, changed, removed and brought back; its wall gets thicker', () =>
  twoRooms(async ({ ask, run, end, element, a, b, wall }) => {
    const size = { wall, offset: 0.4, width: 1.2, height: 1.1 };
    const high = await ask({ command: 'add_window', ...size, sill: 2.3 });
    assert.deepEqual([high.status, codes(high)], ['refused', ['opening_height_conflict']]);
    const { id: window } = await run('add_window', { ...size, sill: 0.9 });
    const sizeOf = async () => {
      const { width, height, sill } = await element(window);
      return [width, height, sill];
    };
    assert.deepEqual(await sizeOf(), [1.2, 1.1, 0.9]);
    assert.equal(sideIn(await element(window), a).offset, 0.4);

    const thicker = (to, more) =>
      run('set', { element: wall, values: { wall_thickness: to }, ...more });
    await thicker(0.25);
    assert.deepEqual([(await element(a)).width, (await element(b)).x], [5, 5.25]);
    await run('undo');
    await thicker(0.3, { anchor: 'midline' });
    assert.deepEqual([(await element(a)).width, (await element(b)).x], [4.95, 5.25]);
    assert.equal((await element(wall)).thickness, 0.3);

    const { fields } = await ask({ command: 'inspect', what: 'fields', name: window });
    const named = (word) => fields.find(({ field }) => field.endsWith(word)).field;
    const values = { [named('sill_height')]: 0.95, [named('_width')]: 0.9 };
    await run('set', { element: window, values });
    assert.deepEqual(await sizeOf(), [0.9, 1.1, 0.95]);
    const tall = await ask({ command: 'set', element: window, values: { [named('_height')]: 4 } });
    assert.equal(tall.status, 'refused');
    assert.equal((await element(window)).height, 1.1);

    const listed = async () => {
      const { groups = [] } = (await ask({ command: 'inspect', what: 'windows' })).listed;
      return groups.flatMap(({ elements }) => elements).length;
    };
    const shown = await listed();
    await run('remove', { element: window });
    assert.equal(await listed(), 0);
    await run('undo');
    assert.equal((await element(window)).width, 0.9);
    await run('redo');
    await run('undo');
    assert.equal(await listed(), shown);
    await run('reset', { element: wall, field: 'wall_thickness', anchor: 'midline' });
    assert.equal((await element(wall)).thickness, 0.2);
    await end();
  }));

test('a lintel band over a door asks whether to fit it; undo takes both back', () =>
  onFloor(async ({ at, ask, run, end, floor, element, addRoom, sharedWall }) => {
    const first = await addRoom(0, 0, 5, 3);
    const second = await addRoom(3, 3.2, 5, 3);
    const wall = await sharedWall(first, second);
    assert.equal((await element(wall)).length, 2);
    const { id: door } = await run('add_door', { wall });
    const lintel = (underside) => ({
      command: 'set',
      element: floor,
      values: {
        floor_lintel_band: 'yes',
        floor_lintel_band_underside: underside,
        floor_lintel_band_depth: 0.25,
      },
    });
    const underside = async () => {
      const { fields } = await ask({ command: 'inspect', what: 'fields', name: floor });
      return fields.find(({ field }) => field === 'floor_lintel_band_underside').value;
    };
    assert.equal((await ask(lintel(2.1))).status, 'applied');
    const { status, question } = await ask(lintel(1.9));
    assert.equal(status, 'needs_answer');
    assert.deepEqual(
      question.choices.map(({ id }) => id),
      ['fit', 'keep', 'cancel']
    );
    assert.equal((await element(door)).height, 2);
    const left = await ask({ command: 'answer', question: question.id, choice: 'cancel' });
    assert.equal(left.status, 'unchanged');
    await ask(lintel(1.9));
    await run('answer', { choice: 'fit' });
    assert.equal((await element(door)).height, 1.9);
    await run('undo');
    assert.deepEqual([await underside(), (await element(door)).height], [2.1, 2]);

    await run('save', { to: at('plan.json') });
    await end();
    const again = await startScript(at('form.json'), { open: at('plan.json') });
    const kept = await again.ask({ command: 'inspect', name: door });
    assert.equal(kept.element.height, 2);
    await again.end();
  }));
