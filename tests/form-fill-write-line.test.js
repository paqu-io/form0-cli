import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { openTypedForm } from '../src/form-fill/typed-form.js';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR, surveyWithDefects } from './helpers/form-fill.js';

// An AI's command shown as a person would type it (2026-12-27).

setLocale('en');

test('a command given as data is written as the line that does the same', async () => {
  const form = await openTypedForm(surveyWithDefects());
  await form.start();
  const said = [];
  const give = async (command) => {
    const { answer } = await form.give(command);
    assert.notEqual(answer.status, 'refused', JSON.stringify([command, answer.issues]));
    said.push(form.lineOf(command));
    return answer;
  };
  await give({ command: 'set', values: { reference: 'A "1" b', checked: 2 } });
  await give({ command: 'set', values: { areas: ['hall', { other: 'The cellar' }] } });
  await give({ command: 'clear', field: 'checked' });
  const { id: floor } = await give({ command: 'add_floor', values: FLOOR });
  const room = await give({
    command: 'add_room',
    rectangle: { x: 0, y: 0, width: 5, height: 4 },
  });
  const wall = room.created.find(({ kind }) => kind === 'wall').id;
  await give({ command: 'set', element: wall, values: { wall_thickness: 0.3 } });
  await give({
    command: 'add_room',
    rectangle: { x: 5.3, y: 0, width: 3, height: 4 },
    attach: true,
  });
  await give({
    command: 'add_row',
    list: 'defects',
    element: room.id,
    values: { defect_note: 'a b' },
  });
  await give({ command: 'inspect', what: 'rooms' });
  await give({ command: 'inspect', name: 'rooms' });
  await give({ command: 'inspect', what: 'plan', name: floor });
  await give({ command: 'add_row', list: 'rooms' });
  assert.deepEqual(said, [
    'set reference="A \\"1\\" b" checked=2',
    'set areas="hall,other:The cellar"',
    'clear checked',
    'add floor floor_name=ground_floor floor_elevation=0 floor_structural_clear_height=3 floor_interior_wall_thickness=0.2m floor_exterior_wall_thickness=0.3m',
    'add room --rectangle 0 0 5 4',
    `set ${wall} wall_thickness=0.3m`,
    'add room --rectangle 5.3 0 3 4 --attach',
    `add row defects ${room.id} defect_note="a b"`,
    'inspect --what rooms',
    'inspect rooms',
    `inspect plan ${floor}`,
    'add row rooms',
  ]);

  // Typed on the same form, they leave the same answers.
  const typed = await openTypedForm(surveyWithDefects());
  await typed.start();
  for (const line of said)
    assert.doesNotMatch(
      stripVTControlCharacters(await typed.run(line)),
      /Nothing was done|no place/
    );
  assert.equal(typed.openRows(), form.openRows());
  const read = async (one) => (await one.give({ command: 'inspect', what: 'plan' })).answer.plan;
  assert.deepEqual(await read(typed), await read(form));
  typed.dispose();
  form.dispose();
});

test('a command that is none is shown as it came', async () => {
  const form = await openTypedForm(surveyWithDefects());
  await form.start();
  assert.equal(form.lineOf({ command: 'fly', to: 2 }), '{"command":"fly","to":2}');
  const { answer } = await form.give({ command: 'remove_row', row: '#99' });
  assert.equal(answer.status, 'refused');
  assert.equal(answer.issues[0].code, 'unknown_id');
  form.dispose();
});
