import { t } from '../utils/i18n.js';

/** One thing that is wrong, in the terminal's language: `code` for a program, `message` to read. */
export const formIssue = (code, params = {}, more = {}) => ({
  code,
  message: t(`formFill.issues.${code}`, params),
  ...more,
});

/** A command that can't be carried out: it becomes an answer (`refused`), never a crash. */
export const refusal = (...issues) => Object.assign(new Error(issues[0].message), { issues });
