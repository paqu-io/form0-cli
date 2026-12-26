import { colors } from '../utils/theme.js';
import { t } from '../utils/i18n.js';

const typedName = (name) => name.replaceAll('_', ' ');
const typedArgument = ({ name, type, required, bare, rest }) => {
  const shown =
    type === 'values' ? `<${t('formFill.help.field')}> <${t('formFill.help.value')}>` : `<${name}>`;
  const placed = required || bare ? shown : `--${name.replaceAll('_', '-')} <${name}>`;
  return required ? placed : `[${placed}${rest ? ' …' : ''}]`;
};

/** The commands with what they take, from their definitions; one of them in full by its name. */
export function helpText(definitions, asked = '') {
  const name = asked.trim().replaceAll(' ', '_');
  const one = definitions.find((definition) => definition.name === name);
  const usage = ({ name: command, arguments: takes }) =>
    [typedName(command), ...takes.map(typedArgument)].join(' ');
  if (one)
    return [
      colors.label(usage(one)),
      `  ${t(`formFill.commands.${one.name}.description`)}`,
      ...one.arguments.map(
        (argument) =>
          `  ${colors.code(argument.name)}  ${t(`formFill.commands.${one.name}.${argument.name}`)}${argument.choices ? ` (${argument.choices.join(', ')})` : ''}`
      ),
    ].join('\n');
  const rows = [
    ...definitions.map((definition) => [
      usage(definition),
      t(`formFill.commands.${definition.name}.description`),
    ]),
    ['preview', t('formFill.help.preview')],
    [`help [${t('formFill.help.command')}]`, t('formFill.help.help')],
    ['exit', t('formFill.help.exit')],
  ];
  const width = Math.max(...rows.map(([left]) => left.length));
  return rows.map(([left, right]) => `  ${colors.label(left.padEnd(width))}  ${right}`).join('\n');
}
