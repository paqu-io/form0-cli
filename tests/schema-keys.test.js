import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKey } from 'form0-core';
import { ensureKeysForSchema } from '../src/utils/ensure-keys.js';
import { ensureMissingKeysForSchema } from '../src/utils/ensure-missing-keys.js';

// A renamed field keeps the key of its first name, so a field with that name now needs another.

const elements = () => [
  { type: 'TextField', data_name: 'rooms' },
  {
    type: 'Section',
    data_name: 'part',
    elements: [{ type: 'TextField', data_name: 'spaces', key: generateKey('rooms') }],
  },
];

test('a key that is missing is not made like one that is there', () => {
  const fields = elements();
  assert.equal(ensureMissingKeysForSchema(fields), 2);
  assert.equal(fields[0].key, generateKey('rooms_2'));
  assert.equal(fields[1].key, generateKey('part'));
  assert.equal(fields[1].elements[0].key, generateKey('rooms'));
  assert.equal(ensureMissingKeysForSchema(undefined), 0);
});

test('conditions that name a field go by the key it is given', () => {
  const fields = [
    ...elements(),
    { type: 'TextField', data_name: 'why', visible_conditions: { field_id: 'rooms' } },
  ];
  ensureKeysForSchema(fields);
  assert.equal(fields[2].visible_conditions.field_id, generateKey('rooms_2'));
});
