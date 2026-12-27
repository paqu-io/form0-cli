import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { setLocale } from '../src/utils/i18n.js';
import { surveyWithPlan } from './helpers/form-fill.js';

// A building plan in `form0 form fill`, from the lines typed to the record saved.

setLocale('en');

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
      'Added: floor #1 Ground floor',
      '! floor_exterior_wall_thickness is required.  floor #1 Ground floor  Exterior',
      'floor_interior_wall_thickness: none → 200 mm',
      'Added: walls #3 W1, #4 W2, #5 W3, #6 W4',
      'Added: door #7 Door 1',
      'room #2 Kitchen: width: 5 m → 5.5 m, room_area: 20 m² → 22 m², corners',
      '#3 W1  5.5 m, 300 mm, height 3 m, (0, 0) → (5.5, 0)',
      '#7 Door 1  0.9 × 2 m, 1 m from the left end of #3',
      'floor #1 Ground floor: 1 door\n  #7 Door 1  0.9 × 2 m',
      "doesn't take --face.\n      --wall, --offset, --width, --height",
      'wall_thickness        300 mm  (follows another answer)  Thickness',
      '4 walls: wall_height: 3 m → 2.7 m',
      'Removed: door #7 Door 1',
      'Undone: remove\n  Added: door #7 Door 1',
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
