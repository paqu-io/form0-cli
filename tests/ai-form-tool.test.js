import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import { formQuestions } from '../src/ai/form-questions.js';
import { createFormTool } from '../src/ai/form-tool.js';
import { openTypedForm } from '../src/form-fill/typed-form.js';
import { setLocale } from '../src/utils/i18n.js';
import { FLOOR, surveySchema, surveyWithDefects, surveyWithRooms } from './helpers/form-fill.js';

// The tool an AI fills in a form with (2026-12-27).

setLocale('en');
const UUID = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/;

/** The tool on a form; `replies`: what the person answers, one after the other. */
async function toolOn(schema, { replies = [], lets = true } = {}) {
  const form = await openTypedForm(schema);
  await form.start();
  const asked = [];
  const shown = [];
  const tool = createFormTool({
    form,
    ask: async ({ message }) => {
      asked.push(message);
      return replies.shift();
    },
    confirm: async (row) => {
      asked.push(row);
      return lets;
    },
    show: ({ line, text }) => shown.push([line, stripVTControlCharacters(text)]),
  });
  const call = async (command) => {
    const { content, isError } = await tool.execute('1', command);
    assert.doesNotMatch(content[0].text, UUID, 'an id that the terminal does not show');
    return { ...JSON.parse(content[0].text), isError };
  };
  return { form, tool, call, asked, shown };
}

test('a command is carried out, answered in short and shown as if typed', async () => {
  const { form, call, shown } = await toolOn(surveyWithRooms());
  const answer = await call({ command: 'set', values: { reference: 'A1' } });
  assert.deepEqual(answer, {
    command: 'set',
    status: 'applied',
    problems: 0,
    changed: [{ kind: 'form', what: [{ field: 'reference', from: null, to: 'A1' }] }],
    isError: false,
  });
  assert.equal(shown[0][0], 'set reference=A1');
  assert.match(shown[0][1], /reference: none → A1/);

  const added = await call({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
  assert.deepEqual(added.row, { id: '#1', list: 'rooms' });
  assert.equal(form.openRows(), 'rooms #1');
  assert.equal((await call({ command: 'save_row' })).closed.id, '#1');
  const refused = await call({ command: 'set', values: { nowhere: 1 } });
  assert.equal(refused.isError, true);
  form.dispose();
});

test('a name in the place of an id gets no number', async () => {
  const { form, call } = await toolOn(surveyWithDefects());
  await call({ command: 'add_floor', values: FLOOR });
  const wrong = await call({ command: 'set', element: 'findings', values: { room_name: 'hall' } });
  assert.equal(wrong.isError, true);
  assert.doesNotMatch(JSON.stringify(wrong), /#\d/);
  assert.equal(form.ids.has('findings'), false);
  form.dispose();
});

test('saving, answering, undo and redo are refused, whatever the model sends', async () => {
  const { form, tool, call } = await toolOn(surveySchema());
  await call({ command: 'set', values: { reference: 'A1' } });
  for (const command of ['save', 'answer', 'undo', 'redo']) {
    const answer = await call({ command, choice: 'site', to: '/tmp/never.json' });
    assert.equal(answer.status, 'refused');
    assert.equal(answer.issues[0].code, 'persons_only');
    assert.equal(answer.isError, true);
    assert.ok(!JSON.stringify(tool.parameters).includes(`"${command}"`));
  }
  assert.equal(form.commands.hasUnsavedChanges(), true);
  form.dispose();
});

test('a question of the form goes to the person, and the AI gets what it led to', async () => {
  const replies = [{ choice: 'note' }, { choice: 'keep', text: 'by the door' }];
  const { form, call, asked, shown } = await toolOn(surveySchema(), { replies });
  const { steps } = await call({ command: 'set', values: { outcome: 'follow_up' } });
  assert.deepEqual(asked, ['Where?', 'Which?']);
  assert.deepEqual(
    steps.map(({ status }) => status),
    ['needs_answer', 'needs_answer', 'applied']
  );
  assert.deepEqual(steps[1].asked, { title: 'Review', message: 'Where?' });
  assert.deepEqual(steps[2].changed[0].what, [{ field: 'route', from: null, to: 'by the door' }]);
  assert.deepEqual(
    shown.map(([line]) => line),
    ['set outcome=follow_up', null, null]
  );
  form.dispose();
});

test('a question left open is put to the person before the next command, not before reading', async () => {
  const { form, call, asked } = await toolOn(surveySchema(), { replies: [{ choice: 'site' }] });
  await form.run('set outcome follow_up');
  assert.equal((await call({ command: 'inspect', name: 'reference' })).status, 'unchanged');
  assert.deepEqual(asked, []);
  const { steps } = await call({ command: 'set', values: { reference: 'A1' } });
  assert.deepEqual(asked, ['Where?']);
  assert.deepEqual(
    steps.map(({ command }) => command),
    ['answer', 'set']
  );
  form.dispose();
});

test('a row goes only if the person lets it; what is drawn goes without asking', async () => {
  for (const lets of [false, true]) {
    const { form, call, asked } = await toolOn(surveyWithDefects(), { lets });
    await call({ command: 'add_row', list: 'rooms', values: { room: 'Hall' } });
    const { closed } = await call({ command: 'save_row' });
    await call({ command: 'add_floor', values: FLOOR });
    const rectangle = { x: 0, y: 0, width: 5, height: 4 };
    const { id: room } = await call({ command: 'add_room', rectangle });
    const values = { defect_note: 'damp' };
    const { id: defect } = await call({
      command: 'add_row',
      list: 'defects',
      element: room,
      values,
    });

    const status = lets ? 'applied' : 'refused';
    assert.equal((await call({ command: 'remove_row', row: closed.id })).status, status);
    assert.equal((await call({ command: 'remove', element: defect })).status, status);
    assert.deepEqual(asked, [
      { id: closed.id, list: 'rooms' },
      { id: defect, list: 'defects' },
    ]);
    assert.equal((await call({ command: 'remove', element: room })).status, 'applied');
    assert.equal(asked.length, 2);
    form.dispose();
  }
});

test('no answer of the plan has an id that the terminal does not show', async () => {
  const { form, call } = await toolOn(surveyWithDefects());
  await call({ command: 'add_floor', values: FLOOR });
  const rectangle = { x: 0, y: 0, width: 5, height: 4 };
  const room = await call({ command: 'add_room', rectangle });
  await call({ command: 'add_room', rectangle: { ...rectangle, x: 5.2 }, attach: true });
  const walls = room.created.filter(({ kind }) => kind === 'wall').map(({ id }) => id);
  const door = await call({ command: 'add_door', wall: walls[0], offset: 1 });
  assert.match(door.id, /^#\d+$/);
  await call({ command: 'add_window', wall: walls[1], offset: 1 });
  await call({ command: 'add_column', room: room.id, at: { x: 2, y: 2 } });
  for (const what of ['outline', 'problems', 'last', 'plan', 'floors', 'rooms', 'walls', 'doors'])
    assert.equal((await call({ command: 'inspect', what })).status, 'unchanged');
  const { plan } = await call({ command: 'inspect', what: 'plan' });
  assert.ok(plan.doors[0].sides.every(({ wall }) => /^#\d+$/.test(wall)));
  assert.equal((await call({ command: 'move_wall', wall: walls[1], by: 0.2 })).status, 'applied');
  assert.equal((await call({ command: 'remove', element: door.id })).status, 'applied');
  form.dispose();
});

test('the questions have every field with what it takes, and no answer', async () => {
  const schema = surveyWithDefects();
  schema.form.elements[0].ai = { instructions: ['As on the door'], allowCloud: true };
  const form = await openTypedForm(schema);
  await form.start();
  await form.run('set reference SECRET');
  const questions = await formQuestions(form.commands);
  assert.doesNotMatch(JSON.stringify(questions), /SECRET|allowCloud/);
  const one = (name) => questions.fields.find(({ field }) => field === name);
  assert.deepEqual(one('reference').ai, { instructions: ['As on the door'] });
  assert.deepEqual(one('notes'), {
    field: 'notes',
    label: 'notes',
    type: 'TextField',
    section: 'later',
    required: true,
  });
  assert.equal(one('width').list, 'cracks');
  assert.deepEqual(
    one('state').choices.map(({ value }) => value),
    ['good', 'bad']
  );
  const { plan } = questions;
  assert.equal(plan.fields.wall.find(({ field }) => field === 'wall_thickness').unit, 'm');
  assert.deepEqual(
    plan.lists.map(({ name, on }) => [name, on]),
    [
      ['defects', ['room']],
      ['shots', ['defects']],
    ]
  );
  form.dispose();
});
