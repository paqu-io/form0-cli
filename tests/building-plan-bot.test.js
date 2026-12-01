import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { CommandHandler } from '../src/commands/interactive/command-handler.js';

const bin = fileURLToPath(new URL('../bin/form0.js', import.meta.url));
const scopeIri = 'https://survey.example.org/plans/building-42';
const standalone = (...args) =>
  spawnSync(process.execPath, [bin, 'export', 'bot', ...args], { encoding: 'utf8' });

const plan = {
  format: 'building-plan-geometry',
  version: 1,
  unit: 'm',
  axes: 'x-right-y-down',
  source: { recordId: 'survey-42', recordVersion: 1, sectionKey: 'plan' },
  floors: [
    {
      id: 'floor',
      name: 'Ground floor',
      rooms: [],
      walls: [
        {
          id: 'wall',
          name: 'W3',
          axis: { id: 'axis', start: { x: 0, y: 0 }, end: { x: 4, y: 0 } },
          sides: [{ id: 'side-a' }, { id: 'side-b' }],
          openings: [{ id: 'door', type: 'door', segmentId: 'axis' }],
        },
      ],
    },
  ],
};

function setup(t) {
  const directory = mkdtempSync(join(tmpdir(), 'form0-bot-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const input = join(directory, 'input plan.json');
  writeFileSync(input, JSON.stringify(plan));
  return { directory, input, defaultOutput: join(directory, 'input plan.ttl') };
}

test('standalone BOT writes validated Turtle beside the input and refuses to overwrite', (t) => {
  const { input, defaultOutput } = setup(t);

  const success = standalone(input, '--scope-iri', scopeIri);
  assert.equal(success.status, 0, success.stderr);
  assert.match(success.stdout, /Wrote BOT Turtle export/);
  const saved = readFileSync(defaultOutput, 'utf8');
  assert.ok(saved.includes('<' + scopeIri + '/building> a bot:Building'));
  assert.match(saved, /bot:hasSubElement <[^>]+\/openings\/id-door>/);
  assert.match(saved, /bp:sourcePlanSha256 "[a-f0-9]{64}"/);
  assert.match(saved, /bp:sourceRecordVersion 1/);
  assert.doesNotMatch(saved, /bp:sourceRecordRevision/);

  const failure = standalone(input, '--scope-iri', scopeIri);
  assert.equal(failure.status, 1, failure.stderr);
  assert.match(failure.stderr, /output already exists/);
  assert.equal(readFileSync(defaultOutput, 'utf8'), saved);
});

test('standalone BOT fails without output when the scope, input or wall references are invalid', (t) => {
  const { directory, input, defaultOutput } = setup(t);
  const noScope = standalone(input);
  assert.equal(noScope.status, 1, noScope.stderr);
  assert.match(noScope.stderr, /required option.*--scope-iri/);

  const missingFile = standalone(join(directory, 'missing.json'), '--scope-iri', scopeIri);
  assert.equal(missingFile.status, 1, missingFile.stderr);
  assert.match(missingFile.stderr, /BOT export failed:.*ENOENT/);

  const invalid = structuredClone(plan);
  invalid.floors[0].walls[0].openings[0].segmentId = 'wrong-axis';
  writeFileSync(input, JSON.stringify(invalid));
  const rejected = standalone(input, '--scope-iri', scopeIri);
  assert.equal(rejected.status, 1, rejected.stderr);
  assert.match(
    rejected.stderr,
    /BOT export failed \(floors\/floor\/walls\/wall\/openings\/door\/segmentId\)/
  );
  assert.equal(existsSync(defaultOutput), false);
});

test('interactive BOT accepts quoted paths, preserves provenance, and recovers after errors', async (t) => {
  const { directory, input } = setup(t);
  const output = join(directory, 'interactive plan.ttl');
  const control = join(directory, 'standalone plan.ttl');
  const sourceRevision = 'revision 2';
  const sourcePlanIri = 'https://survey.example.org/snapshots/plan.json?revision=2';
  const result = standalone(
    input,
    '--scope-iri',
    scopeIri,
    '--source-revision',
    sourceRevision,
    '--source-plan-iri',
    sourcePlanIri,
    '-o',
    control
  );
  assert.equal(result.status, 0, result.stderr);

  const handler = new CommandHandler(null, null, null, { isServerRunning: () => true });
  const initialExitCode = process.exitCode;
  const errors = t.mock.method(console, 'error', () => {});
  await handler.handleCommand(`export bot "${input}" --output="${output}"`);
  await handler.handleCommand('export bot --help');
  assert.equal(existsSync(output), false);

  const command = `export bot "${input}" --scope-iri="${scopeIri}" --source-revision="${sourceRevision}" --source-plan-iri="${sourcePlanIri}" --output="${output}"`;
  await handler.handleCommand(command);
  const saved = readFileSync(output, 'utf8');
  assert.equal(saved, readFileSync(control, 'utf8'));
  assert.match(saved, /bp:sourceRecordRevision "revision 2"/);
  assert.ok(saved.includes('bp:sourceCompactPlan <' + sourcePlanIri + '>'));

  await handler.handleCommand(command);
  assert.match(errors.mock.calls.at(-1).arguments[0], /output already exists/);
  assert.equal(readFileSync(output, 'utf8'), saved);
  assert.equal(process.exitCode, initialExitCode);
});
