import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { createInterface } from 'node:readline';
import { createPastedRequest } from '../src/commands/interactive/ai/pasted-request.js';

// A request pasted in several lines is one (2026-12-27).

const paste = (text) => `\x1b[200~${text}\x1b[201~`;

/** A terminal that keys are typed in; `sent`: what the shell gets to run. */
function terminal(t) {
  const input = new PassThrough();
  const output = new PassThrough();
  const written = [];
  output.on('data', (data) => written.push(String(data)));
  const readline = createInterface({ input, output, terminal: true });
  const pasted = createPastedRequest(readline, input);
  const sent = [];
  readline.on('line', (line) => {
    const whole = pasted.take(line);
    if (whole !== null) sent.push(whole);
  });
  t.after(() => readline.close());
  const type = async (text) => {
    input.write(text);
    await new Promise((resolve) => setImmediate(resolve));
  };
  return { type, sent, pasted, readline, written };
}

test('the lines of a pasted request wait for Enter, and go as one', async (t) => {
  const { type, sent, pasted } = terminal(t);
  pasted.setOn(true);
  await type(`Please ${paste('add a phone number after\rthe reference')}`);
  assert.deepEqual([sent, pasted.isWaiting()], [[], true]);
  await type(', and /draw it\r');
  assert.deepEqual(sent, ['Please add a phone number after\nthe reference, and /draw it']);
  await type(paste('One line'));
  assert.equal(pasted.isWaiting(), false);
  await type('\r');
  // Its last line can be a whole one, and an empty line or one with a / inside it is part of it.
  await type(paste('First\r\r/second\r'));
  await type('\r');
  assert.deepEqual(sent.slice(1), ['One line', 'First\n\n/second\n']);
});

test('pasted commands are run one by one, up to a request', async (t) => {
  const { type, sent, pasted } = terminal(t);
  pasted.setOn(true);
  await type(paste('/schema\r/diff\rRemove the note\rand the date'));
  assert.deepEqual(sent, ['/schema', '/diff']);
  await type('\r');
  assert.equal(sent.at(-1), 'Remove the note\nand the date');
});

test('what waits can be dropped, and nothing waits outside the AI mode', async (t) => {
  const { type, sent, pasted, written } = terminal(t);
  await type(paste('set a 1\rset b 2\r'));
  assert.deepEqual(sent, ['set a 1', 'set b 2']);
  pasted.setOn(true);
  await type(paste('One\rtwo'));
  assert.equal(pasted.drop(), true);
  assert.equal(pasted.drop(), false);
  await type(' three\r');
  assert.equal(sent.at(-1), 'two three');
  pasted.setOn(false);
  await type(paste('set c 3\r'));
  assert.equal(sent.at(-1), 'set c 3');
  const marks = written.join('').match(/\x1b\[\?2004[hl]/g);
  assert.deepEqual(marks, ['\x1b[?2004h', '\x1b[?2004l']);
});
