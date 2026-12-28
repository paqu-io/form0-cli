/** What the AI mode says of itself: its commands, its status and what may leave this computer. */

export const AI_HELP_COMMANDS = [
  ['/status', 'Show the current AI authoring status'],
  ['/providers', 'List providers and authentication methods'],
  ['/models <provider>', 'List model identifiers for one provider'],
  ['/login [provider] [method]', 'Authenticate with a provider'],
  ['/model [provider/model]', 'Pick or explicitly select the active model'],
  ['/privacy', 'Explain the effective schema policy'],
  ['/load [file|form]', 'Load a form and switch its AI conversation'],
  ['/preview', 'Preview the working form'],
  ['/validate', 'Validate the working form, including an unapplied draft'],
  ['/serve [options|status|stop]', 'Start or control preview servers'],
  ['/json', 'Show the working schema as JSON'],
  ['/diff [--pending]', 'Show cumulative or pending changes'],
  ['/apply [schema-path]', 'Atomically save the approved batch'],
  ['/discard, /undo', 'Discard a draft or stage the last saved version'],
  ['/new, /clear', 'Start a conversation or delete its stored history'],
  ['/cancel', 'Cancel processing and clear queued follow-ups'],
  ['/exit', 'Return to form0; confirm if a proposal is unapplied'],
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
  const facts = [
    ['Schema', status.schemaPath || 'unsaved'],
    ['Draft', status.draft ? `pending (${status.draft.operationCount} operation(s))` : 'none'],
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

/** @param {object} policy core's `getFormAICloudPolicy` */
export const formatPrivacyLines = (policy) => [
  '  Complete schema sent: yes',
  `  Cloud providers: ${policy.allowCloud ? 'allowed' : 'blocked'}`,
  `  Explicit consent: ${policy.requiresConsent ? 'required' : 'covered by provider selection'}`,
  ...[...policy.cloudBlockers, ...policy.consentReasons].map(
    (blocker) => `  - ${blocker.scope}${blocker.key ? ` (${blocker.key})` : ''}`
  ),
  '  Credentials and sessions: ~/.form0-cli/ai (user-only permissions)',
];

export const isYes = (value) => /^(y|yes)$/i.test(String(value || '').trim());
