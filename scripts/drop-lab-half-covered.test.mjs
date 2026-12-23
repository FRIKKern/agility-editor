// Lab only: on main, a double-click on words of a block that goes on under the panel. Does the text open?
import { test } from 'node:test';
import { ok } from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { EDITOR, openEditor } from '../test-support/dev-editor-tab.mjs';
const WORDS = 'A long text that goes on to the end of its line and further, so that there are words everywhere. ';
for (const width of [390, 768, 1440]) test(`half covered at ${width}`, { timeout: 60000 }, async (t) => {
  const { evaluate, send } = await openEditor(t, width, 'light', ({ blocks, layout: { frames } }) => {
    for (let n = 1; n <= 8; n++) {
      blocks.push({ id: `more${n}`, type: 'paragraph', text: `${n} ` + WORDS.repeat(6) });
      for (const { places, cols } of [frames.compact, frames.wide]) {
        const rows = Math.max(...Object.values(places).map(({ area }) => area[2]));
        places[`more${n}`] = { area: [rows, 1, rows + 4, cols + 1] };
      }
    }
  });
  await evaluate(`${EDITOR}.select([]), document.activeElement.blur()`);
  const spot = await evaluate(`(() => { const top = document.querySelector('.inspector').getBoundingClientRect().top;
    const p = () => document.querySelector('[data-block-id=more5] p').getBoundingClientRect();
    scrollBy(0, p().top - top + 40); return { x: p().left + 60, y: p().top + 12, y0: scrollY }; })()`);
  await pause(150);
  for (const clickCount of [1, 2]) {
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent',
      { type, x: spot.x, y: spot.y, button: 'left', clickCount });
    if (clickCount === 1) await pause(120);
  }
  await pause(700);
  const now = await evaluate(`({ open: document.querySelector('[data-slot=agility-text]')?.closest('[data-block-id]')
    ?.dataset.blockId ?? null, scrolled: scrollY - ${spot.y0}, chosen: ${EDITOR}.selected.join() })`);
  t.diagnostic(`${width}: ${JSON.stringify(now)}`);
  ok(now.open === 'more5', JSON.stringify(now));
});
