/**
 * Short ids for the terminal: `#3` for the own id of a row or an element of the plan, numbered as
 * they are first shown. The commands only know the real ones. A door as one of its rooms sees it has
 * its wall's id before its own, and `#3:#9` here.
 */
const ONE = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const LONG = new RegExp(ONE, 'g');
const ALL_LONG = new RegExp(`^${ONE}(?::${ONE})*$`);

/** Whether a text is an id of a row or an element, and not a name given in the place of one. */
export const isLongId = (text) => ALL_LONG.test(text);

/**
 * @param {Map<string, object>} [planLists] `readFormPlan`'s `lists`: their rows are elements of it
 * @param {{ ids: (string | number)[], kinds: Map<string, string> }} [shown] what has a number already
 */
export function createShortIds(
  planLists = new Map(),
  { ids, kinds } = { ids: [], kinds: new Map() }
) {
  const one = (id) => {
    if (!ids.includes(id)) ids.push(id);
    return `#${ids.indexOf(id) + 1}`;
  };
  const short = (id, kind) => {
    if (kind) kinds.set(id, kind);
    return typeof id === 'string' && id.includes(':') ? id.split(':').map(one).join(':') : one(id);
  };
  const longOf = (typed) => ids[Number(typed.slice(1)) - 1];
  return {
    /**
     * @param {string | number} id
     * @param {string} [kind] of an element of the plan
     * @returns {string}
     */
    short,
    /** A row, of the form or in a list of the plan. */
    row: ({ id, list }) => short(id, planLists.has(list) ? list : undefined),
    /** @param {string} typed `#3` or `#3:#9` @returns {string | number | undefined} */
    long(typed) {
      if (!typed.includes(':')) return longOf(typed);
      const parts = typed.split(':').map(longOf);
      return parts.includes(undefined) ? undefined : parts.join(':');
    },
    /** Whether it has been shown. */
    has: (id) =>
      String(id)
        .split(':')
        .every((part) => ids.includes(part)) || ids.includes(id),
    /** A sentence of core's, which names elements by their real ids. */
    inText: (text) => text.replace(LONG, (id) => (ids.includes(id) ? one(id) : id)),
    /** The elements shown so far, of these kinds, or of any. */
    ofKinds: (wanted) =>
      [...kinds].filter(([, kind]) => !wanted || wanted.includes(kind)).map(([id]) => short(id)),
    /** The same numbers, on the form as it was changed. */
    on: (lists) => createShortIds(lists, { ids, kinds }),
    kindOf: (typed) => kinds.get(longOf(typed.split(':').at(-1))),
  };
}

export const isShortId = (word) => /^#\d+(:#\d+)?$/.test(word);
