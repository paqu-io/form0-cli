import * as core from 'form0-core';

export const COMMAND_CONTRACT_VERSION = 4;

/** Fail before editing when the CLI and core speak different command contracts. */
export function requireCommandCore(installed = core) {
  if (
    installed.SCHEMA_COMMAND_CONTRACT_VERSION !== COMMAND_CONTRACT_VERSION ||
    typeof installed.applySchemaCommandBatch !== 'function' ||
    typeof installed.createRecordCommands !== 'function' ||
    typeof installed.describeRecordCommands !== 'function'
  ) {
    throw new Error(
      `This CLI requires form0-core command contract v${COMMAND_CONTRACT_VERSION}; install matching core and CLI versions.`
    );
  }
  return installed;
}
