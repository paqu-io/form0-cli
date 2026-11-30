import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { CommandHandler } from '../src/commands/interactive/command-handler.js';

const bin = fileURLToPath(new URL('../bin/form0.js', import.meta.url));
const standalone = (plan, ...options) =>
  spawnSync(process.execPath, [bin, 'export', 'ifc', plan, ...options], { encoding: 'utf8' });

const plan = {
  format: 'building-plan-geometry',
  version: 1,
  unit: 'm',
  axes: 'x-right-y-down',
  floors: [
    {
      id: 'floor',
      name: 'Ground floor',
      elevation: 0,
      rooms: [],
      walls: [
        {
          id: 'wall',
          name: 'W1',
          axis: { id: 'axis', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
          thickness: 0.2,
          height: 3,
          footprints: [
            [
              { x: 0, y: -0.1 },
              { x: 4, y: -0.1 },
              { x: 4, y: 0.1 },
              { x: 0, y: 0.1 },
            ],
          ],
          openings: [
            { id: 'door', type: 'door', segmentId: 'axis', offset: 1, width: 0.9, height: 2 },
          ],
        },
      ],
    },
  ],
};

test('the standalone command exports IFC4 by default and refuses to overwrite a file', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'form0-ifc-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const input = join(directory, 'plan.json');
  const output = join(directory, 'plan.ifc');
  writeFileSync(input, JSON.stringify(plan));

  const success = standalone(input);
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /Wrote IFC4/);
  assert.match(success.stderr, /\[nominal_opening_fill\]/);
  const saved = readFileSync(output, 'utf8');
  assert.match(saved, /FILE_SCHEMA\(\('IFC4'\)\)/);

  const failure = standalone(input);
  assert.equal(failure.status, 1);
  assert.match(failure.stderr, /output already exists/);
  assert.equal(readFileSync(output, 'utf8'), saved);
});

test('the interactive command accepts quoted paths and matches standalone IFC2x3 output', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'form0-ifc-shell-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const input = join(directory, 'input plan.json');
  const output = join(directory, 'output plan.ifc');
  const control = join(directory, 'standalone plan.ifc');
  writeFileSync(input, JSON.stringify(plan));
  const result = standalone(input, '--schema', 'IFC2X3', '--output', control);
  assert.equal(result.status, 0, result.stderr);
  const { stderr } = result;

  const handler = new CommandHandler(null, null, null, { isServerRunning: () => true });
  const errors = t.mock.method(console, 'error', () => {});
  const initialExitCode = process.exitCode;
  await handler.handleCommand('export ifc --unknown');
  await handler.handleCommand('export ifc --help');
  const command = `export ifc "${input}" --output="${output}" --schema IFC2X3`;
  await handler.handleCommand(command);

  const saved = readFileSync(output, 'utf8');
  assert.match(saved, /FILE_SCHEMA\(\('IFC2X3'\)\)/);
  assert.equal(saved, readFileSync(control, 'utf8'));
  assert.equal(
    errors.mock.calls.map(({ arguments: args }) => args.join(' ')).join('\n'),
    stderr.trim()
  );
  await handler.handleCommand(command);
  assert.match(errors.mock.calls.at(-1).arguments[0], /output already exists/);
  assert.equal(readFileSync(output, 'utf8'), saved);
  assert.equal(process.exitCode, initialExitCode);
});
