// Escape in Layout cancels and closes it, as Escape in the block's own fields does: a wrong Row and an emptied Column
// span go, with their errors, Row and Column span are the block's own again, Apply layout is dimmed as before, and
// focus is back on the block with its ring. Before, the wrong numbers, their red errors and the dimmed Apply stayed
// until another block was selected. At 390 and 1440, light and dark.
// Layout opens at its top, with nothing half cut over it, and a press on the page closes it and does its own work.
// With AGILITY_EVIDENCE_DIR set it saves layout-escape-<step>-<width>-<scheme>.png there.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { pressInView } from '../test-support/chrome-env.mjs';
import { openEditor } from '../test-support/details.mjs';
import { EDITOR, keyboard, openEditor as openPage, until } from '../test-support/dev-editor-tab.mjs';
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
        if (await evaluate(`${q(OPEN)}.hidden`)) await pressInView(tab, TOGGLE);
        await until(() => evaluate(`!${q(OPEN)}.hidden`), 'Layout open again');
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
        equal(await evaluate(`${q(OPEN)}.hidden`), true, 'and Layout is closed');
        await shot(`layout-escape-${name}-after`);
      }
      const { scrollWidth, clientWidth } = await evaluate(`(({ scrollWidth, clientWidth }) =>
        ({ scrollWidth, clientWidth }))(document.documentElement)`);
      ok(scrollWidth <= clientWidth, `no sideways page at ${width}`);
    });
  }
}

/** What of the form is cut by its upper edge, and how far below that Layout begins. */
const TOP = `(() => {
  const aside = ${q('.inspector')}, edge = aside.getBoundingClientRect().top + aside.clientTop;
  const cut = [...aside.querySelectorAll('ui-field, ui-button, h2')].filter((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return node.checkVisibility() && top < edge - 1 && bottom > edge + 1;
  }).map((node) => node.getAttribute('aria-label') ?? node.textContent.trim());
  return { cut, room: Math.round(${q(OPEN)}.getBoundingClientRect().top - edge) };
})()`;

for (const id of ['h1', 'img']) test(`Layout for ${id} opens at its top, and a press on the block closes it`, {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const tab = await openPage(t, 1280, 'light', undefined, process.env.AGILITY_EVIDENCE_DIR);
  const { evaluate, send, shot, draft } = tab, { press } = keyboard(tab);
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await evaluate(`${EDITOR}.focusBlock('${id}')`);
  await pressInView(tab, TOGGLE);
  await until(() => evaluate(`!${q(OPEN)}.hidden`), 'Layout open');
  await setTimeout(300);
  const top = await evaluate(TOP);
  t.diagnostic(JSON.stringify(top));
  await shot(`layout-top-${id}`);
  deepEqual(top.cut, [], 'nothing stands half cut over it');
  ok(top.room >= 0 && top.room <= 24, `Layout begins at the top, not ${top.room} px below it`);
  const before = (await draft()).section;
  const spot = await evaluate(`(() => {
    const { left, top, height } = ${q(`[data-block-id=${id}] :is(h1, img)`)}.getBoundingClientRect();
    return { x: left + 20, y: Math.max(top, 0) + Math.min(height / 2, 120) };
  })()`);
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased', 'mouseMoved']) {
    await send('Input.dispatchMouseEvent', { type, x: spot.x + (type === 'mouseMoved' ? 12 : 0), y: spot.y,
      button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
  }
  await until(() => evaluate(`${q(OPEN)}.hidden && !${q('.inspector')}.hasAttribute('data-open')`), 'Layout closed');
  deepEqual(await evaluate(`${EDITOR}.selected`), [id]);
  if (id === 'h1') await until(() => evaluate(`Boolean(document.activeElement?.closest('[data-block-id=h1]')
    && document.activeElement.matches('[data-slot=agility-text]'))`), 'the title is open for writing');
  await shot(`layout-pressed-${id}`);
  await press('Escape');
  deepEqual((await draft()).section, before, 'and nothing moved');
});
