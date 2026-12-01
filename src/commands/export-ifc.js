import { readFile, writeFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { convertBuildingPlanToIfc } from 'form0-exporter-ifc';

async function exportIfcCommand(inputPath, options) {
  const extension = extname(inputPath);
  const basename = extension ? inputPath.slice(0, -extension.length) : inputPath;
  const outputPath = options.output ?? `${basename}.ifc`;
  try {
    const plan = JSON.parse(await readFile(inputPath, 'utf8'));
    const { ifc, schema, diagnostics } = convertBuildingPlanToIfc(plan, options);
    await writeFile(outputPath, ifc, { flag: 'wx' });
    for (const { code, path, message } of diagnostics) {
      console.error(`[${code}] ${path.join('/')} — ${message}`);
    }
    console.log(`Wrote ${schema} BuildingPlan export to ${outputPath}`);
    return true;
  } catch (error) {
    console.error(
      error.code === 'EEXIST'
        ? `IFC output already exists at ${outputPath}. Choose another output path.`
        : `IFC export failed: ${error.message}`
    );
    return false;
  }
}

export function registerIfcExport(command, interactive) {
  command
    .command('ifc')
    .argument('<plan>', 'Path to a full or compact BuildingPlan JSON export')
    .option('-o, --output <file>', 'Output path (defaults to the input name with .ifc)')
    .option('--schema <version>', 'IFC4 or IFC2X3 (compatibility)', 'IFC4')
    .description('Export BuildingPlan geometry to IFC')
    .action(async (inputPath, options) => {
      const success = await exportIfcCommand(inputPath, options);
      if (!success && !interactive) process.exitCode = 1;
    });
}
