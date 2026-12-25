// The browsers of parts that run side by side are stopped together, when no part works any more. In CI a page stood
// still while it loaded, three times out of three at about the time another part's browser was stopped.
import { after } from 'node:test';

/** Call it inside `describe`. It gives each part a context for `startTestChrome` whose `after` waits for the whole
 * suite: also for a part that fails, throws or runs out of time. An interruption doesn't come here: chrome-process.mjs
 * then stops every browser the process has. */
export function stopsLast() {
  /** @type {(() => unknown)[]} */ const stops = [];
  after(async () => {
    // One that can't be stopped keeps none of the others open.
    const ends = await Promise.allSettled(stops.map(async (stop) => stop()));
    const errors = ends.flatMap((end) => end.status === 'rejected' ? [end.reason] : []);
    if (errors.length) throw new AggregateError(errors, errors.map((error) => error?.message ?? error).join('; '));
  });
  return (/** @type {import('node:test').TestContext} */ t) => /** @type {import('node:test').TestContext} */ (
    /** @type {unknown} */ ({ signal: t.signal, diagnostic: (/** @type {string} */ line) => t.diagnostic(line),
      after: (/** @type {() => unknown} */ stop) => { stops.push(stop); } }));
}
