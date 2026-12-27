import { tn } from '../utils/i18n.js';

/** The kinds of the plan's elements that `inspect` lists by themselves: `inspect doors`. */
export const LISTED_KINDS = Object.freeze({
  rooms: 'room',
  walls: 'wall',
  doors: 'door',
  windows: 'window',
  columns: 'column',
  beams: 'beam',
});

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

/** An element's kind; core lists a room's own walls and the free ones inside it together. */
export const kindOf = ({ kind, free }, listed) => kind ?? (free ? 'free_wall' : listed);

/** A kind in the terminal's language. */
export const kindName = (kind, count = 1) => tn(`formFill.plan.kinds.${kind}`, count);
