/**
 * What a record says about itself besides its answers: who made it, when, where, for which project.
 * The preview's session writes a record as if it were new, so what the opened one said is put back.
 */

/** The answers, and what is worked out from them or says when they last changed. */
const LIVE = /^(form_values|raw_values|values|repeatable|timestamps|@status|@title|updated_.*)$/;

/** For the session that goes on with `record`: made when it was, whatever the day it is saved. */
export function detailsToKeep(record) {
  const { version, timestamps = {} } = record;
  const { created_at_client: client, created_at_server: server } = { ...timestamps, ...record };
  return {
    ...(version != null ? { version } : {}),
    ...(client != null ? { created_at_client: client } : {}),
    ...(server != null ? { created_at_server: server } : {}),
  };
}

const isRow = (value) => value?.id != null && typeof value.form_values === 'object';

/** What the opened record or row said, where the saved one says nothing. */
function missing(saved, opened, isLive) {
  const kept = Object.entries(opened).filter(
    ([name, value]) => value != null && saved[name] == null && !isLive(name)
  );
  return Object.fromEntries(kept);
}

/** Answers with the details of the rows among them put back, however deep. */
function withKeptRows(answers, opened) {
  const entries = Object.entries(answers ?? {}).map(([name, value]) => {
    if (!Array.isArray(value) || !value.some(isRow)) return [name, value];
    const before = Array.isArray(opened?.[name]) ? opened[name].filter(isRow) : [];
    return [
      name,
      value.map((row) => {
        const own = before.find(({ id }) => id === row.id);
        if (!own) return row;
        // Who changed it last still holds for a row nobody touched.
        const untouched = own.updated_at_client === row.updated_at_client;
        const isLive = (detail) =>
          LIVE.test(detail) && !(untouched && detail.startsWith('updated_'));
        return {
          ...row,
          ...missing(row, own, isLive),
          form_values: withKeptRows(row.form_values, own.form_values),
        };
      }),
    ];
  });
  return Object.fromEntries(entries);
}

/** The record as it goes to the file: with its form's id, and what the opened one had besides. */
export const withKeptDetails = (saved, opened, form) => ({
  ...saved,
  ...missing(saved, opened ?? {}, (name) => LIVE.test(name)),
  form_values: withKeptRows(saved.form_values, opened?.form_values),
  form_id: opened?.form_id ?? form.id ?? null,
});
