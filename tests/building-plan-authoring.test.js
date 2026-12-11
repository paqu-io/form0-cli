import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSchemaAuthoringTree,
  buildSchemaAuthoringIndex,
} from '../src/utils/schema-authoring-tree.js';
import { createFieldTemplate } from '../src/utils/field-template.js';
import { formatSchemaPreviewLines } from '../src/utils/display-utils.js';

test("core's receiver fields are protected; its other plan fields stay system routing", () => {
  // Step 6, 2, unit 3 (2026-12-10): told apart by core's `receiver` binding, no longer by a
  // `bp_custom_` key.
  const plan = createFieldTemplate('BuildingPlanSection', { dataName: 'plan' });
  plan.key = 'plan';
  const index = buildSchemaAuthoringIndex([plan]);
  const kinds = {};
  for (const node of index.nodes)
    if (['protected', 'system'].includes(node.virtual?.kind) && node.virtual.property)
      kinds[`${node.virtual.nodeKey}.${node.virtual.property}`] = node.virtual.kind;
  assert.deepEqual(
    Object.keys(kinds).filter((name) => kinds[name] === 'protected'),
    [
      'rooms.room_elevation',
      'rooms.room_structural_clear_height',
      'walls.wall_plaster',
      'walls.wall_plaster_outside',
      'walls.wall_plaster_thickness',
      'walls.wall_plaster_thickness_outside',
      'walls.wall_ring_beam',
      'walls.wall_lintel_band',
      'walls.wall_sill_band',
    ]
  );
  assert.equal(kinds['walls.wall_height'], 'system');
  assert.equal(kinds['floors.floor_structural_clear_height'], 'system');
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
