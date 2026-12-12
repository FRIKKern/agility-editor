// The docked preview's room on a phone and at 200 % text: it always has a height cap, and content that arrives after
// the focus keeps the focused control in sight. Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const EVIDENCE = process.env.AGILITY_DOCK_EVIDENCE;
const SURFACE = (/** @type {string} */ value) =>
  `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;

// At 200 % text on a phone the header alone ends below the sheet's top (62 % of the window). The preview still gets a
// cap, so it scrolls in its box instead of growing to its whole content (4298 px at 390 before).
test('at 390 and 320 with 200 % text, the docked preview still has a height cap', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const { evaluate, send, ready } = await openEditor(t, 390, 'light', undefined, EVIDENCE);
  await send('Page.setFontSizes', { fontSizes: { standard: 32, fixed: 26 } });
  const wait = waiter(evaluate);
  for (const [width, height] of [[390, 844], [320, 568]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    // A page that starts at this size and text: a cap set earlier would stay, as a browser ignores a negative one.
    await evaluate('window.agilityBefore = true');
    await send('Page.reload', {});
    await wait('!window.agilityBefore && document.readyState === "complete"');
    await ready();
    for (const [value, id] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
      await evaluate(`document.querySelector('${SURFACE(value)}').click()`);
      await wait(`!document.getElementById('${id}').hidden`);
      await evaluate(PAINT);
      await evaluate(PAINT);
      const box = await evaluate(`(() => {
        const region = document.getElementById('${id}'), cap = parseFloat(region.style.maxHeight);
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        return { cap: cap >= 8 * rem, fits: region.getBoundingClientRect().height <= cap + 1,
          scrolls: region.scrollHeight > region.clientHeight };
      })()`);
      deepEqual(box, { cap: true, fits: true, scrolls: true }, `${width} ${value}`);
    }
  }
});

// Content that arrives after the focus (Email's differences fill in when the browser is idle) keeps a focused control
// in the preview in sight: inside its box, in the window and above the inspector sheet.
test('content arriving in the open preview keeps its focused control in sight, 390', {
  skip: !findChrome(), timeout: 90000,
}, async (t) => {
  const { evaluate, send } = await openEditor(t, 390, 'light', undefined, EVIDENCE);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  const wait = waiter(evaluate);
  equal(await evaluate(`${EDITOR}.focusBlock('h1')`), true);
  await evaluate(`document.querySelector('${SURFACE('tui')}').click()`);
  await wait(`!document.getElementById('tui-preview').hidden`);
  // A control near the top of the box, the box not scrolled: there the browser's own scroll anchoring does nothing.
  const item = '#tui-preview ui-segmented-control-item[value="80"]';
  await evaluate(`document.getElementById('tui-preview').scrollTop = 0`);
  await evaluate(`document.querySelector('${item}').focus()`);
  await evaluate(PAINT);
  // 352 px of late content above it, as #515 measured.
  await evaluate(`(() => { const late = document.createElement('div'); late.style.height = '352px';
    document.querySelector('#tui-preview > h2').after(late); })()`);
  await evaluate(PAINT);
  await evaluate(PAINT);
  const seen = await evaluate(`(() => {
    const r = document.activeElement.getBoundingClientRect();
    const box = document.getElementById('tui-preview').getBoundingClientRect();
    const sheet = document.querySelector('.inspector').getBoundingClientRect();
    return { focused: document.activeElement.matches('${item}'), inBox: r.top >= box.top && r.bottom <= box.bottom,
      inWindow: r.top >= 0 && r.bottom <= innerHeight, aboveSheet: r.bottom <= sheet.top };
  })()`);
  deepEqual(seen, { focused: true, inBox: true, inWindow: true, aboveSheet: true });
});
