// LAB only: what lies over Reset's and Load's answers on a phone with 200 % text, how high the dialog is, and when.
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openConflictTab as open } from '../test-support/conflict-tab.mjs';
import { openMore } from '../test-support/reset.mjs';

const OLD = 'Your edits will be removed. Undo reset brings them back.';
const LOOK = (/** @type {string} */ value) => `(() => {
  const button = document.querySelector('ui-dialog-close[value=${value}] button');
  const panel = button.closest('ui-dialog-content'), r = button.getBoundingClientRect(), p = panel.getBoundingClientRect();
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return JSON.stringify({ over: button.contains(top) ? 'the button itself' : top?.localName ?? 'nothing',
    button: [r.top, r.bottom].map(Math.round), panel: [p.top, p.bottom].map(Math.round),
    needs: panel.scrollHeight, has: panel.clientHeight, scrolled: Math.round(panel.scrollTop), window: innerHeight,
    moving: document.getAnimations().filter((a) => a.playState === 'running').length,
    open: [...document.querySelectorAll(':popover-open')].map((e) => e.localName), focus: document.activeElement?.textContent,
    font: getComputedStyle(panel).fontFamily.slice(0, 40), size: getComputedStyle(panel).fontSize });
})()`;

for (const [width, px] of /** @type {const} */ ([[390, 32], [390, 16], [320, 32]])) {
  test(`probe ${width} ${px}`, { timeout: 120000 }, async (t) => {
    const { evaluate, click, wait, shot, elsewhere } = await open(t, width, 'light', px);
    const say = async (/** @type {string} */ when, value = 'reset') => console.log(`PROBE ${width}/${px} ${when}: ${await evaluate(LOOK(value))}`);
    await evaluate(`editor.apply({ op: 'patch-block', id: 'p1', set: { text: 'Mine' } })`);
    await wait(`editor.rev === '2' && !editor.readOnly`);
    await openMore(evaluate, click);
    await click('#reset button');
    await wait("document.querySelector('#reset-dialog [data-slot=dialog-content]').hasAttribute('data-open')");
    await evaluate('new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))');
    await say('Reset, two frames after it opened');
    await pause(1500);
    await say('Reset, 1.5 s later');
    await shot('probe-reset-as-it-opens');
    await evaluate(`document.querySelector('ui-dialog-close[value=reset] button').scrollIntoView({ block: 'nearest' })`);
    await pause(200);
    await say('Reset, scrolled to');
    await shot('probe-reset-scrolled');
    await evaluate(`document.querySelector('#reset-dialog ui-dialog-content').scrollTop = 0;
      document.getElementById('reset-detail').textContent = ${JSON.stringify(OLD)}; true`);
    await pause(200);
    await say('Reset with the old, shorter question');
    await evaluate(`document.querySelector('#reset-dialog ui-dialog-close:not([value]) button').click()`);
    await pause(500);
    await elsewhere();
    await evaluate(`editor.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Typed here' } })`);
    await wait(`editor.hasAttribute('draft-unsaved') && !editor.readOnly`);
    await click('#load-newer [data-slot=button]');
    await wait("document.querySelector('ui-dialog-content:not([hidden])')");
    await pause(500);
    await say('Load, as on main', 'load');
    await shot('probe-load');
  });
}
