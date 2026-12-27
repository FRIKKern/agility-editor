// The Terminal preview's current block stays in sight on a laptop window. The docked box is capped at a few lines
// (#510) and the frame scrolled only itself, so Down ×3 or Next block ×2 said "Block 4 of 4" while the box showed
// blocks 2-3: 0 % of the heavy pane was in view at 1280×720 with 200 % text and at 1024×768 with 100 %. Now the box
// scrolls to it. Set AGILITY_EVIDENCE_DIR to a folder to keep screenshots.
import { equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { SURFACE, reloadAt } from './lib/preview-dock-probes.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const CAPTURES = process.env.AGILITY_EVIDENCE_DIR;
const NEXT = `[...document.querySelectorAll('#tui-preview [data-slot=button]')]
  .find((node) => node.textContent.trim() === 'Next block')`;

// The share of the heavy pane (┏ to ┛) inside the box and the window, its block's line, and the box's scroll.
const SHOWN = `(() => {
  const region = document.getElementById('tui-preview'), pre = region.querySelector('pre');
  const walk = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT), range = document.createRange();
  let start = false;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const at = start ? -1 : node.nodeValue.indexOf('\\u250f'), last = node.nodeValue.lastIndexOf('\\u251b');
    if (at >= 0) { range.setStart(node, at); start = true; }
    if (start && last >= 0) range.setEnd(node, last + 1);
  }
  const pane = range.getBoundingClientRect(), box = region.getBoundingClientRect();
  const top = Math.max(box.top + region.clientTop, 0);
  const bottom = Math.min(box.top + region.clientTop + region.clientHeight, innerHeight);
  const seen = Math.max(0, Math.min(pane.bottom, bottom) - Math.max(pane.top, top));
  return { share: Math.round(100 * seen / pane.height), line: region.querySelector('[data-slot=agility-tui-focus]')
    .textContent, block: pre.dataset.focusBlock, scrolled: Math.round(region.scrollTop) };
})()`;

for (const [width, height, text, scheme] of /** @type {const} */ ([
  [1280, 720, 32, 'dark'], [1024, 768, 16, 'light'],
])) {
  const look = `${width}×${height} ${text * 100 / 16} % ${scheme}`;
  test(`at ${look}, Down ×3 and Next block ×2 keep the Terminal's current block in its box`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const tab = await openEditor(t, width, scheme, undefined, CAPTURES);
    const { evaluate, send, shot } = tab;
    const { press } = keyboard(send);
    const wait = waiter(evaluate);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const open = async () => {
      await reloadAt(tab, width, height, text);
      await evaluate(`document.querySelector('${SURFACE('tui')}').click()`);
      await wait(`!document.getElementById('tui-preview').hidden
        && !!document.querySelector('#tui-preview pre')?.dataset.focusBlock`);
      await evaluate(PAINT);
    };
    const seen = async (how) => {
      await evaluate(PAINT);
      await evaluate(PAINT);
      const now = await evaluate(SHOWN);
      t.diagnostic(`${look}, ${how}: ${JSON.stringify(now)}`);
      await shot(`tui-pane-${how.replaceAll(' ', '-')}-${text * 100 / 16}`);
      return now;
    };

    await open();
    await evaluate(`document.querySelector('#tui-preview pre').focus()`);
    for (let i = 0; i < 3; i++) await press('ArrowDown');
    const arrows = await seen('down x3');
    ok(arrows.line.startsWith('Block 4 of 4'), `Down ×3 reached the last block: ${arrows.line}`);
    ok(await evaluate(`document.activeElement === document.querySelector('#tui-preview pre')`), 'the frame has focus');
    ok(arrows.share >= 95, `after Down ×3, ${arrows.share} % of the block is in its box and the window`);

    await open();
    const at = (/** @type {string} */ line) => Number(/^Block (\d+) of/.exec(line)?.[1]);
    const first = at(await evaluate(`document.querySelector('#tui-preview [data-slot=agility-tui-focus]')
      .textContent`));
    await evaluate(`${NEXT}.focus()`);
    await press('Enter');
    await press('Enter');
    const stepped = await seen('next x2');
    equal(at(stepped.line), first + 2, `Next block ×2 moved two blocks on: ${stepped.line}`);
    ok(stepped.share >= 95, `after Next block ×2, ${stepped.share} % of the block is in its box and the window`);
    equal(await evaluate(`document.activeElement === ${NEXT}`), true, 'focus stays on Next block');
  });
}
