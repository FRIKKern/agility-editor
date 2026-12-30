// The docked preview's room on a phone at 200 % text: it always has a height cap. Set AGILITY_DOCK_EVIDENCE to a folder
// to keep screenshots.
import { deepEqual } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
import { RING, SURFACE, reloadAt } from './lib/preview-dock-probes.mjs';

const EVIDENCE = process.env.AGILITY_DOCK_EVIDENCE;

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

// Tab and Shift+Tab bring each control in the boxes in with its ring whole, 4px past it where BarkUI draws it outside
// (Open at 100%, the width switch, the terminal): main cut up to 4.5px. A control taller than the box is left out.
for (const scheme of /** @type {const} */ (['light'])) {
  test(`Tab brings each control in Email's and Terminal's boxes in with its whole ring, ${scheme}`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { evaluate, send, ready, shot } = await openEditor(t, 390, scheme, undefined, EVIDENCE);
    const wait = waiter(evaluate), { press } = keyboard(send);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    /** @type {string[]} */ const failed = [];
    for (const [width, height, text] of [[390, 844, 32], [1440, 900, 16]]) {
      await reloadAt({ send, evaluate, ready }, width, height, text);
      for (const [value, id] of [['email', 'mail-preview'], ['tui', 'tui-preview']]) {
        const look = `${width} ${text * 100 / 16} % ${value} ${scheme}`;
        await evaluate(`document.querySelector('${SURFACE(value)}').click()`);
        await wait(`!document.getElementById('${id}').hidden`);
        if (value === 'email') await wait(`!!document.querySelector('#${id} iframe')?.getAttribute('srcdoc')`);
        await evaluate(PAINT);
        await evaluate(`(() => { document.getElementById('${id}').scrollTop = 0;
          document.querySelector('${SURFACE(value)}').focus(); })()`);
        let seen = 0;
        for (const shift of [0, 8]) {
          for (let i = 0, inside = false; i < 40; i++) {
            await press('Tab', shift);
            await evaluate(PAINT);
            const ring = await evaluate(RING(id));
            if (!ring) { if (inside) break; continue; }
            inside = true;
            if (!ring.fits) continue;
            seen++;
            if (ring.above >= -0.5 && ring.below >= -0.5) continue;
            failed.push(`${look} ${shift ? 'Shift+Tab' : 'Tab'}: ${JSON.stringify(ring)}`);
            await shot(`dock-ring-${value}-${width}-${text * 100 / 16}-${shift ? 'up' : 'down'}-${i}`);
          }
        }
        t.diagnostic(`${look}: ${seen} rings measured`);
        if (!seen) failed.push(`${look}: no control in the box took the focus`);
      }
    }
    deepEqual(failed, [], 'every ring is whole in its box');
  });
}
