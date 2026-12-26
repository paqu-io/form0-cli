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

/** The record as it goes to the file: with its form's id, and what the opened one had besides. */
export function withKeptDetails(saved, opened, form) {
  const kept = Object.entries(opened ?? {}).filter(
    ([name, value]) => value != null && saved[name] == null && !LIVE.test(name)
  );
  return { ...saved, ...Object.fromEntries(kept), form_id: opened?.form_id ?? form.id ?? null };
}
