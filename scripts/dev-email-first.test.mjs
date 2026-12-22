// Choosing Email shows the top of the email itself, without scrolling, at 1440 × 900 and 390 × 844, light and dark.
// The preview's box is about a third of the window, so what stands above the email is only what changes how it is
// drawn: its width, dark mode and Open at 100%. The pictures note with Load images and the inbox row come after it in
// reading and Tab order, and beside it where there are two columns. The diagnostics hold the measured pixels.
// Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
import { pointerClick } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';
import { PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';
import { SURFACE } from './lib/preview-dock-probes.mjs';

const EVIDENCE = process.env.AGILITY_DOCK_EVIDENCE;
const IMAGES = '#mail-preview [aria-label="Load images"] [data-slot=button]';

// Pixels in view of the drawn preview, of its box, and of the canvas under it, as the author's window stands.
const LOOK = (/** @type {string} */ id, /** @type {string} */ drawn) => `(() => {
  const px = Math.round, region = document.getElementById('${id}'), r = region.getBoundingClientRect();
  const top = Math.max(0, r.top + region.clientTop);
  const bottom = Math.min(innerHeight, r.top + region.clientTop + region.clientHeight);
  const body = region.querySelector('${drawn}').getBoundingClientRect();
  const canvas = [...document.querySelectorAll('bp-agility [data-slot$=canvas]')].find((n) => n.checkVisibility());
  const c = canvas.getBoundingClientRect();
  return { seen: px(Math.max(0, Math.min(body.bottom, bottom) - Math.max(body.top, top))),
    topInView: body.top >= top - 1 && body.top < bottom, from: px(body.top - top), box: px(bottom - top),
    scrolled: region.scrollTop, canvasTop: px(c.top),
    canvas: px(Math.max(0, Math.min(c.bottom, innerHeight) - Math.max(c.top, 0))) };
})()`;

// What has the focus, and whether it is whole in the preview's box. The email's own links are 'in the email'.
const STOP = `(() => {
  const el = document.activeElement, region = document.getElementById('mail-preview');
  if (!region.contains(el)) return { name: '' };
  if (el.localName === 'iframe') return { name: 'in the email', whole: true };
  const group = el.closest('[role=radiogroup]'), r = el.getBoundingClientRect(), box = region.getBoundingClientRect();
  return { name: group?.getAttribute('aria-label') ?? el.getAttribute('aria-label') ?? el.textContent.trim(),
    whole: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight };
})()`;

for (const [width, height, least] of [[1440, 900, 240], [390, 844, 110]]) {
  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`choosing Email shows the top of the email, ${width} x ${height} ${scheme}`, {
      skip: !findChrome(), timeout: 120000,
    }, async (t) => {
      const tab = await openEditor(t, width, scheme, undefined, EVIDENCE);
      const { evaluate, send, shot } = tab, wait = waiter(evaluate), { press } = keyboard(send);
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await send('Emulation.setFocusEmulationEnabled', { enabled: true });
      const settle = async () => { await pause(150); await evaluate(PAINT); };

      await pointerClick(tab, SURFACE('tui'));
      await wait(`!!document.querySelector('#tui-preview pre')?.textContent`);
      await settle();
      t.diagnostic(`${width} ${scheme} terminal ${JSON.stringify(await evaluate(LOOK('tui-preview', 'pre')))}`);
      await shot('first-terminal');

      await evaluate('window.scrollTo(0, 0)');
      await pointerClick(tab, SURFACE('email'));
      await wait(`!!document.querySelector('#mail-preview iframe')?.getAttribute('srcdoc')`);
      await wait(`!document.querySelector('[data-slot=agility-surface-parity]')?.hasAttribute('aria-busy')`);
      await settle();
      const email = await evaluate(LOOK('mail-preview', '[data-slot=agility-mail-stage]'));
      t.diagnostic(`${width} ${scheme} email ${JSON.stringify(email)}`);
      await shot('first-email');

      // From the switch, by keyboard: what changes the email, the email, then what tells about it.
      await evaluate(`document.querySelector('${SURFACE('email')}').focus()`);
      /** @type {string[]} */ const stops = [];
      /** @type {string[]} */ const cut = [];
      for (let i = 0; i < 14 && stops.at(-1) !== 'Load images'; i++) {
        await press('Tab');
        await settle();
        const { name, whole } = await evaluate(STOP);
        if (name) stops.push(name);
        if (name && !whole) cut.push(name);
      }
      t.diagnostic(`${width} ${scheme} Tab ${stops.join(' > ')}`);
      await shot('first-pictures');
      await press('Enter');
      const loaded = await evaluate(`document.querySelector('${IMAGES}').getAttribute('aria-pressed')`);
      const note = await evaluate(`(() => { const p = document.querySelector('[data-slot=agility-mail-images] p');
        const r = p.getBoundingClientRect(), box = document.getElementById('mail-preview').getBoundingClientRect();
        return { words: p.textContent, whole: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 }; })()`);

      // By mouse: back to the top, then scrolled to as a wheel would, and pressed.
      await evaluate(`document.getElementById('mail-preview').scrollTop = 0`);
      await evaluate(`document.querySelector('${IMAGES}').scrollIntoView({ block: 'nearest' })`);
      await settle();
      await pointerClick(tab, IMAGES);
      equal(await evaluate(`document.querySelector('${IMAGES}').getAttribute('aria-pressed')`), 'false', 'a press');

      equal(loaded, 'true', 'Enter on Load images loads them');
      deepEqual([note.whole, note.words.startsWith('Remote images load from')], [true, true], 'the note is beside it');
      deepEqual(cut, [], 'every stop is whole in the box');
      ok(email.topInView && email.scrolled === 0, `the top of the email shows: ${JSON.stringify(email)}`);
      ok(email.seen >= least, `${email.seen} px of the email show, at least ${least}`);
      deepEqual(stops, ['Email width', 'Dark-mode checks', ...(width < 600 ? ['Open at 100%'] : []),
        'Email content preview', 'in the email', 'View HTML source', 'Load images']);
    });
  }
}
