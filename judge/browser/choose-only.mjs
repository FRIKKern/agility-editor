// A click in words may open them for writing. A check that only wants the block chosen closes them again with Escape,
// which keeps the words and leaves the block chosen. With no text open it does nothing.

/** @param {{ evaluate: (expression: string) => Promise<any>,
 *   send: (method: string, params?: object) => Promise<any> }} tab */
export async function chooseOnly({ evaluate, send }) {
  if (!await evaluate(`Boolean(document.querySelector('[data-slot="agility-text"]'))`)) return;
  const key = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
  for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, ...key });
}
