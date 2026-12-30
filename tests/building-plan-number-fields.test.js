import test from 'node:test';
import assert from 'node:assert/strict';
import { expandBuildingPlanSchema } from 'form0-core';
import { FormRenderer } from '../src/server/static/form-renderer.js';
import { FormStateManager } from '../src/server/static/form-state-manager.js';

// The plan's own number fields (2026-12-30). In a form in feet and inches the preview takes and shows
// lengths and thicknesses as the web, mobile and the plan's drawing do. A number box made 810 of
// 8' 10". The value stays a number of metres; every other number box is as it was.

/** An element with what the preview's fields use of one. */
function element(tag = 'div') {
  const listeners = {};
  const own = {
    tagName: tag.toUpperCase(),
    type: '',
    value: '',
    dataset: {},
    children: [],
    className: '',
    textContent: '',
    classes: new Set(),
    addEventListener: (type, listener) => (listeners[type] ||= []).push(listener),
    fire: (type) => (listeners[type] || []).forEach((listener) => listener({ target: own })),
    appendChild: (child) => (own.children.push(child), (child.parent = own), child),
    remove: () => own.parent.children.splice(own.parent.children.indexOf(own), 1),
    setAttribute: () => {},
    closest: () => own.parent,
    querySelector: () => own.children.find((child) => child.tagName === 'INPUT') ?? null,
    querySelectorAll: (selector) =>
      own.children.filter((child) => `.${child.className}` === selector),
  };
  own.classList = {
    add: (name) => own.classes.add(name),
    remove: (name) => own.classes.delete(name),
  };
  return own;
}

function preview(measurement_system) {
  const schema = {
    form: {
      name: 'Units',
      measurement_system,
      elements: [
        { type: 'BuildingPlanSection', key: 'plan', data_name: 'plan', node_overrides: {} },
        { type: 'NumericField', key: 'cost', data_name: 'cost', label: 'Cost' },
      ],
    },
  };
  const expanded = expandBuildingPlanSchema(schema);
  const renderer = new FormRenderer();
  renderer.setSchema(expanded.schema, { buildingPlanMeta: expanded.buildingPlanMeta });
  const state = new FormStateManager(renderer);
  renderer.setFormStateManager?.(state);
  renderer.formStateManager = state;
  const nodes = expanded.buildingPlanMeta[0].repeatablesByNodeKey;
  const fields = {
    height: nodes.floors.fieldsByOriginalDataName.floor_structural_clear_height.field,
    thickness: nodes.walls.fieldsByOriginalDataName.wall_thickness.field,
    area: nodes.rooms.fieldsByOriginalDataName.room_area.field,
    cost: { type: 'NumericField', key: 'cost', data_name: 'cost' },
  };
  const show = (name, value) => {
    const field = fields[name];
    const container = element();
    const input = container.appendChild(renderer.createFieldInput(field));
    state.updateFieldValue(field, container, value, true);
    const messages = () =>
      container.children.filter((child) => child.className === 'error-message');
    return {
      input,
      read: () => state.readFieldValue(field, container),
      /** Types over the text, a key at a time, the form reading it at each. */
      type(text) {
        for (let length = 1; length <= text.length; length += 1) {
          input.value = text.slice(0, length);
          input.fire('input');
          state.readFieldValue(field, container);
        }
        return this.read();
      },
      leave: () => input.fire('blur'),
      /** What the server's answer redraws. */
      answered: (error = null) => state.updateFieldValidation(field, container, 1, false, error),
      /** What the server's answer makes of the box (`preview-event-ui.js`). */
      given(next) {
        if (state.planNumbers.takes(field) && state.planNumbers.keepsTyping(container, next))
          return;
        if (state.readFieldValue(field, container) !== next)
          state.updateFieldValue(field, container, next, true);
      },
      messages: () => messages().map((child) => child.textContent),
    };
  };
  return { show };
}

const withPage = (run) => {
  const before = globalThis.document;
  globalThis.document = { createElement: element };
  try {
    run();
  } finally {
    globalThis.document = before;
  }
};
const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test('a height takes feet and inches as typed, and reads as the drawing once left', () =>
  withPage(() => {
    const f = preview('imperial').show('height', 2.7);
    assert.equal(f.input.type, 'text');
    assert.equal(f.input.value, `8' 10 5/16"`);
    assert.equal(f.read(), 2.7);
    close(f.type(`6'8`), 2.032);
    assert.equal(f.input.value, `6'8`);
    f.leave();
    assert.equal(f.input.value, `6' 8"`);
    close(f.read(), 2.032);
  }));

test('a thickness takes inches, with a fraction or a decimal', () =>
  withPage(() => {
    const f = preview('imperial').show('thickness', 0.2);
    assert.equal(f.input.value, '7 7/8"');
    for (const text of ['4 7/8', '4.875', '4 7/8"']) {
      close(f.type(text), 0.123825);
      f.leave();
      assert.equal(f.input.value, '4 7/8"');
    }
  }));

test('what is no length has its message once left, and the value it had', () =>
  withPage(() => {
    const f = preview('imperial').show('height', 2.4384);
    assert.equal(f.type('abc'), 2.4384);
    assert.deepEqual(f.messages(), []);
    f.leave();
    assert.deepEqual(f.messages(), [`Not a length: type it like 8' 6"`]);
    assert.equal(f.input.value, 'abc');
    // The form's answer to the field being left keeps it.
    f.answered();
    assert.deepEqual(f.messages(), [`Not a length: type it like 8' 6"`]);
    f.type(`8' 6`);
    assert.deepEqual(f.messages(), []);
    f.leave();
    assert.equal(f.input.value, `8' 6"`);
    // A value from elsewhere takes its place.
    f.type('abc');
    f.leave();
    f.given(3.048);
    f.answered();
    assert.deepEqual([f.input.value, f.messages()], [`10' 0"`, []]);
  }));

test('the answer to an earlier key leaves what was typed since; one from elsewhere shows', () =>
  withPage(() => {
    for (const [system, name, text, first, full, other, shown] of [
      ['imperial', 'height', `9' 1`, 2.7432, 2.7686, 3.048, `10' 0"`],
      ['si', 'thickness', '62.5', 0.006, 0.0625, 0.3, '300'],
    ]) {
      const f = preview(system).show(name, 1);
      f.input.value = '';
      f.input.fire('input');
      f.type(text);
      // The server answers each key in turn: the empty box, the first key, …, the last.
      for (const answer of [null, first, full]) {
        f.given(answer);
        assert.equal(f.input.value, text);
      }
      f.given(other);
      assert.equal(f.input.value, shown);
    }
  }));

test('every other number box is as it was: an area, an own field, a plan in metres', () =>
  withPage(() => {
    const boxes = [
      ['imperial', 'area', 15, '161.5'],
      ['imperial', 'cost', 12.345, '12.345'],
      ['si', 'height', 2.7, '2.7'],
      ['si', 'thickness', 0.0125, '12.5'],
      ['si', 'cost', 12.345, '12.345'],
    ];
    for (const [system, name, value, text] of boxes) {
      const f = preview(system).show(name, value);
      assert.deepEqual([f.input.type, f.input.value], ['number', text], `${system} ${name}`);
      assert.equal(f.read(), value);
      f.input.value = '4';
      f.leave();
      assert.equal(f.input.value, '4');
    }
  }));
