import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { formFillCommand } from '../src/commands/form-fill.js';
import { completeLine } from '../src/form-fill/complete-line.js';
import { helpText } from '../src/form-fill/help-text.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { typedDefinitions } from '../src/form-fill/typed-definitions.js';
import { getSupportedLocales, setLocale } from '../src/utils/i18n.js';
import { drawnForm, surveyWithDefects } from './helpers/form-fill.js';

// Lists that a form's author added to the rooms of its plan, in the terminal: a row is there as soon
// as it is added, and has a short id like all that is drawn.

setLocale('en');

/** What the terminal says to these lines, typed one after the other. */
async function conversation(lines, folder) {
  let printed = '';
  const output = new Writable({
    write(chunk, _encoding, done) {
      printed += chunk;
      done();
    },
  });
  const schema = path.join(folder, 'form.json');
  await writeFile(schema, JSON.stringify(surveyWithDefects()));
  const input = Readable.from([lines.map((line) => `${line}\n`).join('')]);
  await formFillCommand(schema, { input, output });
  const answers = stripVTControlCharacters(printed).split(/^.*> /m).slice(1);
  return (typed) => {
    const answer = answers.find((one) => one.startsWith(`${typed}\n`));
    assert.ok(answer, `${typed} has no answer`);
    return answer.slice(typed.length + 1);
  };
}

test('a row of a room is added, answered, read, removed and saved in the terminal', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-form-fill-'));
  const record = path.join(folder, 'record.json');
  try {
    const answerTo = await conversation(
      [
        'set reference 1',
        'add floor floor_name=ground_floor floor_elevation=0 floor_structural_clear_height=3 floor_interior_wall_thickness=200 floor_exterior_wall_thickness=300',
        'add room --rect 0 0 5 4',
        'add row defects #2 defect_note="Crack in the wall" defect_size=3',
        'add row defects room #2',
        'inspect problems',
        'inspect defects',
        'set #8 defect_note Damp at the sill',
        'set defects #8 defect_size 4',
        'add row shots #7 shot_note=North',
        'inspect #2',
        'inspect #9',
        'inspect fields #8',
        'inspect plan',
        'remove #9',
        'undo',
        'redo',
        'remove row #8',
        'remove room #7',
        'open #7',
        'add row defects',
        'add row rooms #2 room=Hall',
        `save ${record}`,
        'remove #2',
      ],
      folder
    );
    const says = (typed, ...told) => {
      const answer = answerTo(typed);
      for (const said of told) assert.ok(answer.includes(said), `${said}\n not in \n${answer}`);
    };
    says(
      'add row defects #2 defect_note="Crack in the wall" defect_size=3',
      'Added: defects #7\n  Ready to save'
    );
    says('add row defects room #2', 'Added: defects #8\n  1 thing to fix');
    says('inspect problems', '! defect_note is required.  defects #8  What is wrong');
    says('inspect defects', 'Defects defects\n    #2 / #7  Crack in the wall, 3\n    #2 / #8');
    says('set #8 defect_note Damp at the sill', '#8 defect_note: none → Damp at the sill');
    says('set defects #8 defect_size 4', '#8 defect_size: none → 4');
    says('add row shots #7 shot_note=North', 'Added: shots #9');
    says(
      'inspect #2',
      'room #2 Room 1',
      '  Defects defects\n    #7  Crack in the wall, 3\n    #8  Damp at the sill, 4\n'
    );
    says('inspect #9', 'shots #9  on #7, North');
    says('inspect fields #8', 'defect_note  Damp at the sill', 'defect_size  4');
    says('inspect plan', '  rows\n    #7  defects, on #2, Crack', '    #9  shots, on #7, North');
    says('remove #9', 'Removed: shots #9  (North)\n');
    // A row and an answer have no undo; they go and come back with the room they are in.
    says(
      'undo',
      'Undone: add room\n  Removed: room #2',
      'Removed: defects #7  (Crack in the wall, 3)'
    );
    says('redo', 'Redone: add room\n  Added: room #2', 'Added: defects #7');
    says('remove row #8', 'Removed: defects #8  (Damp at the sill, 4)');
    says('remove room #7', '! #7 is something else: defects.');
    says('open #7', 'This row is in the building plan');
    says('add row defects', 'This command needs element.');
    // One of the form's own lists is on no element.
    says('add row rooms #2 room=Hall', '! rooms is a list of the form: leave out #2.');
    says(`save ${record}`, 'Saved to');
    assert.match(await readFile(record, 'utf8'), /Crack in the wall/);
  } finally {
    await rm(folder, { recursive: true });
  }
});

test('Tab and help know those lists, and which elements have them', async () => {
  const { session, room, walls, ...commands } = await drawnForm(surveyWithDefects());
  const definitions = typedDefinitions(commands.definitions);
  const ids = createShortIds(commands.plan.lists);
  ids.short(room, 'room');
  ids.short(walls[0].id, 'wall');
  const { id } = await commands.run({ command: 'add_row', list: 'defects', element: room });
  ids.row({ id, list: 'defects' });
  const offered = (line) => completeLine(line, { ...commands, definitions }, ids)[0];
  assert.deepEqual(offered('add row '), ['rooms ', 'defects ', 'shots ']);
  assert.deepEqual(offered('add row defects '), ['#1 ']);
  assert.deepEqual(offered('add row shots '), ['#3 ']);
  assert.deepEqual(offered('add row defects #1 '), ['defect_note=', 'defect_size=']);
  assert.deepEqual(offered('add row rooms '), ['room=', 'beds=', 'state=', 'why=']);
  assert.deepEqual(offered('set #3 defect_'), ['defect_note ', 'defect_size ']);
  assert.deepEqual(offered('set defects '), ['#3 ']);
  assert.deepEqual(offered('remove defects '), ['#3 ']);
  assert.deepEqual(offered('inspect def'), ['defects']);
  assert.ok(offered('remove ').includes('#3 '));
  session.dispose();

  const told = getSupportedLocales().map((locale) => {
    setLocale(locale);
    return stripVTControlCharacters(helpText(definitions, 'add row', commands.plan));
  });
  setLocale('en');
  assert.ok(told.every((text) => text.startsWith('add row <list> [<element>] [<')));
  assert.equal(new Set(told).size, told.length);
});

test('a row of the form inside another is no element of the plan', async () => {
  const ids = createShortIds(new Map([['defects', {}]]));
  ids.row({ id: 'a', list: 'rooms' });
  ids.row({ id: 'b', list: 'defects' });
  assert.deepEqual(
    [ids.ofKinds(), ids.kindOf('#1'), ids.kindOf('#2')],
    [['#2'], undefined, 'defects']
  );
});
