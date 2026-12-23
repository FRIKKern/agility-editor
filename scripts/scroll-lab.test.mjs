// LAB: what a wheel does on the short page and on a longer one.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { lookTab, query } from '../test-support/look-tab.mjs';

const line = (id, i) => ({ id, type: 'paragraph', text: `Stop ${i} is by the water.`, wide: [1 + 2 * i, 1, 3 + 2 * i, 12],
  compact: [1 + 3 * i, 1, 4 + 3 * i, 9] });
for (const [count, height] of [[3, 500], [3, 300], [15, 500]]) test(`${count} blocks, ${height} px`, { timeout: 90000 }, async (t) => {
  const { view, open, evaluate, send } = await lookTab(t, Array.from({ length: count }, (_, i) => line(`b${i}`, i)),
    undefined, { mouse: true });
  await view(1440, 'light', height);
  await open('/', `${query('bp-agility')}?.readOnly === false`, 'light');
  const look = () => evaluate(`(() => { const at = document.elementFromPoint(700, 300) ?? document.elementFromPoint(700, 200);
    return { scrollY, page: document.documentElement.scrollHeight, window: innerHeight,
      under: at?.closest('[data-slot]')?.dataset.slot ?? at?.localName,
      scrolled: [...document.querySelectorAll('*')].filter((n) => n.scrollTop > 0).map((n) => n.className || n.localName) };
  })()`);
  const before = await look();
  await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: 700, y: height * 0.6, deltaX: 0, deltaY: 200 });
  await pause(1500);
  console.log(`WHEEL ${count} blocks ${height} px: ${JSON.stringify(before)} -> ${JSON.stringify(await look())}`);
});
