import { colors } from '../utils/theme.js';
import { hasTranslation, t } from '../utils/i18n.js';

const typedName = (name) => name.replaceAll('_', ' ');
/** What follows the name of an argument, or stands for it in its place. */
const typedAs = ({ name, type }) => {
  if (type === 'values') return `<${t('formFill.help.field')}> <${t('formFill.help.value')}>`;
  if (type === 'yesNo') return '';
  return { point: '<x> <y>', rectangle: '<x> <y> <width> <height>' }[type] ?? `<${name}>`;
};
const typedArgument = (argument) => {
  const { name, type, required, bare, rest } = argument;
  const inPlace = required || bare || type === 'values';
  const flag = inPlace ? '' : `--${name.replaceAll('_', '-')}`;
  const shown = [flag, typedAs(argument)].filter(Boolean).join(' ');
  return required ? shown : `[${shown}${rest ? ' …' : ''}]`;
};

/** What a command or an argument of it does: core's say it themselves, in English. */
function described({ name, both, plan, description, arguments: takes }, argument) {
  if (plan)
    return argument ? takes.find((entry) => entry.name === argument).description : description;
  const key = `${name}.${argument ?? 'description'}`;
  const withPlan = `formFill.withPlan.${key}`;
  return both && hasTranslation(withPlan) ? t(withPlan) : t(`formFill.commands.${key}`);
}

/**
 * The commands with what they take, from their definitions; one of them in full by its name.
 * @param {object[]} definitions
 * @param {string} [asked]
 * @param {object | null} [plan] `readFormPlan`'s
 */
export function helpText(definitions, asked = '', plan = null) {
  const name = asked.trim().replaceAll(' ', '_');
  const one = definitions.find((definition) => definition.name === name);
  const usage = ({ name: command, arguments: takes }) =>
    [typedName(command), ...takes.map(typedArgument)].join(' ');
  if (one)
    return [
      colors.label(usage(one)),
      `  ${described(one)}`,
      ...one.arguments.map(
        (argument) =>
          `  ${colors.code(argument.name)}  ${described(one, argument.name)}${argument.choices ? ` (${argument.choices.join(', ')})` : ''}`
      ),
    ].join('\n');
  const line = (definition) => [usage(definition), described(definition)];
  const drawing = definitions.filter((definition) => definition.plan).map(line);
  const rows = [
    ...definitions.filter((definition) => !definition.plan).map(line),
    ['preview', t('formFill.help.preview')],
    [`help [${t('formFill.help.command')}]`, t('formFill.help.help')],
    ['exit', t('formFill.help.exit')],
  ];
  const width = Math.min(44, Math.max(...rows.map(([left]) => left.length)));
  const lines = (all) =>
    all.map(([left, right]) => `  ${colors.label(left.padEnd(width))}  ${right}`);
  if (!plan) return lines(rows).join('\n');
  const units = { length: plan.unit('length').unit, thickness: plan.unit('wall_thickness').unit };
  return [
    ...lines(rows),
    colors.header(t('formFill.help.plan')),
    ...lines(drawing),
    `  ${colors.textMuted(t('formFill.help.units', units))}`,
  ].join('\n');
}
