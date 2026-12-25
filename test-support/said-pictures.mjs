// FOR LOOKING ONLY, NEVER MERGED. What scripts/dev-said-in-sight.test.mjs sees, as JPEG in the CI log.
/** A picture of the window in the log, as `PICTURE <name> <n>/<of> <base64>`. Node's own report writes a diagnostic
 * whole; what a test prints itself can be cut in the middle of a line.
 * @param {import('node:test').TestContext} t @param {(method: string, params?: any) => Promise<any>} send
 * @param {string} name */
export async function picture(t, send, name) {
  let data = '';
  for (const quality of [60, 45, 30]) {
    ({ data } = await send('Page.captureScreenshot', { format: 'jpeg', quality }));
    if (data.length <= 82000) break; // 60 KB
  }
  const parts = data.match(/.{1,19000}/g) ?? [];
  parts.forEach((part, i) => t.diagnostic(`PICTURE ${name} ${i + 1}/${parts.length} ${part}`));
}
