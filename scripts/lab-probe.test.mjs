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

/** Each question as it is, and shorter ones that are still true. */
const TEXTS = {
  reset: ['Your 17 blocks will be removed. Undo reset brings them back until you reload the page.', OLD,
    'Your 17 blocks will be removed. Undo reset has them until you reload.',
    'Undo reset brings your 17 blocks back until you reload.',
    'Undo reset brings your 17 blocks back until you reload. The page from before the last Reset will be lost.',
    'Undo reset brings your 17 blocks back until you reload. What you haven’t applied in a form or field will be lost.'],
  undo: ['The page from before Reset comes back. What you have written since will be lost. This can’t be undone.',
    'The page from before Reset comes back. What you have written since will be lost, also in an open form or field. '
      + 'This can’t be undone.',
    'What you have written since the Reset will be lost for good.', 'All you have written since will be lost for good.',
    'All you have written since, also in an open form or field, will be lost for good.'],
  load: ['Your unsaved edit will be lost. This can’t be undone. Copy my edit keeps its words first.',
    'Your unsaved edit will be lost for good. Copy my edit first to keep its words.',
    'Your unsaved edit will be lost. Copy my edit keeps its words.',
    'The page from before Reset will be lost. This can’t be undone.', 'The page from before Reset will be lost for good.'],
};
for (const [width, px] of /** @type {const} */ ([[390, 32], [320, 32], [390, 16]])) {
  test(`questions ${width} ${px}`, { timeout: 120000 }, async (t) => {
    const { evaluate, wait, shot } = await open(t, width, 'light', px);
    for (const [value, texts] of Object.entries(TEXTS)) for (const [i, text] of texts.entries()) {
      const at = `document.querySelector('ui-dialog-close[value=${value}]')`;
      await evaluate(`(() => { const dialog = ${at}.closest('ui-dialog');
        dialog.querySelector('[data-slot=dialog-description]').textContent = ${JSON.stringify(text)};
        dialog.open = true; return true; })()`);
      await wait(`${at}.closest('ui-dialog-content').hasAttribute('data-open')`);
      await pause(250);
      const seen = await evaluate(`(() => { const panel = ${at}.closest('ui-dialog-content');
        const measure = () => { panel.scrollTop = 0; const p = panel.getBoundingClientRect();
          const rows = [...panel.querySelectorAll('[data-dialog-actions] button')].map((b) => b.getBoundingClientRect());
          return { needs: panel.scrollHeight, has: panel.clientHeight,
            seen: rows.map((r) => r.bottom <= p.bottom && r.bottom <= innerHeight), below: Math.round(rows.at(-1).bottom - p.bottom) }; };
        const now = measure(); panel.style.maxHeight = 'calc(100dvh - var(--ui-spacing) * 20)';
        const higher = measure(); panel.style.maxHeight = ''; return JSON.stringify({ now, higher }); })()`);
      console.log(`QUESTION ${width}/${px} ${value} ${i}: ${seen} ${text}`);
      if (i === 0) await shot(`question-${value}`);
      await evaluate(`${at}.closest('ui-dialog').open = false; true`);
      await wait(`!${at}.closest('ui-dialog-content').hasAttribute('data-open')`);
      await pause(150);
    }
  });
}
