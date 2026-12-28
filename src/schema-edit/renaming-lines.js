import { t } from '../utils/i18n.js';
import { readerLines } from './diagnostic-lines.js';

/**
 * The new data names among what a batch did, where they changed something else or left the old name in
 * the events.
 * @param {{ semanticDiff?: object[], diagnostics?: object[] }} result core's, or the AI's proposal
 * @returns {{ from: string, to: string, references: string[], oldName?: object }[]} `references`: where
 *   what reads the field is; `oldName`: core's warning, when the events still have the old name
 */
export const renamingsIn = ({ semanticDiff = [], diagnostics = [] }) =>
  semanticDiff
    .filter(({ renamed }) => renamed)
    .map(({ index, renamed, references = [] }) => ({
      ...renamed,
      references,
      oldName: diagnostics.find(
        ({ code, operationIndex }) => code === 'old_name_in_events' && operationIndex === index
      ),
    }))
    .filter(({ references, oldName }) => references.length > 0 || oldName);

/** What a new data name changes, for a person to see before it is saved. */
export const renamingLines = (schema, { from, to, references, oldName }) => [
  ...(references.length > 0
    ? [t('interactive.schemaEdit.renameChanges', { from, to }), ...readerLines(schema, references)]
    : []),
  ...(oldName ? [t('interactive.schemaEdit.renameOldName', { from })] : []),
];
