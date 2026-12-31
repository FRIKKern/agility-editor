// Scout 22, window B. The Terminal preview's box follows its block (#576), and that scroll carried the focused Next
// block out of sight: out of the box at 1440 and at 1440 and 390 with 200 % text, so the next Enter pressed a button
// nobody could see. And Tab into the frame said "Block 1 of 4" while the box showed the frame's other end: 0 % of
// block 1 in view at 1440 with 200 % text. Now the focused button stays whole and on top, and focus entering the
// frame brings its block into the box. Set AGILITY_EVIDENCE_DIR to a folder to keep screenshots.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDITOR, devLooks, lookName } from '../test-support/dev-looks.mjs';
import { everyBlockPage } from '../test-support/every-block-page.mjs';
import { findChrome } from './lib/chrome.mjs';
import { keyboard } from './lib/keyboard-journey.mjs';
import { PANE, SURFACE } from './lib/preview-dock-probes.mjs';

const NEXT = `[...document.querySelectorAll('#tui-preview [data-slot=button]')]
  .find((node) => node.textContent.trim() === 'Next block')`;
// The focused control: whole in its box and the window, and on top near its corners and at its middle.
const CONTROL = `(() => {
  const el = document.activeElement, r = el.getBoundingClientRect(), region = document.getElementById('tui-preview');
  const top = region.getBoundingClientRect().top + region.clientTop, bottom = top + region.clientHeight;
  // 12 px in from each edge: Chrome's hit test follows the button's rounded corners, which grow with the text.
  const xs = [r.left + 12, (r.left + r.right) / 2, r.right - 12];
  const ys = [r.top + 12, (r.top + r.bottom) / 2, r.bottom - 12];
  const missed = ys.flatMap((y) => xs.filter((x) => !el.contains(document.elementFromPoint(x, y)))
    .map((x) => [Math.round(x), Math.round(y), document.elementFromPoint(x, y)?.outerHTML.slice(0, 60)]));
  return { box: [r.top, r.bottom].map(Math.round), region: [top, bottom].map(Math.round), next: el === ${NEXT},
    whole: r.height > 0 && r.top >= Math.max(top, 0) && r.bottom <= Math.min(bottom, innerHeight),
    onTop: missed.length === 0, missed };
})()`;

// Scout 22's looks. 1440 dark walks its every-block page (26 blocks); two presses fit there on main too, so that look
// guards the dark scheme, not the bug. At 1024 the window is 768 px tall, as the scout walked it.
/** @type {[number, string, 'light' | 'dark', number][]} */
const AT = [[1440, 'wide', 'dark', 16], [1440, 'compact', 'light', 32], [390, 'compact', 'light', 32],
  [1024, 'wide', 'light', 16], [390, 'compact', 'dark', 32]];

test('Next block keeps its button in sight, and Tab into the Terminal frame shows the block it names', {
  skip: !findChrome(), timeout: 300000,
}, async (t) => {
  const tab = await devLooks(t);
  const { evaluate, send, open, still, shot, wait, sideways, server } = tab;
  const { press } = keyboard(send);
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  /** The look's page with the Terminal chosen, Next block focused. @param {(typeof AT)[number]} at */
  const terminal = async (at, long = false) => {
    await open(at);
    if (long) {
      const { section, fields } = everyBlockPage();
      const body = JSON.stringify({ section, fields });
      assert.equal((await fetch(new URL('/api/draft', server.url), { method: 'PUT', body })).status, 200);
      await send('Page.reload', {});
      await wait(`document.readyState === 'complete' && ${EDITOR}?.readOnly === false
        && ${EDITOR}.section.blocks.length === ${section.blocks.length}`);
    }
    if (at[0] === 1024) {
      const size = { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false };
      await send('Emulation.setDeviceMetricsOverride', size);
      await still();
    }
    await evaluate(`document.querySelector('${SURFACE('tui')}').click()`);
    await wait(`!document.getElementById('tui-preview').hidden
      && !!document.querySelector('#tui-preview pre')?.dataset.focusBlock`);
    await evaluate(`${NEXT}.focus()`);
    await still();
  };
  for (const at of AT) {
    await t.test(`${lookName(at)}: Next block ×2`, async () => {
      await terminal(at, at[0] === 1440 && at[3] === 16);
      for (const n of [2, 3]) {
        await press('Enter');
        await still();
        const control = await evaluate(CONTROL), shown = await evaluate(PANE);
        t.diagnostic(`Next ${n - 1}: ${JSON.stringify(control)} ${JSON.stringify(shown)}`);
        assert.match(shown.line, new RegExp(`^Block ${n} of `), `Next block moved on to block ${n}`);
        assert.equal(control.next, true, 'focus stays on Next block');
        assert.ok(control.whole, `Next block is whole in its box and the window: ${control.box} in ${control.region}`);
        assert.ok(control.onTop, `nothing covers Next block: ${JSON.stringify(control.missed)}`);
      }
      await shot('tui-next-x2');
      assert.equal(await sideways(), true, 'no sideways page');
    });
    await t.test(`${lookName(at)}: Tab into the frame`, async () => {
      await terminal(at);
      await press('Tab');
      await still();
      const entered = await evaluate(PANE);
      t.diagnostic(`Tab into the frame: ${JSON.stringify(entered)}`);
      await shot('tui-tab-in');
      assert.equal(await evaluate(`document.activeElement === document.querySelector('#tui-preview pre')`), true,
        'Tab from Next block goes into the frame');
      assert.match(entered.line, /^Block 1 of /, 'the frame names its first block');
      assert.ok(entered.share >= 95, `${entered.share} % of block 1 is in the box and the window`);
    });
  }
});
