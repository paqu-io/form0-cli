// The plan form of the CLI preview's pointer-driven checks and the records they start from.
import assert from 'node:assert/strict';
import {
  expandBuildingPlanSchema,
  createBuildingPlanSession,
  writeBuildingPlanRecord,
  readBuildingPlanRecord,
} from 'form0-core';

export const schema = {
  form: {
    name: 'BuildingPlan canvas ownership',
    elements: [
      {
        type: 'BuildingPlanSection',
        key: 'plan',
        data_name: 'plan',
        label: 'Plan',
        description: null,
        description_mode: null,
        visible: true,
        visible_conditions: null,
        read_only: false,
        read_only_conditions: null,
        node_overrides: null,
      },
    ],
  },
};
const meta = expandBuildingPlanSchema(schema).buildingPlanMeta[0];
export const nodes = meta.repeatablesByNodeKey;
export const key = (node) => nodes[node].preferredKey;
export const name = (node, field) => nodes[node].fieldsByOriginalDataName[field].dataName;
/** The plan a record holds. */
export const planOf = (record) => readBuildingPlanRecord({ meta, record });

const floorValues = () => ({
  [name('floors', 'floor_name')]: {
    choice: [{ value: 'ground_floor', label: 'Ground Floor' }],
    other: [],
  },
  [name('floors', 'floor_elevation')]: 0,
  [name('floors', 'floor_structural_clear_height')]: 3,
  [name('floors', 'floor_interior_wall_thickness')]: 0.2,
  [name('floors', 'floor_exterior_wall_thickness')]: 0.2,
});
/** Two empty floors, the first saved with id 0, the second a sibling with id 'sibling'. */
export function seed() {
  const session = createBuildingPlanSession();
  session.apply({ type: 'create_floor', values: { floor_elevation: 0, floor_structural_clear_height: 3 } });
  session.apply({ type: 'create_floor', values: { floor_elevation: 0, floor_structural_clear_height: 3 } });
  const record = writeBuildingPlanRecord({ meta, plan: session.getSnapshot() });
  record.repeatable[key('floors')].forEach((floor, index) => {
    floor.id = index ? 'sibling' : 0;
    Object.assign(floor.values, floorValues());
    floor.custom = index ? 'sibling metadata' : 'floor metadata';
  });
  return record;
}
/**
 * The derived example on one floor (id 0): the top-left Bedroom (0..5 × 0..3) and the
 * bottom-right one (3..8 × 3.2..6.2) share W3.1 over x 3..5. `height` is the walls' default.
 */
export function sharedSeed(height = 3) {
  const session = createBuildingPlanSession();
  const floorId = session.apply({ type: 'create_floor', defaults: { wall_height: height } }).created
    .id;
  for (const rectangle of [
    { x: 0, y: 0, width: 5, height: 3 },
    { x: 3, y: 3.2, width: 5, height: 3 },
  ])
    session.apply({ type: 'create_room', floorId, rectangle });
  const record = writeBuildingPlanRecord({ meta, plan: session.getSnapshot() });
  record.repeatable[key('floors')][0].id = 0;
  Object.assign(record.repeatable[key('floors')][0].values, floorValues());
  return record;
}
/** `record` with its plan changed by `edit(apply, floor)`; each command must apply. */
export function edited(record, edit) {
  const session = createBuildingPlanSession({ snapshot: planOf(record) });
  const apply = (command) => {
    const result = session.apply(command);
    assert.equal(result.status, 'applied', JSON.stringify(result.issues));
    return result;
  };
  edit(apply, session.getSnapshot().floors[0]);
  return writeBuildingPlanRecord({ meta, record, plan: session.getSnapshot() });
}
