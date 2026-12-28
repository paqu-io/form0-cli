import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import fs from 'fs-extra';
import { colors } from '../utils/theme.js';
import { t } from '../utils/i18n.js';

/** Hands the terminal to the person's editor until they leave it. */
function openEditor(editor, file, readline) {
  readline?.pause();
  try {
    const { error } = spawnSync(`${editor} "${file}"`, { stdio: 'inherit', shell: true });
    if (error)
      console.log(
        colors.error(t('interactive.schemaEdit.editorFailed', { message: error.message }))
      );
    return !error;
  } finally {
    readline?.resume();
  }
}

/** The object in a text, or the line that says why there is none. */
function readObject(text) {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return { value };
    return { problem: t('interactive.schemaEdit.invalidObject') };
  } catch (error) {
    return { problem: t('interactive.schemaEdit.invalidJson', { message: error.message }) };
  }
}

/**
 * Has a person edit JSON in their own editor. What isn't taken is offered again as they left it.
 * @param {object} initial
 * @param {{ readline?: object, confirm: (question: string) => Promise<boolean>, accept: (edited: object) => boolean | Promise<boolean> }} options
 *   `accept` takes what was written, or says what is wrong with it and gives false
 * @returns {Promise<boolean>} whether it was taken
 */
export async function editJson(initial, { readline, confirm, accept }) {
  const editor = process.env.VISUAL || process.env.EDITOR;
  if (!editor) {
    console.log(colors.error(t('interactive.schemaEdit.noEditor')));
    return false;
  }
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'form0-schema-'));
  const file = path.join(folder, 'field.json');
  try {
    await fs.writeFile(file, JSON.stringify(initial, null, 2) + '\n');
    do {
      if (!openEditor(editor, file, readline)) return false;
      const { value, problem } = readObject(await fs.readFile(file, 'utf8'));
      if (problem) console.log(colors.error(problem));
      else if (await accept(value)) return true;
    } while (await confirm(t('interactive.schemaEdit.retryEditPrompt')));
    return false;
  } finally {
    await fs.remove(folder);
  }
}
