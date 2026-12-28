import { FIELD_SPECS, generateValueFromLabel } from 'form0-core';

/** The name, or the next one that isn't taken: `new_text`, `new_text_2`. */
export function freeDataName(name, taken) {
  let free = name;
  for (let count = 2; taken.has(free); count += 1) free = `${name}_${count}`;
  return free;
}

/**
 * Build a complete, valid-by-shape field template from form0-core's field registry.
 * Callers may override the generated values after construction. `options.taken`: the data names that
 * are in the form already.
 */
export function createFieldTemplate(type, options = {}) {
  const spec = FIELD_SPECS[type];
  if (!spec) {
    return null;
  }

  const labelDefault = type.replace(/Field|Section/g, '').trim() || type;
  const label = options.label || `New ${labelDefault}`;
  const dataName =
    options.dataName ||
    freeDataName(generateValueFromLabel(label) || 'new_field', options.taken ?? new Set());
  const template = { type };

  for (const [attrName, attrDef] of Object.entries(spec.attributes)) {
    if (attrName === 'type') {
      template.type = type;
      continue;
    }

    if (attrName === 'elements' || attrName === 'key') {
      continue;
    }

    if (attrDef.value !== undefined) {
      template[attrName] = attrDef.value;
      continue;
    }

    if (!attrDef.required) {
      continue;
    }

    if (attrName === 'label') {
      template[attrName] = label;
      continue;
    }

    if (attrName === 'data_name') {
      template[attrName] = dataName;
      continue;
    }

    if (Array.isArray(attrDef.allowedValues) && attrDef.allowedValues.length > 0) {
      template[attrName] = attrDef.allowedValues[0];
      continue;
    }

    if (attrDef.nullable) {
      template[attrName] = null;
      continue;
    }

    if (attrName === 'visible') {
      template[attrName] = true;
      continue;
    }

    if (
      attrName === 'required' ||
      attrName === 'read_only' ||
      attrName === 'location_enabled' ||
      attrName === 'location_required'
    ) {
      template[attrName] = false;
      continue;
    }

    switch (attrDef.type) {
      case 'boolean':
        template[attrName] = false;
        break;
      case 'array':
        template[attrName] = [];
        break;
      case 'object':
        template[attrName] = {};
        break;
      case 'number':
        template[attrName] = 0;
        break;
      case 'string':
      default:
        template[attrName] = '';
        break;
    }
  }

  for (const [attrName, attrDef] of Object.entries(spec.attributes)) {
    if (!attrDef.dependentOn) {
      continue;
    }
    const dependencyValue = template[attrDef.dependentOn];
    if (dependencyValue === null || dependencyValue === undefined) {
      template[attrName] = null;
    }
  }

  if (type === 'BuildingPlanSection') {
    const starter = (name, label, scope) => ({
      ...createFieldTemplate('TextField', { dataName: name, label }),
      key: name,
      ...(scope ? { building_plan: { scope, on_split: 'copy' } } : {}),
    });
    template.node_overrides = {
      floors: { extra_elements: [starter('floor_note', 'Notes')] },
      walls: {
        extra_elements: [
          starter('construction_material', 'Construction material', 'physical_wall'),
          starter('surface_finish', 'Surface finish', 'wall_face'),
        ],
      },
      objects: { extra_elements: [starter('object_category', 'Object category')] },
    };
  }
  return template;
}
