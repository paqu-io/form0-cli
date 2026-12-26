import { takesValue } from './definitions.js';
import { formIssue } from './refusals.js';

/** A command against its definition: every argument that is wrong is said at once. */
export function argumentIssues(definition, command) {
  const issues = [];
  for (const [name, value] of Object.entries(command)) {
    if (name === 'command' || value == null) continue;
    const argument = definition.arguments.find((entry) => entry.name === name);
    if (!argument)
      issues.push(formIssue('unknown_argument', { argument: name }, { argument: name }));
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
