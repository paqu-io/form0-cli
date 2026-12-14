// A building plan field's tag and the source of its value, in the words of the web and mobile
// renderers (form0-react `src/building-plan/field-tag.js`, 2026-12-13).

/**
 * Where the field sits: "Whole wall", or "Shared wall" when other rooms share the wall; "Room
 * side" on a wall side; "Exterior" or "Opposite face" on the other side. A room's own field
 * (its elevation) and a field without a source have none.
 * @param {object} state core's field state
 * @returns {string | null}
 */
export function buildingPlanFieldTag(state) {
  if (state.untagged) return null;
  if (state.outside) return 'Exterior';
  if (state.opposite) return 'Opposite face';
  if (!state.source) return null;
  if (state.scope === 'physical_wall')
    return state.sharedWith?.length ? 'Shared wall' : 'Whole wall';
  return state.scope === 'wall_face' ? 'Room side' : null;
}

// By core's source scope. A side's own answer is `wall_face`, on the room's side or outside.
const SOURCE_LABELS = {
  floor: 'Floor default',
  room: 'Room default',
  physical_wall: 'This wall',
  wall_face: 'This side',
  room_face: 'This room side',
  construction_segment: 'This wall portion',
  schema: 'Form default',
};

/**
 * Where the field's value comes from.
 * @param {string} scope core's `source.scope`
 * @returns {string}
 */
export function buildingPlanSourceLabel(scope) {
  return SOURCE_LABELS[scope] || scope;
}
