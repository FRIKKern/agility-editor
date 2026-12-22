// The docked preview's room on a phone at 200 % text: it always has a height cap. Content that arrives above the focus
// keeps the focused control in its box. Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
import { BUTTONS, LATE, RING, SEEN, SIDEWAYS, SURFACE, reloadAt } from './lib/preview-dock-probes.mjs';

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
      await reloadAt({ send, evaluate, ready }, width, height, text);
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
          // In two columns the email stands beside what the content arrives above: look in the heading's own column.
          const sheet = region.querySelector('[data-slot=agility-mail-sheet]');
          const beside = sheet?.getBoundingClientRect().left > heading.left + 1;
          const shown = [...region.querySelectorAll('*')].find((node) => node.getBoundingClientRect().top > box.top
            && node.getBoundingClientRect().height > 0 && !(beside && sheet.contains(node)));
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

for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`at 390 and 320, 100 and 200 % text, Email's and Terminal's buttons wrap in their boxes, ${scheme}`, {
    skip: !findChrome(), timeout: 120000,
  }, async (t) => {
    const { evaluate, send, ready, shot } = await openEditor(t, 390, scheme, undefined, EVIDENCE);
    const wait = waiter(evaluate);
    /** @type {string[]} */ const failed = [];
    for (const [width, height, text] of [[390, 844, 16], [320, 568, 16], [390, 844, 32], [320, 568, 32]]) {
      await reloadAt({ send, evaluate, ready }, width, height, text);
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

// Tab and Shift+Tab bring each control in the boxes in with its ring whole, 4px past it where BarkUI draws it outside
// (Open at 100%, the width switch, the terminal): main cut up to 4.5px. A control taller than the box is left out.
for (const scheme of /** @type {const} */ (['light', 'dark'])) {
  test(`Tab brings each control in Email's and Terminal's boxes in with its whole ring, ${scheme}`, {
    skip: !findChrome(), timeout: 240000,
  }, async (t) => {
    const { evaluate, send, ready, shot } = await openEditor(t, 390, scheme, undefined, EVIDENCE);
    const wait = waiter(evaluate), { press } = keyboard(send);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    /** @type {string[]} */ const failed = [];
    for (const [width, height, text] of [[390, 844, 16], [1440, 900, 16], [390, 844, 32], [1440, 900, 32]]) {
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
