import { colors } from '../utils/theme.js';
import { t } from '../utils/i18n.js';
import { kindName, kindOf } from './plan-kinds.js';
import { say, shownValue } from './print-values.js';

/** What the lists of a floor hold, in the order they are shown. */
const LISTS = {
  rooms: 'room',
  walls: 'wall',
  doors: 'door',
  windows: 'window',
  wallBeams: 'wall_beam',
  columns: 'column',
  beams: 'beam',
  cuts: 'cut',
  rows: 'row',
};
const word = (key, params) => t(`formFill.plan.${key}`, params);
const counted = (kind, count) => `${count} ${kindName(kind, count)}`;

/** The entries by kind, in the order they came. */
function byKind(entries) {
  const kinds = new Map();
  for (const entry of entries)
    kinds.set(kindOf(entry), [...(kinds.get(kindOf(entry)) ?? []), entry]);
  return [...kinds];
}

/**
 * The building plan's part of an answer, as lines: its lengths in the form's units, its elements by
 * their short ids, and its fields by the names `set` takes.
 * @param {object} plan `readFormPlan`'s
 * @param {object} ids `createShortIds`'
 */
export function createPlanPrinter(plan, ids) {
  const number = (value, { factor, decimals }) => Number((value * factor).toFixed(decimals));
  function measure(value, name, kind) {
    const unit = plan.unit(name, kind);
    if (value == null || !unit) return shownValue(value);
    if (typeof value === 'number') return colors.value(`${number(value, unit)} ${unit.unit}`);
    return typeof value === 'object'
      ? colors.value([value].flat().map(place).join(' '))
      : shownValue(value);
  }
  const place = ({ x, y }) => {
    const unit = plan.unit('length');
    return `(${number(x, unit)}, ${number(y, unit)})`;
  };
  /** Sizes in one unit: `0.9 × 2 m`. */
  const size = (values, name, kind) => {
    const unit = plan.unit(name, kind);
    const known = values.filter((value) => value != null).map((value) => number(value, unit));
    return known.length ? `${known.join(' × ')} ${unit.unit}` : '';
  };
  const length = (key, value) =>
    value == null ? '' : word(key, { length: size([value], 'length') });

  const named = ({ id, name }, kind) =>
    `${colors.code(ids.short(id, kind))}${name ? ` ${name}` : ''}`;
  const listed = (entries, kind) => entries.map((entry) => named(entry, kind)).join(', ');
  /** `wall #3 W1`, or `walls #3 W1, #4 W2`. */
  const elements = (entries) =>
    byKind(entries)
      .map(([kind, all]) => `${kindName(kind, all.length)} ${listed(all, kind)}`)
      .join('; ');

  const sides = ({ sides: all = [] }) =>
    all
      .map(({ wall, offset, free }) =>
        word(free ? 'fromStart' : 'fromLeft', {
          length: size([offset], 'length'),
          wall: ids.short(wall, kindOf({ free }, 'wall')),
        })
      )
      .join('; ');
  const ABOUT = {
    room: (room) => [
      size([room.width, room.height], 'length'),
      size([room.area], 'area', 'room'),
      word('at', { place: place(room) }),
    ],
    wall: (wall) => [
      size([wall.length], 'length'),
      size([wall.thickness], 'thickness', 'wall'),
      length('height', wall.height),
      `${place(wall.start)} → ${place(wall.end)}`,
      wall.sharedWith.length
        ? word('shared', { rooms: wall.sharedWith.map((id) => ids.short(id, 'room')).join(', ') })
        : '',
    ],
    door: (door) => [size([door.width, door.height], 'length'), sides(door)],
    window: (window) => [
      size([window.width, window.height], 'length'),
      length('sill', window.sill),
      sides(window),
    ],
    wall_beam: (beam) => [
      size([beam.length], 'length'),
      size([beam.width, beam.depth], 'width', 'wall_beam'),
      sides(beam),
    ],
    column: (column) => [
      size([column.width, column.depth], 'width', 'column'),
      column.position ? word('at', { place: place(column.position) }) : '',
    ],
    beam: (beam) => [
      size([beam.length], 'length'),
      size([beam.width, beam.depth], 'width', 'beam'),
      beam.start ? `${place(beam.start)} → ${place(beam.end)}` : '',
    ],
    cut: ({ places }) => places.slice(0, 1).map((at) => word('at', { place: place(at) })),
    floor: (floor) => [
      length('elevation', floor.elevation),
      length('clear', floor.clearHeight),
      counted('room', floor.roomCount),
    ],
  };
  ABOUT.free_wall = ABOUT.wall;
  /** A row in a list its author added: what it is on, and its answers. */
  const aboutRow = ({ within = [], answers }) => [
    within.length ? word('on', { wall: ids.short(within.at(-1)) }) : '',
    ...Object.values(answers).map(shownValue),
  ];
  const about = (element, kind) => (ABOUT[kind] ?? aboutRow)(element).filter(Boolean).join(', ');
  const line = (element, kind) =>
    `${named(element, kind)}  ${colors.textMuted(about(element, kind))}`;
  /** In a list of `kind`: a free wall among a room's walls is said to be one. */
  function lineIn(element, kind) {
    const own = kindOf(element, kind);
    const told = own === kind ? '' : `${kindName(own)}, `;
    return `${named(element, own)}  ${colors.textMuted(`${told}${about(element, own)}`)}`;
  }
  const lists = (view, indent) =>
    Object.entries(LISTS).flatMap(([list, kind]) =>
      view[list]?.length
        ? [
            `${indent}${colors.fieldSection(kindName(kind, 2))}`,
            ...view[list].map((element) => `${indent}  ${lineIn(element, kind)}`),
          ]
        : []
    );
  /** Those an element has, rows or not. */
  const ownLists = ({ lists: all = [] }) =>
    all.flatMap(({ list, label, rows }) => [
      `  ${colors.fieldSection(label)} ${colors.textMuted(list)}`,
      ...(rows.length ? [] : [`    ${colors.textMuted(say('noRows'))}`]),
      ...rows.map((row) => `    ${line(row, list)}`),
    ]);
  const title = (element, kind) => `${colors.header(kindName(kind))} ${line(element, kind)}`;

  /** A drawing of core's, with what its characters are and how large it is. */
  function pictureLines({ of, text, scale, symbols, unmarked = [], sharedWalls = [] }) {
    const [across, down] = [scale.across, scale.down].map((one) => size([one], 'length'));
    const signs = Object.entries(symbols).map(([kind, sign]) => `${sign} ${kindName(kind, 2)}`);
    return [
      `${colors.header(kindName(of.kind))} ${named(of, of.kind)}`,
      text.replace(/#\d+/g, (id) => colors.code(id)),
      colors.textMuted([...signs, word('scale', { across, down })].join(', ')),
      ...sharedWalls.flatMap((wall) => [
        word('sharedWall', {
          wall: colors.label(wall.name),
          rooms: wall.rooms
            .map(({ id, name }) => `${name} ${colors.code(ids.short(id, 'room'))}`)
            .join(' ↔ '),
          thickness: size([wall.thickness], 'thickness', 'wall') || shownValue(null),
        }),
        colors.textMuted(
          word('wallSides', { sides: wall.sides.map(({ id }) => ids.short(id, 'wall')).join(', ') })
        ),
      ]),
      ...(unmarked.length
        ? [colors.textMuted(word('noRoom', { elements: elements(unmarked) }))]
        : []),
    ];
  }

  function difference({ field, wall, count, reason, ...values }, kind) {
    // The rooms it is shared with, or seen from: `inspect` tells them better.
    const isAboutRooms = ['sharedWith', 'sides'].includes(field);
    const name = isAboutRooms ? word(field) : colors.label(plan.fieldShown(field, kind));
    const where = wall ? ` ${word('on', { wall: ids.short(wall) })}` : '';
    const many = count ? ` (${count})` : '';
    if (!('to' in values) || isAboutRooms) return `${name}${where}${many}`;
    const [from, to] = [values.from, values.to].map((value) => measure(value, field, kind));
    const key = { wall_became_interior: 'becameInterior', wall_became_exterior: 'becameExterior' }[
      reason?.code
    ];
    const why = key ? ` (${word(key)})` : '';
    return `${name}${where}${many}: ${from} → ${to}${why}`;
  }

  function fieldLine({ field, label, value, inherited, choices = [], other }, width) {
    const unit = plan.fieldUnit(field);
    const shown = unit && value != null ? measure(value, field) : shownValue(value);
    const takes = [...choices.map((choice) => choice.value), ...(other ? ['other:…'] : [])];
    return [
      `  ${colors.label(field.padEnd(width))}  ${shown}`,
      inherited ? `(${word('follows')})` : '',
      colors.textMuted(takes.length ? `${label}: ${takes.join(', ')}` : label),
    ]
      .filter(Boolean)
      .join('  ');
  }

  return {
    /** Elements made or removed: `New: walls #3 W1, #4 W2`. */
    listed: (key, entries) =>
      byKind(entries).map(([kind, all]) => {
        const [{ count, ids: few = [] }] = all;
        const what = count
          ? [
              counted(kind, count),
              listed(
                few.map((id) => ({ id })),
                kind
              ),
            ]
              .filter(Boolean)
              .join(' ')
          : elements(all);
        return `  ${say(key, { row: what })}`;
      }),
    changed: ({ kind, count, what, ...entry }) =>
      `  ${count ? counted(kind, count) : elements([{ kind, ...entry }])}: ${what
        .map((one) => difference(one, kind))
        .join(', ')}`,
    /** The elements a problem is about: `walls #3 W1, #4 W2`, or how many there are. */
    about: ({ elements: all = [], count, kind }) =>
      count && kind ? counted(kind, count) : elements(all),
    counts: ({ floors, rooms }) =>
      colors.info(`${counted('floor', floors)}, ${counted('room', rooms)}`),
    /** What `inspect` read. */
    read({ floors, floor, plan: whole, element, fields, listed: asked, drawing }) {
      if (drawing) return pictureLines(drawing);
      if (asked)
        return asked.groups.flatMap(({ of, elements: all }) => [
          `${elements([of])}: ${counted(asked.kind, all.length)}`,
          ...all.map((one) => `  ${lineIn(one, asked.kind)}`),
        ]);
      if (floors)
        return floors.length
          ? floors.map((one) => title(one, 'floor'))
          : [`  ${colors.textMuted(word('noFloors'))}`];
      if (floor) {
        const others = Object.entries(floor.counts).filter(([, count]) => count);
        return [
          title(floor, 'floor'),
          ...lists({ rooms: floor.rooms }, '  '),
          ...(others.length
            ? [`  ${others.map(([list, count]) => counted(LISTS[list], count)).join(', ')}`]
            : []),
        ];
      }
      if (whole) return [title(whole, 'floor'), ...lists(whole, '  ')];
      if (element)
        return [title(element, kindOf(element)), ...lists(element, '  '), ...ownLists(element)];
      const width = Math.max(0, ...fields.map(({ field }) => field.length));
      return fields.map((field) => fieldLine(field, width));
    },
  };
}
