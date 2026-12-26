/**
 * Short ids for the terminal: `#3` for a row's own id, numbered as they are first shown. The
 * commands only know the real ones.
 */
export function createShortIds() {
  const ids = [];
  return {
    /** @param {string | number} id @returns {string} */
    short(id) {
      if (!ids.includes(id)) ids.push(id);
      return `#${ids.indexOf(id) + 1}`;
    },
    /** @param {string} typed `#3` @returns {string | number | undefined} */
    long: (typed) => ids[Number(typed.slice(1)) - 1],
  };
}

export const isShortId = (word) => /^#\d+$/.test(word);
