import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreviewSessionManager } from '../src/server/preview-events/session-manager.js';
import { createPreviewEventClient } from '../src/server/static/preview-event-client.js';
import { fixture, at, part } from './fixtures/building-plan-v2.js';

// G33 (aligned 2026-12-16): the preview's plan editor runs on the server, so the page sends its
// locale and the form's measurement system when it opens the session; the plan's questions come
// back in that language, their values as the fields show them. Before, the server's editor had
// neither: English, metres.

/** Opens the floor and its first room, then sets that room's clear height (metres) and blurs it. */
async function roomHeight(request, height) {
  const f = fixture();
  const manager = createPreviewSessionManager({
    getSchema: () => f.schema,
    serializeRecord: (_schema, state) => state,
  });
  try {
    const started = await manager.create({
      state: f.record,
      configuration: { lifecycle: false, recordKind: 'existing' },
      ...request,
    });
    let sequence = 0;
    const command = (body) =>
      manager.command({ sessionId: started.sessionId, sequence: ++sequence, ...body });
    let path = [];
    let scopeId = started.scopes[0].scopeId;
    let result;
    for (const key of ['floors', 'rooms']) {
      const rows = at(f.record, path).repeatable[f.nodes[key].preferredKey];
      path = [...path, part(f.nodes[key].preferredKey, rows[0])];
      result = await command({ action: 'open-row', instancePath: path, parentScopeId: scopeId });
      assert.deepEqual(result.issues, []);
      scopeId = result.scopes.find((scope) => scope.instancePath.length === path.length).scopeId;
    }
    const field = f.nodes.rooms.fieldsByOriginalDataName.room_structural_clear_height.dataName;
    await command({
      action: 'update',
      scopeId,
      instancePath: path,
      values: { [field]: height },
      fieldKey: field,
    });
    // The field's blur, as the page sends it.
    result = await command({
      action: 'building-plan-complete',
      scopeId,
      instancePath: path,
      fieldKey: field,
    });
    return result.presentations.filter((operation) => operation.operation === 'MESSAGEBOX');
  } finally {
    manager.disposeAll();
  }
}

test('the page’s locale and measurement system word the server’s plan questions', async () => {
  const [question] = await roomHeight({ locale: 'fr', measurementSystem: 'imperial' }, 2.5);
  assert.equal(question.params.title, 'Mur partagé : choisir une valeur');
  assert.deepEqual(
    question.params.buttons.map((button) => button.label),
    [`Chambre (pièce 1) : 8' 2 7/16"`, `Chambre (pièce 2) : 9' 10 1/8"`, 'Annuler la modification']
  );
});

test('without them, the form’s measurement system and English; an unknown system is the form’s', async () => {
  const [question] = await roomHeight({ measurementSystem: 'metric' }, 2.5);
  assert.equal(question.params.title, 'Shared wall: choose one value');
  assert.deepEqual(
    question.params.buttons.map((button) => button.label),
    ['Bedroom (room 1): 2.5 m', 'Bedroom (room 2): 3 m', 'Cancel edit']
  );
});

test('the page opens its session with its locale and the form’s measurement system', async () => {
  const sent = [];
  const client = createPreviewEventClient({
    fetch: async (url, options) => {
      sent.push([url, JSON.parse(options.body)]);
      return {
        ok: true,
        json: async () => ({
          sessionId: 'session',
          sequence: 0,
          status: 'completed',
          issues: [],
          state: { values: {}, repeatable: {} },
          scopes: [{ scopeId: 'root', instancePath: [] }],
          diagnostics: [],
          presentations: [],
        }),
      };
    },
    present: async () => {},
    accept: () => {},
  });
  await client.start(
    { lifecycle: false, recordKind: 'new' },
    {},
    {},
    {
      locale: 'fr',
      measurementSystem: 'imperial',
    }
  );
  const [, body] = sent.find(([url]) => url.endsWith('preview-session'));
  assert.equal(body.locale, 'fr');
  assert.equal(body.measurementSystem, 'imperial');
});
