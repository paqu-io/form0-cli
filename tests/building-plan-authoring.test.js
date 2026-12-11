import test from 'node:test';
import assert from 'node:assert/strict';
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
  assert.equal(tree.elements[0].elements.length, 8);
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
