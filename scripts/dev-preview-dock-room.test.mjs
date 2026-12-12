// The docked preview's room on a phone at 200 % text: it always has a height cap. Content that arrives above the focus
// keeps the focused control in its box. Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';

const EVIDENCE = process.env.AGILITY_DOCK_EVIDENCE;
const SURFACE = (/** @type {string} */ value) =>
  `[data-slot=agility-surface-bar] ui-segmented-control-item[value=${value}]`;

// At 200 % text on a phone the header alone ends below the sheet's top (62 % of the window). The preview still gets a
// cap, so it scrolls in its box instead of growing to its whole content (4298 px at 390 before).
test('at 390 and 320 with 200 % text, the docked preview has a height cap and its width switch is whole', {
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
      // The width switch wraps whole into the box: at 320 Email's "Mobile" ran out of it, cut to "Mo".
      const box = await evaluate(`(() => {
        const region = document.getElementById('${id}'), cap = parseFloat(region.style.maxHeight);
        const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
        const { left } = region.getBoundingClientRect(), right = left + region.clientLeft + region.clientWidth;
        const items = [...region.querySelector('ui-segmented-control').querySelectorAll('[value]')];
        return { cap: cap >= 8 * rem, fits: region.getBoundingClientRect().height <= cap + 1,
          scrolls: region.scrollHeight > region.clientHeight,
          whole: items.length > 1 && items.every((item) => { const r = item.getBoundingClientRect();
            return r.left >= left - 1 && r.right <= right + 1 && item.scrollWidth <= item.clientWidth + 1; }) };
      })()`);
      deepEqual(box, { cap: true, fits: true, scrolls: true, whole: true }, `${width} ${value}`);
    }
  }
});


// Where the focused control is: in its preview's box, in the window, above the inspector sheet. Numbers in px.
const SEEN = (/** @type {string} */ id) => `(() => {
  const r = document.activeElement.getBoundingClientRect(), px = (n) => Math.round(n);
  const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
  const sheet = document.querySelector('.inspector').getBoundingClientRect();
  return { top: px(region.scrollTop), inBox: r.top >= box.top - 1 && r.bottom <= box.bottom + 1,
    inWindow: r.top >= 0 && r.bottom <= innerHeight, aboveSheet: r.bottom <= sheet.top + 1,
    at: [px(r.top), px(r.bottom)], box: [px(box.top), px(box.bottom)], sheet: px(sheet.top) };
})()`;
// 352 px of late content right under the preview's heading, as #515 measured Email's differences arriving.
const LATE = (/** @type {string} */ id) => `(() => { const late = document.createElement('div');
  late.dataset.late = ''; late.style.height = '352px'; document.querySelector('#${id} > h2').after(late); })()`;

// Email's differences fill in when the browser is idle, above the controls. A focused control there stays inside its
// box and above the sheet (WCAG 2.4.11). With the focus elsewhere, the browser's own scroll anchoring is untouched.
for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`content arriving above a focused control in the open preview keeps it in its box, ${scheme}`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { evaluate, send, ready, shot } = await openEditor(t, 390, scheme, undefined, EVIDENCE);
    const wait = waiter(evaluate);
    /** @type {string[]} */ const failed = [];
    // A window the author is in: focus fires its events, as it does for a person.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    for (const [width, height, text] of [[390, 844, 16], [1440, 900, 16], [390, 844, 32], [1440, 900, 32]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
      await evaluate('window.agilityBefore = true');
      await send('Page.reload', {});
      await wait('!window.agilityBefore && document.readyState === "complete"');
      await ready();
      for (const [value, id] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
        const look = `${width} ${text * 100 / 16} % ${value} ${scheme}`;
        await evaluate(`${EDITOR}.focusBlock('h1')`);
        await evaluate(`document.querySelector('${SURFACE(value)}').click()`);
        await wait(`!document.getElementById('${id}').hidden`);
        // The first control in the box scrolled to its top, brought into view as Tab does (Email's runs 10 px past
        // the box at 390): with the box at or near its top, the browser's own scroll anchoring doesn't hold it.
        ok(await evaluate(`(() => {
          const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
          region.scrollTop = 0;
          const control = [...region.querySelectorAll('*')].find((node) => node.tabIndex >= 0
            && node.getBoundingClientRect().height > 0 && node.getBoundingClientRect().top >= box.top);
          control?.focus();
          return !!control && control.contains(document.activeElement);
        })()`), `${look}: a control near the top of the box takes the focus`);
        await evaluate(PAINT);
        const before = await evaluate(SEEN(id));
        await evaluate(LATE(id));
        await evaluate(PAINT);
        await evaluate(PAINT);
        const after = await evaluate(SEEN(id));
        t.diagnostic(`${look}: before ${JSON.stringify(before)} after ${JSON.stringify(after)}`);
        await shot(`dock-focus-${value}-${width}-${text * 100 / 16}`);
        const whole = (/** @type {Record<string, unknown>} */ { inBox, inWindow, aboveSheet }) =>
          inBox && inWindow && aboveSheet;
        ok(whole(before), `${look}: the focused control is whole in its box to start with`);
        if (!whole(after)) failed.push(look);
        // Focus elsewhere and the box scrolled: what the box shows stays put as content arrives above it.
        const moved = await evaluate(`(async () => {
          document.querySelectorAll('[data-late]').forEach((late) => late.remove());
          document.activeElement.blur();
          const room = document.createElement('div');
          room.dataset.late = ''; room.style.height = '600px';
          const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
          region.append(room);
          // The heading scrolled out: the browser anchors the first thing shown, and the content arrives above it.
          const heading = region.querySelector(':scope > h2').getBoundingClientRect();
          region.scrollTop += heading.bottom - box.top + 40;
          await ${PAINT};
          const shown = [...region.querySelectorAll('*')].find((node) => node.getBoundingClientRect().top > box.top
            && node.getBoundingClientRect().height > 0);
          const was = shown.getBoundingClientRect().top;
          ${LATE(id)};
          await ${PAINT};
          const moved = shown.getBoundingClientRect().top - was;
          document.querySelectorAll('[data-late]').forEach((late) => late.remove());
          return { scrolled: region.scrollTop > 0, moved: Math.round(moved) };
        })()`);
        t.diagnostic(`${look}, focus elsewhere: ${JSON.stringify(moved)}`);
        if (!moved.scrolled || Math.abs(moved.moved) > 1) failed.push(`${look}, focus elsewhere`);
      }
    }
    deepEqual(failed, [], 'every look keeps the focused control in its box, and anchoring with the focus elsewhere');
  });
}

// Every button in Email's and Terminal's boxes wraps its label rather than run past the box's side, so neither box
// scrolls sideways (View HTML source ran 92 px past at 320 with 200 % text, Previous block 38 px).
const BUTTONS = (/** @type {string} */ id) =>
  `[...document.querySelectorAll('#${id} :is(button, [data-slot=button])')]`;
const SIDEWAYS = (/** @type {string} */ id) => `(() => {
  const region = document.getElementById('${id}'), box = region.getBoundingClientRect();
  const right = box.left + region.clientLeft + region.clientWidth;
  return { sideways: region.scrollWidth - region.clientWidth, cut: ${BUTTONS(id)}.filter((el) => {
    const r = el.getBoundingClientRect();
    const out = r.left < box.left - 0.5 || r.right > right + 0.5;
    return el.checkVisibility() && (out || el.scrollWidth > el.clientWidth);
  }).map((el) => el.textContent) };
})()`;

for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`at 390 and 320, 100 and 200 % text, Email's and Terminal's buttons wrap in their boxes, ${scheme}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, send, ready, shot } = await openEditor(t, 390, scheme, undefined, EVIDENCE);
    const wait = waiter(evaluate);
    /** @type {string[]} */ const failed = [];
    for (const [width, height, text] of [[390, 844, 16], [320, 568, 16], [390, 844, 32], [320, 568, 32]]) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Page.setFontSizes', { fontSizes: { standard: text, fixed: text * 13 / 16 } });
      await evaluate('window.agilityBefore = true');
      await send('Page.reload', {});
      await wait('!window.agilityBefore && document.readyState === "complete"');
      await ready();
      // Open at 100% shows once the email is drawn smaller than its width, as it is at 390 and 320.
      for (const [value, id, labels] of /** @type {[string, string, string[]][]} */ ([
        ['email', 'mail-preview', ['View HTML source', 'Open at 100%', 'Load images']],
        ['tui', 'tui-preview', ['Previous block', 'Next block']]])) {
        const look = `${width} ${text * 100 / 16} % ${value} ${scheme}`;
        await evaluate(`document.querySelector('${SURFACE(value)}').click()`);
        for (const label of labels) {
          await wait(`${BUTTONS(id)}.some((el) => el.checkVisibility() && el.textContent === '${label}')`);
        }
        await evaluate(PAINT);
        await evaluate(PAINT);
        const seen = await evaluate(SIDEWAYS(id));
        t.diagnostic(`${look}: ${JSON.stringify(seen)}`);
        if (seen.sideways > 0 || seen.cut.length) failed.push(`${look}: ${JSON.stringify(seen)}`);
        await shot(`dock-wrap-${value}-${width}-${text * 100 / 16}`);
      }
    }
    deepEqual(failed, [], 'no box scrolls sideways and every button is whole in its box');
  });
}
