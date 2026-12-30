import { validateFormAuthoringSchema, validateSchema } from 'form0-core';

/** The sentence with the names of a plan's own copies of a field read as the field they copy. */
const ofTheField = (message) =>
  message.replace(/"context_([^"]+)"/g, '"$1"').replace(/"([^"]+)_outside"/g, '"$1"');

/**
 * Check a form's structure, with the fields its author added to a building plan. Core's
 * validateSchema reads the form as it is written, and those are in the plan's settings: only the
 * engine, which compiles the plan first, would refuse the form for them.
 * @param {{ form: object }} schema
 * @throws {Error} with all that is wrong in its message, as validateSchema does
 */
export function validateFormSchema(schema) {
  validateSchema(schema.form);
  const { diagnostics } = validateFormAuthoringSchema({ schema });
  // The plan keeps copies of a room's and a wall's fields: what is wrong with one is said once.
  const said = new Set(
    diagnostics
      .filter(({ code }) => code === 'schema_validation_failed')
      .map(({ message }) => message)
  );
  const problems = [...said].filter((message) => {
    const own = ofTheField(message);
    return own === message || !said.has(own);
  });
  if (problems.length === 0) return;
  if (problems.length === 1) throw new Error(problems[0]);
  const listed = problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n');
  throw new Error(`Validation failed with ${problems.length} errors:\n${listed}`);
}
