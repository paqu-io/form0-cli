import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import * as core from 'form0-core';
import { COMMAND_CONTRACT_VERSION, requireCommandCore } from '../src/utils/command-contract.js';
import { schemaSessionKey } from '../src/ai/schema-workspace.js';

test('the CLI accepts its paired core and rejects missing or incompatible command contracts', () => {
  assert.equal(core.SCHEMA_COMMAND_CONTRACT_VERSION, COMMAND_CONTRACT_VERSION);
  assert.equal(requireCommandCore(), core);
  for (const installed of [
    {},
    { ...core, SCHEMA_COMMAND_CONTRACT_VERSION: 3 },
    { ...core, applySchemaCommandBatch: undefined },
    { ...core, createRecordCommands: undefined },
  ]) {
    assert.throws(() => requireCommandCore(installed), /command contract v4; install matching/);
  }
});

test('schema conversations never resume the legacy tool protocol, and remain specific to the form', () => {
  const schemaPath = path.resolve('form.schema.json');
  const legacy = crypto.createHash('sha256').update(schemaPath).digest('hex').slice(0, 24);
  const key = schemaSessionKey(schemaPath);
  assert.notEqual(key, legacy);
  assert.equal(key, schemaSessionKey(schemaPath));
  assert.notEqual(key, schemaSessionKey(path.resolve('another.schema.json')));
  assert.notEqual(schemaSessionKey(null), schemaSessionKey(null));
});
