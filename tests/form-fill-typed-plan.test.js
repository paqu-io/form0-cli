import test from 'node:test';
import assert from 'node:assert/strict';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { typedDefinitions } from '../src/form-fill/typed-definitions.js';
import { readTypedLine } from '../src/form-fill/typed-line.js';
import { createPlanReader } from '../src/form-fill/typed-plan.js';
import { setLocale } from '../src/utils/i18n.js';
import { formByCommands, surveyWithPlan } from './helpers/form-fill.js';

// The plan's commands as people type them: lengths in the form's units, places and elements.

setLocale('en');
async function reader(measurementSystem, types = {}, names = Object.keys(types)) {
  const authored = surveyWithPlan();
  authored.form.measurement_system = measurementSystem;
  const { plan, definitions, session } = await formByCommands(authored);
  session.dispose();
  const ids = createShortIds();
  const kinds = {
    row: 'cracks',
    wall: 'wall',
    door: 'door',
    inside: 'free_wall',
    beam: 'wall_beam',
  };
  Object.entries(kinds).forEach(([id, kind]) => ids.short(id, kind));
  const reading = {
    definitions: typedDefinitions(definitions),
    fieldOf: (name) => types[name] && { type: types[name] },
    idOf: ids.long,
    isRow: (short) => ids.long(short) === 'row',
    kindOf: ids.kindOf,
    isName: (word) => word === 'cracks' || names.includes(word),
    plan: createPlanReader(plan),
  };
  return (line) => {
    try {
      return readTypedLine(line, reading);
    } catch ({ issues }) {
      return issues[0].code;
    }
  };
}
const read = await reader('si');

test('a bare number is in the unit the form shows, and any other is as it is written', async () => {
  const wall = { command: 'move_wall', wall: 'wall' };
  const by = (line) => read(line).by;
  assert.deepEqual(read('move wall #2 0.5'), { ...wall, by: '0.5 m' });
  assert.deepEqual(read('move wall #2 --by -0.5 --shared widen'), {
    ...wall,
    by: '-0.5 m',
    shared_wall: 'widen',
  });
  assert.equal(by('move wall #2 50cm'), '50cm');
  assert.equal(by('move wall #2 --by 50 cm'), '50 cm');
  assert.equal(by('move wall #2 0,5'), '0,5 m');
  assert.equal(by('move wall #2 12 ft 6 in'), '12 ft 6 in');
  assert.equal(by('move wall #2 "12 ft 6 in"'), '12 ft 6 in');
  assert.equal(by('move wall #2 far'), 'far');
  const answers = (line, using = read) => using(line).values;
  assert.deepEqual(answers('set #2 wall_thickness 300'), { wall_thickness: 0.3 });
  assert.deepEqual(answers('set #2 wall_thickness 12,5'), { wall_thickness: 0.0125 });
  assert.deepEqual(answers('set #2 wall_thickness 30 cm'), { wall_thickness: '30 cm' });
  assert.deepEqual(answers('set #2 wall_height=3 wall_label="A 1"'), {
    wall_height: 3,
    wall_label: 'A 1',
  });
  const imperial = await reader('imperial');
  assert.equal(imperial('move wall #2 1').by, '1 ft');
  assert.deepEqual(answers('set #2 wall_thickness 8', imperial), { wall_thickness: 0.2032 });
  assert.deepEqual(answers('set #1 floor_upper_number 2', imperial), { floor_upper_number: 2 });
  // As the field takes them, with or without their marks; what is no length, for core to refuse.
  for (const typed of ['4 7/8', '4 7/8"', '4 7/8 in'])
    assert.deepEqual(answers(`set #2 wall_thickness ${typed}`, imperial), {
      wall_thickness: 0.123825,
    });
  for (const typed of ['8 10', `8'10`, `8' 10"`, '8 ft 10 in'])
    assert.deepEqual(answers(`set #2 wall_height ${typed}`, imperial), { wall_height: 2.6924 });
  assert.deepEqual(answers('set #2 wall_thickness abc', imperial), { wall_thickness: 'abc' });
});

test('places and shapes are read number by number', () => {
  const place = (x, y) => ({ x: `${x} m`, y: `${y} m` });
  const rectangle = { ...place(0, 0), width: '6 m', height: '4 m' };
  for (const typed of ['0 0 6 4', '0,0,6,4', '0, 0, 6, 4'])
    assert.deepEqual(read(`add room --rect ${typed} room_name=kitchen`), {
      command: 'add_room',
      rectangle,
      values: { room_name: 'kitchen' },
    });
  // The answers first, and a flag alone for yes.
  assert.deepEqual(read('add room room_name=kitchen --attach --rect 0 0 6 4'), {
    command: 'add_room',
    values: { room_name: 'kitchen' },
    attach: true,
    rectangle,
  });
  assert.equal(read('add room --attach no').attach, false);
  const corners = [place(0, 0), place(6, 0), place(6, 4)];
  for (const typed of ['0,0 6,0 6,4', '0 0; 6 0; 6 4'])
    assert.deepEqual(read(`add room --corners ${typed} --attach`).corners, corners);
  assert.deepEqual(read('move #2 1 -0.5').by, place(1, -0.5));
  assert.deepEqual(read('move #2 1 -0.5'), read('move #2 --by 1 -0.5'));
  assert.deepEqual(read('move #2 --to 3 1').to, place(3, 1));
  assert.deepEqual(read('add column #2 --at 2 1.5 --width 40 cm --depth 0.3'), {
    command: 'add_column',
    room: 'wall',
    at: place(2, 1.5),
    width: '40 cm',
    depth: '0.3 m',
  });
  assert.equal(read('add column --wall #2 --offset 1').offset, '1 m');
  assert.deepEqual(read('resize room #2 0 0 6 4').rectangle, rectangle);
  // Not a place: as typed, for core to refuse.
  assert.equal(read('move #2 1').by, '1');
});

test('a beam is typed by its two ends, or by the wall it is on', () => {
  const [start, end] = [
    { x: '0 m', y: '2 m' },
    { x: '5 m', y: '2 m' },
  ];
  assert.deepEqual(read('add beam #2 --start 0 2 --end 5 2'), {
    command: 'add_beam',
    room: 'wall',
    start,
    end,
  });
  // The longer name wins over `add wall`, and its wall may be called one.
  const onWall = { command: 'add_wall_beam', wall: 'wall' };
  assert.deepEqual(read('add wall beam #2'), onWall);
  assert.deepEqual(read('add wall beam wall #2 --length 2'), { ...onWall, length: '2 m' });
  const moved = { command: 'move_end', element: 'wall', end: 'end' };
  assert.deepEqual(read('move end #2 end 0.5 0'), { ...moved, by: { x: '0.5 m', y: '0 m' } });
  assert.deepEqual(read('move end #2 end --to 5 2'), { ...moved, to: end });
  assert.deepEqual(read('set length #2 3 --keep end'), {
    command: 'set_length',
    element: 'wall',
    length: '3 m',
    keep: 'end',
  });
});

test('a corner is typed by a wall and its end, and how far, or where to', () => {
  const corner = { command: 'move_corner', wall: 'wall', end: 'left' };
  const by = { x: '0.5 m', y: '-1 m' };
  for (const line of ['move corner #2 left 0.5 -1', 'move corner wall #2 left --by 0.5 -1'])
    assert.deepEqual(read(line), { ...corner, by }, line);
  assert.deepEqual(read('move corner #2 left --to 5 2'), { ...corner, to: { x: '5 m', y: '2 m' } });
  // An end it doesn't have is read as one, for the refusal to say which there are.
  assert.equal(read('move corner #2 middle 1 0').end, 'middle');
  assert.equal(read('move end #2 left --by 1 0').end, 'left');
});

test('a free wall is moved as a column is, whatever is typed before its id', () => {
  assert.deepEqual(read('add free wall #2 --start 0 2 --end 5 2').command, 'add_free_wall');
  const moved = { command: 'move', element: 'inside', by: { x: '1 m', y: '0 m' } };
  for (const line of ['move #4 1 0', 'move wall #4 1 0', 'move free wall #4 --by 1 0'])
    assert.deepEqual(read(line), moved, line);
  assert.equal(read('move wall #2 1').command, 'move_wall');
  assert.deepEqual(read('remove free wall #4'), { command: 'remove', element: 'inside' });
  assert.deepEqual(read('remove wall beam #5'), { command: 'remove', element: 'beam' });
  assert.deepEqual(
    read('set wall beam #5 wall_beam_depth 300'),
    read('set #5 wall_beam_depth 300')
  );
  assert.deepEqual(read('set distance door #3 start 1'), {
    command: 'set_distance',
    element: 'door',
    from: 'start',
    length: '1 m',
  });
  assert.equal(read('remove free wall #2'), 'other_kind');
});

test('an id goes to the form or the plan by what it is of', async () => {
  assert.deepEqual(read('remove #1'), { command: 'remove_row', row: 'row' });
  assert.deepEqual(read('remove #2'), { command: 'remove', element: 'wall' });
  assert.deepEqual(read('open #2'), { command: 'open_row', row: 'wall' });
  assert.deepEqual(read('inspect fields #2'), { command: 'inspect', what: 'fields', name: 'wall' });
  // A door as the wall #2 sees it.
  assert.deepEqual(read('set distance #2:#3 left 0.5'), {
    command: 'set_distance',
    element: 'wall:door',
    from: 'left',
    length: '0.5 m',
  });
  assert.deepEqual(read('set #3 door_offset 0.5 --room #2'), {
    command: 'set',
    element: 'door',
    values: { door_offset: 0.5 },
    room: 'wall',
  });
  assert.equal(read('remove #2:#9'), 'unknown_id');
  assert.deepEqual(read('clear #2 wall_label'), {
    command: 'clear',
    element: 'wall',
    field: 'wall_label',
  });
  assert.deepEqual(read('set #2 wall_thickness 35 cm --anchor midline'), {
    command: 'set',
    element: 'wall',
    values: { wall_thickness: '35 cm' },
    anchor: 'midline',
  });
  // A field of the form's own keeps its name, and its text to the end of the line.
  const own = await reader('si', { length: 'NumericField', notes: 'TextField' });
  assert.deepEqual(own('set length 3'), { command: 'set', values: { length: 3 } });
  assert.deepEqual(own('set length #2 3'), {
    command: 'set_length',
    element: 'wall',
    length: '3 m',
  });
  assert.deepEqual(own('set notes a --anchor b').values, { notes: 'a --anchor b' });
});

test('what an id is of can be typed before it, as the answers show it', async () => {
  assert.deepEqual(read('remove door #3'), { command: 'remove', element: 'door' });
  assert.deepEqual(read('remove cracks #1'), { command: 'remove_row', row: 'row' });
  assert.deepEqual(read('remove row #1'), { command: 'remove_row', row: 'row' });
  assert.deepEqual(read('open cracks #1'), { command: 'open_row', row: 'row' });
  assert.deepEqual(read('inspect row #1'), { command: 'inspect', name: 'row' });
  assert.deepEqual(read('inspect wall #2'), { command: 'inspect', name: 'wall' });
  assert.deepEqual(read('add door --wall wall #2 --offset 1'), read('add door #2 --offset 1'));
  assert.deepEqual(read('set wall #2 wall_height 3'), read('set #2 wall_height 3'));
  assert.deepEqual(read('clear wall #2 wall_label'), read('clear #2 wall_label'));
  // Nothing is done to a wall called a door.
  for (const line of ['remove door #2', 'remove cracks #2', 'remove wall #1', 'inspect row #2'])
    assert.equal(read(line), 'other_kind', line);
  // The answer to a field of that name, as any other text.
  const own = await reader('si', { wall: 'TextField', notes: 'TextField' });
  assert.deepEqual(own('set wall #2').values, { wall: '#2' });
  assert.deepEqual(own('set notes wall #2').values, { notes: 'wall #2' });
});

test('inspect lists a kind, unless the form has a name like it', async () => {
  assert.deepEqual(read('inspect doors'), { command: 'inspect', what: 'doors' });
  assert.deepEqual(read('inspect doors #2'), { command: 'inspect', what: 'doors', name: 'wall' });
  const own = await reader('si', {}, ['doors']);
  assert.deepEqual(own('inspect doors'), { command: 'inspect', name: 'doors' });
  assert.deepEqual(own('inspect --what doors'), { command: 'inspect', what: 'doors' });
  assert.deepEqual(own('inspect plan'), { command: 'inspect', what: 'plan' });
});
