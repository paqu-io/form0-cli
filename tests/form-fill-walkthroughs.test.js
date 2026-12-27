import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { setLocale } from '../src/utils/i18n.js';
import { auditField } from './fixtures/consumer-compatibility.js';
import { FIELD_SPECS } from 'form0-core';
import { FLOOR } from './helpers/form-fill.js';
import { formFixture, inFolder, startScript } from './helpers/json-lines.js';

// The prototype's walkthroughs of a form (2026-12-26), as a script does them: it knows the form's
// field names, and takes every id from an answer. Those of a plan: `form-fill-walkthroughs-plan`.

setLocale('en');
const buildingCondition = await formFixture('building-condition');
const nature = await formFixture('nature-observation');

const isThere = (file) =>
  access(file).then(
    () => true,
    () => false
  );
const set = (values) => ({ command: 'set', values });
const inspect = (name) => ({ command: 'inspect', name });
const missing = ({ issues }) => issues.map(({ code, field }) => [code, field]);
const choiceOf = ({ question }, label) => question.choices.find((one) => one.label === label).id;

test('a survey: its question, a plan of two rooms with a door between them, saved and reopened', () =>
  inFolder(buildingCondition, async (at) => {
    const script = await startScript(at('form.json'));
    const { ask } = script;
    const lists = script.opened.overview.parts.map(({ section, list, plan }) => [
      section ?? list ?? plan,
    ]);
    assert.deepEqual(lists.flat(), ['survey_details', 'findings', 'survey_plan']);
    assert.equal((await ask(inspect('follow_up_notes'))).field.hidden, true);
    await ask(set({ survey_reference: '0012', survey_areas: ['hall', 'stores'] }));
    await ask(set({ rooms_checked: 2 }));
    const { changed } = await ask(set({ rooms_remaining: 1 }));
    assert.deepEqual(changed[0].what.at(-1), { field: 'rooms_total', from: 2, to: 3 });

    const asked = await ask(set({ survey_outcome: 'follow_up' }));
    assert.equal(asked.question.title, 'Follow-up review');
    const choice = choiceOf(asked, 'Review at the office');
    const answered = await ask({ command: 'answer', question: asked.question.id, choice });
    assert.equal('question' in answered, false);
    const { field } = await ask(inspect('review_route'));
    assert.deepEqual([field.value, field.readOnly], ['office', true]);
    const save = { command: 'save', to: at('record.json') };
    assert.deepEqual(missing(await ask(save)), [['required', 'follow_up_notes']]);
    assert.equal(await isThere(save.to), false);
    await ask(set({ follow_up_notes: 'Check the  north wall' }));

    await ask({ command: 'add_floor', values: FLOOR });
    await ask({ command: 'add_room', rectangle: { x: 0, y: 0, width: 6, height: 4 } });
    const { created } = await ask({
      command: 'add_room',
      rectangle: { x: 1, y: 4.2, width: 3, height: 3 },
    });
    const { id: room } = created.find(({ kind }) => kind === 'room');
    const { walls } = (await ask(inspect(room))).element;
    const shared = walls.find(({ sharedWith }) => sharedWith.length);
    assert.equal(shared.length, 3);
    const [door] = (await ask({ command: 'add_door', wall: shared.id })).created;
    assert.equal((await ask(save)).saved, save.to);
    assert.equal((await script.end({ command: 'exit' })).code, 0);

    const again = await startScript(at('form.json'), { open: save.to });
    assert.equal(again.opened.problems, 0);
    assert.equal((await again.ask(inspect('survey_reference'))).field.value, '0012');
    const { field: notes } = await again.ask(inspect('follow_up_notes'));
    assert.equal(notes.value, 'Check the  north wall');
    assert.equal((await again.ask(inspect(room))).element.doors[0].id, door.id);
    assert.equal((await again.end()).last.unsavedChanges, false);
  }));

test('a question asks for a text, or is closed; a cleared answer hides what followed from it', () =>
  inFolder(buildingCondition, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    const toNote = async () => {
      const asked = await ask(set({ survey_outcome: 'follow_up' }));
      const choice = choiceOf(asked, 'Review at the office with a note');
      const note = await ask({ command: 'answer', choice });
      assert.deepEqual([note.question.title, note.question.input], ['Office review note', true]);
      return note;
    };
    const [{ id: choice }] = (await toNote()).question.choices;
    assert.equal((await ask({ command: 'answer', choice })).issues[0].code, 'missing_text');
    await ask({ command: 'answer', choice, text: 'Check the  west wall' });
    assert.equal((await ask(inspect('review_note'))).field.value, 'Check the  west wall');

    const { hidden } = await ask({ command: 'clear', field: 'survey_outcome' });
    assert(hidden.some(({ field }) => field === 'follow_up_notes'));
    await toNote();
    const closed = await ask({ command: 'answer', choice: 'cancel' });
    assert.equal('question' in closed, false);
    await end();
  }));

test('a finding with a measurement in it: saved only when complete, and as it was when cancelled', () =>
  inFolder(buildingCondition, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    const { row: finding } = await ask({ command: 'add_row', list: 'findings' });
    const blocked = await ask({ command: 'save_row' });
    assert.deepEqual([blocked.status, blocked.row.id], ['refused', finding.id]);
    assert(missing(blocked).some(([, field]) => field === 'finding_title'));
    await ask(set({ finding_title: 'Damp patch', finding_count: 2 }));
    assert.equal((await ask({ command: 'save_row' })).closed.saved, true);

    const open = { command: 'open_row', row: finding.id };
    const count = async () =>
      (await ask(inspect('findings'))).rows.rows.find(({ id }) => id === finding.id).answers
        .finding_count;
    await ask(open);
    await ask(set({ finding_count: 5 }));
    await ask({ command: 'cancel_row' });
    assert.equal(await count(), 2);

    await ask(open);
    const { row: measurement } = await ask({ command: 'add_row', list: 'measurements' });
    assert.deepEqual(missing(await ask({ command: 'save_row' })), [
      ['required', 'measurement_location'],
      ['required', 'measurement_width_mm'],
    ]);
    await ask(set({ measurement_location: 'North wall', measurement_width_mm: 25.5 }));
    // Back in the finding, which is still open.
    assert.equal((await ask({ command: 'save_row' })).row.id, finding.id);
    const measured = async () =>
      (await ask(inspect('measurements'))).rows.rows.map(({ id, answers }) => [
        id,
        answers.measurement_width_mm,
      ]);
    assert.deepEqual(await measured(), [[measurement.id, 25.5]]);
    assert.equal('row' in (await ask({ command: 'save_row' })), false);

    await ask(open);
    await ask({ command: 'remove_row', row: measurement.id });
    assert.deepEqual(await measured(), []);
    await ask({ command: 'cancel_row' });
    assert.deepEqual(await measured(), [[measurement.id, 25.5]]);
    const { removed } = await ask({ command: 'remove_row', row: finding.id });
    assert.equal(removed[0].id, finding.id);
    await end();
  }));

test('a number out of its limits is kept, and stops the save until it is right', () =>
  inFolder(buildingCondition, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    await ask(set({ survey_reference: '0012', survey_outcome: 'clear' }));
    const { status, issues, problems } = await ask(set({ rooms_checked: -1 }));
    assert.deepEqual([status, issues[0].code, problems], ['applied', 'too_low', 1]);
    const save = { command: 'save', to: at('count.json') };
    assert.deepEqual(missing(await ask(save)), [['too_low', 'rooms_checked']]);
    assert.equal(await isThere(save.to), false);
    await ask(set({ rooms_checked: 2 }));
    assert.equal((await ask(save)).saved, save.to);
    assert.equal((await end()).code, 0);
  }));

/** The nature form's own journey: its alert, and the notes it then requires. */
async function describeBird(ask) {
  assert.equal((await ask(inspect('identification_notes'))).field.hidden, true);
  await ask(set({ observed_on: '2026-12-26', location_description: 'Test garden' }));
  await ask(set({ organism_group: 'bird' }));
  const alerted = await ask(set({ identification_confidence: 'uncertain' }));
  assert.equal(alerted.notices[0].title, 'Identification notes');
  assert.deepEqual(alerted.shown, [{ field: 'identification_notes', required: true }]);
}
const NOTES = 'The bird was only briefly visible';

test('an ordinary form: what an answer makes required stops the save, and is there when reopened', () =>
  inFolder(nature, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    await describeBird(ask);
    const save = { command: 'save', to: at('nature.json') };
    assert.deepEqual(missing(await ask(save)), [['required', 'identification_notes']]);
    assert.equal(await isThere(save.to), false);
    await ask(set({ identification_notes: NOTES }));
    assert.equal((await ask(save)).saved, save.to);
    await end();
    const again = await startScript(at('form.json'), { open: save.to });
    assert.equal((await again.ask(inspect('identification_notes'))).field.value, NOTES);
    await again.end();
  }));

test('a form and its plan are saved together, whichever was filled in first', () => {
  const plan = auditField(FIELD_SPECS, 'BuildingPlanSection', 'plan', { label: 'Plan' });
  const mixed = { form: { ...nature.form, elements: [...nature.form.elements, plan] } };
  return inFolder(mixed, async (at) => {
    const { ask, end } = await startScript(at('form.json'));
    await describeBird(ask);
    const { id: floor } = await ask({ command: 'add_floor', values: FLOOR });
    await ask({ command: 'add_room', rectangle: { x: 0, y: 0, width: 5, height: 3 } });
    await ask(set({ identification_notes: NOTES }));
    const save = { command: 'save', to: at('mixed.json') };
    assert.equal((await ask(save)).saved, save.to);
    await end();
    const again = await startScript(at('form.json'), { open: save.to });
    assert.equal((await again.ask(inspect('identification_notes'))).field.value, NOTES);
    const { floors } = await again.ask({ command: 'inspect', what: 'floors' });
    assert.deepEqual([floors[0].id, floors[0].roomCount], [floor, 1]);
    await again.end();
  });
});
