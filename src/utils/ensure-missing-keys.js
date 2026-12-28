import * as form0Core from 'form0-core';

const CONTAINER_TYPES = new Set(['Section', 'RepeatableSection', 'BuildingPlanSection']);

/**
 * Generate keys only for fields that are missing them, none that another field has: one that was
 * renamed keeps the key of its first name.
 * @param {Array} elements - form elements array
 * @returns {number} number of keys generated
 */
export function ensureMissingKeysForSchema(elements) {
  let generatedCount = 0;
  const taken = new Set(form0Core.flattenFields(elements).map((field) => field?.key));

  function walk(fields) {
    if (!Array.isArray(fields)) {
      return;
    }

    fields.forEach((field) => {
      if (field && typeof field === 'object') {
        if (field.data_name && !field.key) {
          field.key = form0Core.generateFreeKey(field.data_name, taken);
          taken.add(field.key);
          generatedCount += 1;
        }

        if (CONTAINER_TYPES.has(field.type) && Array.isArray(field.elements)) {
          walk(field.elements);
        }
      }
    });
  }

  walk(elements);

  return generatedCount;
}
