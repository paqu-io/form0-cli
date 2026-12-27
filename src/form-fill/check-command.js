import { takesValue } from './definitions.js';
import { formIssue, refusal } from './refusals.js';

const notTaken = (name) => formIssue('unknown_argument', { argument: name }, { argument: name });

/** Refuses arguments that mean nothing with the others of the command. */
export function refuseGiven(command, names) {
  const given = names.filter((name) => command[name] != null);
  if (given.length) throw refusal(...given.map(notTaken));
}

/** A command against its definition: every argument that is wrong is said at once. */
export function argumentIssues(definition, command) {
  const issues = [];
  for (const [name, value] of Object.entries(command)) {
    if (name === 'command' || value == null) continue;
    const argument = definition.arguments.find((entry) => entry.name === name);
    if (!argument) issues.push(notTaken(name));
    else if (!takesValue(argument, value)) {
      const { choices } = argument;
      const more = { argument: name, ...(choices ? { choices } : {}) };
      const said = typeof value === 'string' ? value : JSON.stringify(value);
      issues.push(formIssue('invalid_argument', { argument: name, value: said }, more));
    }
  }
  for (const { name, required } of definition.arguments)
    if (required && command[name] == null)
      issues.push(formIssue('missing_argument', { argument: name }, { argument: name }));
  return issues;
}
