// Escape in Layout cancels it, as Escape in the block's own fields does: a wrong Row and an emptied Column span go,
// with their errors, Row and Column span are the block's own again, Apply layout is dimmed as before, and focus is
// back on the block with its ring. On main the wrong numbers, their red errors and the dimmed Apply stayed until
// another block was selected. At 390 and 1440, light and dark.
// With AGILITY_EVIDENCE_DIR set it saves layout-escape-<step>-<width>-<scheme>.png there.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { pressInView } from '../test-support/chrome-env.mjs';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, until } from '../test-support/dev-editor-tab.mjs';
import { findChrome } from './lib/chrome.mjs';

const OPEN = '.inspector [data-slot=agility-place-disclosure]';
const TOGGLE = '.inspector [data-slot=agility-place-toggle] [data-slot=button]';
const q = (/** @type {string} */ selector) => `document.querySelector(${JSON.stringify(selector)})`;
// Layout as shown: Row and Column span, the errors in view, Apply's dimming, and the focused block with its ring.
const LAYOUT = `(() => {
  const field = (name) => ${q(OPEN)}.querySelector('input[name=' + name + ']');
  const errors = [...${q(OPEN)}.querySelectorAll('ui-field-error')].filter((error) => error.checkVisibility())
    .map((error) => error.textContent);
  const el = document.activeElement, style = getComputedStyle(el);
  return { row: field('row').value, colSpan: field('colSpan').value, errors,
    dimmed: ${q(OPEN)}.querySelector('ui-button[aria-label="Apply layout"]').hasAttribute('disabled'),
    focus: el.dataset.blockId ?? el.getAttribute('name') ?? el.localName,
    ring: el.matches(':focus-visible') && (style.outlineStyle !== 'none' || style.boxShadow !== 'none') };
})()`;

for (const [width, height] of [[390, 844], [1440, 900]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`Escape in Layout puts the block's own place back, ${width} ${scheme}`, {
      skip: !findChrome(), timeout: 90000,
    }, async (t) => {
      const tab = await openEditor(t, width, scheme, undefined, process.env.AGILITY_EVIDENCE_DIR);
      const { evaluate, send, shot } = tab;
      const { press } = keyboard(tab);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      const key = async (/** @type {string} */ name, /** @type {number} */ code) => {
        for (const type of ['rawKeyDown', 'keyUp']) {
          await send('Input.dispatchKeyEvent', { type, key: name, code: name, windowsVirtualKeyCode: code,
            ...(type === 'rawKeyDown' && { commands: ['DeleteBackward'] }) });
        }
      };
      /** Focuses a Layout field, takes its words away and types `words`. */
      const type = async (/** @type {string} */ name, /** @type {string} */ words) => {
        await evaluate(`${q(`${OPEN} input[name=${name}]`)}.focus()`);
        await press('a', process.platform === 'darwin' ? 4 : 2);
        await key('Backspace', 8);
        for (const letter of words) await press(letter);
      };

      await evaluate(`${EDITOR}.select(['h1']); ${EDITOR}.focusBlock('h1')`);
      await pressInView(tab, TOGGLE);
      await until(() => evaluate(`!${q(OPEN)}.hidden`), 'Layout open');
      const before = await evaluate(LAYOUT);
      deepEqual([before.row, before.errors, before.dimmed], ['1', [], true], 'Layout starts with the block\'s own');

      // Tab from Row stops on Column; Tab from Column span stops on Apply layout. Escape works from each.
      for (const [name, words, error] of /** @type {const} */ ([['row', '0', /^Enter a whole row number of 1/],
        ['colSpan', '', /^Enter a whole column span from 1 to \d+\.$/]])) {
        await type(name, words);
        await press('Tab');
        await until(() => evaluate(LAYOUT).then(({ errors }) => errors.some((words) => error.test(words))),
          `the ${name} error`);
        await shot(`layout-escape-${name}-wrong`);
        await press('Escape');
        await until(() => evaluate(`document.activeElement?.dataset.blockId === 'h1'`), 'focus back on the block');
        const after = await evaluate(LAYOUT);
        t.diagnostic(`${name}: ${JSON.stringify(after)}`);
        deepEqual(after, { ...before, focus: 'h1', ring: true },
          `Escape after a wrong ${name} brings back the block's own place, with no error, focus on the block`);
        await shot(`layout-escape-${name}-after`);
        await evaluate(`${q(TOGGLE)}.focus()`);
      }
      const { scrollWidth, clientWidth } = await evaluate(`(({ scrollWidth, clientWidth }) =>
        ({ scrollWidth, clientWidth }))(document.documentElement)`);
      ok(scrollWidth <= clientWidth, `no sideways page at ${width}`);
    });
  }
}
