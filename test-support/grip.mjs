// Chooses a block by its handle, as an author with a mouse does: a click in its words writes there.

/** The handle comes when the mouse is over the block. @param {{ send: (method: string, params: object) => Promise<any>,
 *   evaluate: (code: string) => Promise<any>, click: (selector: string) => Promise<void> }} tab
 * @param {string} selector */
export async function takeBlock({ send, evaluate, click }, selector) {
  const [x, y] = await evaluate(`((r) => [r.left + r.width / 3, r.top + r.height / 2])(
    document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);
  // The browser sends no move for a mouse that stands still.
  for (const dx of [1, 0]) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + dx, y });
  await click('[data-grip]');
}
