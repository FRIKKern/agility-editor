/** Points CHROME at `path` for one test and restores the previous value after it. */
export function useChrome(/** @type {import('node:test').TestContext} */ t, /** @type {string} */ path) {
  const previous = process.env.CHROME;
  process.env.CHROME = path;
  t.after(() => {
    if (previous === undefined) delete process.env.CHROME;
    else process.env.CHROME = previous;
  });
}
