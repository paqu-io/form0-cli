import { randomUUID } from 'node:crypto';
import { access, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { formIssue, refusal } from './refusals.js';

const isThere = (file) =>
  access(file).then(
    () => true,
    () => false
  );

/** A saved record or draft of this form; anything else is refused, before it could be saved over. */
export async function readRecordFile(file, form) {
  let record;
  try {
    record = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    throw refusal(formIssue('cannot_open', { file, reason: error.message }, { file }));
  }
  if (!record || typeof record !== 'object' || !(record.form_values || record.raw_values))
    throw refusal(formIssue('not_a_record', { file }, { file }));
  if (record.form_id != null && form.id != null && record.form_id !== form.id)
    throw refusal(formIssue('other_form', { file }, { file }));
  return record;
}

/**
 * Where a session's record goes: to the file it was opened from or last saved to, or to a new one.
 * No other file is ever written over.
 * @param {string | null} [opened] the file the record came from
 */
export function createRecordFiles(opened = null) {
  let own = opened && path.resolve(opened);
  return {
    async place(to) {
      if (to == null || to === '') {
        if (own) return own;
        throw refusal(formIssue('no_file'));
      }
      const file = path.resolve(to);
      if (file !== own && (await isThere(file)))
        throw refusal(formIssue('file_exists', { file: to }, { file }));
      return file;
    },
    async write(file, record) {
      const text = `${JSON.stringify(record, null, 2)}\n`;
      const beside = `${file}.${randomUUID()}.tmp`;
      try {
        if (file !== own) await writeFile(file, text, { flag: 'wx' });
        else {
          // Whole or not at all: this may be the only copy.
          await writeFile(beside, text, { flag: 'wx' });
          await rename(beside, file);
        }
      } catch (error) {
        await rm(beside, { force: true });
        throw refusal(formIssue('cannot_write', { file, reason: error.message }, { file }));
      }
      own = file;
    },
  };
}
