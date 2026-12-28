/** Has the terminal say what is pasted (bracketed paste), and stop saying it. */
const MARKS = { on: '\x1b[?2004h', off: '\x1b[?2004l' };

/**
 * A request pasted in several lines is one request (2026-12-27): its lines wait until Enter is
 * pressed. A pasted line that starts with / is a command as if typed, unless it is inside a request.
 * In a terminal that doesn't mark what is pasted, each line is still on its own.
 * @param {import('node:readline').Interface} readline
 * @param {NodeJS.ReadStream} [input] what `readline` reads
 */
export function createPastedRequest(readline, input = process.stdin) {
  let isOn = false;
  let isPasting = false;
  let waiting = [];
  const onKey = (_text, key) => {
    if (key?.name === 'paste-start') isPasting = true;
    if (key?.name === 'paste-end') isPasting = false;
  };

  return {
    setOn(enabled) {
      if (!readline?.terminal || enabled === isOn) return;
      isOn = enabled;
      isPasting = false;
      waiting = [];
      input[enabled ? 'on' : 'off']('keypress', onKey);
      readline.output?.write(enabled ? MARKS.on : MARKS.off);
    },
    /** @returns {string | null} the line, with those that waited for it; null when it waits too */
    take(line) {
      if (waiting.length === 0 && (!isPasting || line.trimStart().startsWith('/'))) return line;
      waiting.push(line);
      if (isPasting) return null;
      const request = waiting.join('\n');
      waiting = [];
      return request;
    },
    isWaiting: () => waiting.length > 0,
    /** Forgets the lines that wait. @returns {boolean} whether there were any */
    drop() {
      const hadLines = waiting.length > 0;
      waiting = [];
      return hadLines;
    },
  };
}
