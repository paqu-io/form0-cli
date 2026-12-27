import test from 'node:test';
import assert from 'node:assert/strict';
import { expandBuildingPlanSchema } from 'form0-core';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { completeLine } from '../src/form-fill/complete-line.js';
import { readFormFields } from '../src/form-fill/form-fields.js';
import { readFormPlan } from '../src/form-fill/form-plan.js';
import { helpText } from '../src/form-fill/help-text.js';
import { commandsFor } from '../src/form-fill/plan-definitions.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { readTypedLine } from '../src/form-fill/typed-line.js';
import { createPlanReader } from '../src/form-fill/typed-plan.js';
import { getSupportedLocales, setLocale } from '../src/utils/i18n.js';
import { drawnForm, surveyWithPlan } from './helpers/form-fill.js';

// The plan's commands as people type them: lengths in the form's units, places and elements.

setLocale('en');
function reader(measurementSystem, types = {}, names = Object.keys(types)) {
  const authored = surveyWithPlan();
  authored.form.measurement_system = measurementSystem;
  const { schema } = expandBuildingPlanSchema(authored);
  const plan = readFormPlan(schema, readFormFields(schema.form).plan);
  const ids = createShortIds();
  const kinds = { row: 'cracks', wall: 'wall', door: 'door' };
  Object.entries(kinds).forEach(([id, kind]) => ids.short(id, kind));
  const reading = {
    definitions: commandsFor(plan),
    typeOf: (name) => types[name],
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
const read = reader('si');

test('a bare number is in the unit the form shows, and any other is as it is written', () => {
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
  assert.deepEqual(answers('set #2 wall_thickness 300'), { wall_thickness: '300 mm' });
  assert.deepEqual(answers('set #2 wall_thickness 30 cm'), { wall_thickness: '30 cm' });
  assert.deepEqual(answers('set #2 wall_height=3 wall_label="A 1"'), {
    wall_height: '3 m',
    wall_label: 'A 1',
  });
  const imperial = reader('imperial');
  assert.equal(imperial('move wall #2 1').by, '1 ft');
  assert.deepEqual(answers('set #2 wall_thickness 8', imperial), { wall_thickness: '8 in' });
  assert.deepEqual(answers('set #1 floor_upper_number 2', imperial), { floor_upper_number: 2 });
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

test('an id goes to the form or the plan by what it is of', () => {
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
    values: { door_offset: '0.5 m' },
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
  const own = reader('si', { length: 'NumericField', notes: 'TextField' });
  assert.deepEqual(own('set length 3'), { command: 'set', values: { length: 3 } });
  assert.deepEqual(own('set length #2 3'), { command: 'set_length', wall: 'wall', length: '3 m' });
  assert.deepEqual(own('set notes a --anchor b').values, { notes: 'a --anchor b' });
});

test('what an id is of can be typed before it, as the answers show it', () => {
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
  const own = reader('si', { wall: 'TextField', notes: 'TextField' });
  assert.deepEqual(own('set wall #2').values, { wall: '#2' });
  assert.deepEqual(own('set notes wall #2').values, { notes: 'wall #2' });
});

test('inspect lists a kind, unless the form has a name like it', () => {
  assert.deepEqual(read('inspect doors'), { command: 'inspect', what: 'doors' });
  assert.deepEqual(read('inspect doors #2'), { command: 'inspect', what: 'doors', name: 'wall' });
  const own = reader('si', {}, ['doors']);
  assert.deepEqual(own('inspect doors'), { command: 'inspect', name: 'doors' });
  assert.deepEqual(own('inspect --what doors'), { command: 'inspect', what: 'doors' });
  assert.deepEqual(own('inspect plan'), { command: 'inspect', what: 'plan' });
});

test('Tab offers the plan’s commands, the elements shown so far, their fields and choices', async () => {
  const { session, floor, room, walls, ...commands } = await drawnForm();
  const ids = createShortIds();
  ids.short(floor, 'floor');
  ids.short(room, 'room');
  ids.short(walls[0].id, 'wall');
  const offered = (line) => completeLine(line, commands, ids)[0];
  assert.deepEqual(offered('add '), ['row ', 'floor ', 'room ', 'door ', 'window ', 'column ']);
  assert.deepEqual(offered('move '), ['wall ', '#2 ']);
  assert.deepEqual(offered('move room '), ['#2 ']);
  assert.deepEqual(offered('move #2 --'), ['--by ', '--to ', '--attach ']);
  assert.deepEqual(offered('move wall '), ['#3 ']);
  assert.deepEqual(offered('move wall #3 --s'), ['--shared-wall ']);
  assert.deepEqual(offered('move wall #3 --shared-wall '), ['widen', 'move_wall']);
  assert.deepEqual(offered('add room --floor '), ['#1 ']);
  assert.deepEqual(offered('add room room_n'), ['room_name=']);
  assert.deepEqual(offered('set #'), ['#1 ', '#2 ', '#3 ']);
  assert.deepEqual(offered('set le'), ['length ']);
  assert.deepEqual(offered('set #3 wall_t'), ['wall_thickness ']);
  assert.deepEqual(offered('set #2 room_name k'), ['kitchen']);
  assert.deepEqual(offered('inspect plan '), ['#1']);
  assert.deepEqual(offered('inspect dr'), ['drawing']);
  assert.deepEqual(offered('inspect do'), ['doors', 'doubled']);
  assert.deepEqual(offered('inspect walls '), ['#1', '#2']);
  assert.deepEqual(offered('inspect room '), ['#2 ']);
  assert.deepEqual(offered('set wall #3 wall_t'), ['wall_thickness ']);
  assert.deepEqual(offered('remove '), ['row ', '#1 ', '#2 ', '#3 ']);
  assert.deepEqual(offered('reset #3 wall_h'), ['wall_height']);
  session.dispose();
});

test('help has the plan’s commands and units, in every language', async () => {
  const { definitions, plan, session } = await drawnForm();
  try {
    for (const locale of getSupportedLocales()) {
      setLocale(locale);
      const text = stripVTControlCharacters(helpText(definitions, '', plan));
      assert.match(text, /move wall <wall> <by>/);
      assert.match(text, /\bmm\b/);
      for (const { name } of definitions) {
        const one = stripVTControlCharacters(helpText(definitions, name, plan));
        assert.doesNotMatch(one, /formFill\.|undefined/, `${locale} ${name}`);
      }
    }
  } finally {
    setLocale('en');
    session.dispose();
  }
});

test('a plan is drawn in the terminal, in the form’s units, and saved', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-form-fill-'));
  const at = (name) => path.join(folder, name);
  let printed = '';
  const output = new Writable({
    write(chunk, _encoding, done) {
      printed += chunk;
      done();
    },
  });
  const lines = [
    'add floor floor_name=ground_floor floor_elevation=0 floor_structural_clear_height=3',
    'inspect problems',
    'set #1 floor_interior_wall_thickness=200 floor_exterior_wall_thickness=300',
    'add room --rect 0 0 5 4 room_name=kitchen',
    'add door #3 --offset 1',
    'move wall #4 0.5',
    'inspect #2',
    'inspect fields #3',
    'inspect doors',
    'add door --face #3',
    'set #1 floor_structural_clear_height 2.7',
    'remove #7',
    'undo',
    'inspect last',
    'set #3 colour red',
    'move wall #99 1',
    'add room --rect 0 4.2 5.5 3',
    'add door #5',
    'set #13 door_offset 1',
    'set #13 door_offset 1 --room #8',
    'inspect',
    'set reference 1',
    `save ${at('a.json')}`,
  ];
  try {
    await writeFile(at('form.json'), JSON.stringify(surveyWithPlan()));
    const input = Readable.from([lines.map((line) => `${line}\n`).join('')]);
    await formFillCommand(at('form.json'), { input, output });
    const text = stripVTControlCharacters(printed);
    for (const said of [
      'New: floor #1 Ground floor',
      '! floor_exterior_wall_thickness is required.  floor #1 Ground floor  Exterior',
      'floor_interior_wall_thickness: none → 200 mm',
      'New: walls #3 W1, #4 W2, #5 W3, #6 W4',
      'New: door #7 Door 1',
      'room #2 Kitchen: width: 5 m → 5.5 m, room_area: 20 m² → 22 m², corners',
      '#3 W1  5.5 m, 300 mm, height 3 m, (0, 0) → (5.5, 0)',
      '#7 Door 1  0.9 × 2 m, 1 m from the left end of #3',
      'floor #1 Ground floor: 1 door\n  #7 Door 1  0.9 × 2 m',
      "doesn't take --face.\n      --wall, --offset, --width, --height",
      'wall_thickness        300 mm  (follows another answer)  Thickness',
      '4 walls: wall_height: 3 m → 2.7 m',
      'Removed: door #7 Door 1',
      'undo: Done',
      '! There is no field colour to set here.\n      wall_label, wall_height',
      'Nothing has been shown as #99',
      '! door_offset depends on the room it is seen from: say which room.  #2, #8',
      'door #13 Door 2: door_offset on #5',
      '  12 fields, 1 required\n',
      'drawing  0 floors, 0 rooms  Drawing',
      'drawing      1 floor, 2 rooms  Drawing',
      `Saved to ${at('a.json')}`,
    ])
      assert.ok(text.includes(said), `${said}\n\nin\n\n${text}`);
    assert.doesNotMatch(text, /NaN|undefined|\[object|formFill/);
    assert.equal(JSON.parse(await readFile(at('a.json'), 'utf8')).form_values.reference, '1');
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
