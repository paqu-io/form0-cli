// A field label with what the preview's label code uses, as the DOM behaves: setting its text
// clears its children, and its text includes theirs (a required field's asterisk is its own span,
// 2026-12-14). `withDocument` lends the preview a `document` that creates such elements.

export function labelElement(text = '') {
  return {
    own: text,
    children: [],
    className: '',
    get textContent() {
      return this.own + this.children.map((child) => child.textContent).join('');
    },
    set textContent(value) {
      this.own = String(value);
      this.children = [];
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
  };
}

export function withDocument(run) {
  const previous = globalThis.document;
  globalThis.document = { createElement: () => labelElement() };
  try {
    return run();
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
}

/** The label's spans as [class, text]. */
export const marks = (label) => label.children.map((child) => [child.className, child.textContent]);
