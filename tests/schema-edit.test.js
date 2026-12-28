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
  field('NumericField', 'second', { max: 10, ai: { allowCloud: false } }),
  field('Section', 'part', { elements: [field('TextField', 'inner')] }),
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
  await run(`add numericfield after ${id('part')}`, named('last'));
  await run(`add TextField inside ${id('part')}`, named('at_the_end'));
  await run(`add TextField after ${id('inner')}`, named('beside'));
  const { elements } = await saved();
  assert.deepEqual(names(elements), ['first', 'between', 'second', 'part', 'last']);
  assert.deepEqual(names(elements[3].elements), ['inner', 'beside', 'at_the_end']);
  assert.ok(elements[1].key);
  assert.deepEqual(calls, { reset: 4, served: 4 });
});

test('a field is edited as JSON: what is set, what is taken out, and its name', async (t) => {
  const { run, id, saved, opened, asked } = await editing(t, [
    ...fields(),
    field('TextField', 'why', shownWith('second')),
  ]);
  const printed = await run(`edit ${id('second')}`, {
    edits: [{ set: { data_name: 'amount', label: 'Amount', max: null }, unset: ['ai'] }],
  });
  assert.match(printed, /Updated: Amount/);
  const shown = JSON.parse((await opened())[0]);
  assert.equal(shown.max, 10);
  assert.ok(!('key' in shown));
  const { elements } = await saved();
  const [, amount] = elements;
  assert.equal(amount.data_name, 'amount');
  // Records are stored by the key. The condition goes by it too, so there is nothing to ask.
  assert.equal(amount.key, 'second');
  assert.deepEqual(asked, []);
  assert.equal(amount.max, null);
  assert.ok(!('ai' in amount));
  assert.equal(elements[3].visible_conditions.field_id, amount.key);

  // What is in a section isn't offered, and stays.
  await run(`edit ${id('part')}`, { edits: [{ set: { label: 'Part one' } }] });
  assert.ok(!('elements' in JSON.parse((await opened())[0])));
  const part = (await saved()).elements[2];
  assert.equal(part.label, 'Part one');
  assert.deepEqual(names(part.elements), ['inner']);
});

test('a field is moved, but not into itself, nor into what holds no fields', async (t) => {
  const { run, id, saved } = await editing(t, fields());
  assert.match(await run(`move ${id('first')} after ${id('inner')}`), /Moved: first/);
  await run(`move ${id('second')} inside ${id('part')}`);
  const { elements } = await saved();
  assert.deepEqual(names(elements), ['part']);
  assert.deepEqual(names(elements[0].elements), ['inner', 'first', 'second']);
  await run(`move ${id('second')} before ${id('part')}`);
  assert.deepEqual(names((await saved()).elements), ['second', 'part']);

  assert.match(await run(`move ${id('part')} after ${id('inner')}`), /own descendant/);
  assert.match(await run(`move ${id('part')} after ${id('part')}`), /relative to itself/);
  assert.match(await run(`move ${id('second')} inside ${id('inner')}`), /requires a Section/);
});

test('a field is removed after a yes', async (t) => {
  const { run, id, saved, asked, isUnchanged } = await editing(t, fields());
  assert.match(await run(`remove ${id('part')}`, { reply: ['n'] }), /cancelled/);
  assert.equal(await isUnchanged(), true);
  assert.match(asked[0], /Remove "part" and 1 nested element/);
  assert.match(await run(`rm ${id('part')}`, { reply: ['y'] }), /Removed: part/);
  assert.deepEqual(names((await saved()).elements), ['first', 'second']);
});

test('what is typed wrong changes nothing', async (t) => {
  const { run, id, isUnchanged } = await editing(t, fields());
  for (const [line, said, more] of [
    ['add', /Usage: add/],
    ['add Nothing before 1', /Unknown field type: Nothing/],
    ['add TextField before x', /Invalid id: x/],
    ['add TextField before 99', /No element found with id 99/],
    ['add TextField beside 1', /Usage: add/],
    [`add TextField inside ${id('first')}`, /requires a Section/],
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

test('a new section comes with a first field, since it can not be empty', async (t) => {
  const { run, id, saved, opened } = await editing(t, fields());
  const named = { edits: [{ set: { data_name: 'more', label: 'More' } }] };
  assert.match(await run(`add Section after ${id('part')}`, named), /Added: More/);
  assert.equal(JSON.parse((await opened())[0]).elements.length, 1);
  const { elements } = await saved();
  assert.ok(elements[3].elements[0].key);
  // Its last field stays, too.
  const last = `remove ${id(elements[3].elements[0].data_name)}`;
  assert.match(await run(last, { reply: ['y'] }), /must contain at least one element/);
});

test('an edit that brings an error is not saved, and is offered again as it was left', async (t) => {
  const { run, id, saved, opened, asked, isUnchanged, calls } = await editing(t, [
    ...fields(),
    field('CalculatedField', 'total', { calculate: '$second * 2' }),
  ]);
  const wrong = { set: { calculate: '$nowhere * 2', label: 'Total' } };
  const printed = await run(`edit ${id('total')}`, { edits: [wrong], reply: ['n'] });
  assert.match(printed, /Not saved:\n {2}• total: Field 'nowhere' does not exist/);
  assert.doesNotMatch(printed, /Updated/);
  assert.equal(await isUnchanged(), true);
  assert.deepEqual(calls, { reset: 0, served: 0 });

  const right = { set: { calculate: '$second * 3' } };
  const again = await run(`edit ${id('total')}`, { edits: [wrong, right], reply: ['y'] });
  assert.match(again, /Not saved[\s\S]*Updated: Total/);
  assert.equal(JSON.parse((await opened())[1]).calculate, '$nowhere * 2');
  assert.equal(asked.length, 2);
  const [, , , total] = (await saved()).elements;
  assert.deepEqual([total.label, total.calculate], ['Total', '$second * 3']);
});

test('a form with two errors is put right one at a time, and says what is left', async (t) => {
  const { run, id, saved } = await editing(t, [
    ...fields(),
    field('CalculatedField', 'one', { calculate: '$gone' }),
    field('CalculatedField', 'two', { calculate: '$lost' }),
  ]);
  const printed = await run(`edit ${id('one')}`, { edits: [{ set: { calculate: '$second' } }] });
  assert.match(printed, /Updated: one\n.*saved but[^\n]*\n {2}• two: Field 'lost' does not exist/);
  assert.equal((await saved()).elements[3].calculate, '$second');
});

test('a field that something reads is not removed, and nothing is asked', async (t) => {
  const { run, id, asked, isUnchanged } = await editing(
    t,
    [
      ...fields(),
      field('TextField', 'why', {
        ...shownWith('inner'),
        required_conditions: shownWith('inner').visible_conditions,
      }),
      field('CalculatedField', 'total', { calculate: '$second * 2' }),
      ...withPlan({
        rooms: { extra_elements: [field('TextField', 'hint', shownWith('second'))] },
      }).slice(1),
    ],
    { events: { code: "ON('change', 'second', function () { ALERT('Second', $second); });" } }
  );
  assert.equal(
    await run(`remove ${id('second')}`),
    [
      '❌ "second" is not removed. It is still read by:',
      '  • hint (visible_conditions)',
      '  • total (calculate)',
      "  • the form's events",
    ].join('\n')
  );
  assert.equal(
    await run(`remove ${id('part')}`),
    [
      '❌ "part" is not removed. It, or a field in it, is still read by:',
      '  • why (required_conditions, visible_conditions)',
    ].join('\n')
  );
  assert.deepEqual(asked, []);
  assert.equal(await isUnchanged(), true);
});

test('renaming a field changes the calculations and events that read it, once they are seen', async (t) => {
  const { run, id, saved, asked, isUnchanged } = await editing(
    t,
    [
      ...fields(),
      ...withPlan({
        rooms: {
          extra_elements: [field('CalculatedField', 'double', { calculate: '$second * 2' })],
        },
      }).slice(1),
    ],
    { events: { code: "ON('change', 'second', function () { ALERT('Second', $second); });" } }
  );
  const edits = [{ set: { data_name: 'amount' } }];
  const seen = [
    'Renaming "second" to "amount" also changes what reads it:',
    '  • drawing.rooms.double (calculate)',
    "  • the form's events",
  ].join('\n');
  assert.equal(await run(`edit ${id('second')}`, { edits, reply: ['n', 'n'] }), seen);
  assert.equal(await isUnchanged(), true);
  assert.deepEqual(asked, ['Save it? (y/N): ', 'Re-open editor? (y/N): ']);
  const printed = await run(`edit ${id('second')}`, { edits, reply: ['y'] });
  assert.equal(printed, `${seen}\n✅ Updated: second`);
  // Nothing reads this one.
  await run(`edit ${id('double', 'rooms')}`, { edits: [{ set: { data_name: 'twice' } }] });
  assert.equal(asked.length, 3);
  const form = await saved();
  assert.match(form.events.code, /'amount'.*\$amount/);
  const [twice] = planOf(form).node_overrides.rooms.extra_elements;
  assert.deepEqual([twice.data_name, twice.calculate], ['twice', '$amount * 2']);
});

test('a question stays on its element of the plan', async (t) => {
  const { run, id, isUnchanged } = await editing(
    t,
    withPlan({
      rooms: { extra_elements: [field('TextField', 'note')] },
      walls: { extra_elements: [field('TextField', 'damp')] },
    })
  );
  for (const line of [
    `move ${id('note', 'rooms')} after ${id('damp', 'walls')}`,
    `move ${id('note', 'rooms')} inside ${id('walls')}`,
    `move ${id('note', 'rooms')} before ${id('first')}`,
    `move ${id('first')} inside ${id('rooms')}`,
  ])
    assert.match(await run(line), /stays on its element/, line);
  assert.equal(await isUnchanged(), true);
});

test('an edit that changes nothing writes nothing', async (t) => {
  const { run, id, isUnchanged, calls } = await editing(t, [
    ...fields(),
    ...withPlan(null).slice(1),
  ]);
  for (const name of ['first', 'drawing', 'rooms'])
    assert.match(await run(`edit ${id(name)}`, { edits: [{}] }), /Nothing was changed/);
  assert.equal(await isUnchanged(), true);
  assert.deepEqual(calls, { reset: 0, served: 0 });
});

test("an entry of the plan's settings goes when it is emptied or taken out", async (t) => {
  const { run, id, saved } = await editing(
    t,
    withPlan({
      floors: {
        system_bindings: { floor_elevation: { inherit_to: 'rooms' } },
        canvas: { allow_drawing: false, allow_selection: true },
      },
    })
  );
  await run(`edit ${id('floor_elevation', 'floors')}`, { edits: [{ unset: ['inherit_to'] }] });
  await run(`edit ${id('floors')}`, { edits: [{ set: { canvas: { allow_selection: true } } }] });
  assert.deepEqual(planOf(await saved()).node_overrides, {
    floors: { canvas: { allow_selection: true } },
  });
  await run(`edit ${id('floors')}`, { edits: [{ unset: ['canvas'] }] });
  assert.equal(planOf(await saved()).node_overrides, null);
  const refused = await run(`edit ${id('floors')}`, { edits: [{ set: { extra_elements: [] } }] });
  assert.match(refused, /Not saved/);
});

test('a plan that does not open is edited as a whole, to put it right', async (t) => {
  const { required: _required, ...incomplete } = field('TextField', 'note');
  const { run, id, saved } = await editing(
    t,
    withPlan({ rooms: { extra_elements: [incomplete, field('TextField', 'note')] } })
  );
  await run('preview');
  const edits = [
    { set: { node_overrides: { rooms: { extra_elements: [field('TextField', 'note')] } } } },
  ];
  assert.match(await run(`edit ${id('drawing')}`, { edits }), /Updated: drawing/);
  assert.equal(planOf(await saved()).node_overrides.rooms.extra_elements.length, 1);
  assert.ok(id('note', 'rooms'));
});

test('an old name that the events keep as a text is said before it is saved, and once', async (t) => {
  const { run, id, saved } = await editing(t, fields(), {
    events: {
      code: "ON('change', 'first', function () { const to = 'second'; SETVALUE(to, 1); });",
    },
  });
  const edits = [{ set: { data_name: 'amount' } }];
  const printed = await run(`edit ${id('second')}`, { edits, reply: ['y'] });
  assert.match(printed, /events still have "second" as a text.*\n.*Updated: second$/);
  assert.equal((await saved()).elements[1].data_name, 'amount');
});

test('a new field is offered with a name that is free', async (t) => {
  const { run, id, saved, opened } = await editing(t, [
    ...fields(),
    ...withPlan({ rooms: { extra_elements: [field('TextField', 'new_text_2')] } }).slice(1),
  ]);
  const offered = [];
  for (const type of ['TextField', 'TextField', 'Section']) {
    await run(`add ${type} after ${id('first')}`, { edits: [{}] });
    offered.push(JSON.parse((await opened())[0]).data_name);
  }
  assert.deepEqual(offered, ['new_text', 'new_text_3', 'new_section']);
  const { elements } = await saved();
  assert.deepEqual(names(elements.slice(0, 4)), ['first', 'new_section', 'new_text_3', 'new_text']);
  assert.deepEqual(names(elements[1].elements), ['new_text_4']);
});
