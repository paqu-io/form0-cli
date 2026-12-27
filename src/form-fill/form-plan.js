import { buildingPlanShownUnit, getBuildingPlanMetadata } from 'form0-core';

/** What core writes itself, so no command answers it. */
const WRITTEN = new Set(['storage', 'geometry', 'derived', 'reference']);
const NOT_ANSWERED = new Set(['CalculatedField', 'LabelField', 'TitleField']);

/** The rows an element's fields are in. */
const NODES = {
  floor: 'floors',
  room: 'rooms',
  wall: 'walls',
  free_wall: 'walls',
  door: 'face_doors',
  window: 'face_windows',
  wall_beam: 'face_beams',
  column: 'columns',
  beam: 'beams',
};
/** A label's unit is the metric one its schema was written with. */
const UNIT = /\s*[[(](?:m|mm|m²)[\])]$/;
/** Fields an answer gives under another name (form0-core, `building-plan/commands/plan-view.js`). */
const SHOWN_AS = { clearHeight: 'floor_structural_clear_height', sill: 'window_sill_height' };

const takesAnswers = ({ field, binding }) =>
  !NOT_ANSWERED.has(field.type) &&
  !field.read_only &&
  !WRITTEN.has(binding?.role) &&
  !WRITTEN.has(binding?.storageRole);

/**
 * The form's building plan, as far as its commands need to know it: the names of its fields, their
 * types and the units the form shows them in.
 * @param {object} schema with its building plan expanded
 * @param {{ name: string } | null} section `readFormFields`' `plan`
 * @returns {object | null}
 */
export function readFormPlan(schema, section) {
  const meta =
    section && getBuildingPlanMetadata(schema).find(({ dataName }) => dataName === section.name);
  if (!meta) return null;
  const measurementSystem = schema.form.measurement_system === 'imperial' ? 'imperial' : 'si';
  const { floors, rooms } = meta.repeatablesByNodeKey;
  const fields = new Map();
  const names = new Map();
  for (const entry of meta.repeatables.flatMap((node) => node.fields)) {
    names.set(entry.dataName, entry.originalDataName);
    if (!fields.has(entry.originalDataName)) fields.set(entry.originalDataName, entry);
  }
  const unit = (name, kind) => buildingPlanShownUnit(name, { kind, measurementSystem });
  return {
    section,
    key: floors.preferredKey,
    /** A field by the name commands know it by. */
    field: (name) => fields.get(name)?.field,
    labelOf: (name) => fields.get(name)?.field.label?.replace(UNIT, ''),
    /** That name, from the one it is stored by. */
    nameOf: (stored) => names.get(stored) ?? stored,
    /** `wall_thickness`, which `set` takes, for the `thickness` an answer gives of a wall. */
    fieldShown(name, kind) {
      const own = kind === 'free_wall' ? 'wall' : kind;
      const known = [
        SHOWN_AS[name],
        `${own}_${name}`,
        ...(name === 'name' ? [`${own}_label`] : []),
      ];
      return known.find((one) => fields.has(one)) ?? name;
    },
    fieldsOf: (kind) =>
      (meta.repeatablesByNodeKey[NODES[kind]]?.fields ?? [])
        .filter(takesAnswers)
        .map(({ originalDataName }) => originalDataName),
    unit,
    /** A field its author added is no measure, whatever its name. */
    fieldUnit: (name) => (fields.get(name)?.binding ? unit(name) : null),
    /** @param {object} state the form's */
    counts(state) {
      const all = state.repeatable?.[floors.preferredKey] ?? [];
      const inFloor = (floor) => floor.repeatable?.[rooms.preferredKey]?.length ?? 0;
      return { floors: all.length, rooms: all.reduce((sum, floor) => sum + inFloor(floor), 0) };
    },
  };
}
