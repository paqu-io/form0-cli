import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { formFillCommand } from '../../src/commands/form-fill.js';

/** A folder of its own with the form in it; `at` gives the path of a file there. */
export async function inFolder(schema, work) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'form0-json-lines-'));
  const at = (name) => path.join(folder, name);
  try {
    await writeFile(at('form.json'), JSON.stringify(schema));
    await work(at);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));

/**
 * `form0 form fill <schema> --jsonl` as a script uses it: it sends a line, then reads the answer
 * before it goes on.
 * @returns {Promise<object>} `opened`: the first line; `ask(command)`; `send(text)`: a line as it
 *   is; `end(command?)`: the last line and the exit code, after `exit` or the end of the input
 */
export async function startScript(schemaPath, options = {}) {
  const input = new PassThrough();
  const output = new PassThrough();
  const ended = formFillCommand(schemaPath, { ...options, jsonl: true, input, output });
  // A script that asks after the end is told so, rather than left to wait.
  ended.finally(() => output.end()).catch(() => {});
  const lines = createInterface({ input: output })[Symbol.asyncIterator]();
  const read = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error('The session has ended.');
    return JSON.parse(value);
  };
  const send = (text) => {
    input.write(`${text}\n`);
    return read();
  };
  return {
    opened: await read(),
    send,
    ask: (command) => send(JSON.stringify(command)),
    async end(command = null) {
      if (command) input.write(`${JSON.stringify(command)}\n`);
      else input.end();
      const last = await read();
      await ended;
      const code = process.exitCode ?? 0;
      process.exitCode = 0;
      return { last, code };
    },
  };
}

/** A whole form of `tests/fixtures/forms/`. */
export const formFixture = (name) =>
  readJson(new URL(`../fixtures/forms/${name}.schema.json`, import.meta.url));
