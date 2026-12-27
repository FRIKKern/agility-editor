/** For a test in the browser that lets a save fail and goes on: run in the page, it leaves only the author's saves. The
 * page tries again by itself (../src/chrome/save-again.js), and reads the page from the server first. That read gets no
 * answer here, so no try saves, however long the test takes. It holds until the page is loaded anew.
 * Every other read of the draft gets no answer either: the one after a 409, which finds out whose version is there, and
 * Load the newer version. A test that needs those takes AUTHOR_NEXT. */
export const NO_TRIES = `(() => {
  const send = window.fetch;
  window.fetch = (path, init) => path === '/api/draft' && !init?.method ? new Promise(() => {}) : send(path, init);
  return true;
})()`;

/** The same for a test that needs those reads: only from a save that failed until the next one is sent, which is then
 * the author's. A 409 is an answer: whose version is there is read after it. */
export const AUTHOR_NEXT = `(() => {
  const send = window.fetch;
  let failed = false;
  window.fetch = async (path, init) => {
    if (path !== '/api/draft') return send(path, init);
    if (!init?.method) return failed ? new Promise(() => {}) : send(path, init);
    failed = false;
    try {
      const answer = await send(path, init);
      failed = !answer.ok && answer.status !== 409;
      return answer;
    } catch (error) {
      failed = true;
      throw error;
    }
  };
  return true;
})()`;
