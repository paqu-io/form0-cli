import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { completeLine } from '../src/form-fill/complete-line.js';
import { helpText } from '../src/form-fill/help-text.js';
import { createShortIds } from '../src/form-fill/short-ids.js';
import { getSupportedLocales, setLocale } from '../src/utils/i18n.js';
import { drawnForm } from './helpers/form-fill.js';

// What Tab and help say of the plan's commands.

setLocale('en');

test('Tab offers the plan’s commands, the elements shown so far, their fields and choices', async () => {
  const { session, floor, room, walls, ...commands } = await drawnForm();
  const ids = createShortIds();
  ids.short(floor, 'floor');
  ids.short(room, 'room');
  ids.short(walls[0].id, 'wall');
  const across = { room, start: { x: 0, y: 2 }, end: { x: 4, y: 2 } };
  ids.short((await commands.run({ command: 'add_beam', ...across })).id, 'beam');
  const offered = (line) => completeLine(line, commands, ids)[0];
  assert.deepEqual(offered('add '), [
    'row ',
    'floor ',
    'room ',
    'door ',
    'window ',
    'column ',
    'free ',
    'beam ',
    'wall ',
  ]);
  assert.deepEqual(offered('add wall '), ['beam ']);
  assert.deepEqual(offered('move '), ['end ', 'wall ', 'corner ', '#2 ', '#4 ']);
  assert.deepEqual(offered('move room '), ['#2 ']);
  assert.deepEqual(offered('move #2 --'), ['--by ', '--to ', '--attach ']);
  assert.deepEqual(offered('move wall '), ['#3 ']);
  assert.deepEqual(offered('move wall #3 --s'), ['--shared-wall ']);
  assert.deepEqual(offered('move wall #3 --shared-wall '), ['widen', 'move_wall']);
  assert.deepEqual(offered('add room --floor '), ['#1 ']);
  assert.deepEqual(offered('add room room_n'), ['room_name=']);
  assert.deepEqual(offered('set #'), ['#1 ', '#2 ', '#3 ', '#4 ']);
  assert.deepEqual(offered('set le'), ['length ']);
  assert.deepEqual(offered('set #3 wall_t'), ['wall_thickness ']);
  assert.deepEqual(offered('set #2 room_name k'), ['kitchen']);
  assert.deepEqual(offered('move end '), ['#4 ']);
  assert.deepEqual(offered('move end #4 '), ['start', 'end']);
  assert.deepEqual(offered('move corner '), ['#3 ']);
  assert.deepEqual(offered('move corner #3 '), ['left', 'right']);
  assert.deepEqual(offered('set length #4 3 --keep '), ['left', 'right', 'start', 'end']);
  assert.deepEqual(offered('inspect plan '), ['#1']);
  assert.deepEqual(offered('inspect dr'), ['drawing']);
  assert.deepEqual(offered('inspect do'), ['doors', 'doubled']);
  assert.deepEqual(offered('inspect walls '), ['#1', '#2']);
  assert.deepEqual(offered('inspect room '), ['#2 ']);
  assert.deepEqual(offered('set wall #3 wall_t'), ['wall_thickness ']);
  assert.deepEqual(offered('remove '), ['row ', '#1 ', '#2 ', '#3 ', '#4 ']);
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
