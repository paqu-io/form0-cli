import {
  FIELD_SPECS,
  createRecordCommands,
  createFormSession,
  expandBuildingPlanSchema,
} from 'form0-core';
import { auditField } from '../fixtures/consumer-compatibility.js';

const field = (type, name, more) => auditField(FIELD_SPECS, type, name, more);
const choices = (...values) => values.map((value) => ({ value, label: `The ${value}` }));

const EVENTS = `ON('change', 'outcome', function () {
  if (CHOICEVALUE($outcome) === 'follow_up') {
    MESSAGEBOX({
      title: 'Review',
      message: 'Where?',
      buttons: [{ id: 'site', label: 'On site' }, { id: 'note', label: 'With a note' }]
    }, function (reply) {
      if (reply.cancelled) return;
      if (reply.value === 'site') { SETVALUE('route', 'site'); return; }
      MESSAGEBOX({
        title: 'Note', message: 'Which?', buttons: [{ id: 'keep', label: 'Keep it' }], input: true
      }, function (note) { if (!note.cancelled) SETVALUE('route', note.input); });
    });
  }
});
ON('change', 'visited', function () {
  ALERT('Visited', 'Thank you');
});
ON('change', 'broken', function () {
  throw new Error('no such luck');
});`;

/** A form with a field of every type a command answers, a question, an alert and a hidden section. */
export const surveySchema = () => ({
  form: {
    id: 'survey-1',
    name: 'Survey',
    events: { code: EVENTS },
    status_field: {
      type: 'StatusField',
      key: '@status',
      data_name: 'status',
      label: 'Status',
      display: 'default',
      enabled: true,
      visible: true,
      visible_conditions: null,
      read_only: false,
      read_only_conditions: null,
      default_value: 'open',
      choices: [
        { value: 'open', label: 'Open', color: '#00ff00' },
        { value: 'done', label: 'Done', color: '#0000ff' },
      ],
    },
    elements: [
      field('TextField', 'reference', { required: true, label: 'Reference' }),
      field('SingleChoiceField', 'outcome', { choices: choices('clear', 'follow_up') }),
      field('MultiChoiceField', 'areas', { choices: choices('hall', 'stores') }),
      field('NumericField', 'checked', { min: 0, max: 10, format: 'integer' }),
      field('CalculatedField', 'doubled', { calculate: '($checked || 0) * 2' }),
      field('BooleanField', 'safe'),
      field('DateField', 'visited'),
      field('TimeField', 'arrived'),
      field('TextField', 'broken'),
      field('PhotoField', 'photos'),
      field('Section', 'later', {
        label: 'Later',
        visible: false,
        visible_conditions: { field_id: 'outcome', operator: 'equal_to', value: 'follow_up' },
        elements: [
          field('TextField', 'notes', { required: true }),
          field('TextField', 'route', { read_only: true }),
        ],
      }),
    ],
  },
});

/** The same with rooms, each with its cracks; the form counts the rooms' beds. */
export const surveyWithRooms = () => {
  const schema = surveySchema();
  schema.form.elements.push(
    field('RepeatableSection', 'rooms', {
      key: 'survey_rooms',
      label: 'Rooms',
      elements: [
        field('TextField', 'room', { required: true, label: 'Room' }),
        field('NumericField', 'beds', { min: 0, format: 'integer', default_value: 1 }),
        field('SingleChoiceField', 'state', { choices: choices('good', 'bad') }),
        field('TextField', 'why', {
          required: true,
          visible: false,
          visible_conditions: { field_id: 'state', operator: 'equal_to', value: 'bad' },
        }),
        field('RepeatableSection', 'cracks', {
          label: 'Cracks',
          elements: [field('NumericField', 'width', { required: true, format: 'float' })],
        }),
      ],
    }),
    field('CalculatedField', 'all_beds', { calculate: "REPEATABLESUM($rooms, 'beds')" })
  );
  return schema;
};

/** The commands on a form just opened; `written` has what was saved, by file. */
export async function formByCommands(
  authored = surveySchema(),
  { record = null, locale = 'en' } = {}
) {
  const { schema } = expandBuildingPlanSchema(authored);
  const session = await createFormSession({ schema, record, locale });
  const written = new Map();
  const store = {
    takes: [{ name: 'to', type: 'text', description: 'A name for the record.' }],
    place: ({ to = 'record.json' }) => to,
    write: async (saved, name) => void written.set(name, saved),
  };
  const commands = createRecordCommands({ schema, session, store, locale });
  return { ...commands, session, written };
}

/** The same with a building plan, `drawing`; `more`: what its author adds to it (`node_overrides`). */
export const surveyWithPlan = (more = {}) => {
  const schema = surveyWithRooms();
  schema.form.elements.push(field('BuildingPlanSection', 'drawing', { label: 'Drawing', ...more }));
  return schema;
};

/** With a list of defects on each room of the plan, and the photos of each defect. */
export const surveyWithDefects = () => {
  const photos = field('RepeatableSection', 'shots', {
    label: 'Shots',
    elements: [field('TextField', 'shot_note')],
  });
  const defects = field('RepeatableSection', 'defects', {
    label: 'Defects',
    elements: [
      field('TextField', 'defect_note', { required: true, label: 'What is wrong' }),
      field('NumericField', 'defect_size', { min: 0, max: 10, format: 'integer' }),
      photos,
    ],
  });
  return surveyWithPlan({ node_overrides: { rooms: { extra_elements: [defects] } } });
};

export const FLOOR = Object.freeze({
  floor_name: 'ground_floor',
  floor_elevation: 0,
  floor_structural_clear_height: 3,
  floor_interior_wall_thickness: 0.2,
  floor_exterior_wall_thickness: 0.3,
});

/** `formByCommands` with a floor and a room of 5 × 4 m drawn, and nothing left to fix. */
export async function drawnForm(schema = surveyWithPlan()) {
  const form = await formByCommands(schema);
  await form.open();
  await form.run({ command: 'set', values: { reference: '1' } });
  const { id: floor } = await form.run({ command: 'add_floor', values: FLOOR });
  const rectangle = { x: 0, y: 0, width: 5, height: 4 };
  const { id: room, created } = await form.run({ command: 'add_room', rectangle });
  return { ...form, floor, room, walls: created.filter(({ kind }) => kind === 'wall') };
}
