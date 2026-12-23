// A second reporter beside Node's own: which test files ran and how long each took, for scripts/ci-tests.mjs.
/** @param {AsyncIterable<{ type: string, data: any }>} events */
export default async function* fileTimes(events) {
  for await (const { type, data } of events) {
    // A file with no test in it has no summary, but it is completed too.
    const ended = type === 'test:complete' && data.nesting === 0, summed = type === 'test:summary';
    if (data.file && (ended || summed)) yield `${JSON.stringify([data.file, summed ? data.duration_ms / 1000 : 0])}\n`;
  }
}
