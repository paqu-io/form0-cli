import { shownValue } from '../../../form-fill/print-values.js';

/** What several commands did together, one after the other: what one made and another took is neither. */
function together(answers) {
  const [created, removed, changed] = [new Map(), new Map(), new Map()];
  const move = (entry, from, to) => {
    if (!from.delete(entry.id)) to.set(entry.id, entry);
  };
  for (const answer of answers) {
    for (const entry of answer.created) move(entry, removed, created);
    for (const entry of answer.removed) move(entry, created, removed);
    for (const { what, ...entry } of answer.changed) {
      const key = entry.id ?? entry.kind;
      const all = changed.get(key)?.what ?? [];
      for (const change of what) {
        const at = all.findIndex(({ field }) => field !== undefined && field === change.field);
        if (at < 0) all.push(change);
        else all[at] = { ...change, from: all[at].from };
      }
      changed.set(key, { ...entry, what: all });
    }
  }
  const isBack = ({ field, from, to }) =>
    field !== undefined && JSON.stringify(from) === JSON.stringify(to);
  return {
    created: [...created.values()],
    removed: [...removed.values()],
    changed: [...changed.values()]
      .filter(({ id }) => !removed.has(id) && !created.has(id))
      .map((entry) => ({ ...entry, what: entry.what.filter((change) => !isBack(change)) }))
      .filter(({ what }) => what.length > 0),
  };
}

/**
 * `/undo` and `/redo` in the AI mode (agreed 2026-12-27): the plan's own, which is about what is drawn
 * and never an answer, but in one go for all that a request drew. A typed command is taken back by
 * itself, as in `fill`.
 * @param {object} form `openTypedForm`'s
 */
export function createDrawingHistory(form) {
  const { commands, ids } = form;
  /** After how many edits a request or a typed command began or ended, in order. */
  let places = [];
  /** What a request did, by the place where it ended. */
  const done = new Map();
  let answers = null;

  /** What a request answered and no undo takes back, each with what it was before. */
  function whatStays(request, undone) {
    const { created, changed } = together(request);
    const gone = new Set(undone.removed.map(({ id }) => id));
    const back = undone.changed.flatMap(({ id, what }) =>
      what.map(({ field }) => `${id} ${field}`)
    );
    const isWorkedOut = (name) => commands.form.fields.get(name)?.field.type === 'CalculatedField';
    const isAnswer = ({ field }) =>
      field !== undefined &&
      !isWorkedOut(field) &&
      (commands.form.fields.has(field) || Boolean(commands.plan?.field(field)));
    const placeOf = ({ id }) => (id == null ? '' : `${ids.short(id)} `);
    return [
      ...created
        .filter(({ kind, id }) => kind === 'row' && !gone.has(id))
        .map((row) => `  ${row.list} ${ids.row(row)}`),
      ...changed
        .filter(({ id }) => !gone.has(id))
        .flatMap(({ what, ...entry }) =>
          what
            .filter((change) => isAnswer(change) && !back.includes(`${entry.id} ${change.field}`))
            .map(
              ({ field, from, to }) =>
                `  ${placeOf(entry)}${field}: ${shownValue(from)} → ${shownValue(to)}`
            )
        ),
    ];
  }

  return {
    /** Carries out a request or a typed command, which one `/undo` then takes back. */
    async around(work, { isRequest = false } = {}) {
      const before = await commands.undoSteps();
      answers = [];
      try {
        return await work();
      } finally {
        const after = await commands.undoSteps();
        if (after !== before) {
          places = [...places.filter((place) => place < Math.min(before, after)), before, after];
          places.sort((a, b) => a - b);
          for (const place of done.keys()) if (place > before) done.delete(place);
          if (isRequest) done.set(after, answers);
        }
        answers = null;
      }
    },

    /** An answer that a command of the AI's got, or the person's reply to a question. */
    note: (answer) => answers?.push(answer),

    /**
     * @param {'undo' | 'redo'} direction
     * @returns {Promise<string>} what it did, to show
     */
    async step(direction) {
      const now = await commands.undoSteps();
      const isUndo = direction === 'undo';
      const target = isUndo
        ? (places.findLast((place) => place < now) ?? now - 1)
        : (places.find((place) => place > now) ?? now + 1);
      const request = isUndo && done.get(now);
      const taken = [];
      let text = '';
      while (taken.length < Math.abs(target - now)) {
        const { full, text: said } = await form.give({ command: direction });
        text = said;
        if (full.status !== 'applied') break;
        taken.push(full);
      }
      if (taken.length === 0) return text;
      const net = together(taken);
      const stays = request ? whatStays(request, net) : [];
      if (taken.length > 1) {
        const names = taken.map(({ edit }) => edit.replaceAll('_', ' ')).join(', ');
        const { edit: _edit, ...last } = taken.at(-1);
        const what = request || !isUndo ? 'the request' : 'the last command';
        text = `${isUndo ? 'Taken back' : 'Drawn again'}, all that ${what} drew: ${names}\n${form.print({ ...last, ...net })}`;
      }
      return stays.length > 0 ? [text, "The request's answers stay:", ...stays].join('\n') : text;
    },
  };
}
