const LEVELS = ['log', 'info', 'debug'];
let kept = null;
let hushed = 0;

/**
 * Core and the form's own code log to the console, which where a form is filled in is the
 * conversation. Several can ask for quiet at once: the console is back when the last one is done.
 * @returns {() => void} ends it
 */
export function silenceLogs() {
  if (hushed === 0) {
    kept = LEVELS.map((level) => [level, console[level]]);
    for (const level of LEVELS) console[level] = () => {};
  }
  hushed += 1;
  let isDone = false;
  return () => {
    if (isDone) return;
    isDone = true;
    hushed -= 1;
    if (hushed === 0) for (const [level, write] of kept) console[level] = write;
  };
}

/** The same while `work` runs. */
export async function quietly(work) {
  const restore = silenceLogs();
  try {
    return await work();
  } finally {
    restore();
  }
}
