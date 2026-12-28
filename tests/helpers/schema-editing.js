import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import fs from 'fs-extra';
import { createFieldTemplate } from '../../src/utils/field-template.js';
import { buildSchemaAuthoringIndex } from '../../src/utils/schema-authoring-tree.js';
import { SchemaEditor } from '../../src/commands/interactive/managers/schema-editor.js';

/** What stands for the person's editor: changes the file it is given as the next edit says. */
const EDITOR = `
import fs from 'node:fs';
const [folder, file] = process.argv.slice(2);
const edits = JSON.parse(fs.readFileSync(folder + '/edits.json', 'utf8'));
const opened = JSON.parse(fs.readFileSync(folder + '/opened.json', 'utf8'));
const text = fs.readFileSync(file, 'utf8');
const { set = {}, unset = [], raw } = edits.shift() ?? {};
let written = raw;
if (raw === undefined) {
  const edited = { ...JSON.parse(text), ...set };
  for (const name of unset) delete edited[name];
  written = JSON.stringify(edited, null, 2);
}
fs.writeFileSync(file, written);
fs.writeFileSync(folder + '/edits.json', JSON.stringify(edits));
fs.writeFileSync(folder + '/opened.json', JSON.stringify([...opened, text]));
`;

/** A field as the editor offers it, with a key. */
export const field = (type, name, more = {}) => ({
  ...createFieldTemplate(type, { dataName: name, label: name }),
  key: name,
  ...more,
});

/**
 * Schema edit mode on a form in a file, without a terminal.
 * @param {object[]} elements the form's fields
 * @param {object} [form] anything else of the form
 */
export async function schemaEditing(elements, form = {}) {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'form0-schema-editing-'));
  const file = path.join(folder, 'schema.json');
  const schema = { form: { name: 'Survey', description: null, elements, ...form } };
  await fs.writeJson(file, schema, { spaces: 2 });
  await fs.writeFile(path.join(folder, 'editor.mjs'), EDITOR);
  const original = await fs.readFile(file, 'utf8');

  const schemaManager = {
    currentSchema: schema,
    getCurrentSchema: () => schemaManager.currentSchema,
    getCurrentSchemaPath: () => file,
  };
  const calls = { reset: 0, served: 0 };
  const asked = [];
  let answers = [];
  const editor = new SchemaEditor(
    schemaManager,
    { resetEngine: () => (calls.reset += 1) },
    { updateDevServerSchema: () => (calls.served += 1) },
    {
      pause() {},
      resume() {},
      question(prompt, reply) {
        asked.push(stripVTControlCharacters(prompt));
        reply(answers.shift() ?? '');
      },
    },
    { setSchemaMode() {} }
  );

  return {
    calls,
    asked,
    /** The id a person sees for a field, by its data name; with `node`, on that element of the plan. */
    id(name, node = null) {
      const { nodes } = buildSchemaAuthoringIndex(schemaManager.currentSchema.form.elements);
      const isOn = (entry) =>
        entry && (entry.virtual?.nodeKey === node || isOn(entry.parent)) ? true : false;
      const found = nodes.find(
        ({ element, virtual, parent }) =>
          (virtual?.property ?? element.data_name ?? virtual?.nodeKey) === name &&
          (node === null || isOn(parent))
      );
      if (!found) throw new Error(`No '${name}'${node ? ` on ${node}` : ''}`);
      return found.id;
    },
    /** Runs one line, with what the editor does and what is answered, and gives what is printed. */
    async run(line, { edits = [], reply = [] } = {}) {
      answers = [...reply];
      await fs.writeJson(path.join(folder, 'edits.json'), edits);
      await fs.writeJson(path.join(folder, 'opened.json'), []);
      const { EDITOR: before, VISUAL: visual } = process.env;
      delete process.env.VISUAL;
      process.env.EDITOR = `"${process.execPath}" "${path.join(folder, 'editor.mjs')}" "${folder}"`;
      const printed = [];
      const { log, error } = console;
      console.log = console.error = (text = '') =>
        printed.push(stripVTControlCharacters(String(text)));
      try {
        await editor.handleCommand(line);
      } finally {
        Object.assign(console, { log, error });
        for (const [name, value] of Object.entries({ EDITOR: before, VISUAL: visual }))
          if (value === undefined) delete process.env[name];
          else process.env[name] = value;
      }
      return printed.join('\n');
    },
    /** What the editor was opened with, each time, by the last line run. */
    opened: () => fs.readJson(path.join(folder, 'opened.json')),
    saved: async () => (await fs.readJson(file)).form,
    isUnchanged: async () => (await fs.readFile(file, 'utf8')) === original,
    dispose: () => fs.remove(folder),
  };
}
