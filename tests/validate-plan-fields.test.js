import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectCalculationIssues } from '../src/utils/calculation-checks.js';
import { validateFormSchema } from '../src/utils/validate-form-schema.js';

// A field an author adds to a building plan is checked as the form's own are (2026-12-30): the engine
// refuses the form for it, and `validate` had said that the form was valid.

const cli = fileURLToPath(new URL('../bin/form0.js', import.meta.url));
const shown = {
  description: null,
  description_mode: null,
  visible: true,
  visible_conditions: null,
  read_only_conditions: null,
};
const choice = (name, changes = {}) => ({
  type: 'SingleChoiceField',
  key: name,
  data_name: name,
  label: name,
  display: 'default',
  required: false,
  required_conditions: null,
  read_only: false,
  default_value: null,
  allow_other: false,
  choices: [{ value: 'good', label: 'Good' }],
  is_searchable: false,
  is_searchable_mode: null,
  supporting_image: false,
  supporting_image_path: null,
  supporting_image_display: null,
  ...shown,
  ...changes,
});
const calculation = (calculate) => {
  const { read_only_conditions: _none, ...rest } = shown;
  return {
    type: 'CalculatedField',
    key: 'flooring',
    data_name: 'flooring',
    label: 'Flooring',
    display: { style: 'numeric' },
    required: false,
    read_only: true,
    calculate,
    supporting_image: false,
    supporting_image_path: null,
    supporting_image_display: null,
    ...rest,
  };
};
const formWith = (nodes) => ({
  form: {
    name: 'House survey',
    elements: [
      {
        type: 'BuildingPlanSection',
        key: 'plan',
        data_name: 'plan',
        label: 'Plan',
        read_only: false,
        ...shown,
        node_overrides: Object.fromEntries(
          Object.entries(nodes).map(([node, extra_elements]) => [node, { extra_elements }])
        ),
      },
    ],
  },
});
const without = (field, attribute) => {
  const { [attribute]: _left, ...rest } = field;
  return rest;
};

test('a plan whose fields are complete is valid', () => {
  const schema = formWith({
    rooms: [choice('condition'), calculation('SETRESULT($room_area * 1.1)')],
    walls: [choice('finish')],
  });
  assert.doesNotThrow(() => validateFormSchema(schema));
  assert.deepEqual(collectCalculationIssues(schema), []);
});

test('a plan field with an attribute missing is refused, by the name its author gave it', () => {
  assert.throws(
    () => validateFormSchema(formWith({ rooms: [without(choice('condition'), 'required')] })),
    { message: 'Field "condition": Missing required attribute: required' }
  );
});

test('a wall field, which the plan keeps in more than one place, is said once', () => {
  const material = choice('material', { building_plan: { scope: 'physical_wall' } });
  assert.throws(() => validateFormSchema(formWith({ walls: [without(material, 'required')] })), {
    message: 'Field "material": Missing required attribute: required',
  });
});

test('the outside copy of a wall side is not said beside the field', () => {
  assert.throws(
    () => validateFormSchema(formWith({ walls: [without(choice('finish'), 'required')] })),
    { message: 'Field "finish": Missing required attribute: required' }
  );
});

test('several problems are listed, as those of the form itself are', () => {
  const field = without(without(choice('condition'), 'required'), 'allow_other');
  assert.throws(
    () => validateFormSchema(formWith({ rooms: [field] })),
    /^Error: Validation failed with 2 errors:\n1\. Field "condition": .*\n2\. Field "condition": /
  );
});

test('a calculation on a room is analysed, and named by its place in the plan', () => {
  const [issue, ...others] = collectCalculationIssues(
    formWith({ rooms: [calculation('SETRESULT($room_areaa * 2)')] })
  );
  assert.deepEqual(others, []);
  assert.equal(issue.dataName, 'plan.rooms.flooring');
  assert.equal(issue.code, 'unknown_field_reference');
  assert.match(issue.message, /'room_areaa'/);
});

test('form0 validate fails for both, and passes a sound plan', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'form0-validate-plan-'));
  const validate = async (schema) => {
    const file = path.join(dir, 'schema.json');
    await writeFile(file, JSON.stringify(schema));
    const { status, stdout, stderr } = spawnSync(process.execPath, [cli, 'validate', file], {
      cwd: dir,
      encoding: 'utf8',
    });
    return { status, said: stdout + stderr };
  };
  try {
    const incomplete = await validate(
      formWith({ rooms: [without(choice('condition'), 'required')] })
    );
    assert.equal(incomplete.status, 1);
    assert.match(incomplete.said, /Field "condition": Missing required attribute: required/);
    assert.doesNotMatch(incomplete.said, /structure is valid/);

    const unknown = await validate(
      formWith({ rooms: [calculation('SETRESULT($room_areaa * 2)')] })
    );
    assert.equal(unknown.status, 1);
    assert.match(unknown.said, /plan\.rooms\.flooring/);

    assert.equal((await validate(formWith({ rooms: [choice('condition')] }))).status, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
