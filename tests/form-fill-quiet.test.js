import test from 'node:test';
import assert from 'node:assert/strict';
import { quietly, silenceLogs } from '../src/form-fill/quiet.js';

// Core's own logs stay out of the conversation, and the console comes back, whoever is done first
// (2026-12-27): in the shell, a command can still run when another begins.

test('the console is back when the last one that asked for quiet is done', () => {
  const { log } = console;
  const first = silenceLogs();
  const second = silenceLogs();
  assert.notEqual(console.log, log);
  first();
  first();
  assert.notEqual(console.log, log, 'the second still wants quiet');
  second();
  assert.equal(console.log, log);
});

test('it is back after work that fails, too', async () => {
  const { log } = console;
  await assert.rejects(
    quietly(async () => {
      throw new Error('no such luck');
    }),
    /no such luck/
  );
  assert.equal(console.log, log);
});
