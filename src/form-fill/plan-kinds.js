import { hasTranslation, tn } from '../utils/i18n.js';

/** What an element's id can have before it, as the answers show it: `door #7`, `free wall #8`. */
export const KIND_WORDS = Object.freeze({
  floor: ['floor'],
  room: ['room'],
  wall: ['wall', 'free_wall'],
  'free wall': ['free_wall'],
  'wall beam': ['wall_beam'],
  door: ['door'],
  window: ['window'],
  column: ['column'],
  beam: ['beam', 'wall_beam'],
  split: ['cut'],
});

/**
 * An element's kind; core lists a room's own walls and the free ones inside it together. A row's is
 * the list it is in.
 */
export const kindOf = ({ kind, free, list }, listed) =>
  list ?? kind ?? (free ? 'free_wall' : listed);

/** A kind in the terminal's language; a list goes by its name. */
export function kindName(kind, count = 1) {
  const key = `formFill.plan.kinds.${kind}`;
  return hasTranslation(key) ? tn(key, count) : kind;
}
