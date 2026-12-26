import { buildRepeatableMetadata } from 'form0-core';
import { answerIssue } from './check-answer.js';
import { formIssue } from './refusals.js';

/** As many are said when a save is refused; `inspect problems` says them all. */
const SAID = 8;

/**
 * Words core's findings (what stops a record from being saved) in the terminal's language.
 * @param {object} schema with its building plan expanded
 * @returns {(findings: object[], state: object) => object[]}
 */
export function createProblemWords(schema) {
  const owned = buildRepeatableMetadata(schema.form.elements).fieldOwnership;
  const valueAt = (state, path, name) =>
    path.reduce((record, { repeatableKey, instanceId, index }) => {
      const rows = record?.repeatable?.[repeatableKey] ?? [];
      return instanceId == null
        ? rows[index]
        : rows.find((row) => (row.id ?? row.record_id) === instanceId);
    }, state)?.values?.[name];
  return (findings, state) =>
    findings.map(({ kind, fieldName: name, message, instancePath = [] }) => {
      // The rows to open to get there, outermost first.
      const rows = instancePath.map(({ instanceId, index }) => instanceId ?? index);
      const where = rows.length ? { rows } : {};
      if (kind === 'custom' || !name) return { code: 'custom', message, ...where };
      const field = owned.get(name)?.field ?? { type: 'TextField' };
      const label = field.label ? { label: field.label } : {};
      const issue =
        kind === 'required'
          ? formIssue('required', { field: name }, { field: name })
          : answerIssue({ name, field }, valueAt(state, instancePath, name), message);
      return { ...issue, ...label, ...where };
    });
}

/** The first of them, and how many more there are. */
export const firstProblems = (problems) =>
  problems.length <= SAID
    ? problems
    : [
        ...problems.slice(0, SAID),
        formIssue(
          'more_problems',
          { count: problems.length - SAID },
          { count: problems.length - SAID }
        ),
      ];
