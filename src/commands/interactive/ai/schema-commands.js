import path from 'node:path';
import fs from 'fs-extra';
import { formatSchemaDiffLines } from '../../../ai/diff-format.js';
import { renamingLines, renamingsIn } from '../../../schema-edit/renaming-lines.js';
import { formatSchemaPreviewLines } from '../../../utils/display-utils.js';
import { confirmOverwrite } from '../../schema.js';
import { isYes } from './ai-texts.js';

const diagnosticLine = ({ source, message }) => `  ${source ? `${source}: ` : ''}${message}`;
const warningLine = ({ source, message }) => `  Warning${source ? ` (${source})` : ''}: ${message}`;

/**
 * What one does with a form's schema in the AI mode: the commands on the draft that the AI proposes
 * and the user applies (`manager.workspace`), and what is said when a request is done.
 * @param {object} manager the AI mode, with the shell's `schemaManager`, `engineRunner`,
 *   `serverManager` and `readline`
 */
export function createSchemaCommands(manager) {
  const { schemaManager, engineRunner, serverManager } = manager;

  async function apply([asked]) {
    const { workspace } = manager;
    if (!workspace.getPendingProposal()) throw new Error('There is no pending AI proposal');
    const wasUnsaved = !workspace.schemaPath;
    let target = asked || workspace.schemaPath;
    if (!target)
      target = (await manager.ask('Schema path [form.schema.json]')) || 'form.schema.json';
    target = path.resolve(target);
    if (!workspace.schemaPath && (await fs.pathExists(target))) {
      const allowed = await confirmOverwrite(target, { readlineInterface: manager.readline });
      if (!allowed) return;
    }
    await workspace.apply({ schemaPath: target });
    if (wasUnsaved) await manager.agent.adoptSchemaPath();
    manager.write(`Applied AI proposal to ${target}`, 'success');
    await manager.fill.follow();
  }

  function validate() {
    const { valid, diagnostics } = manager.workspace.validateCurrent();
    if (!valid) {
      manager.write('Working schema validation failed.', 'error');
      manager.writeLines(diagnostics.map(diagnosticLine));
      return;
    }
    manager.write('Working schema is valid.', 'success');
    const warnings = diagnostics.filter(({ severity }) => severity === 'warning');
    if (warnings.length > 0) manager.writeLines(warnings.map(warningLine));
  }

  async function serve(args) {
    await serverManager.handleServeCommand(args, { allowNoSchema: true });
    if (serverManager.isServerRunning()) await manager.workspace.publishCurrent();
  }

  /** @returns {Promise<boolean>} whether another form was loaded */
  async function load(args) {
    const target = await schemaManager.resolveLoadTarget(args);
    if (!target) return false;
    if (manager.workspace.getPendingProposal()) {
      const answer = await manager.ask(
        'Discard the unapplied proposal and load another form? (y/N)'
      );
      if (!isYes(answer)) {
        manager.write('Load cancelled; the proposal remains available.', 'muted');
        return false;
      }
    }
    if (!(await manager.fill.mayClose())) {
      manager.write('Load cancelled; the record stays open.', 'muted');
      return false;
    }
    const schema = await schemaManager.prepareSchema(target.path);
    const workspace = manager.createWorkspace(schema, target.path);
    const agent = await manager.createAgent(workspace);
    const previousAgent = manager.agent;

    schemaManager.adoptSchema(schema, target.path);
    // A record is of the form it was opened on.
    await manager.fill.close({ always: true });
    manager.workspace = workspace;
    manager.agent = agent;
    manager.schemaAgent = agent;
    manager.models.forgetConsent();
    engineRunner.resetEngine();
    serverManager.updateDevServerSchema();
    await previousAgent?.dispose();
    manager.write(`Loaded ${target.displayPath || target.path}.`, 'success');
    return true;
  }

  function diff(args) {
    if (args.length > 0 && (args.length !== 1 || args[0] !== '--pending')) {
      throw new Error('Usage: /diff [--pending]');
    }
    const { workspace } = manager;
    const [changes, title] =
      args[0] === '--pending'
        ? [workspace.getPendingDiff(), 'Pending']
        : [workspace.getCumulativeDiff(), 'Cumulative'];
    manager.writeLines(formatSchemaDiffLines(changes, title));
  }

  const preview = () =>
    manager.writeLines(formatSchemaPreviewLines(manager.workspace.getCurrentSchema()));

  return {
    commands: {
      load,
      preview,
      p: preview,
      validate,
      serve,
      json: () =>
        manager.writeLines(
          JSON.stringify(manager.workspace.getCurrentSchema(), null, 2).split('\n')
        ),
      diff,
      apply,
      async discard() {
        await manager.workspace.discard();
        manager.write('Discarded AI proposal.', 'success');
      },
      async undo() {
        await manager.workspace.undo();
        await manager.workspace.preview();
        manager.write('Undo staged; inspect it and use /apply to confirm.', 'warning');
      },
    },

    carryOut: (request) => manager.agent.prompt(request),

    /** Says what there is to apply, once the requests are done; `response`: the last one's text. */
    showOutcome(response) {
      const proposal = manager.workspace.getPendingProposal();
      if (!proposal) {
        manager.write('No pending schema changes. Nothing to apply.', 'muted');
        return;
      }
      if (!String(response || '').trim()) {
        const summary = String(proposal.summary || '').trim();
        manager.write(
          summary
            ? `Proposed changes: ${summary}`
            : `Proposed ${proposal.operations.length} schema mutation(s).`,
          'success'
        );
      }
      for (const renaming of renamingsIn(proposal))
        manager.writeLines(renamingLines(proposal.schema, renaming));
      manager.write(
        'Proposal ready: /preview, /diff, /apply, /discard, or ask for a revision.',
        'accent'
      );
    },

    /** Lets go of a proposal that isn't applied. @returns {Promise<boolean>} whether to leave */
    async leave() {
      if (manager.workspace?.getPendingProposal()) {
        const answer = await manager.ask('Discard the unapplied proposal and exit AI mode? (y/N)');
        if (!isYes(answer)) {
          manager.write('Exit cancelled; the proposal remains available.', 'muted');
          return false;
        }
      }
      if (manager.workspace) await manager.workspace.discard();
      return true;
    },
  };
}
