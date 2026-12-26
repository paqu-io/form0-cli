import { colors } from '../utils/theme.js';
import { t } from '../utils/i18n.js';

export const say = (key, params) => t(`formFill.print.${key}`, params);

/** An answer, as the terminal shows it. */
export function shownValue(value) {
  if (value == null) return colors.textMuted(say('none'));
  if (Array.isArray(value)) return value.map(shownValue).join(', ');
  if (typeof value !== 'object') return colors.value(String(value));
  return colors.value(
    value.other != null ? `other:${value.other}` : say('attached', { count: value.attached })
  );
}

/** Choices, each by the id that answers with it. */
export function choiceLines(choices, before = '') {
  const width = Math.max(...choices.map(({ value }) => value.length));
  return choices.map(
    ({ value, label }) => `      ${before}${colors.code(value.padEnd(width))}  ${label ?? ''}`
  );
}
