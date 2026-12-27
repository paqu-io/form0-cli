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

/** What an element's id can have before it, as the answers show it: `door #7`. */
export const KIND_WORDS = Object.freeze({
  floor: ['floor'],
  room: ['room'],
  wall: ['wall'],
  door: ['door'],
  window: ['window'],
  column: ['column'],
  beam: ['beam', 'wall_beam'],
  split: ['cut'],
});

/** A kind in the terminal's language. */
export const kindName = (kind, count = 1) => tn(`formFill.plan.kinds.${kind}`, count);
