// A building plan field's marks on the CLI preview, as on the web and mobile (G35, aligned
// 2026-12-15). The words are core's, in the plan's language (`presentation.fieldTag`,
// `fieldNote`, `fieldSource`). Where the field sits goes after its label; a shared wall's tag is a
// button that opens its note. The inherited source, or Reset when the value can return to one,
// goes inside a text or number field, in a dropdown's frame, or on a row below other controls.

// Lucide's link-2, rotate-ccw and columns-2, as the web and mobile draw them.
const ICONS = {
  link: '<path d="M9 17H7A5 5 0 0 1 7 7h2"/><path d="M15 7h2a5 5 0 1 1 0 10h-2"/><line x1="8" x2="16" y1="12" y2="12"/>',
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  columns: '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
};

function icon(name) {
  const glyph = document.createElement('span');
  glyph.className = 'plan-icon';
  glyph.innerHTML = `<svg aria-hidden="true" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return glyph;
}

function words(text, className) {
  const span = document.createElement('span');
  if (className) span.className = className;
  span.textContent = text;
  return span;
}

/**
 * Marks a field container (its label row and control already built) for a plan field's state.
 * Marking again replaces the marks.
 * @param {{ container: object, field: object, state: object, presentation: object,
 *   readOnly?: boolean, onReset: () => void }} options
 */
export function markBuildingPlanField({
  container,
  field,
  state,
  presentation,
  readOnly,
  onReset,
}) {
  placeTag(container, presentation.fieldTag(state), presentation.fieldNote(state));
  placeSource(container, field, presentation.fieldSource(state, { readOnly }), onReset);
}

function placeTag(container, text, note) {
  const row = container.querySelector('[data-field-label-row]');
  const kind = note ? 'shared' : 'plain';
  let tag = container.querySelector('[data-building-plan-tag]');
  if (tag && (!text || tag.dataset.buildingPlanTag !== kind)) {
    tag.remove();
    tag = null;
  }
  if (!text || !row) return;
  if (!tag) {
    tag = document.createElement('span');
    tag.dataset.buildingPlanTag = kind;
    const label = row.querySelector('label');
    if (label) label.after(tag);
    else row.prepend(tag);
  }
  if (!note) {
    tag.className = 'plan-field-tag';
    tag.textContent = text;
    return;
  }
  tag.className = 'plan-field-tag-root';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'plan-field-tag plan-field-tag-shared';
  button.setAttribute('aria-label', `${text}: ${note.title}`);
  button.setAttribute('aria-expanded', 'false');
  button.append(icon('columns'), words(text));
  const box = document.createElement('span');
  box.dataset.buildingPlanNote = 'true';
  box.className = 'plan-field-note';
  box.setAttribute('role', 'status');
  box.hidden = true;
  box.append(words(note.title, 'plan-field-note-title'), words(note.body, 'plan-field-note-body'));
  tag.replaceChildren(button, box);
  // A click elsewhere or Esc closes it, as on the web.
  const onPointer = (event) => {
    if (!tag.contains(event.target)) toggle(false);
  };
  const onKey = (event) => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    toggle(false);
  };
  function toggle(open) {
    button.setAttribute('aria-expanded', String(open));
    box.hidden = !open;
    const method = open ? 'addEventListener' : 'removeEventListener';
    document[method]?.('pointerdown', onPointer, true);
    document[method]?.('keydown', onKey, true);
  }
  button.onclick = () => toggle(box.hidden);
}

function placeSource(container, field, source, onReset) {
  container.querySelector('[data-building-plan-source-row]')?.remove();
  container.querySelector('[data-building-plan-source]')?.remove();
  const frame = container.querySelector('[data-source-frame]');
  if (frame) frame.dataset.source = source?.mode || '';
  if (!source) return;
  const chip = document.createElement(source.mode === 'reset' ? 'button' : 'span');
  chip.dataset.buildingPlanSource = source.mode;
  if (source.mode === 'reset') {
    chip.type = 'button';
    chip.className = 'plan-source-slot plan-source-reset';
    chip.setAttribute('aria-label', source.description);
    chip.setAttribute('title', source.description);
    chip.onclick = onReset;
  } else {
    chip.className = 'plan-source-slot plan-source-chip';
    chip.setAttribute('title', source.description);
  }
  chip.append(icon(source.mode === 'reset' ? 'reset' : 'link'), words(source.label));
  const control = ['TextField', 'NumericField'].includes(field.type)
    ? container.querySelector('[data-field-value]')
    : ['SingleChoiceField', 'MultiChoiceField'].includes(field.type)
      ? container.querySelector('select')
      : null;
  if (!control?.parentNode) {
    const row = document.createElement('div');
    row.className = 'plan-source-row';
    row.dataset.buildingPlanSourceRow = 'true';
    row.appendChild(chip);
    container.appendChild(row);
    return;
  }
  let wrap = frame && frame.contains(control) ? frame : null;
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'plan-source-frame';
    wrap.dataset.sourceFrame = control.tagName === 'SELECT' ? 'select' : 'input';
    control.parentNode.insertBefore(wrap, control);
    wrap.appendChild(control);
  }
  wrap.dataset.source = source.mode;
  // Room for the source by its label's length (translated ones run to 22 characters).
  wrap.style.setProperty('--source-chars', String(source.label.length));
  wrap.appendChild(chip);
}
