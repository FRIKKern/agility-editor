// For a measurement, never merged (measure-press.mjs copies it into each version). Makes the panel grow as it does for
// an author, and sets no height: the page is scrolled down with the wheel until there is more room under the canvas
// than the panel may take, and then the link is chosen by its handle. The panel takes the room as its form opens.
import { setTimeout as sleep } from 'node:timers/promises';
import { until } from './dev-editor-tab.mjs';
import { takeBlock } from './grip.mjs';

/** So much more than its cap the panel is given, in px, if the link stays this far below the bar. */
const MORE = 160, CLEAR = 60, NOTCH = 40;
/** Over the page, beside the panel. */
export const OVER = { x: 187, y: 150 };

/** @param {any} tab @param {string} link */
export async function grow(tab, link) {
  const { send, evaluate } = tab;
  const room = () => evaluate(`window.pressRoom(${JSON.stringify(link)})`);
  const rest = () => evaluate(`new Promise((done) => { let was = -1, same = 0, frames = 0; const look = () => {
    same = scrollY === was ? same + 1 : 0; was = scrollY;
    if (same > 3 || ++frames > 120) done(true); else requestAnimationFrame(look); }; look(); })`);
  const before = await room();
  let left = Math.ceil(Math.min(before.cap + MORE - before.room, before.link - before.bar - CLEAR));
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...OVER });
  for (; left > 0; left -= NOTCH) {
    await send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...OVER, deltaX: 0, deltaY: Math.min(NOTCH, left) });
    await sleep(16);
  }
  await sleep(100);
  await rest();
  const scrolled = await room();
  await takeBlock(tab, link);
  await until(async () => (await room()).open, 'the panel');
  await sleep(300);
  await rest();
  const after = await room();
  await evaluate(`window.pressGrew(${JSON.stringify({ before, scrolled, after })})`);
  return after;
}
