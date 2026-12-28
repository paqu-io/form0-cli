import {
  createFormCommands,
  createFormSession,
  expandBuildingPlanSchema,
  validateSchema,
} from 'form0-core';
import { ensureChoiceValuesForSchema } from '../utils/ensure-choice-values.js';
import { getLocale } from '../utils/i18n.js';
import { createRecordFiles, readRecordFile } from './record-file.js';

/**
 * A form to fill in, new or from a saved record, with the commands on it.
 * @param {object} authored the schema as its author wrote it
 * @param {{ recordPath?: string | null, picture?: object }} [options] `recordPath`: a saved record or
 *   draft to go on with; `picture`: `createFormCommands`'
 * @returns {Promise<{ session: object, commands: object }>}
 * @throws when the form or the record can't be opened; a refusal has its `issues`
 */
export async function openForm(authored, { recordPath = null, picture } = {}) {
  ensureChoiceValuesForSchema(authored.form.elements || []);
  validateSchema(authored.form);
  const { schema } = expandBuildingPlanSchema(authored);
  const record = recordPath ? await readRecordFile(recordPath, schema.form) : null;
  const locale = getLocale();
  const session = await createFormSession({ schema, record, locale });
  const store = createRecordFiles(recordPath, record);
  const commands = createFormCommands({ schema, session, store, locale, picture });
  return { session, commands };
}
