// Lab only: could CSS alone keep the tools at the top? What sticks, and what each way costs, on main's page.
import { test } from 'node:test';
import { writer } from '../test-support/pinned-tools.mjs';
import { lookName } from '../test-support/dev-looks.mjs';

for (const look of [[1440, 'wide', 'light', 16], [390, 'compact', 'light', 16], [1440, 'compact', 'light', 32],
  [390, 'compact', 'light', 32]]) {
  test(`probe ${lookName(look)}`, { timeout: 60000 }, async (t) => {
    const me = await writer(t, look), { evaluate } = me;
    const read = async (how) => {
      await evaluate("scrollTo({ top: 1500, behavior: 'instant' })");
      await me.settle();
      console.log(`PROBE ${lookName(look)} ${how} ${JSON.stringify(await evaluate(`(() => {
        const r = (s) => { const { top, bottom } = document.querySelector(s).getBoundingClientRect();
          return [Math.round(top), Math.round(bottom)]; };
        return { bar: r('[data-slot=agility-bar]'), header: r('.top'), add: r('[data-slot=agility-block-popover] button'),
          high: innerHeight, overflow: getComputedStyle(document.querySelector('bp-agility')).overflow,
          sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`))}`);
    };
    await evaluate("document.querySelector('[data-slot=agility-bar]').style.top = '0'");
    await read('the bar sticky');
    await evaluate("document.querySelector('.top').style.cssText += ';position:sticky;top:0;z-index:2'");
    await read('and the header sticky');
    await evaluate("document.querySelector('bp-agility').style.overflow = 'visible'");
    await read('and the editor not scrolling sideways');
    await evaluate(`[...document.querySelectorAll('[data-slot=agility-bar] ui-segmented-control-item')]
      .find((item) => item.textContent.trim() === 'Wide').click()`);
    await read('the same, Wide chosen');
  });
}
