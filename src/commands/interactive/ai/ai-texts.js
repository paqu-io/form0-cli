/** What the AI mode says of itself: its commands, its status and what may leave this computer. */

import { colors } from '../../../utils/theme.js';

/** A model's reply, with the marks of its emphasis shown as emphasis. */
export const terminalText = (reply) =>
  reply
    .replace(/^#{1,6} +(.+)$/gm, (_all, title) => colors.label(title))
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, (_all, text) => colors.label(text))
    .replace(/`([^`\n]+)`/g, (_all, text) => colors.label(text));

export const AI_HELP_COMMANDS = [
  ['/status', 'Show the current AI authoring status'],
  ['/providers', 'List providers and authentication methods'],
  ['/models <provider>', 'List model identifiers for one provider'],
  ['/login [provider] [method]', 'Authenticate with a provider'],
  ['/model [provider/model]', 'Pick or explicitly select the active model'],
  ['/privacy', 'Explain the effective schema policy'],
  ['/load [file|form]', 'Load a form and switch its AI conversation'],
  ['/preview, /p', 'Preview the working form'],
  ['/validate', 'Validate the working form, including an unapplied draft'],
  ['/serve [options|status|stop]', 'Start or control preview servers'],
  ['/json', 'Show the working schema as JSON'],
  ['/diff [--pending]', 'Show cumulative or pending changes'],
  ['/apply [schema-path]', 'Atomically save the approved batch'],
  ['/discard, /undo', 'Discard a draft or stage the last saved version'],
  ['/new, /clear', 'Start a conversation or delete its stored history'],
  ['/cancel', 'Cancel processing and clear queued follow-ups'],
  ['/fill [record|new]', 'Fill in the form with AI; the record stays open under /schema'],
  ['/exit', 'Return to form0; confirm if a proposal is unapplied'],
];

/** While filling in a record; the form's own commands follow. */
export const AI_FILL_HELP_COMMANDS = [
  ['/status', 'Show the record, the model and what is running'],
  ['/providers', 'List providers and authentication methods'],
  ['/models <provider>', 'List model identifiers for one provider'],
  ['/login [provider] [method]', 'Authenticate with a provider'],
  ['/model [provider/model]', 'Pick or explicitly select the active model'],
  ['/privacy', 'Explain what is sent to the model'],
  ['/schema', 'Work on the form itself; the record stays open'],
  ['/fill [record|new]', 'Open a saved record, or another new one'],
  ['/undo, /redo', 'Take back all that the last request drew, or draw it again; answers stay'],
  ['/new', 'Start the conversation over; the record stays as it is'],
  ['/cancel', 'Stop the AI and clear queued follow-ups; /cancel row drops the open row'],
  ['/help <command>', 'Tell all about a command of the form'],
  ['/exit', 'Return to form0; confirm if the record is not saved'],
];

export function formatAIHelpLines(commands = AI_HELP_COMMANDS) {
  const commandWidth = Math.max(...commands.map(([command]) => command.length));
  return commands.map(
    ([command, description]) => `  ${command.padEnd(commandWidth + 2)}${description}`
  );
}

export function formatAuthPrompt(message) {
  const label = String(message || 'Value').trimEnd();
  return /[:?!]$/.test(label) ? `${label} ` : `${label}: `;
}

export function formatAIStatusLines(status) {
  const model = status.selectedModel;
  const cloudPolicy = !status.cloudPolicy.allowCloud
    ? 'blocked'
    : status.cloudPolicy.requiresConsent
      ? 'allowed (explicit consent required)'
      : 'allowed';
  const about = status.about ?? [
    ['Schema', status.schemaPath || 'unsaved'],
    ['Draft', status.draft ? `pending (${status.draft.operationCount} operation(s))` : 'none'],
  ];
  const facts = [
    ...about,
    ['Provider', model?.provider || 'not selected'],
    ['Model', model?.id || 'not selected'],
    ['Cloud policy', cloudPolicy],
    ['Conversation', status.conversation],
    ['Activity', status.activity],
    ['Queued follow-ups', status.queuedRequestCount],
  ];
  const labelWidth = Math.max(...facts.map(([label]) => label.length));
  const lines = facts.map(([label, value]) => `  ${`${label}:`.padEnd(labelWidth + 3)}${value}`);
  if (status.authentications.length === 0) {
    lines.push(`  ${'Authentication:'.padEnd(labelWidth + 3)}none configured`);
    return lines;
  }
  lines.push('  Authentication:');
  const providerWidth = Math.max(...status.authentications.map(({ provider }) => provider.length));
  for (const authentication of status.authentications) {
    const details = [
      authentication.source,
      authentication.label,
      authentication.subscription ? 'subscription' : null,
    ].filter(Boolean);
    const selected = authentication.provider === model?.provider ? ' [selected]' : '';
    lines.push(
      `    ${authentication.provider.padEnd(providerWidth + 2)}${authentication.type} (${details.join(', ')})${selected}`
    );
  }
  return lines;
}

/** What leaves this computer while filling in a record. */
export const FILL_PRIVACY_LINES = [
  "  Sent: your requests, the form's questions, and the answers the AI reads or a command gives back",
  '  Never sent: photos, signatures, the author, project and dates of the record',
  '  The conversation is only in memory',
];

/**
 * @param {object} policy core's `getFormAICloudPolicy`
 * @param {string[]} [sent] what is sent
 */
export const formatPrivacyLines = (policy, sent = ['  Complete schema sent: yes']) => [
  ...sent,
  `  Cloud providers: ${policy.allowCloud ? 'allowed' : 'blocked'}`,
  `  Explicit consent: ${policy.requiresConsent ? 'required' : 'covered by provider selection'}`,
  ...[...policy.cloudBlockers, ...policy.consentReasons].map(
    (blocker) => `  - ${blocker.scope}${blocker.key ? ` (${blocker.key})` : ''}`
  ),
  '  Credentials and sessions: ~/.form0-cli/ai (user-only permissions)',
];

export const isYes = (value) => /^(y|yes)$/i.test(String(value || '').trim());
