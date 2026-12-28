import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandHandler } from '../src/commands/interactive/command-handler.js';
import {
  AI_HELP_COMMANDS,
  AIManager,
  formatAIHelpLines,
  formatAIStatusLines,
  formatAuthPrompt,
} from '../src/commands/interactive/managers/ai-manager.js';
import { ShellCore } from '../src/commands/interactive/shell-core.js';
import { getFormAuthoringContext } from 'form0-core';
import { AISchemaWorkspace } from '../src/ai/schema-workspace.js';
import { FORM0_AI_SYSTEM_PROMPT } from '../src/ai/system-prompt.js';
import { field } from './helpers/schema-editing.js';

function plain(value) {
  return value.replace(/\u001b\[[0-9;]*m/g, '');
}

test('shell prompt composes server and AI state', () => {
  const shell = new ShellCore({}, {}, { cleanup() {} });
  shell.serverManager = { isServerRunning: () => true };
  shell.aiMode = true;
  assert.equal(plain(shell.getPromptString()), 'form0(server,schema,ai)> ');
  shell.aiBusy = true;
  assert.equal(plain(shell.getPromptString()), 'form0(server,schema,ai,busy)> ');
});

test('AI entry is allowed with a running server and routes requests to AI mode', async () => {
  const inputs = [];
  const aiManager = {
    isActive: () => true,
    handleCommand: async (input) => inputs.push(input),
  };
  const handler = new CommandHandler(
    {},
    {},
    {},
    { isServerRunning: () => true },
    {},
    null,
    null,
    aiManager
  );
  assert.equal(handler.isCommandAllowedInServerMode('ai', []).allowed, true);
  await handler.handleCommand('Add a total');
  assert.deepEqual(inputs, ['Add a total']);
});

test('AI help descriptions use one aligned column', () => {
  const lines = formatAIHelpLines();
  const descriptionColumns = lines.map((line, index) => line.indexOf(AI_HELP_COMMANDS[index][1]));
  assert.equal(new Set(descriptionColumns).size, 1);
  assert.ok(AI_HELP_COMMANDS.every(([, description]) => description.length > 0));
});

test('AI replies follow the language of the latest request', () => {
  assert.match(FORM0_AI_SYSTEM_PROMPT, /language of the user's latest request/);
  assert.match(FORM0_AI_SYSTEM_PROMPT, /Do not carry a language choice forward/);
});

test('the operations the schema AI is told to use on a building plan are the installed ones', () => {
  const { commands: catalog } = getFormAuthoringContext({
    schema: { form: { name: 'Any', description: null, elements: [] } },
  });
  assert.match(FORM0_AI_SYSTEM_PROMPT, /plan_node/);
  assert.ok(catalog.some(({ parameters }) => parameters.plan_node));
  assert.match(FORM0_AI_SYSTEM_PROMPT, /update_plan_node/);
  assert.ok(catalog.some(({ name }) => name === 'update_plan_node'));
});

test('authentication prompts do not duplicate trailing punctuation', () => {
  assert.equal(
    formatAuthPrompt('Select OpenAI Codex login method:'),
    'Select OpenAI Codex login method: '
  );
  assert.equal(formatAuthPrompt('API key'), 'API key: ');
  assert.equal(formatAuthPrompt('Continue?'), 'Continue? ');
});

test('browser authentication cancels the pending manual-code prompt', async () => {
  const controller = new AbortController();
  const output = [];
  const manager = new AIManager(
    {},
    {},
    {},
    {
      output: { write: (value) => output.push(value) },
      question: (_question, _options, _callback) => {},
    },
    {}
  );

  const pending = manager.authInteraction().prompt({
    type: 'manual_code',
    message: 'Complete login in your browser, or paste the authorization code here:',
    signal: controller.signal,
  });
  controller.abort();

  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(output, ['\n']);
});

test('AI status identifies the selected model and configured authentication', () => {
  const lines = formatAIStatusLines({
    schemaPath: '/project/order.json',
    draft: { operationCount: 2 },
    selectedModel: { provider: 'openai-codex', id: 'gpt-5.6-luna' },
    authentications: [
      {
        provider: 'openai-codex',
        type: 'oauth',
        source: 'stored',
        label: null,
        subscription: true,
      },
    ],
    cloudPolicy: { allowCloud: true, requiresConsent: false },
    conversation: 'persisted',
    activity: 'processing',
    queuedRequestCount: 2,
  });

  assert.ok(lines.some((line) => line.includes('Draft:') && line.includes('2 operation(s)')));
  assert.ok(lines.some((line) => line.includes('Provider:') && line.includes('openai-codex')));
  assert.ok(lines.some((line) => line.includes('Model:') && line.includes('gpt-5.6-luna')));
  assert.ok(lines.some((line) => line.includes('Activity:') && line.includes('processing')));
  assert.ok(lines.some((line) => line.includes('Queued follow-ups:') && line.endsWith('2')));
  assert.ok(lines.includes('    openai-codex  oauth (stored, subscription) [selected]'));
});

test('/status reports the current selection and /model opens the picker', async (context) => {
  const output = [];
  context.mock.method(console, 'log', (value) => output.push(plain(String(value))));
  const selections = [];
  const presentation = {
    write: (value) => output.push(plain(String(value))),
    writeLines: (lines) => output.push(...lines.map((line) => plain(String(line)))),
    select: async ({ items }) => {
      selections.push(items);
      return 'openai-codex/gpt-5.6-luna';
    },
  };
  const manager = new AIManager({}, {}, {}, {}, {}, { presentation });
  manager.agent = {
    model: { provider: 'openai-codex', id: 'gpt-5.6-luna' },
    listProviders: async () => [
      {
        id: 'openai-codex',
        name: 'OpenAI Codex',
        authTypes: ['oauth'],
        auth: { configured: true, source: 'stored' },
        models: ['gpt-5.6-luna'],
      },
    ],
    selectModel: async () => ({ provider: 'openai-codex', id: 'gpt-5.6-luna' }),
    getStatus: () => ({
      schemaPath: null,
      draft: null,
      selectedModel: { provider: 'openai-codex', id: 'gpt-5.6-luna' },
      authentications: [],
      cloudPolicy: { allowCloud: true, requiresConsent: false },
      conversation: 'persisted',
    }),
  };

  await manager.handleCommand('/status');
  await manager.handleCommand('/model');

  assert.ok(output.some((line) => line.includes('AI authoring status')));
  assert.equal(selections.length, 1);
  assert.match(selections[0][0].label, /current/);
  assert.ok(output.includes('Selected openai-codex/gpt-5.6-luna'));
});

test('AI mode routes every unprefixed input to AI', async () => {
  const aiInputs = [];
  const serverInputs = [];
  const aiManager = {
    isActive: () => true,
    handleCommand: async (input) => aiInputs.push(input),
  };
  const handler = new CommandHandler(
    { validateCurrentSchema: async () => serverInputs.push('validate') },
    {},
    {},
    {
      isServerRunning: () => true,
      handleServeCommand: async (args) => serverInputs.push(`serve ${args.join(' ')}`),
    },
    {},
    null,
    null,
    aiManager
  );

  await handler.handleCommand('p');
  await handler.handleCommand('preview');
  await handler.handleCommand('serve status');
  await handler.handleCommand('serve stop');
  await handler.handleCommand('validate');
  await handler.handleCommand('please stop the server after editing');

  assert.deepEqual(aiInputs, [
    'p',
    'preview',
    'serve status',
    'serve stop',
    'validate',
    'please stop the server after editing',
  ]);
  assert.deepEqual(serverInputs, []);
});

test('AI slash controls validate and serve the working draft', async () => {
  const output = [];
  const serverInputs = [];
  let published = 0;
  const manager = new AIManager(
    {},
    {},
    {
      handleServeCommand: async (args, options) => serverInputs.push({ args, options }),
      isServerRunning: () => true,
    },
    {},
    {},
    {
      presentation: {
        write: (value) => output.push(String(value)),
        writeLines: (lines) => output.push(...lines.map(String)),
      },
    }
  );
  manager.workspace = {
    validateCurrent: () => ({ valid: true, diagnostics: [] }),
    publishCurrent: async () => {
      published += 1;
    },
  };

  await manager.handleCommand('/validate');
  await manager.handleCommand('/serve --app --public-url exp://example');

  assert.ok(output.includes('Working schema is valid.'));
  assert.deepEqual(serverInputs, [
    {
      args: ['--app', '--public-url', 'exp://example'],
      options: { allowNoSchema: true },
    },
  ]);
  assert.equal(published, 1);
});

test('/load switches schema workspace and schema-specific session after confirmation', async () => {
  const adopted = [];
  let resetCount = 0;
  let updateCount = 0;
  let previousDisposed = 0;
  let initialized = 0;
  const schema = { form: { name: 'Loaded form', description: null, elements: [] } };
  const manager = new AIManager(
    {
      resolveLoadTarget: async () => ({ path: 'loaded.json', displayPath: 'loaded.json' }),
      prepareSchema: async () => schema,
      adoptSchema: (value, schemaPath) => adopted.push({ value, schemaPath }),
    },
    { resetEngine: () => (resetCount += 1) },
    {
      previewSchema: () => {},
      updateDevServerSchema: () => (updateCount += 1),
    },
    {},
    {},
    {
      presentation: {
        prompt: async () => 'yes',
        write: () => {},
        writeLines: () => {},
      },
      sessionFactory: () => ({
        initialize: async () => (initialized += 1),
        dispose: async () => {},
      }),
    }
  );
  manager.workspace = { getPendingProposal: () => ({ summary: 'Pending' }) };
  manager.agent = { dispose: async () => (previousDisposed += 1) };

  assert.equal(await manager.handleLoadCommand(['loaded.json']), true);
  assert.deepEqual(adopted, [{ value: schema, schemaPath: 'loaded.json' }]);
  assert.match(manager.workspace.schemaPath, /\/loaded\.json$/);
  assert.equal(initialized, 1);
  assert.equal(previousDisposed, 1);
  assert.equal(resetCount, 1);
  assert.equal(updateCount, 1);
});

test('/exit confirms before discarding an unapplied proposal', async (context) => {
  context.mock.method(console, 'log', () => {});
  const answers = ['n', 'yes'];
  const output = [];
  let discarded = 0;
  let disposed = 0;
  const manager = new AIManager(
    {},
    {},
    {},
    {},
    { setAIMode: () => {} },
    {
      presentation: {
        prompt: async () => answers.shift(),
        write: (value) => output.push(String(value)),
        writeLines: () => {},
      },
    }
  );
  manager.active = true;
  manager.workspace = {
    getPendingProposal: () => ({ summary: 'Pending' }),
    discard: async () => {
      discarded += 1;
    },
  };
  manager.agent = { dispose: async () => (disposed += 1) };

  assert.equal(await manager.exit(), false);
  assert.equal(manager.active, true);
  assert.equal(discarded, 0);
  assert.equal(await manager.exit(), true);
  assert.equal(manager.active, false);
  assert.equal(discarded, 1);
  assert.equal(disposed, 1);
  assert.ok(output.includes('Exit cancelled; the proposal remains available.'));
});

test('AI prints the staged summary when the model returns no text', async () => {
  const output = [];
  const manager = new AIManager(
    {},
    {},
    {},
    { terminal: false },
    { setAIBusy: () => {}, prompt: () => {} },
    {
      presentation: {
        write: (value) => output.push(String(value)),
        writeLines: () => {},
      },
    }
  );
  manager.workspace = {
    getPendingProposal: () => ({ summary: 'Correct the birth-town event', operations: [{}] }),
  };
  manager.agent = {
    model: { provider: 'ollama', id: 'local-model' },
    isCloudProvider: () => false,
    prompt: async () => '',
  };

  await manager.handleCommand('Make the correction');

  assert.ok(output.includes('Proposed changes: Correct the birth-town event'));
  assert.ok(
    output.includes('Proposal ready: /preview, /diff, /apply, /discard, or ask for a revision.')
  );
});

test('what a proposed new name changes elsewhere is said before it is applied', async () => {
  const output = [];
  const manager = new AIManager(
    {},
    {},
    {},
    { terminal: false },
    { setAIBusy: () => {}, prompt: () => {} },
    {
      presentation: {
        write: (value) => output.push(plain(String(value))),
        writeLines: (lines) => output.push(...lines.map(plain)),
      },
    }
  );
  manager.workspace = new AISchemaWorkspace({
    schema: {
      form: {
        name: 'Rooms',
        description: null,
        events: { code: "ON('change', 'rooms', function () { const seen = 'rooms'; });" },
        elements: [
          field('NumericField', 'rooms'),
          field('CalculatedField', 'double', { calculate: '$rooms * 2' }),
        ],
      },
    },
  });
  manager.agent = {
    model: { provider: 'ollama', id: 'local-model' },
    isCloudProvider: () => false,
    prompt: async () => {
      // In two steps: what the first one did is still in the proposal.
      for (const operation of [
        { command: 'update_field', field_key: 'rooms', changes: { data_name: 'spaces' } },
        { command: 'update_form', changes: { name: 'Spaces' } },
      ])
        manager.workspace.stage({
          baseRevision: manager.workspace.getRevision(),
          operations: [operation],
        });
      return 'Renamed.';
    },
  };
  await manager.handleCommand('Call it spaces');
  assert.deepEqual(output.slice(-5), [
    'Renaming "rooms" to "spaces" also changes what reads it:',
    '  • double (calculate)',
    "  • the form's events",
    '⚠️ The form\'s events still have "rooms" as a text. If it is this field, change it there too.',
    'Proposal ready: /preview, /diff, /apply, /discard, or ask for a revision.',
  ]);
  output.length = 0;
  await manager.handleCommand('/p');
  assert.ok(output.some((line) => line.includes('NumericField rooms [spaces]')));
});

test('messages submitted while AI is busy run later in FIFO order', async (context) => {
  context.mock.method(console, 'log', () => {});
  let releaseFirst;
  const firstPending = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const prompts = [];
  const busyStates = [];
  const manager = new AIManager(
    {},
    {},
    {},
    { terminal: false },
    {
      setAIBusy: (busy) => busyStates.push(busy),
      prompt: () => {},
    }
  );
  manager.workspace = { getPendingProposal: () => null };
  manager.agent = {
    model: { provider: 'ollama', id: 'local-model' },
    isCloudProvider: () => false,
    prompt: async (request) => {
      prompts.push(request);
      if (request === 'first') await firstPending;
      return `response:${request}`;
    },
  };

  const processing = manager.handleCommand('first');
  await new Promise((resolve) => setImmediate(resolve));
  await manager.handleCommand('second');
  await manager.handleCommand('third');
  assert.deepEqual(prompts, ['first']);
  assert.deepEqual(manager.queuedRequests, ['second', 'third']);

  releaseFirst();
  await processing;

  assert.deepEqual(prompts, ['first', 'second', 'third']);
  assert.deepEqual(busyStates, [true, false]);
  assert.equal(manager.isBusy(), false);
});

test('state-changing AI commands are blocked while processing', async () => {
  const manager = new AIManager({}, {}, {}, {}, {});
  manager.busy = true;
  await assert.rejects(manager.handleCommand('/model openai/example'), /unavailable while busy/);
});

test('/cancel aborts the active request and clears queued follow-ups', async (context) => {
  const output = [];
  context.mock.method(console, 'log', (value) => output.push(plain(String(value))));
  let rejectPrompt;
  const manager = new AIManager(
    {},
    {},
    {},
    { terminal: false },
    { setAIBusy: () => {}, prompt: () => {} }
  );
  manager.workspace = { getPendingProposal: () => null };
  manager.agent = {
    model: { provider: 'ollama', id: 'local-model' },
    isCloudProvider: () => false,
    prompt: () =>
      new Promise((_resolve, reject) => {
        rejectPrompt = reject;
      }),
    abort: async () => rejectPrompt(new Error('aborted')),
  };

  const processing = manager.handleCommand('first');
  await new Promise((resolve) => setImmediate(resolve));
  await manager.handleCommand('queued');
  await manager.handleCommand('/cancel');
  await processing;

  assert.deepEqual(manager.queuedRequests, []);
  assert.equal(manager.isBusy(), false);
  assert.ok(output.includes('[AI] Cancelling request…'));
  assert.ok(output.includes('[AI] Request cancelled; queued follow-ups cleared.'));
  assert.ok(!output.some((line) => line.startsWith('❌')));
});
