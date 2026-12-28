import test from 'node:test';
import assert from 'node:assert/strict';
import { stripVTControlCharacters } from 'node:util';
import {
  createSchemaAuthoringTree,
  buildSchemaAuthoringIndex,
} from '../src/utils/schema-authoring-tree.js';
import { createFieldTemplate } from '../src/utils/field-template.js';
import { formatSchemaPreviewLines } from '../src/utils/display-utils.js';

test('only the plan fields core lets an author route are system routing; the rest are protected', () => {
  // Step 6, 2 (2026-12-11): core's `routable` binding decides (a floor's, room's or wall's own
  // fields); before, the CLI protected only core's receivers and offered routing for the rest.
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan' });
  plan.key = 'plan';
  const index = buildSchemaAuthoringIndex([plan]);
  const kinds = {};
  for (const node of index.nodes)
    if (['protected', 'system'].includes(node.virtual?.kind) && node.virtual.property)
      kinds[`${node.virtual.nodeKey}.${node.virtual.property}`] = node.virtual.kind;
  const system = Object.keys(kinds).filter((name) => kinds[name] === 'system');
  assert.deepEqual(
    system.filter((name) => !name.startsWith('floors.')),
    ['rooms.room_name', 'walls.wall_label', 'walls.wall_height', 'walls.wall_thickness']
  );
  assert.equal(kinds['floors.floor_structural_clear_height'], 'system');
  for (const name of [
    'rooms.room_elevation',
    'walls.wall_plaster_outside',
    'walls.wall_ring_beam',
    'doors.door_offset',
    'doors.door_width',
    'windows.window_offset',
    'columns.column_height',
    'beams.beam_underside',
    'objects.object_name',
  ])
    assert.equal(kinds[name], 'protected', name);
});

test('the measures core shows are listed, protected; the fields it writes and hides are not', () => {
  // Step 6, 2, unit 6 (2026-12-12): a room's area and perimeter and a room's wall length are
  // written by core (role `reference`, like the ids) but shown read-only, so the tree lists them.
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan' });
  plan.key = 'plan';
  const index = buildSchemaAuthoringIndex([plan]);
  const kinds = {};
  for (const node of index.nodes)
    if (['protected', 'system'].includes(node.virtual?.kind) && node.virtual.property)
      kinds[`${node.virtual.nodeKey}.${node.virtual.property}`] = node.virtual.kind;
  for (const name of ['rooms.room_area', 'rooms.room_perimeter', 'walls.wall_face_length'])
    assert.equal(kinds[name], 'protected', name);
  for (const name of [
    'rooms.room_id',
    'rooms.room_vertices',
    'rooms.room_model',
    'walls.wall_face_model',
    'wall_sides.wall_side_model',
    'walls.wall_face_wall_label',
    'columns.column_center_x',
    'doors.door_wall_id',
  ])
    assert.equal(kinds[name], undefined, name);
});

test("wall beams have their own entry: core's fields protected, the author's own fields added there", () => {
  // Step 6, 2 (2026-12-11): core lets an author add fields to wall beams (a "Role", for one); the
  // CLI listed no wall beams entry, so they could not be added or edited from it.
  const role = createFieldTemplate('SingleChoiceField', { dataName: 'beam_role' });
  role.key = 'beam_role';
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan' });
  plan.key = 'plan';
  plan.node_overrides = { wall_beams: { extra_elements: [role] } };
  const index = buildSchemaAuthoringIndex([plan]);
  const entry = index.nodes.find(
    (node) => node.virtual?.kind === 'predefined' && node.virtual.nodeKey === 'wall_beams'
  );
  assert.ok(entry, 'a wall beams entry');
  const children = index.nodes.filter((node) => node.parent === entry);
  const system = index.nodes
    .filter((node) => node.parent === children[0])
    .map((node) => `${node.virtual.property} ${node.virtual.kind}`);
  assert.deepEqual(system, [
    'wall_beam_label protected',
    'wall_beam_offset protected',
    'wall_beam_length protected',
    'wall_beam_width protected',
    'wall_beam_depth protected',
    'wall_beam_underside protected',
  ]);
  const custom = children.find((node) => node.element === role);
  assert.ok(custom, "the author's field is in the entry");
  assert.equal(custom.parentList, plan.node_overrides.wall_beams.extra_elements);
  assert.equal(entry.virtual.customElements(), plan.node_overrides.wall_beams.extra_elements);
});

test('virtual predefined, system-routing and inherited-placement entries leave raw definitions intact', () => {
  const field = createFieldTemplate('NumericField', { dataName: 'default_rating' });
  field.key = 'default_rating';
  field.building_plan = { property: 'fire_rating', scope: 'physical_wall', inherit_to: 'walls' };
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan' });
  plan.key = 'plan';
  plan.node_overrides = { floors: { extra_elements: [field] } };
  const schema = { form: { name: 'Authoring', elements: [plan] } };
  const before = JSON.stringify(schema),
    tree = createSchemaAuthoringTree(schema.form.elements),
    index = buildSchemaAuthoringIndex(schema.form.elements);
  assert.equal(JSON.stringify(schema), before);
  assert.equal(tree.elements[0].elements.length, 9);
  assert.ok(index.nodes.some((node) => node.virtual?.kind === 'system'));
  const inherited = index.nodes.find(
    (node) => node.virtual?.kind === 'property' && node.virtual.property === 'fire_rating'
  );
  assert.ok(inherited);
  inherited.virtual.config().property_overrides = { fire_rating: { label: 'Wall fire rating' } };
  assert.equal(plan.node_overrides.walls.extra_elements, undefined);
  assert.ok(!JSON.stringify(schema).includes('bp_walls_system'));
  const lines = formatSchemaPreviewLines(schema, { showIds: true });
  assert.ok(lines.some((line) => line.includes('inherited placement')));
  assert.ok(lines.some((line) => line.includes('System fields')));
});

test("a preview without ids has a plan's questions, not the plan's own fields", () => {
  const named = (name) => ({
    ...createFieldTemplate('TextField', { dataName: name, label: name }),
    key: name,
  });
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan', label: 'Plan' });
  plan.key = 'plan';
  plan.node_overrides = {
    walls: { extra_elements: [named('damp')] },
    rooms: { canvas: { allow_drawing: false } },
  };
  const schema = { form: { name: 'Authoring', elements: [named('first'), plan] } };
  const before = JSON.stringify(schema);
  const lines = formatSchemaPreviewLines(schema).map(stripVTControlCharacters);
  assert.deepEqual(lines.slice(-4), [
    '├─ TextField first [first] (key: first)',
    '└─ BuildingPlanSection Plan [plan] (key: plan)',
    '  └─ RepeatableSection walls [predefined]',
    '    └─ TextField damp [damp] (key: damp)',
  ]);
  assert.equal(JSON.stringify(schema), before);
});
