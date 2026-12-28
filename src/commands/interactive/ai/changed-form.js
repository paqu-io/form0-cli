import { changedOnOpening, leftBehind } from '../../../form-fill/left-behind.js';
import { shownValue } from '../../../form-fill/print-values.js';

const inRows = (count) => `${count} row${count === 1 ? '' : 's'}`;

/** What to say of a record that goes on with its form after that was changed, and what it lost. */
export async function describeChangedForm(before, after) {
  const { commands, ids } = before;
  const lines = ['The open record goes on with the changed form.'];
  const gone = leftBehind(commands, after.commands);
  if (gone.length > 0) lines.push('No longer in it, with their questions:');
  for (const { name, value, count, rows } of gone) {
    if (rows) lines.push(`  ${name}: ${inRows(rows)}`);
    else lines.push(`  ${name}: ${count ? `answered in ${inRows(count)}` : shownValue(value)}`);
  }
  const changed = changedOnOpening(commands, after.commands);
  if (changed.length > 0) lines.push("Changed by the form's own code as it opened:");
  for (const { name, from, to } of changed)
    lines.push(`  ${name}: ${shownValue(from)} → ${shownValue(to)}`);
  for (const { list, id } of commands.now().open)
    if (after.commands.now().rows.some((row) => row.id === id))
      lines.push(`${list} ${ids.short(id)} was open, and is in the form as it was.`);
  if (commands.question()) lines.push('The question that was open is dropped, without an answer.');
  if ((await commands.undoSteps()) > 0)
    lines.push('/undo starts over: what was drawn until now stays.');
  return lines;
}
