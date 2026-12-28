import { requireCommandCore } from '../utils/command-contract.js';
import { renamingsIn } from './renaming-lines.js';

// The typed schema editor's commands as form0-core's operations. A node is one of
// `buildSchemaAuthoringIndex`: a field by the id a person sees, or a part of a building plan.

const CONTAINER_TYPES = new Set(['Section', 'RepeatableSection', 'BuildingPlanSection']);
const PLAN_SETTINGS = ['canvas', 'system_bindings', 'property_overrides'];

export const isContainer = (element) => CONTAINER_TYPES.has(element?.type);
const isSame = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** The element of a plan a node is, or is on: its plan and its name, `rooms`. */
function planElementOf(node) {
  for (let up = node; up; up = up.parent) if (up.virtual?.kind === 'predefined') return up.virtual;
  return null;
}

/** The same as core asks for it; nothing for the form's own fields. */
function planNodeOf(node) {
  const { plan, nodeKey } = planElementOf(node) ?? {};
  return plan ? { plan_node: { plan_key: plan.key, node: nodeKey } } : {};
}

/** Where `before`, `after` or `inside` a node is. */
export function placeAt(node, position) {
  const parent = position === 'inside' ? node : node.parent;
  const place = planNodeOf(parent);
  if (parent && !parent.virtual) place.parent_key = parent.element.key;
  if (position !== 'inside') place.position = { [`${position}_key`]: node.element.key };
  return place;
}

export const addField = (field, place) => ({ command: 'add_field', field, ...place });
export const removeField = (node) => ({
  command: 'remove_field',
  field_key: node.element.key,
  ...planNodeOf(node.parent),
});

/** @returns {object | null} null when it would leave its element of the plan, or the form's fields */
export function moveField(node, place) {
  if (!isSame(planNodeOf(node.parent).plan_node, place.plan_node)) return null;
  return { command: 'move_field', field_key: node.element.key, ...place };
}

/** What of a field, or of a setting, is a person's to edit. */
export function editableOf(node) {
  const { element, virtual } = node;
  if (virtual && virtual.kind !== 'plan') {
    const { plan, nodeKey } = planElementOf(node);
    const config = plan.node_overrides?.[nodeKey] ?? {};
    if (virtual.kind === 'system') return config.system_bindings?.[virtual.property] ?? {};
    if (virtual.kind === 'property') return config.property_overrides?.[virtual.property] ?? {};
    const { extra_elements: _questions, ...settings } = config;
    return settings;
  }
  const { key: _key, ...editable } = element;
  if (isContainer(element)) delete editable.elements;
  return editable;
}

const withoutGone = (before, after) =>
  Object.fromEntries(
    Object.keys(before)
      .filter((name) => !Object.hasOwn(after, name))
      .map((name) => [name, null])
  );
const changedIn = (before, after) =>
  Object.fromEntries(Object.entries(after).filter(([name, value]) => !isSame(value, before[name])));

/** What a person changed in the settings of an element of the plan: null for each entry gone. */
function settingsChanges(before, after) {
  const changes = {};
  for (const name of new Set([...PLAN_SETTINGS, ...Object.keys(after)])) {
    const [was, is] = [before[name] ?? {}, after[name] ?? {}];
    if (typeof is !== 'object' || Array.isArray(is)) changes[name] = is;
    else if (!isSame(was, is)) changes[name] = { ...withoutGone(was, is), ...changedIn(was, is) };
  }
  return changes;
}

/**
 * The operation for what a person did to `editableOf(node)`.
 * @returns {object | null} null when nothing was changed
 */
export function editNode(node, edited) {
  const before = editableOf(node);
  const { virtual, element } = node;
  if (!virtual || virtual.kind === 'plan') {
    const { key: _key, ...after } = edited;
    const changes = changedIn(before, after);
    const remove = Object.keys(withoutGone(before, after));
    if (!Object.keys(changes).length && !remove.length) return null;
    return {
      command: 'update_field',
      field_key: element.key,
      ...(Object.keys(changes).length ? { changes } : {}),
      ...(remove.length ? { remove } : {}),
      ...planNodeOf(node.parent),
    };
  }
  const setting = { system: 'system_bindings', property: 'property_overrides' }[virtual.kind];
  // An entry left empty says nothing, so it goes.
  const entry = Object.keys(edited).length ? edited : null;
  const changes = setting
    ? { [setting]: { [virtual.property]: entry } }
    : settingsChanges(before, edited);
  if (isSame(before, edited) || !Object.keys(changes).length) return null;
  return { command: 'update_plan_node', ...planNodeOf(node).plan_node, changes };
}

/**
 * Does one operation on a form. What was wrong with the form already doesn't stop it, so that a form
 * with several errors can be put right one at a time.
 * @returns {{ schema: object | null, wrong: object[], left: object[], renaming: object | null }}
 *   `wrong`: what stopped it, with no `schema`; `left`: what is still to put right, or to look at, in
 *   the new form; `renaming`: what a new data name changed elsewhere, one of
 *   `renamingsIn`
 */
export function applyOperation(schema, operation) {
  const { applySchemaCommandBatch, getFormSchemaRevision } = requireCommandCore();
  const { valid, diagnostics, ...result } = applySchemaCommandBatch({
    schema,
    baseRevision: getFormSchemaRevision(schema),
    operations: [operation],
    allowKnownErrors: true,
  });
  const isWrong = ({ severity, known }) => severity === 'error' && !known;
  const [renaming = null] = renamingsIn({ ...result, diagnostics });
  return {
    schema: valid ? result.schema : null,
    wrong: diagnostics.filter(isWrong),
    left: diagnostics.filter((entry) => !isWrong(entry) && entry !== renaming?.oldName),
    renaming,
  };
}
