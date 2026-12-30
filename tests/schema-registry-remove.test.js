import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { removeFormFromRegistry } from '../src/utils/schema-registry.js';

// Deleting a form deletes its folder: the mobile template's registry kept the imports of its files,
// and the app no longer built (2026-12-30).
const mobileRegistry = `import surveySchema from "./survey/schema.json";
import surveyStart from "./survey/start-record.json";
import photosSchema from "./survey-photos/schema.json";
import { starterForms } from "./catalog.js";

const forms = [
  {
    ...starterForms[0],
    id: "survey",
    loadSchema: async () => surveySchema,
    loadStartRecord: async () => surveyStart,
  },
  {
    ...starterForms[1],
    id: "survey-photos",
    loadSchema: async () => photosSchema,
  },
];

export const listForms = () => forms;
`;

async function remove(source, formId) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'form0-registry-'));
  const file = path.join(dir, 'registry.js');
  try {
    await writeFile(file, source);
    const result = await removeFormFromRegistry(file, formId);
    return { result, source: await readFile(file, 'utf8') };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

test('a removed form takes the imports of its files with it, and no others', async () => {
  const { result, source } = await remove(mobileRegistry, 'survey');
  assert.deepEqual(result, { removed: true });
  assert.equal(
    source,
    `import photosSchema from "./survey-photos/schema.json";
import { starterForms } from "./catalog.js";

const forms = [
  {
    ...starterForms[1],
    id: "survey-photos",
    loadSchema: async () => photosSchema,
  },
];

export const listForms = () => forms;
`
  );
});

test('imports are found however they are written', async () => {
  const { source } = await remove(
    `import a from './other/schema.json'
import schema from './survey/schema.json' with { type: 'json' }
import {
  title,
  icon,
} from './survey/details.js'
import './survey/setup.js'
const forms = [{ id: 'survey', loadSchema: async () => schema }, { id: 'other', loadSchema: async () => a }]
`,
    'survey'
  );
  assert.equal(
    source,
    `import a from './other/schema.json'
const forms = [ { id: 'other', loadSchema: async () => a }]
`
  );
});

test('a form that is not registered changes nothing', async () => {
  const { result, source } = await remove(mobileRegistry, 'inspection');
  assert.deepEqual(result, { removed: false });
  assert.equal(source, mobileRegistry);
});
