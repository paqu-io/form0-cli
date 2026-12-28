import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import fs from 'fs-extra';
import { describeChangedForm } from '../src/commands/interactive/ai/changed-form.js';
import { openTypedForm } from '../src/form-fill/typed-form.js';
import { changedOnOpening, leftBehind } from '../src/form-fill/left-behind.js';
import { setLocale } from '../src/utils/i18n.js';
import { shellIn } from './helpers/ai-shell.js';
import { FLOOR, surveySchema, surveyWithDefects } from './helpers/form-fill.js';
import { scriptModel } from './helpers/scripted-model.js';

// The open record goes on after the form was changed (2026-12-27), with nothing saved meanwhile.

setLocale('en');
const RECTANGLE = { x: 0, y: 0, width: 5, height: 4 };

const without = (elements, names) =>
  elements
    .filter(({ data_name: name }) => !names.includes(name))
    .map((one) => (one.elements ? { ...one, elements: without(one.elements, names) } : one));

/** The form without these questions, also those its author added to the plan. */
function changed(schema, ...names) {
  const next = structuredClone(schema);
  next.form.elements = without(next.form.elements, names);
  for (const { node_overrides: nodes } of next.form.elements)
    for (const node of Object.values(nodes ?? {}))
      if (node.extra_elements) node.extra_elements = without(node.extra_elements, names);
  return next;
}

async function filled(schema) {
  const form = await openTypedForm(structuredClone(schema));
  await form.start();
  const give = async (command) => {
    const { full } = await form.give(command);
    assert.notEqual(full.status, 'refused', JSON.stringify(full.issues));
    return full;
  };
  await give({ command: 'set', values: { reference: 'A1', checked: 2 } });
  await give({ command: 'add_floor', values: FLOOR });
  await give({ command: 'add_room', rectangle: RECTANGLE });
  const defect = { command: 'add_row', list: 'defects', element: '#2' };
  await give({ ...defect, values: { defect_note: 'damp', defect_size: 3 } });
  for (const room of ['Hall', 'Attic']) {
    await give({ command: 'add_row', list: 'rooms', values: { room } });
    await give({ command: 'save_row' });
  }
  return form;
}
async function goneFrom(before, schema) {
  const after = await openTypedForm(schema, { from: before });
  await after.start();
  return leftBehind(before.commands, after.commands);
}

test('what goes with its question: of the form, of its rows and of the plan', async () => {
  const schema = surveyWithDefects();
  const before = await filled(schema);
  assert.deepEqual(await goneFrom(before, structuredClone(schema)), []);
  // What is worked out from an answer is none.
  const fields = changed(schema, 'checked', 'doubled', 'beds', 'all_beds', 'defect_size');
  assert.deepEqual(await goneFrom(before, fields), [
    { name: 'checked', value: 2 },
    { name: 'beds', count: 2 },
    { name: 'defect_size', count: 1 },
  ]);
  // A list goes with all that is in it.
  assert.deepEqual(await goneFrom(before, changed(schema, 'rooms', 'all_beds', 'defects')), [
    { name: 'rooms', rows: 2 },
    { name: 'defects', rows: 1 },
  ]);
  assert.deepEqual(await goneFrom(before, changed(schema, 'drawing')), [
    { name: 'drawing', rows: 1 },
  ]);
});

test('of two questions with one name in the plan, the one that goes is told, once', async () => {
  const schema = surveyWithDefects();
  const { node_overrides: nodes } = schema.form.elements.at(-1);
  const [reference] = schema.form.elements;
  const note = { ...reference, data_name: 'note', key: 'note', label: 'Note', required: false };
  const extra = () => ({ extra_elements: [structuredClone(note)] });
  Object.assign(nodes, { floors: extra(), walls: extra() });
  nodes.rooms.extra_elements.push(structuredClone(note));
  const before = await filled(schema);
  for (const element of ['#1', '#2', '#3']) {
    const { full } = await before.give({ command: 'set', element, values: { note: 'seen' } });
    assert.equal(full.status, 'applied', JSON.stringify(full.issues));
  }
  for (const node of ['floors', 'walls']) {
    const next = structuredClone(schema);
    delete next.form.elements.at(-1).node_overrides[node];
    assert.deepEqual(await goneFrom(before, next), [{ name: 'note', count: 1 }]);
  }
});

test("the form's own code can change an answer as it opens again, which is told", async () => {
  const schema = surveySchema();
  const before = await openTypedForm(structuredClone(schema));
  await before.start();
  await before.run('set reference A1');
  schema.form.events.code += `\nON('edit-record', function () { SETVALUE('reference', 'B2'); });`;
  const after = await openTypedForm(schema, { from: before });
  await after.start();
  assert.deepEqual(changedOnOpening(before.commands, after.commands), [
    { name: 'reference', from: 'A1', to: 'B2' },
  ]);
});

test('/apply has the open record go on with the changed form', async (t) => {
  const schema = surveyWithDefects();
  const { shell, ai, answers, type, select, folder } = await shellIn(t, schema);
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  await scriptModel(ai.agent, [
    [
      { command: 'set', values: { reference: 'A1', checked: 2 } },
      { command: 'add_floor', values: FLOOR },
      { command: 'add_room', rectangle: RECTANGLE },
      { command: 'add_row', list: 'rooms', values: { room: 'Hall' } },
    ],
    'Done.',
  ]);
  await type('Fill it in');
  const { fillManager } = shell;
  const row = fillManager.openRows();
  assert.match(row, /^rooms #\d+$/);

  const target = path.join(folder, 'survey.schema.json');
  const propose = async (...operations) => {
    const { workspace } = ai;
    const staged = await workspace.stage({ baseRevision: workspace.getRevision(), operations });
    assert.equal(staged.staged, true, JSON.stringify(staged.diagnostics));
  };
  await type('/schema');
  await propose(
    { command: 'remove_field', field_key: 'doubled' },
    { command: 'remove_field', field_key: 'checked' }
  );
  const applied = await type(`/apply ${target}`);
  const [, said] = applied.split(/Applied AI proposal to .*\n/);
  assert.deepEqual(said.split('\n'), [
    'The open record goes on with the changed form.',
    'No longer in it, with their questions:',
    '  checked: 2',
    `${row} was open, and is in the form as it was.`,
    'Worked out again:',
    '  all_beds: 0 → 1',
    '/undo starts over: what was drawn until now stays.',
    'The conversation about it starts over.',
  ]);

  // The same record, by the same short ids, with nothing saved.
  assert.equal(fillManager.openRows(), '');
  const back = await type('/fill');
  assert.doesNotMatch(back, /goes on with/);
  assert.match(await type('/inspect reference'), /A1/);
  assert.match(await type('/inspect rooms'), new RegExp(`${row.split(' ')[1]}\\b.*Hall`));
  assert.match(await type('/inspect checked'), /checked/);
  assert.match(await type('/undo'), /othing/);
  assert.match(await type('/status'), /changes not saved/);
  const record = path.join(folder, 'record.json');
  await type(`/save --draft ${record}`);
  assert.match(await type('/status'), /no unsaved changes/);
  const { form_values: values } = await fs.readJson(record);
  assert.equal(values.reference, 'A1');
  assert.ok(!('checked' in values));

  // It is still saved in its file, and nothing is said when nothing goes.
  await type('/schema');
  await propose({ command: 'update_form', changes: { name: 'Visit' } });
  assert.match(
    await type('/apply'),
    /goes on with the changed form\.\nThe conversation about it starts over\.$/
  );
  await type('/fill');
  assert.match(await type('/status'), /Visit[\s\S]*no unsaved changes/);
  await type('/set reference B2', '/save --draft');
  assert.equal((await fs.readJson(record)).form_values.reference, 'B2');
});

test('what the form works out anew is told, with what it was', async () => {
  const schema = surveyWithDefects();
  const before = await filled(schema);
  const next = structuredClone(schema);
  next.form.elements.find(({ data_name: name }) => name === 'doubled').calculate = '$checked * 3';
  const after = await openTypedForm(next, { from: before });
  await after.start();
  assert.deepEqual((await describeChangedForm(before, after)).map(stripVTControlCharacters), [
    'The open record goes on with the changed form.',
    'Worked out again:',
    '  doubled: 4 → 6',
    '/undo starts over: what was drawn until now stays.',
  ]);
});

test('a record stays on the form as it was when the changed one cannot be opened', async (t) => {
  const { shell, schemaManager, answers, type, select } = await shellIn(t, surveySchema());
  await type('ai');
  await select();
  answers.push('y');
  await type('/fill');
  await type('/set reference A1', '/schema');
  const { form } = shell.fillManager;
  schemaManager.schema = { form: { name: 'Broken', elements: [{ type: 'NoSuchField' }] } };
  assert.match(await type('/fill'), /stays on the form as it was, since it can't go on/);
  assert.equal(shell.fillManager.form, form);
  assert.match(await type('/inspect reference'), /A1/);
});
