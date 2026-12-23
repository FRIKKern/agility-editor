// On a page longer than the window, with nothing chosen, the words at the window's foot are pressed twice, where the
// panel stands once a block is chosen: with a mouse and with a finger, on a phone, a tablet and a wide window. The text
// opens. Nothing in the panel is pressed, also when the second press comes late.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { EDITOR, openEditor, until } from '../test-support/dev-editor-tab.mjs';
import { OPTIONS, PANEL, TEXT } from '../test-support/panel-away-tab.mjs';

const WORDS = 'A long text that goes on to the end of its line and further, so that there are words everywhere. ';
const IDS = `JSON.stringify(${EDITOR}.section.blocks.map(({ id }) => id))`;
/** @param {import('node:test').TestContext} t @param {number} width */
const long = (t, width) => openEditor(t, width, 'light', ({ blocks, layout: { frames } }) => {
  for (let n = 1; n <= 8; n++) {
    blocks.push({ id: `more${n}`, type: 'paragraph', text: WORDS.repeat(6) });
    for (const { places, cols } of [frames.compact, frames.wide]) {
      const rows = Math.max(...Object.values(places).map((/** @type {any} */ { area }) => area[2]));
      places[`more${n}`] = { area: [rows, 1, rows + 4, cols + 1] };
    }
  }
});

for (const [width, hand, gap] of /** @type {const} */ ([[390, 'mouse', 120], [768, 'mouse', 120], [1440, 'mouse', 120],
  [390, 'touch', 120], [768, 'touch', 120], [1440, 'touch', 120], [390, 'mouse', 500], [1440, 'mouse', 500]])) {
  test(`at ${width} px, by ${hand}, ${gap} ms between: the words at the window's foot`, OPTIONS, async (t) => {
    const { evaluate, send } = await long(t, width);
    // Where a button of the panel stands over the text, when a block is chosen.
    await evaluate(`${EDITOR}.select(['more4']), scrollTo(0, 400)`);
    await pause(200);
    const spot = await evaluate(`(() => {
      const words = document.querySelector('[data-block-id=more4] p').getBoundingClientRect();
      const spots = [...${PANEL}.querySelectorAll('[data-slot=button], [data-slot=popover-trigger]')]
        .filter((at) => at.checkVisibility()).map((at) => { const r = at.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: at.textContent.trim() }; })
        .filter(({ x, y }) => x > words.left + 8 && x < words.right - 8 && y < innerHeight);
      const own = ${PANEL}.getBoundingClientRect();
      return spots.find(({ name }) => name === 'Delete block') ?? spots.at(-1)
        ?? { x: words.left + 40, y: own.top + own.height / 2, name: 'the panel' }; })()`);
    const at = `document.elementFromPoint(${spot.x}, ${spot.y})`;
    ok(await evaluate(`${PANEL}.contains(${at})`), `${spot.name} stands there`);
    await evaluate(`${EDITOR}.select([]), document.activeElement.blur()`);
    // One of the texts comes under that place.
    await evaluate(`scrollBy(0, document.querySelector('[data-block-id=more5] p').getBoundingClientRect().top
      - ${spot.y} + 40)`);
    await pause(100);
    const id = await evaluate(`${at}?.closest('[data-block-id]')?.dataset.blockId`), before = await evaluate(IDS);
    ok(/^more/.test(id ?? ''), `words are there: ${id}`);
    t.diagnostic(`${width} ${hand}: ${id}, where ${spot.name} stands`);
    for (const clickCount of [1, 2]) {
      const { x, y } = spot;
      if (hand === 'touch') {
        await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount });
      }
      if (clickCount === 1) await pause(gap);
    }
    if (gap < 300) await until(() => evaluate(`!!document.querySelector('[data-block-id=${id}] ${TEXT}')`), 'the text');
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: spot.x + 12, y: spot.y });
    await pause(600);
    equal(await evaluate(IDS), before, 'nothing is deleted or added');
    deepEqual(await evaluate(`[${PANEL}.hasAttribute('data-open'),
      !!document.querySelector('[data-slot=agility-block-palette]')?.checkVisibility()]`), [false, false]);
  });
}
