import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { completeLine } from '../src/form-fill/complete-line.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { typedDefinitions } from '../src/form-fill/typed-definitions.js';
import { setLocale } from '../src/utils/i18n.js';
import { drawnForm, FLOOR, surveyWithPlan } from './helpers/form-fill.js';

// `draw` in `form0 form fill`: core's drawing, with the short ids of the terminal in it.

setLocale('en');

/** What is printed for these lines, in a terminal so many characters wide. */
async function printed(lines, options = {}, columns) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-form-fill-'));
  let text = '';
  const output = new Writable({
    write(chunk, _encoding, done) {
      text += chunk;
      done();
    },
  });
  output.columns = columns;
  try {
    const schema = path.join(folder, 'form.json');
    await writeFile(schema, JSON.stringify(surveyWithPlan()));
    const input = Readable.from([lines.map((line) => `${line}\n`).join('')]);
    await formFillCommand(schema, { input, output, ...options });
  } finally {
    await rm(folder, { recursive: true });
    process.exitCode = 0;
  }
  return stripVTControlCharacters(text);
}

test('a floor, a room and a wall are drawn with their short ids', async () => {
  const text = await printed(
    [
      'add floor floor_name=ground_floor floor_elevation=0 floor_structural_clear_height=3',
      'draw',
      'add room --rect 0 0 5 4 room_name=kitchen',
      'add door #3 --offset 1',
      'draw',
      'draw room #2',
      'draw #3',
      'draw #7',
    ],
    {},
    60
  );
  const answers = text.split(/^form> /m).slice(1);
  const [, empty, , , floor, room, wall, door] = answers;
  assert.match(empty, /There is nothing to draw on this floor yet/);
  assert.match(floor, /^draw\nfloor #1 Ground floor\n\+-+D+-+#3-+\+\n/);
  assert.match(floor, /Kitchen #2/);
  assert.match(floor, /\nD doors, one character is 0\.1 m wide, one line 0\.2 m high\n/);
  assert.ok(floor.split('\n').every((line) => line.length <= 65));
  assert.match(room, /^draw room #2\nroom #2 Kitchen\n\+/);
  assert.match(wall, /^draw #3\nwall #3 W1\n\+-+#3-+\+\n/);
  assert.match(wall, /#7/);
  assert.match(door, /This command does not work on Door 1/);
});

test('a script gets the drawing with numbers, and what each is', async () => {
  const commands = [
    { command: 'add_floor', values: FLOOR },
    { command: 'add_room', rectangle: { x: 0, y: 0, width: 5, height: 4 } },
    { command: 'draw' },
  ];
  const text = await printed(
    commands.map((command) => JSON.stringify(command)),
    { jsonl: true }
  );
  const { drawing } = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .find(({ command }) => command === 'draw');
  assert.ok(drawing.text.includes('Room 1 (1)'));
  assert.deepEqual(
    drawing.marks.map(({ mark, kind }) => [mark, kind]),
    [['1', 'room'], ...['2', '3', '4', '5'].map((mark) => [mark, 'wall'])]
  );
});

test('Tab offers what can be drawn', async () => {
  const { session, floor, room, walls, ...commands } = await drawnForm();
  const definitions = typedDefinitions(commands.definitions);
  const ids = createShortIds(commands.plan.lists);
  ids.short(floor, 'floor');
  ids.short(room, 'room');
  ids.short(walls[0].id, 'wall');
  const { id } = await commands.run({ command: 'add_door', wall: walls[0].id });
  ids.short(id, 'door');
  const offered = (line) => completeLine(line, { ...commands, definitions }, ids)[0];
  assert.deepEqual(offered('dr'), ['draw ']);
  assert.deepEqual(offered('draw '), ['#1 ', '#2 ', '#3 ']);
  assert.deepEqual(offered('draw wall '), ['#3 ']);
  session.dispose();
});

test('the terminal explains the shared wall and its inherited thickness, in all four languages', async () => {
  const expectations = {
    en: [
      'Shared wall W2:',
      'Room-facing sides:',
      "wall became internal; uses the floor's interior thickness default",
    ],
    es: ['Muro compartido W2:', 'Caras hacia las habitaciones:', 'el muro pasó a ser interior'],
    fr: ['Mur partagé W2 :', 'Faces côté pièce :', 'le mur est devenu intérieur'],
    it: ['Parete condivisa W2:', 'Facce verso le stanze:', 'la parete è diventata interna'],
  };
  for (const [locale, [shared, sides, reason]] of Object.entries(expectations)) {
    await setLocale(locale);
    try {
      const text = await printed([
        'add floor floor_name=ground_floor floor_elevation="0 m" floor_structural_clear_height="3 m" floor_interior_wall_thickness="0.2 m" floor_exterior_wall_thickness="0.3 m"',
        'add room --rect 0 0 5 4 room_name=kitchen',
        'add room --rect 5 0 3 4 --attach room_name=other:store',
        'draw',
        'inspect last',
      ]);
      assert.ok(text.includes(reason), text);
      assert.equal(text.split(shared).length - 1, 1, text);
      assert.ok(text.includes(sides), text);
      assert.match(text, /#2 ↔ store #7\s*; 200 mm/);
      assert.match(text, /#4, #11/);
    } finally {
      await setLocale('en');
    }
  }
});
