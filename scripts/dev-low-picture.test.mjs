// A picture that stands low in the window is pressed with the mouse, with nothing chosen before. The page never
// scrolls. The panel comes up over its lower edge, never under the mouse, and never over all that is seen of it. With
// AGILITY_EVIDENCE_DIR set it saves low-picture-<what>-<width>-light.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { EDITOR, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { block, OPTIONS, PANEL } from '../test-support/panel-away-tab.mjs';

const HEIGHT = 900, WORDS = 'A long text that goes on to the end of its line, so that there are words everywhere. ';
for (const width of [1440, 768]) {
  test(`at ${width} px, a picture low in the window is chosen by mouse`, OPTIONS, async (t) => {
    const { evaluate, send, shot } = await openEditor(t, width, 'light', ({ blocks, layout: { frames } }) => {
      const picture = blocks.find((/** @type {any} */ { id }) => id === 'img');
      for (const [n, one] of [{}, {}, picture, {}, {}, {}].entries()) {
        blocks.push({ type: 'paragraph', ...one === picture ? picture : { text: WORDS.repeat(8) },
          id: one === picture ? 'low' : `more${n}` });
        for (const { places, cols } of [frames.compact, frames.wide]) {
          const rows = Math.max(...Object.values(places).map((/** @type {any} */ { area }) => area[2]));
          places[blocks.at(-1).id] = { area: [rows, 1, rows + 6, cols + 1] };
        }
      }
    }, process.env.AGILITY_EVIDENCE_DIR);
    await send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
    const mouse = (/** @type {string} */ type, /** @type {number} */ y, x = 300, more = {}) =>
      send('Input.dispatchMouseEvent', { type, x, y, ...more });
    const look = async () => {
      await pause(150);
      return evaluate(`(() => { const box = ${block('low')}.getBoundingClientRect(), panel = ${PANEL};
        return { y: Math.round(scrollY), chosen: ${EDITOR}.selected.join(), over: Math.round(
          panel.getBoundingClientRect().top - box.top), high: Math.round(box.height),
        seen: panel.checkVisibility({ visibilityProperty: true }) }; })()`);
    };
    /** The picture's top `seen` px over the window's foot, and one click `up` px from the foot. */
    const press = async (/** @type {number} */ seen, /** @type {number} */ up) => {
      await mouse('mouseMoved', 200);
      await evaluate(`${EDITOR}.select([]), document.activeElement.blur()`);
      await evaluate(`scrollBy(0, ${block('low')}.getBoundingClientRect().top - ${HEIGHT - seen})`);
      const before = await look();
      equal(before.seen, false, 'nothing chosen');
      await mouse('mouseMoved', HEIGHT - up);
      for (const type of ['mousePressed', 'mouseReleased']) {
        await mouse(type, HEIGHT - up, 300, { button: 'left', clickCount: 1 });
      }
      await until(async () => (await look()).chosen === 'low', 'the picture to be chosen');
      return before;
    };

    let before = await press(200, 120), now = await look();
    t.diagnostic(`${width} px: ${JSON.stringify(now)}`);
    deepEqual([now.y, now.seen], [before.y, false], 'a second press may follow');
    await mouse('mouseMoved', HEIGHT - 160);
    now = await look();
    deepEqual([now.y, now.seen], [before.y, true], 'much of it is seen: the panel comes, and nothing scrolls');
    ok(now.over >= 120, `${now.over} px of the picture are over the panel`);
    await shot('low-picture-much');

    before = await press(200, 20);
    await mouse('mouseMoved', HEIGHT - 20, 340);
    now = await look();
    deepEqual([now.y, now.seen], [before.y, false], 'not under the mouse');
    await mouse('mouseMoved', HEIGHT - 160);
    now = await look();
    deepEqual([now.y, now.seen], [before.y, true], 'the mouse has left');

    before = await press(40, 20);
    await mouse('mouseMoved', HEIGHT - 300);
    now = await look();
    deepEqual([now.y, now.seen], [before.y, false], 'the panel would cover all that is seen of it');
    await shot('low-picture-little');
    await mouse('mouseWheel', HEIGHT - 300, 300, { deltaX: 0, deltaY: 200 });
    await until(async () => (await look()).seen, 'the panel, as the author scrolls the picture up');
    ok((await look()).y > before.y);
    await shot('low-picture-scrolled');
  });
}
