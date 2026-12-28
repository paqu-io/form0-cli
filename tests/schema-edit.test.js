import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/utils/i18n.js';
import { field, schemaEditing } from './helpers/schema-editing.js';

// `schema edit` in the shell: fields by the ids of the preview, each edited as JSON in the person's
// own editor, and written at once.

await setLocale('en');

const shownWith = (key) => ({
  visible: false,
  visible_conditions: { field_id: key, operator: 'is_not_empty' },
});
const names = (fields) => fields.map(({ data_name: name }) => name);
const fields = () => [
  field('TextField', 'first'),
  field('NumericField', 'second', { max: 10 }),
  field('Section', 'part', { elements: [field('TextField', 'inner')] }),
  field('Section', 'empty', { elements: [] }),
];
const withPlan = (node_overrides) => [
  field('TextField', 'first'),
  field('BuildingPlanSection', 'drawing', { node_overrides }),
];
const planOf = ({ elements }) => elements.find(({ type }) => type === 'BuildingPlanSection');

async function editing(t, ...form) {
  const shell = await schemaEditing(...form);
  t.after(shell.dispose);
  return shell;
}

test('a field is added before, after or inside another, by its id, and written at once', async (t) => {
  const { run, id, saved, calls, opened } = await editing(t, fields());
  const named = (data_name) => ({ edits: [{ set: { data_name, label: data_name } }] });
  assert.match(
    await run(`add TextField before ${id('second')}`, named('between')),
    /Added: between/
  );
  const [offered] = await opened();
  assert.equal(JSON.parse(offered).type, 'TextField');
  assert.ok(!('key' in JSON.parse(offered)));
  await run(`add numericfield after ${id('empty')}`, named('last'));
  await run(`add TextField inside ${id('empty')}`, named('within'));
  await run(`add TextField after ${id('inner')}`, named('beside'));
  const { elements } = await saved();
  assert.deepEqual(names(elements), ['first', 'between', 'second', 'part', 'empty', 'last']);
  assert.deepEqual(names(elements[3].elements), ['inner', 'beside']);
  assert.deepEqual(names(elements[4].elements), ['within']);
  assert.ok(elements[1].key);
  assert.deepEqual(calls, { reset: 4, served: 4 });
});

test('a field is edited as JSON: what is set, what is taken out, and its name', async (t) => {
  const { run, id, saved, opened } = await editing(t, [
    ...fields(),
    field('TextField', 'why', shownWith('second')),
  ]);
  const printed = await run(`edit ${id('second')}`, {
    edits: [{ set: { data_name: 'amount', label: 'Amount' }, unset: ['max'] }],
  });
  assert.match(printed, /Updated: Amount/);
  const shown = JSON.parse((await opened())[0]);
  assert.equal(shown.max, 10);
  assert.ok(!('key' in shown));
  const { elements } = await saved();
  const [, amount] = elements;
  assert.equal(amount.data_name, 'amount');
  assert.notEqual(amount.key, 'second');
  assert.equal(elements[4].visible_conditions.field_id, amount.key);

  // What is in a section isn't offered, and stays.
  await run(`edit ${id('part')}`, { edits: [{ set: { label: 'Part one' } }] });
  assert.ok(!('elements' in JSON.parse((await opened())[0])));
  const part = (await saved()).elements[2];
  assert.equal(part.label, 'Part one');
  assert.deepEqual(names(part.elements), ['inner']);
});

test('a field is moved, but not into itself, nor into what is not empty', async (t) => {
  const { run, id, saved } = await editing(t, fields());
  assert.match(await run(`move ${id('first')} after ${id('inner')}`), /Moved: first/);
  await run(`move ${id('second')} inside ${id('empty')}`);
  const { elements } = await saved();
  assert.deepEqual(names(elements), ['part', 'empty']);
  assert.deepEqual(names(elements[0].elements), ['inner', 'first']);
  assert.deepEqual(names(elements[1].elements), ['second']);
  await run(`move ${id('empty')} before ${id('part')}`);
  assert.deepEqual(names((await saved()).elements), ['empty', 'part']);

  assert.match(await run(`move ${id('part')} after ${id('inner')}`), /own descendant/);
  assert.match(await run(`move ${id('part')} after ${id('part')}`), /relative to itself/);
  assert.match(await run(`move ${id('empty')} inside ${id('part')}`), /not empty/);
  assert.match(await run(`move ${id('empty')} inside ${id('inner')}`), /requires a Section/);
});

test('a field is removed after a yes', async (t) => {
  const { run, id, saved, asked, isUnchanged } = await editing(t, fields());
  assert.match(await run(`remove ${id('part')}`, { reply: ['n'] }), /cancelled/);
  assert.equal(await isUnchanged(), true);
  assert.match(asked[0], /Remove "part" and 1 nested element/);
  assert.match(await run(`rm ${id('part')}`, { reply: ['y'] }), /Removed: part/);
  assert.deepEqual(names((await saved()).elements), ['first', 'second', 'empty']);
});

test('what is typed wrong changes nothing', async (t) => {
  const { run, id, isUnchanged } = await editing(t, fields());
  for (const [line, said, more] of [
    ['add', /Usage: add/],
    ['add Nothing before 1', /Unknown field type: Nothing/],
    ['add TextField before x', /Invalid id: x/],
    ['add TextField before 99', /No element found with id 99/],
    ['add TextField beside 1', /Usage: add/],
    [`add TextField inside ${id('part')}`, /not empty/],
    ['edit 99', /No element found/],
    ['edit 1', /type cannot be changed/, { edits: [{ set: { type: 'NumericField' } }] }],
    ['edit 1', /must be an object/, { edits: [{ raw: '[1]' }] }],
    ['remove x', /Invalid id: x/],
    ['move 1', /Invalid id/],
    ['fly 1', /Unknown schema edit command: fly/],
  ])
    assert.match(await run(line, more), said, line);
  assert.equal(await isUnchanged(), true);
});

test('text that is not JSON is offered again as it was left', async (t) => {
  const { run, id, saved, opened, asked } = await editing(t, fields());
  const text = JSON.stringify({ ...fields()[0], key: undefined, label: 'Again' });
  await run(`edit ${id('first')}`, { edits: [{ raw: '{ oops' }, { raw: text }], reply: ['y'] });
  assert.deepEqual((await opened())[1], '{ oops');
  assert.match(asked[0], /Re-open editor/);
  assert.equal((await saved()).elements[0].label, 'Again');
});

test('questions are added to an element of the plan, edited, moved and removed there', async (t) => {
  const { run, id, saved } = await editing(t, withPlan(null));
  const named = (data_name) => ({ edits: [{ set: { data_name, label: data_name } }] });
  await run(`add TextField inside ${id('rooms')}`, named('note'));
  await run(`add NumericField inside ${id('rooms')}`, named('size'));
  await run(`add TextField before ${id('size', 'rooms')}`, named('middle'));
  await run(`edit ${id('note', 'rooms')}`, { edits: [{ set: { label: 'A note' } }] });
  await run(`move ${id('size', 'rooms')} before ${id('note', 'rooms')}`);
  await run(`remove ${id('middle', 'rooms')}`, { reply: ['y'] });
  const { rooms } = planOf(await saved()).node_overrides;
  assert.deepEqual(names(rooms.extra_elements), ['size', 'note']);
  assert.equal(rooms.extra_elements[1].label, 'A note');
});

test("the plan's own settings are edited, and its structure is not", async (t) => {
  const { run, id, saved, isUnchanged } = await editing(
    t,
    withPlan({
      floors: {
        extra_elements: [field('TextField', 'finish', { building_plan: { inherit_to: 'rooms' } })],
      },
    })
  );
  assert.match(await run(`remove ${id('rooms')}`), /cannot be removed/);
  assert.match(await run(`edit ${id('room_area', 'rooms')}`), /protected/);
  assert.match(await run(`add TextField after ${id('room_area', 'rooms')}`), /protected/);
  assert.match(await run(`move ${id('rooms')} before ${id('first')}`), /Move custom fields/);
  assert.equal(await isUnchanged(), true);

  await run(`edit ${id('floor_elevation', 'floors')}`, {
    edits: [{ set: { inherit_to: 'rooms' } }],
  });
  await run(`edit ${id('finish', 'rooms')}`, { edits: [{ set: { label: 'Finish here' } }] });
  await run(`edit ${id('rooms')}`, { edits: [{ set: { canvas: { allow_drawing: false } } }] });
  const { floors, rooms } = planOf(await saved()).node_overrides;
  assert.deepEqual(floors.system_bindings, { floor_elevation: { inherit_to: 'rooms' } });
  assert.deepEqual(rooms.property_overrides, { finish: { label: 'Finish here' } });
  assert.deepEqual(rooms.canvas, { allow_drawing: false });
});
