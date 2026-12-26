import { isDeepStrictEqual } from 'node:util';
import { answerIssue, checkedAnswer } from './check-answer.js';
import { canAnswer, isFilledByForm, isShown, plainAnswer } from './form-fields.js';
import { formIssue, refusal } from './refusals.js';

/** A row about to be added: nothing in it is hidden or filled in yet. */
const NEW_ROW = { values: {} };

/**
 * Answering fields, of the form and of its open rows: a field's name says where it is, since no
 * name is used twice in a form.
 * @param {object} context `form-commands.js`'
 */
export function createFieldAnswers({ form, session, view, question, sessionIssues }) {
  function whyNot(name, addingTo) {
    const entry = form.fields.get(name);
    if (!entry) return formIssue('unknown_field', { field: name }, { field: name });
    const { list } = entry;
    if (addingTo && list !== addingTo)
      return formIssue('not_in_list', { field: name, list: addingTo }, { field: name });
    const record = addingTo ? NEW_ROW : view.recordFor(list)?.record;
    if (!record) return formIssue('no_open_row', { field: name, list }, { field: name, list });
    if (!canAnswer(entry) && !isFilledByForm(entry, record))
      return formIssue('not_here', { field: name }, { field: name });
    return null;
  }
  /** Asked again for each answer: the one before it may show, hide or fill in this field. */
  function stopsNow(entry, record) {
    const params = [{ field: entry.name }, { field: entry.name }];
    if (!isShown(entry, record)) return formIssue('hidden_field', ...params);
    if (isFilledByForm(entry, record)) return formIssue('read_only_field', ...params);
    return null;
  }

  return {
    /**
     * Answers as the form keeps them, before any is set; throws all that is wrong with them.
     * @param {Record<string, unknown>} values
     * @param {string} [addingTo] the list a row is about to be added to: only its fields
     */
    check(values, addingTo) {
      const issues = [];
      const answers = Object.entries(values).flatMap(([name, given]) => {
        const issue = whyNot(name, addingTo);
        if (issue) issues.push(issue);
        if (issue) return [];
        const entry = form.fields.get(name);
        const record = addingTo ? NEW_ROW : view.recordFor(entry.list).record;
        if (isFilledByForm(entry, record)) return [{ entry }];
        try {
          return [{ entry, value: checkedAnswer(entry, given) }];
        } catch (error) {
          if (!error.issues) throw error;
          issues.push(...error.issues);
          return [];
        }
      });
      if (issues.length) throw refusal(...issues);
      return answers;
    },

    /**
     * Sets them one after the other, as a person does, up to the first that can't be or a question.
     * @returns {Promise<{ issues: object[], stopped: boolean }>}
     */
    async fill(answers) {
      const issues = [];
      const notSet = [];
      let stopped = false;
      for (const { entry, value } of answers) {
        const { name, list } = entry;
        const target = view.recordFor(list);
        if (stopped || question() || !target) {
          notSet.push(name);
          continue;
        }
        const stop = stopsNow(entry, target.record);
        if (stop) {
          issues.push(stop);
          stopped = true;
          continue;
        }
        const now = plainAnswer(entry, target.record.values[name]);
        if (!isDeepStrictEqual(now, plainAnswer(entry, value))) {
          const failed = sessionIssues(await session.update(name, value, target.path));
          issues.push(...failed);
          stopped = failed.length > 0;
        }
        const kept = answerIssue(entry, view.recordFor(list)?.record.values[name]);
        if (kept) issues.push(kept);
      }
      if (notSet.length)
        issues.push(formIssue('not_set', { fields: notSet.join(', ') }, { fields: notSet }));
      return { issues, stopped };
    },
  };
}
