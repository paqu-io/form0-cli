import { createFormSession, expandBuildingPlanSchema, validateSchema } from 'form0-core';
import { requireCommandCore } from '../utils/command-contract.js';
import { ensureChoiceValuesForSchema } from '../utils/ensure-choice-values.js';
import { getLocale } from '../utils/i18n.js';
import { createRecordFiles, readRecordFile } from './record-file.js';

/**
 * A form to fill in, new or from a saved record, with the commands on it.
 * @param {object} authored the schema as its author wrote it
 * @param {object} [options]
 * @param {string | null} [options.recordPath] a saved record or draft to go on with
 * @param {{ session: object, commands: object, store: object }} [options.from] the form opened before
 *   its schema was changed: its answers go on in this one, and nothing is saved meanwhile
 * @param {object} [options.picture] `createRecordCommands`'
 * @returns {Promise<{ session: object, commands: object, store: object }>}
 * @throws when the form or the record can't be opened; a refusal has its `issues`
 */
export async function openForm(authored, { recordPath = null, from, picture } = {}) {
  const { createRecordCommands } = requireCommandCore();
  ensureChoiceValuesForSchema(authored.form.elements || []);
  validateSchema(authored.form);
  const { schema } = expandBuildingPlanSchema(authored);
  const opened = recordPath ? await readRecordFile(recordPath, schema.form) : null;
  const store = from?.store ?? createRecordFiles(recordPath, opened);
  const locale = getLocale();
  const session = await createFormSession({
    schema,
    record: store.record(),
    state: from?.session.state(),
    locale,
  });
  const hasUnsaved = from?.commands.hasUnsavedChanges();
  const commands = createRecordCommands({ schema, session, store, locale, picture, hasUnsaved });
  return { session, commands, store };
}
