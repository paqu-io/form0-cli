/**
 * The form and its rows as records: each has its answers (`values`), what it asks (`visible`,
 * `required`, `read_only`) and the rows inside it, open ones as they are being edited.
 */

/** A row's place as a text, to compare: two readings of the form give the same one. */
export const rowKey = (path) =>
  path
    .map(({ repeatableKey, instanceId, index }) => `${repeatableKey}/${instanceId ?? `[${index}]`}`)
    .join('/');

export const isInside = (path, outer) =>
  path.length >= outer.length && rowKey(path.slice(0, outer.length)) === rowKey(outer);

/**
 * Every row of the form, each before those inside it.
 * @param {object} form `readFormFields`'
 * @param {object} state the session's
 * @returns {{ id: string | number | null, list: string, key: string, record: object,
 *   path: object[], within: (string | number)[] }[]} `within`: the rows it is in, outermost first
 */
export function allRows(form, state) {
  const found = [];
  const visit = (record, path, within, inside) => {
    for (const { name, key: repeatableKey, list } of form.lists.values()) {
      if (list !== inside) continue;
      for (const [index, row] of (record.repeatable?.[repeatableKey] ?? []).entries()) {
        const id = row.id ?? row.record_id ?? null;
        const identity = id == null ? 'position' : 'id';
        const place = [...path, { repeatableKey, instanceId: id, index, identity }];
        found.push({ id, list: name, key: rowKey(place), record: row, path: place, within });
        visit(row, place, [...within, id], name);
      }
    }
  };
  visit(state, [], [], null);
  return found;
}

/** What is open now, read from the session each time. */
export function createFormView({ form, session }) {
  const now = () => {
    const state = session.state();
    const rows = allRows(form, state);
    const open = session
      .openPaths()
      .flatMap((path) => rows.find(({ key }) => key === rowKey(path)) ?? []);
    return { state, rows, open };
  };
  const root = () => ({ id: null, list: null, key: '', record: session.state(), path: [] });
  return {
    /** The whole form at this moment, to compare with a later one. */
    now,
    /** The innermost open row, or null. */
    here: () => now().open.at(-1) ?? null,
    /** The record that a field of `list` is answered in: the form, or the open row; else null. */
    recordFor: (list) =>
      list === null ? root() : (now().open.find((row) => row.list === list) ?? null),
  };
}
