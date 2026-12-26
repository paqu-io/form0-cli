import { v7 as uuidv7 } from 'uuid';
import { isShown } from './form-fields.js';
import { rowOutline } from './inspect-form.js';
import { formIssue, refusal } from './refusals.js';

/**
 * The commands about rows. A row is edited open, one inside the other for nested ones, and is in the
 * form only once `save_row` has checked it (2026-12-26, agreed); `cancel_row` drops what was done.
 * @param {object} context `form-commands.js`'
 * @returns {Record<string, (command: object) => Promise<object>>} by the command's name
 */
export function createRowCommands({ form, session, view, fields, settle, sessionIssues, unsaved }) {
  const rowIsOpen = ({ id, list }) => formIssue('row_open', { list }, { row: id, list });

  /** The row a command names, with the open record it is in; refused when that isn't open. */
  function find(id) {
    const { rows, open } = view.now();
    const row = rows.find((entry) => entry.id === id);
    if (!row) throw refusal(formIssue('unknown_row'));
    if (open.some(({ key }) => key === row.key))
      throw refusal(formIssue('row_is_open', {}, { row: id }));
    const outer = row.within.at(-1);
    const isReached = outer === undefined || open.some((entry) => entry.id === outer);
    if (!isReached) throw refusal(formIssue('open_outer_row', {}, { row: outer }));
    return row;
  }

  async function add_row(command) {
    const { list: name, values = {} } = command;
    const list = form.lists.get(name);
    if (!list) {
      const lists = [...form.lists.keys()];
      throw refusal(formIssue('unknown_list', { list: name }, { lists }));
    }
    const parent = view.recordFor(list.list);
    if (!parent)
      throw refusal(formIssue('no_row_for_list', { list: name, outer: list.list }, { list: name }));
    const here = view.here();
    if ((here?.key ?? '') !== parent.key) throw refusal(rowIsOpen(here));
    if (!isShown(list, parent.record))
      throw refusal(formIssue('hidden_field', { field: name }, { list: name }));
    const answers = fields.check(values, name);

    const before = view.now();
    const id = uuidv7();
    const place = {
      repeatableKey: list.key,
      instanceId: id,
      index: parent.record.repeatable?.[list.key]?.length ?? 0,
      identity: 'id',
    };
    const made = new Date().toISOString();
    const opened = await session.openRow([...parent.path, place], {
      id,
      created_at_client: made,
      updated_at_client: made,
      values: {},
      repeatable: {},
    });
    const issues = sessionIssues(opened);
    const row = view.here();
    if (row?.id !== id) return settle(command, before, { issues, stopped: true });
    const filled = await fields.fill(answers);
    return settle(command, before, {
      issues: [...issues, ...filled.issues],
      // With its answers given, whoever adds it knows what it asks.
      ...(answers.length ? {} : { outline: rowOutline(form, view.here()) }),
    });
  }

  async function open_row(command) {
    const row = find(command.row);
    const here = view.here();
    if (here && here.id !== row.within.at(-1)) throw refusal(rowIsOpen(here));
    const before = view.now();
    const issues = sessionIssues(await session.openRow(row.path));
    const opened = view.here();
    const isOpen = opened?.key === row.key;
    return settle(command, before, {
      issues,
      stopped: !isOpen,
      ...(isOpen ? { outline: rowOutline(form, opened) } : {}),
    });
  }

  /** Saves or cancels the innermost open row, unless its own code or a problem keeps it open. */
  const close = (send, saved) => async (command) => {
    const row = view.here();
    if (!row) throw refusal(formIssue('no_row_open'));
    const before = view.now();
    const result = await send(row.path);
    if (view.now().open.some(({ key }) => key === row.key)) return unsaved(command, before, result);
    const closed = { id: row.id, list: row.list, saved };
    return settle(command, before, { issues: sessionIssues(result), closed });
  };

  async function remove_row(command) {
    const row = find(command.row);
    const before = view.now();
    const issues = sessionIssues(await session.removeRow(row.path));
    return settle(command, before, { issues, stopped: issues.length > 0 });
  }

  return {
    add_row,
    open_row,
    save_row: close(session.acceptRow, true),
    cancel_row: close(session.cancelRow, false),
    remove_row,
  };
}
