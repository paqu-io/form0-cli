import { serveBuildingPlanAssets } from './building-plan-assets.js';
import { validatePreviewStorageOptions } from './preview-events/storage.js';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { createPreviewSessionManager } from './preview-events/session-manager.js';
import path from 'path';
import {
  createFormEngine,
  createRecordEvaluator,
  WarningSystem,
  buildRepeatableMetadata,
  expandBuildingPlanSchema,
} from 'form0-core';
import { createRecordBackend, hasRecordCollections, serializeRecord } from 'form0-core/session';
import { fileURLToPath } from 'url';
import { getLocale, t, getRawTranslation, setLocale } from '../utils/i18n.js';
import { connectorManager } from '../utils/connector-manager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function pickStateSlice(stateMap, fieldNames, { omitFalsy = false } = {}) {
  const result = {};
  if (!stateMap) return result;

  fieldNames.forEach((name) => {
    if (!Object.prototype.hasOwnProperty.call(stateMap, name)) {
      return;
    }
    const value = stateMap[name];
    if (omitFalsy && !value) {
      return;
    }
    result[name] = value;
  });

  return result;
}

function appendOwnedDiagnostics(snapshot, fieldNames, instancePath, target) {
  const owned = new Set(fieldNames);
  for (const diagnostic of snapshot) {
    if (!owned.has(diagnostic.fieldName)) continue;
    target.push({
      ...diagnostic,
      context: {
        ...diagnostic.context,
        instancePath: instancePath.map((part) => ({ ...part })),
      },
    });
  }
}

function mainFieldNames(metadata) {
  return [...metadata.fieldOwnership]
    .filter(([, info]) => info.parentPath.length === 0)
    .map(([name]) => name);
}

function createRequestWarnings() {
  return new WarningSystem({
    enableConsoleWarnings: false,
    enableCollection: true,
    throttleMs: 0,
  });
}

function evaluateRepeatableInstance({
  schema,
  repInfo,
  instance,
  parentValues,
  engineOptions,
  parentInstancePath = [],
  index,
}) {
  const fieldNames = Array.from(repInfo.fields.keys());
  const instanceId = instance?.id ?? instance?.record_id ?? null;
  const instancePath = [
    ...parentInstancePath,
    {
      repeatableKey: repInfo.preferredKey,
      instanceId,
      index,
      identity: instanceId == null ? 'position' : 'id',
    },
  ];

  // Merge parent values with direct instance values for evaluation
  const mergedValues = {
    ...parentValues,
    ...(instance?.values || {}),
  };

  const engine = createFormEngine({
    schema,
    initialValues: mergedValues,
    helpers: engineOptions.helpers,
    security: engineOptions.security,
    warningSystem: engineOptions.warningSystem,
    diagnostics: { console: false },
    onDiagnostics: (snapshot) =>
      appendOwnedDiagnostics(snapshot, fieldNames, instancePath, engineOptions.diagnostics),
  });

  engine.eval();
  const evaluatedState = engine.getState();

  const valuesSlice = pickStateSlice(evaluatedState.values, fieldNames);
  const errorsSlice = pickStateSlice(evaluatedState.errors, fieldNames, { omitFalsy: true });
  const visibleSlice = pickStateSlice(evaluatedState.visible, fieldNames);
  const requiredSlice = pickStateSlice(evaluatedState.required, fieldNames);
  const readOnlySlice = pickStateSlice(evaluatedState.read_only, fieldNames);

  // Prepare values for nested repeatables
  const nextParentValues = { ...parentValues };
  Object.entries(valuesSlice).forEach(([key, value]) => {
    nextParentValues[key] = value;
  });

  const nestedRepeatable = {};
  for (const [, childRepInfo] of repInfo.children) {
    const childInstances = instance?.repeatable?.[childRepInfo.preferredKey] || [];
    if (!Array.isArray(childInstances) || childInstances.length === 0) {
      continue;
    }

    const evaluatedChildren = childInstances.map((childInstance, childIndex) =>
      evaluateRepeatableInstance({
        schema,
        repInfo: childRepInfo,
        instance: childInstance,
        parentValues: nextParentValues,
        engineOptions,
        parentInstancePath: instancePath,
        index: childIndex,
      })
    );

    if (evaluatedChildren.length > 0) {
      nestedRepeatable[childRepInfo.preferredKey] = evaluatedChildren;
    }
  }

  return {
    ...instance,
    id: instance?.id ?? instance?.record_id ?? null,
    values: valuesSlice,
    errors: errorsSlice,
    visible: visibleSlice,
    required: requiredSlice,
    read_only: readOnlySlice,
    repeatable: nestedRepeatable,
  };
}

function evaluateRepeatableState({ schema, baseValues, repeatableInput, metadata, engineOptions }) {
  const result = {};

  for (const [, repInfo] of metadata.repeatableSectionTree) {
    if (repInfo.parentPath.length > 0) {
      continue;
    }

    const instances = repeatableInput?.[repInfo.preferredKey] || [];
    if (!Array.isArray(instances) || instances.length === 0) {
      continue;
    }

    const evaluatedInstances = instances.map((instance, index) =>
      evaluateRepeatableInstance({
        schema,
        repInfo,
        instance,
        parentValues: baseValues,
        engineOptions,
        index,
      })
    );

    if (evaluatedInstances.length > 0) {
      result[repInfo.preferredKey] = evaluatedInstances;
    }
  }

  return result;
}

export function createApp(getCurrentSchema, getSchemaSource, projectDir, options = {}) {
  validatePreviewStorageOptions(options);
  const app = express();
  const previewJson = () => express.json({ limit: options.previewRequestLimit || '16mb' });

  const unsupportedEventWarnings = new Set();

  function warnUnsupportedEvents(preparedSchema) {
    if (unsupportedEventWarnings.has('edit-record')) {
      return;
    }
    const code = preparedSchema?.form?.events?.code;
    if (typeof code !== 'string') {
      return;
    }
    if (!/\bON\s*\(\s*['"]edit-record['"]/i.test(code)) {
      return;
    }
    unsupportedEventWarnings.add('edit-record');
    console.warn(
      '[form0-cli] Legacy preview skips edit-record handlers. Portable preview events in Form Settings support them.'
    );
  }

  // Initialize connector manager with configuration
  async function initializeConnectors() {
    try {
      await connectorManager.loadConnectorConfig({ projectDir });

      // Auto-load connectors marked for auto-loading
      const config = connectorManager.config;
      for (const [connectorName, connectorConfig] of Object.entries(config)) {
        if (connectorConfig.enabled && connectorConfig.autoLoad) {
          try {
            console.log(`Auto-loading connector: ${connectorName}`);
            await connectorManager.loadConnector(connectorName);
          } catch (error) {
            console.warn(`Failed to auto-load connector '${connectorName}':`, error.message);
          }
        }
      }
    } catch (error) {
      console.warn('Failed to initialize connector manager:', error.message);
    }
  }

  // Initialize connectors when the app is created
  initializeConnectors();

  function getPreparedSchemaPayload(schemaOverride = null) {
    const schema = schemaOverride || getCurrentSchema();
    if (!schema) {
      return null;
    }

    const { schema: preparedSchema, buildingPlanMeta } = expandBuildingPlanSchema(schema);
    warnUnsupportedEvents(preparedSchema);
    return {
      schema: preparedSchema,
      source: schemaOverride
        ? 'Request Schema'
        : getSchemaSource
          ? getSchemaSource()
          : 'Current Schema',
      buildingPlanMeta,
      diagnosticsConsole: options.diagnostics !== false,
      expoApp: options.expoApp === true,
    };
  }

  // Serve static files
  // Only the two dependency-free value modules are exposed to preview's browser adapter.
  const coreValueAssetLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
  for (const asset of ['field-value-normalization.js', 'record-data.js']) {
    const file = fileURLToPath(new URL(`./utilities/${asset}`, import.meta.resolve('form0-core')));
    app.get(`/form0-core/${asset}`, coreValueAssetLimiter, (_req, res) =>
      res.sendFile(asset, { root: path.dirname(file) })
    );
  }
  serveBuildingPlanAssets(app);
  app.use(express.static(path.join(__dirname, 'static')));

  // Serve supporting images from the current project directory
  app.use('/supporting-images', express.static(path.join(projectDir, 'supporting-images')));

  // API endpoint to get current schema
  app.get('/api/schema', (req, res) => {
    const payload = getPreparedSchemaPayload();
    if (!payload) {
      // The preview's empty state points to `load` when the CLI is interactive.
      // expoApp: the preview says the app itself opens on the phone.
      return res.status(404).json({
        error: 'No schema loaded',
        interactive: options.interactive === true,
        expoApp: options.expoApp === true,
      });
    }
    res.json(payload);
  });

  // API endpoint to get current locale and translations
  app.get('/api/locale', (req, res) => {
    const locale = getLocale();
    if (!getRawTranslation('client')) setLocale(locale);
    const clientTranslations = getRawTranslation('client') || {};
    res.json({ locale, translations: clientTranslations });
  });

  // API endpoint to get default values from schema
  app.get('/api/default-values', async (req, res) => {
    try {
      const payload = getPreparedSchemaPayload();
      if (!payload) {
        return res.status(404).json({ error: 'No schema loaded' });
      }
      const { schema } = payload;

      const result = await createRecordBackend({
        schema,
        diagnostics: { console: false },
      }).evaluateScope({ values: {}, repeatable: {} }, { instancePath: [] });
      if (result.status !== 'evaluated')
        throw new Error(result.issues[0]?.message || 'Evaluation failed.');
      res.json({ defaultValues: result.state.values || {}, diagnostics: result.diagnostics });
    } catch (err) {
      console.error('Error getting default values:', err);
      res.status(400).json({ error: err.message });
    }
  });

  // API endpoint to run engine with values
  const previewSessions = createPreviewSessionManager({
    getSchema: () => getPreparedSchemaPayload()?.schema,
    submissionOptions: options.submissionOptions,
    onResolveHiddenValue: options.onResolveHiddenValue,
    storageAdapter: options.storageAdapter,
    evaluationOptions: options.engineOptions,
    serializeRecord: (schema, state, recordOptions) =>
      serializeRecord(schema, state, recordOptions, true),
  });
  app.post('/api/preview-session', previewJson(), async (req, res) => {
    try {
      res.json(await previewSessions.create(req.body));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });
  app.post('/api/preview-events', previewJson(), async (req, res) => {
    try {
      res.json(await previewSessions.command(req.body));
    } catch (error) {
      res.status(400).json({ error: error.message });
    }
  });
  app.post('/api/preview-cancel', previewJson(), (req, res) =>
    res.json(previewSessions.cancel(req.body))
  );
  app.post('/api/preview-persist', previewJson(), async (req, res) => {
    try {
      res.json(await previewSessions.persist(req.body));
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  });
  app.post('/api/preview-dispose', previewJson(), (req, res) => {
    previewSessions.dispose(req.body?.sessionId);
    res.json({ status: 'disposed' });
  });

  app.post('/api/engine', previewJson(), async (req, res) => {
    try {
      const payload = getPreparedSchemaPayload();
      if (!payload) {
        return res.status(404).json({ error: 'No schema loaded' });
      }
      const { schema } = payload;

      const { values = {}, repeatable = {}, eventType, fieldKey } = req.body;
      if (hasRecordCollections(schema)) {
        const result = await createRecordEvaluator({
          schema,
          ...options.engineOptions,
          diagnostics: { console: false },
        }).evaluate({ values, repeatable }, { mode: 'accepted' });
        if (result.status !== 'evaluated')
          throw new Error(result.issues[0]?.message || 'Record evaluation failed.');
        const events = eventType
          ? createFormEngine({
              schema,
              initialValues: result.snapshot.values,
              ...options.engineOptions,
              diagnostics: { console: false },
            })
          : null;
        return res.json({
          ...result.snapshot,
          operations: events?.trigger(eventType, fieldKey) || [],
          warnings: [],
          diagnostics: result.diagnostics,
        });
      }

      // Collections are request-scoped; presentation deduplication belongs to the client.
      const metadata = buildRepeatableMetadata(schema.form?.elements || []);
      const engineOptions = {
        helpers: {},
        security: { mode: 'development' },
        warningSystem: createRequestWarnings(),
        diagnostics: [],
      };

      const engine = createFormEngine({
        schema: schema,
        initialValues: values,
        helpers: engineOptions.helpers, // builtins are included by default in createFormEngine
        security: engineOptions.security, // Enable development mode for better warnings
        warningSystem: engineOptions.warningSystem,
        diagnostics: { console: false },
        onDiagnostics: (snapshot) =>
          appendOwnedDiagnostics(snapshot, mainFieldNames(metadata), [], engineOptions.diagnostics),
      });

      engine.eval();
      const state = engine.getState();

      const evaluatedRepeatable = evaluateRepeatableState({
        schema,
        baseValues: state.values || {},
        repeatableInput: repeatable,
        metadata,
        engineOptions,
      });

      const responseState = {
        ...state,
        repeatable: evaluatedRepeatable,
      };

      // Handle event triggering if specified (backward compatible - existing calls don't include eventType)
      let operations = [];
      if (eventType) {
        operations = engine.trigger(eventType, fieldKey);

        // Log events on server (simple format for now)
        operations.forEach((op) => {
          let message = '';

          // Format message based on operation type
          if (op.operation === 'ALERT') {
            message = `"${op.params.message}"`;
          } else if (op.operation === 'SETVALUE') {
            message = `"${op.params.fieldDataName}" = ${JSON.stringify(op.params.valueToSet)}`;
          } else {
            message = JSON.stringify(op.params);
          }

          if (fieldKey) {
            console.log(`🔴 [FORM EVENT] ${eventType}:${fieldKey} → ${op.operation}: ${message}`);
          } else {
            console.log(`🔴 [FORM EVENT] ${eventType} → ${op.operation}: ${message}`);
          }
        });
      }

      // Calculation warnings are already represented by the structured snapshot.
      const collectedWarnings = engineOptions.warningSystem
        .getCollectedWarnings()
        .filter((warning) => warning.context?.type !== 'calculation');

      // Return state with operations and warnings (backward compatible - existing clients ignore warnings)
      res.json({
        ...responseState,
        operations,
        warnings: collectedWarnings,
        diagnostics: engineOptions.diagnostics,
      });
    } catch (err) {
      console.error('Engine evaluation error:', err);
      res.status(400).json({ error: err.message });
    }
  });

  // API endpoint to create structured record
  app.post('/api/create-record', previewJson(), (req, res) => {
    try {
      const schemaOverride = req.body?.schema;
      if (
        schemaOverride !== undefined &&
        schemaOverride !== null &&
        (typeof schemaOverride !== 'object' || !schemaOverride.form)
      ) {
        return res
          .status(400)
          .json({ error: 'Invalid schema payload. Expected a schema with a form property.' });
      }

      const payload = getPreparedSchemaPayload(schemaOverride || null);
      if (!payload) {
        return res.status(404).json({ error: 'No schema loaded' });
      }
      const { schema } = payload;

      const { state, options = {} } = req.body;

      if (!state) {
        return res.status(400).json({ error: 'Form state is required' });
      }

      const structuredRecord = serializeRecord(schema, state, options);

      res.json({ record: structuredRecord });
    } catch (err) {
      console.error('Error creating structured record:', err);
      res.status(400).json({ error: err.message });
    }
  });

  // API endpoint to submit record to connectors
  app.post('/api/submit-record', previewJson(), async (req, res) => {
    try {
      if (options.storageAdapter) {
        const result = await previewSessions.persist(req.body);
        return res.json({ ...result, success: !result.issues?.length });
      }
      const { record } = req.body;

      if (!record) {
        return res.status(400).json({
          error: 'Record is required',
          connectorResults: [],
        });
      }

      // Check if any connectors are loaded
      const loadedConnectors = connectorManager.getLoadedConnectors();

      if (loadedConnectors.length === 0) {
        return res.json({
          success: true,
          message: 'Record processed successfully (no connectors configured)',
          connectorResults: [],
          record: record,
        });
      }

      // Submit to all loaded connectors
      const connectorResults = await connectorManager.submitToConnectors(record);

      // Determine overall success based on connector results
      const hasSuccessfulConnector = connectorResults.some((result) => result.success);
      const hasFailedConnector = connectorResults.some((result) => !result.success);

      let overallMessage = '';
      if (connectorResults.length === 0) {
        overallMessage = 'Record processed successfully (no connectors configured)';
      } else if (hasSuccessfulConnector && !hasFailedConnector) {
        overallMessage = `Record submitted successfully to ${connectorResults.length} connector(s)`;
      } else if (hasSuccessfulConnector && hasFailedConnector) {
        const successCount = connectorResults.filter((r) => r.success).length;
        const failCount = connectorResults.filter((r) => !r.success).length;
        overallMessage = `Partial success: ${successCount} connector(s) succeeded, ${failCount} failed`;
      } else {
        overallMessage = 'All connector submissions failed';
      }

      // Log submission results
      console.log(`📝 [FORM SUBMISSION] ${overallMessage}`);
      connectorResults.forEach((result) => {
        const status = result.success ? '✅' : '❌';
        const details = result.success
          ? result.message || 'Success'
          : result.error || 'Unknown error';
        console.log(`   ${status} ${result.connector}: ${details}`);
      });

      res.json({
        success: !hasFailedConnector,
        message: overallMessage,
        connectorResults: connectorResults,
        record: record,
      });
    } catch (err) {
      console.error('Error submitting record to connectors:', err);
      res.status(500).json({
        error: err.message,
        connectorResults: [],
      });
    }
  });

  // API endpoint to get connector status
  app.get('/api/connectors/status', async (req, res) => {
    try {
      const loadedConnectors = connectorManager.getLoadedConnectors();
      const healthChecks = await connectorManager.healthCheckAll();
      const metadata = connectorManager.getAllConnectorMetadata();

      res.json({
        connectors: loadedConnectors,
        health: healthChecks,
        metadata: metadata,
      });
    } catch (err) {
      console.error('Error getting connector status:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // API endpoint to test connector connection
  app.post('/api/connectors/test', express.json(), async (req, res) => {
    try {
      const { connectorName, config = {} } = req.body || {};

      if (!connectorName) {
        return res.status(400).json({ error: 'Connector name is required' });
      }
      if (!connectorManager.config) {
        await connectorManager.loadConnectorConfig({ projectDir });
      }
      if (!Object.prototype.hasOwnProperty.call(connectorManager.config || {}, connectorName)) {
        return res.status(404).json({ error: 'Connector is not configured for this project' });
      }

      const testResult = await connectorManager.testConnector(connectorName, config);

      res.json({
        connector: connectorName,
        ...testResult,
      });
    } catch (err) {
      console.error('Error testing connector:', err);
      res.status(500).json({ error: err.message });
    }
  });

  return app;
}
