import { isDeepStrictEqual } from 'node:util';
import { answered } from '../server/preview-events/whole-plan.js';
import { formChanges } from './form-changes.js';

/**
 * Whether the form says anything else than when it was opened or last saved: in its answers, its
 * rows, also one still open, or its plan. What was undone or answered back is no change.
 * @param {object} context
 * @param {object} context.form `readFormFields`'
 * @param {object | null} context.plan `readFormPlan`'s
 * @param {object} context.view `createFormView`'s
 */
export function createUnsavedChanges({ form, plan, view }) {
  const read = () => {
    const now = view.now();
    const floors = plan ? answered(now.state.repeatable?.[plan.key] ?? []) : [];
    return { now, floors };
  };
  let saved = read();
  return {
    /** What there is now is in the file, or was there when the form opened. */
    settle: () => void (saved = read()),
    exist() {
      const { now, floors } = read();
      const { created, changed, removed } = formChanges(form, saved.now, now);
      return (
        [created, changed, removed].some((list) => list.length > 0) ||
        !isDeepStrictEqual(floors, saved.floors)
      );
    },
  };
}
