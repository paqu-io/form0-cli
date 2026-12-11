import {
  expandBuildingPlanSchema,
  createBuildingPlanSession,
  writeBuildingPlanRecord,
} from 'form0-core';
export function fixture(nodeOverrides = null) {
  const expanded = expandBuildingPlanSchema({
    form: {
      name: 'Shared wall editor',
      elements: [
        {
          type: 'BuildingPlanSection',
          key: 'plan',
          data_name: 'plan',
          label: 'Plan',
          description: null,
          description_mode: null,
          visible_conditions: null,
          read_only_conditions: null,
          visible: true,
          read_only: false,
          node_overrides: nodeOverrides,
        },
      ],
    },
  });
  const meta = expanded.buildingPlanMeta[0];
  const nodes = meta.repeatablesByNodeKey;
  const domain = createBuildingPlanSession({ properties: meta.properties });
  const floorId = domain.apply({
    type: 'create_floor',
    values: {
      floor_name: { choice: [{ value: 'ground_floor', label: 'Ground floor' }], other: [] },
      floor_elevation: 0,
      floor_structural_clear_height: 3,
      floor_interior_wall_thickness: 0.2,
      floor_exterior_wall_thickness: 0.2,
      ...(nodeOverrides ? { default_wall_height: 3 } : {}),
    },
  }).created.id;
  // One wall thickness apart: the rooms share a wall where they face each other.
  for (const [x, y] of [
    [0, 0],
    [3, 3.2],
  ])
    domain.apply({
      type: 'create_room',
      floorId,
      rectangle: { x, y, width: 5, height: 3 },
      values: { room_name: { choice: [{ value: 'bedroom', label: 'Bedroom' }], other: [] } },
    });
  // The first room's face on the shared wall.
  const [first, second] = domain.getSnapshot().floors[0].rooms;
  const faceId = first.faces.find((face) =>
    second.faces.some((other) => other.wallId === face.wallId)
  ).id;
  const record = writeBuildingPlanRecord({ meta, plan: domain.getSnapshot() });
  record.repeatable[nodes.floors.preferredKey][0].id = 0;
  return { ...expanded, meta, nodes, record, floorId, faceId };
}
export const at = (row, path) =>
  path.reduce(
    (cursor, part) =>
      cursor.repeatable[part.repeatableKey].find(
        (entry) => (entry.id ?? entry.record_id) === part.instanceId
      ),
    row
  );
export const part = (key, row, index = 0) => ({
  repeatableKey: key,
  instanceId: row.id,
  index,
  identity: 'id',
});
