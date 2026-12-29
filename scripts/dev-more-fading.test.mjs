// What stands in More on a phone is brought out for a press also while More is on its way out, in headless Chrome at
// 390 px. It is still drawn then, but takes no focus: a test that pressed at once missed now and then (`reach`).
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { reach } from '../test-support/chrome-env.mjs';
import { lookTab, query, until } from '../test-support/look-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const MORE = '#more ui-popover-content';
const TERMINAL = '[data-slot=agility-surface-bar] ui-segmented-control-item[value=tui]';
const state = `(() => { const more = ${query(MORE)};
  return { open: more.hasAttribute('data-open'), drawn: more.checkVisibility() }; })()`;

test('at 390 px a control in More is reached while More fades out', { skip: !findChrome(), timeout: 60000 },
  async (t) => {
    /** @type {any[]} */ const blocks = [{ id: 'p1', type: 'paragraph', text: 'Words.', wide: [1, 6, 6, 20],
      compact: [1, 1, 6, 9] }];
    const { send, evaluate, key, view, open } = await lookTab(t, blocks);
    await view(390, 'light');
    await open('/', `${query('bp-agility')}?.readOnly === false`, 'light');
    ok(await evaluate(`${query(MORE)}.contains(${query(TERMINAL)})`), 'Terminal is in More at this width');
    await reach(evaluate, TERMINAL);
    await until(() => evaluate(state), (now) => now?.open && now.drawn);
    // The fade takes some 75 ms. It is held still until this test has seen it, however slow the machine is, and then
    // runs ten times slower, so the press comes in the middle of it.
    await send('Animation.enable');
    await send('Animation.setPlaybackRate', { playbackRate: 0 });
    await evaluate(`window.presses = 0; ${query('#more ui-popover-trigger button')}
      .addEventListener('click', () => { window.presses++; }, true)`);
    await key('Escape');
    await until(() => evaluate(state), (now) => now?.open === false);
    deepEqual(await evaluate(state), { open: false, drawn: true }, 'More is on its way out, and still drawn');
    await send('Animation.setPlaybackRate', { playbackRate: 0.1 });
    await reach(evaluate, TERMINAL);
    equal(await evaluate(`(() => { const item = ${query(TERMINAL)}; item.focus();
      return document.activeElement === item; })()`), true, 'Terminal takes the focus');
    equal(await evaluate('window.presses'), 1, 'More is pressed once');
  });
