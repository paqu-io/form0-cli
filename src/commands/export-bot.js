import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';

async function exportBotCommand(inputPath, { output, scopeIri, sourceRevision, sourcePlanIri }) {
  const extension = extname(inputPath);
  const basename = extension ? inputPath.slice(0, -extension.length) : inputPath;
  const outputPath = output ?? `${basename}.ttl`;
  try {
    const plan = JSON.parse(await readFile(inputPath, 'utf8'));
    const { convertBuildingPlanToBot } = await import('form0-exporter-bot');
    const { turtle, conforms, diagnostics } = await convertBuildingPlanToBot(plan, {
      scopeIri,
      sourceRevision,
      sourcePlanIri,
    });
    if (!conforms) {
      console.error('BOT export failed: graph does not conform to the form0 SHACL profile.');
      for (const { focusNode, path, rule, messages } of diagnostics) {
        const location = path ? `${focusNode} (${path})` : focusNode;
        console.error(`[${rule}] ${location} — ${messages.join('; ')}`);
      }
      return false;
    }

    await writeFile(outputPath, turtle, { flag: 'wx' });
    console.log(`Wrote BOT Turtle export to ${outputPath}`);
    return true;
  } catch (error) {
    const location =
      Array.isArray(error.path) && error.path.length ? ` (${error.path.join('/')})` : '';
    console.error(
      error.code === 'EEXIST'
        ? `BOT output already exists at ${outputPath}. Choose another output path.`
        : `BOT export failed${location}: ${error.message}`
    );
    return false;
  }
}

export function registerBotExport(command, interactive) {
  command
    .command('bot')
    .argument('<plan>', 'Path to a compact BuildingPlan geometry JSON export (v1)')
    .requiredOption('--scope-iri <iri>', 'Stable absolute HTTP(S) IRI identifying this plan')
    .option('-o, --output <file>', 'Output path (defaults to the input name with .ttl)')
    .option('--source-revision <id>', 'Authoritative source snapshot ID')
    .option('--source-plan-iri <iri>', 'Absolute HTTP(S) IRI of the matching compact plan')
    .description('Export BuildingPlan topology to SHACL-validated BOT Turtle')
    .action(async (inputPath, options) => {
      const success = await exportBotCommand(inputPath, options);
      if (!success && !interactive) process.exitCode = 1;
    });
}
