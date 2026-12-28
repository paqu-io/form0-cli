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

/** What `save` takes for a file, as form0-core's definitions say what a command takes. */
const TO = {
  name: 'to',
  type: 'text',
  description:
    'A new file. Not needed after --open or an earlier save: the same file is saved again.',
};

/** Unfinished work: saved as such, or as the browser keeps it. */
const isDraft = ({ draft, form_values: answers }) => draft === true || !answers;

/**
 * Where a session's record goes: to the file it was opened from or last saved to, or to a new one.
 * No other file is ever written over, nor a finished record by a draft. The commands' `store`, which
 * also goes on when the form is changed.
 * @param {string | null} [opened] the file the record came from
 * @param {object | null} [record] what was in it
 */
export function createRecordFiles(opened = null, record = null) {
  let own = opened && path.resolve(opened);
  let kept = record;
  let isFinished = record !== null && !isDraft(record);
  return {
    takes: [TO],
    /** What is in the file, if there is one. */
    record: () => kept,
    /** @throws a refusal: no file is known, or what is in it would be lost */
    async place({ to, draft = false } = {}) {
      const isNamed = to != null && to !== '';
      if (!isNamed && !own) {
        const command = draft ? 'save --draft draft.json' : 'save record.json';
        throw refusal(formIssue('no_file', { command }));
      }
      const file = isNamed ? path.resolve(to) : own;
      if (file !== own && (await isThere(file)))
        throw refusal(formIssue('file_exists', { file: to }, { file }));
      if (file === own && draft && isFinished)
        throw refusal(formIssue('finished_record', { file: to || path.basename(file) }, { file }));
      return file;
    },
    async write(written, file) {
      const text = `${JSON.stringify(written, null, 2)}\n`;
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
      kept = written;
      isFinished = !isDraft(written);
    },
  };
}
