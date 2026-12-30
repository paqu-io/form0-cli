import { keepsBuildingPlanFieldDraft, typeInBuildingPlanField } from 'form0-core/building-plan';

/**
 * The plan's own lengths, thicknesses and areas on the CLI preview (2026-12-30), as on the web and
 * mobile. What is typed stays as typed: the server answers each key, and its answer to an earlier
 * one no longer writes over the next. In a form in feet and inches a length or a thickness is a
 * text box that takes `8' 10"` and `4 7/8"`, as the plan's drawing does, and reads as the drawing
 * once left. Core reads and writes the text (`presentation.readField`, `fieldText`); the field's
 * value stays a number of metres. Every other number field goes on as before.
 */
export class PlanNumberFields {
  /** @param {object} states the form's state manager */
  constructor(states) {
    this.states = states;
    // By the field's container: the value the form last gave, the text being typed, and what is
    // said under a field left on a text that is no length.
    this.values = new WeakMap();
    this.drafts = new WeakMap();
    this.messages = new WeakMap();
  }

  get presentation() {
    return this.states.formRenderer.presentation;
  }

  takes(field) {
    return (
      field.type === 'NumericField' && (this.presentation?.measureOf?.(field) ?? null) !== null
    );
  }

  inFeet(field) {
    return this.takes(field) && this.presentation.readsFeet(field);
  }

  /** Metres, of feet and inches; for a text that can't be read, the last value that could be. */
  readFeet(field, container, text) {
    const shown = this.states.numericDisplayValues.get(container);
    const value = this.presentation.readField(field, text);
    if (value === undefined) return shown?.value ?? null;
    this.states.numericDisplayValues.set(container, { value, text });
    return value;
  }

  /** Follows a number field's box while it is typed in. */
  attach(input, field) {
    const feet = this.inFeet(field);
    if (feet) {
      input.type = 'text';
      input.spellcheck = false;
    }
    const container = () => input.closest('[data-name]');
    input.addEventListener('input', () => {
      const own = container();
      if (!own) return;
      const { draft } = typeInBuildingPlanField(input.value, {
        value: this.values.get(own),
        draft: this.drafts.get(own),
        read: (text) => this.presentation.readField(field, text),
      });
      this.drafts.set(own, draft);
      // Once said, the message stays until the text can be read.
      if (!draft.unread) this.forget(own);
    });
    input.addEventListener('blur', () => {
      const own = container();
      const draft = own && this.drafts.get(own);
      if (!draft) return;
      this.drafts.delete(own);
      if (!feet) return;
      if (draft.unread) {
        this.messages.set(own, this.presentation.unreadField(field));
        this.states.clearFieldInstanceError(own);
        this.states.showFieldInstanceError(own, this.messages.get(own));
      } else this.states.updateFieldValue(field, own, this.states.readFieldValue(field, own), true);
    });
  }

  /**
   * The form's answer: whether the text being typed is kept over `value`, one it was told at an
   * earlier key; a value from elsewhere, a reset or an event's, is shown.
   */
  keepsTyping(container, value) {
    this.values.set(container, value);
    const draft = keepsBuildingPlanFieldDraft(this.drafts.get(container) ?? null, value);
    if (draft) this.drafts.set(container, draft);
    else this.drafts.delete(container);
    return Boolean(draft);
  }

  /** A value is written in the box. */
  written(container, value) {
    this.values.set(container, value);
    this.drafts.delete(container);
    this.forget(container);
  }

  message(container) {
    return this.messages.get(container) ?? null;
  }

  forget(container) {
    if (this.messages.delete(container)) this.states.clearFieldInstanceError(container);
  }
}
