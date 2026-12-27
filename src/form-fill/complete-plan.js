/** Which elements an argument of the plan's commands can name; any, for the others. */
const KINDS = {
  floor: ['floor'],
  room: ['room'],
  wall: ['wall', 'free_wall'],
  'move_wall.wall': ['wall'],
  'move_corner.wall': ['wall'],
  'add_column.wall': ['wall'],
  cut: ['cut'],
  from: ['door', 'window', 'wall_beam', 'wall'],
  'draw.element': ['floor', 'room', 'wall', 'free_wall'],
  'move.element': ['room', 'column', 'beam', 'free_wall'],
  'move_end.element': ['beam', 'free_wall'],
  'set_length.element': ['wall', 'free_wall', 'beam'],
};

/** The choices of one of the plan's fields. */
export const planFieldChoices = (plan, name) =>
  (plan.field(name)?.choices ?? []).map(({ value }) => value);

/** What a command makes: `add_room` takes a room's fields. */
const madeBy = ({ name }) => name.replace('add_', '');

/**
 * What the Tab key offers after the name of one of core's commands: the elements shown so far that
 * can come next, or what else it takes, by name.
 * @param {object} definition
 * @param {string[]} given the words after its name
 * @param {object} plan `readFormPlan`'s
 * @param {object} ids `createShortIds`'
 */
export function completePlan(definition, given, plan, ids) {
  const last = given.at(-1);
  const takes = definition.arguments;
  const flag = last?.startsWith('--') ? last.slice(2).replaceAll('-', '_') : null;
  const comesNext = ({ name, type, words = [], choices = [] }) => {
    if (type === 'id') {
      const kinds = KINDS[`${definition.name}.${name}`] ?? KINDS[name];
      return [...words, ...ids.ofKinds(kinds)].map((word) => `${word} `);
    }
    if (type === 'yesNo') return ['yes', 'no'];
    return name === 'field' ? plan.fieldsOf(ids.kindOf(last)) : choices;
  };
  if (flag) return comesNext(takes.find(({ name }) => name.startsWith(flag)) ?? {});
  const next = takes.filter(({ required, bare }) => required || bare)[given.length];
  const offered = next ? comesNext(next) : [];
  if (offered.length) return offered;
  const isOptional = ({ required }) => !required;
  const flags = takes
    .filter((argument) => isOptional(argument) && argument.type !== 'values')
    .map(({ name }) => `--${name.replaceAll('_', '-')}`)
    .filter((name) => !given.includes(name));
  const makes = takes.some((argument) => isOptional(argument) && argument.type === 'values');
  const fields = makes ? plan.fieldsOf(madeBy(definition)).map((name) => `${name}=`) : [];
  return [...flags.map((name) => `${name} `), ...fields];
}
