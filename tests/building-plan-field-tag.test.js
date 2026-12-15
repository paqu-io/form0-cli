import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuildingPlanPresentation } from 'form0-core';
import { FormRenderer } from '../src/server/static/form-renderer.js';

// The preview's marks are core's and placed as on the web and mobile (G35, aligned 2026-12-15):
// where the field sits after its label, in pairs (Room side / Exterior side, This side / Other
// side on a free wall, Whole wall / Shared wall, whose tag opens its note); the inherited source,
// or Reset when the value can return to one, inside a text or number field, in a dropdown's frame,
// or on a row below other controls. A value set on the row with nothing behind it names no source.
// In the plan's language.

/** A DOM-like element: enough for the marks. Selectors: `tag`, `[data-x]`, `[data-x="v"]`. */
function element(tagName) {
  let ownText = '';
  return {
    tagName: tagName.toUpperCase(),
    dataset: {},
    style: {
      setProperty(name, value) {
        this[name] = value;
      },
    },
    attributes: {},
    children: [],
    parentNode: null,
    hidden: false,
    className: '',
    innerHTML: '',
    get textContent() {
      return ownText + this.children.map((child) => child.textContent).join('');
    },
    set textContent(value) {
      ownText = String(value);
      this.children.forEach((child) => (child.parentNode = null));
      this.children = [];
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    getAttribute(name) {
      return this.attributes[name] ?? null;
    },
    appendChild(child) {
      return this.insertBefore(child, null);
    },
    append(...nodes) {
      nodes.forEach((node) => this.appendChild(node));
    },
    insertBefore(child, ref) {
      child.parentNode?.children.splice(child.parentNode.children.indexOf(child), 1);
      const at = ref ? this.children.indexOf(ref) : -1;
      if (at < 0) this.children.push(child);
      else this.children.splice(at, 0, child);
      child.parentNode = this;
      return child;
    },
    prepend(child) {
      this.insertBefore(child, this.children[0] || null);
    },
    after(node) {
      const parent = this.parentNode;
      parent.insertBefore(node, parent.children[parent.children.indexOf(this) + 1] || null);
    },
    replaceChildren(...nodes) {
      this.textContent = '';
      this.append(...nodes);
    },
    remove() {
      this.parentNode?.children.splice(this.parentNode.children.indexOf(this), 1);
      this.parentNode = null;
    },
    contains(node) {
      for (let at = node; at; at = at.parentNode) if (at === this) return true;
      return false;
    },
    querySelectorAll(selector) {
      const [, name, value] = selector.match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/) || [];
      const key = name?.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      const matches = (node) =>
        key
          ? node.dataset[key] !== undefined && (value === undefined || node.dataset[key] === value)
          : node.tagName === selector.toUpperCase();
      const found = [];
      const visit = (node) =>
        node.children.forEach((child) => {
          if (matches(child)) found.push(child);
          visit(child);
        });
      visit(this);
      return found;
    },
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    },
  };
}

/** A field as the renderer builds it: its label row, then its control. */
function fieldDiv(type) {
  const div = element('div');
  const row = element('div');
  row.dataset.fieldLabelRow = 'true';
  const label = element('label');
  label.textContent = 'Thickness';
  row.appendChild(label);
  div.appendChild(row);
  if (['TextField', 'NumericField'].includes(type)) {
    const input = element('input');
    input.dataset.fieldValue = 'true';
    div.appendChild(input);
  } else if (type === 'SingleChoiceField') {
    const box = element('div');
    box.appendChild(element('select'));
    div.appendChild(box);
  } else div.appendChild(element('div'));
  return div;
}

const floor = { scope: 'floor', mode: 'inherit' };
const form = { scope: 'schema', mode: 'inherit' };
const set = { scope: 'physical_wall', mode: 'override' };

/** Runs `run` with a document stub: elements, and listeners the note adds while open. */
function withDocument(run) {
  const previous = globalThis.document;
  const listeners = [];
  globalThis.document = {
    createElement: element,
    addEventListener: (...args) => listeners.push(args),
    removeEventListener: (type, handler) =>
      listeners.splice(
        listeners.findIndex(([t, h]) => t === type && h === handler),
        1
      ),
  };
  try {
    return run(listeners);
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

/** Marks `state` on a field of `type`, or on `div` again; returns what shows. */
function present(state, { type = 'NumericField', locale = 'en', div, field = {} } = {}) {
  const previous = globalThis.document;
  globalThis.document = { createElement: element };
  const resets = [];
  try {
    const container = div || fieldDiv(type);
    const renderer = {
      presentation: createBuildingPlanPresentation({ locale }),
      managedPreview: { resetProperty: (...args) => resets.push(args) },
    };
    FormRenderer.prototype.updateBuildingPlanFieldPresentation.call(
      renderer,
      { type, data_name: 'wall_thickness', ...field },
      container,
      ['path'],
      { dataName: 'wall_thickness', ...state }
    );
    const row = container.querySelector('[data-field-label-row]');
    const tag = container.querySelector('[data-building-plan-tag]');
    const chip = container.querySelector('[data-building-plan-source]');
    const frame = container.querySelector('[data-source-frame]');
    return {
      container,
      resets,
      tag: tag && {
        text: tag.textContent,
        afterLabel: row.children[1] === tag,
        button: tag.querySelector('button'),
        note: tag.querySelector('[data-building-plan-note]'),
      },
      source: chip && {
        text: chip.textContent,
        reset: chip.tagName === 'BUTTON',
        name: chip.getAttribute('aria-label') || chip.getAttribute('title'),
        place: chip.parentNode === frame ? frame.dataset.sourceFrame : 'row',
        frameSource: frame?.dataset.source,
        chip,
      },
      frames: container.querySelectorAll('[data-source-frame]').length,
      tags: container.querySelectorAll('[data-building-plan-tag]').length,
    };
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

test('a whole-wall field: its tag after the label, its inherited source inside the field', () => {
  const shown = present({ scope: 'physical_wall', source: floor, inheritable: true });
  assert.equal(shown.tag.text, 'Whole wall');
  assert.equal(shown.tag.afterLabel, true);
  assert.equal(shown.tag.button, null);
  assert.deepEqual(
    [shown.source.text, shown.source.reset, shown.source.name, shown.source.place],
    ['Floor default', false, 'Inherited: Floor default', 'input']
  );
  assert.equal(shown.source.frameSource, 'inherit');
});

test('set on the wall: Reset inside the field returns the value to its source', () => {
  const shown = present({ scope: 'physical_wall', source: set, inheritable: true });
  assert.deepEqual(
    [shown.source.text, shown.source.reset, shown.source.name],
    ['Reset', true, 'Reset to inheritance']
  );
  shown.source.chip.onclick();
  assert.deepEqual(shown.resets, [[['path'], 'wall_thickness']]);
  // A read-only field offers no Reset, as on the web and mobile.
  const readOnly = present(
    { scope: 'physical_wall', source: set, inheritable: true },
    { field: { read_only: true } }
  );
  assert.equal(readOnly.source, null);
});

test('a shared wall’s tag is a button that opens its note', () => {
  const shown = present({
    scope: 'physical_wall',
    source: floor,
    inheritable: true,
    sharedWith: [{ roomId: 'r2', name: 'Kitchen' }],
  });
  const { button, note } = shown.tag;
  assert.equal(button.textContent, 'Shared wall');
  assert.equal(button.getAttribute('aria-label'), 'Shared wall: Shared with Kitchen');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(note.hidden, true);
  const open = withDocument((listeners) => {
    button.onclick();
    return listeners.length;
  });
  assert.equal(open, 2, 'a click elsewhere and Esc close it');
  assert.equal(note.hidden, false);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  assert.match(note.textContent, /applies to Kitchen too/);
  assert.equal(
    withDocument((listeners) => {
      button.onclick();
      return listeners.length;
    }),
    0
  );
  assert.equal(note.hidden, true);
});

test('a wall side says Room side or Exterior side; its own answer names no source', () => {
  const own = present({ scope: 'wall_face', source: { scope: 'wall_face', mode: 'override' } });
  assert.equal(own.tag.text, 'Room side');
  assert.equal(own.source, null);
  const outside = present({ scope: 'wall_face', outside: true, source: form, inheritable: true });
  assert.deepEqual([outside.tag.text, outside.source.text], ['Exterior side', 'Form default']);
  // A room's own field following the floor sits on no side; a floor default says nothing.
  const room = present({ scope: 'node', source: floor, inheritable: true });
  assert.deepEqual([room.tag, room.source.text], [null, 'Floor default']);
  const nothing = present({ scope: 'physical_wall', source: null });
  assert.deepEqual([nothing.tag, nothing.source], [null, null]);
});

test('a free wall’s sides are This side and Other side; its own fields carry no tag', () => {
  assert.equal(present({ scope: 'wall_face', freeWall: true, source: form }).tag.text, 'This side');
  assert.equal(
    present({ scope: 'wall_face', freeWall: true, opposite: true, source: form }).tag.text,
    'Other side'
  );
  assert.equal(
    present({ scope: 'physical_wall', freeWall: true, source: floor, inheritable: true }).tag,
    null
  );
});

test('the source sits in a dropdown’s frame, or on a row below other controls', () => {
  const state = { scope: 'wall_face', source: form, inheritable: true };
  assert.equal(present(state, { type: 'SingleChoiceField' }).source.place, 'select');
  assert.equal(present(state, { type: 'BooleanField' }).source.place, 'row');
});

test('marking a field again replaces its marks', () => {
  const first = present({ scope: 'physical_wall', source: floor, inheritable: true });
  const again = present(
    { scope: 'physical_wall', source: set, inheritable: true },
    { div: first.container }
  );
  assert.deepEqual([again.tags, again.frames, again.source.text], [1, 1, 'Reset']);
  const own = present(
    { scope: 'physical_wall', source: set, inheritable: false },
    { div: first.container }
  );
  assert.equal(own.source, null);
  assert.equal(own.container.querySelector('[data-source-frame]').dataset.source, '');
});

test('in the plan’s language', () => {
  const fr = present({ scope: 'wall_face', source: form }, { locale: 'fr' });
  assert.deepEqual([fr.tag.text, fr.source.text], ['Côté pièce', 'Valeur du formulaire']);
  const es = present({ scope: 'physical_wall', source: set, inheritable: true }, { locale: 'es' });
  assert.deepEqual(
    [es.tag.text, es.source.text, es.source.name],
    ['Muro entero', 'Restablecer', 'Volver al valor heredado']
  );
});
