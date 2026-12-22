// Choosing Email shows the top of the email itself, without scrolling, at 1440 × 900 and 390 × 844, light and dark.
// The preview's box is about a third of the window, so what stands above the email is only what changes how it is
// drawn: its width, dark mode, Load images and Open at 100%. Tab follows the eye through them, the email and its
// source, also at 959 and 960 px where one column becomes two, and each note stands next to its control. The
// diagnostics hold the measured pixels. Set AGILITY_DOCK_EVIDENCE to a folder to keep screenshots.
import { deepEqual, equal, ok } from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as pause } from 'node:timers/promises';
import { openEditor } from '../test-support/dev-editor-tab.mjs';
import { mailBodyIn, pointerClick } from '../test-support/mail-frame.mjs';
import { findChrome } from './lib/chrome.mjs';
import { EDITOR, PAINT, keyboard, waiter } from './lib/keyboard-journey.mjs';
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

// What has the focus, whether it is whole in the preview's box, and where it is drawn, scrolled content and all.
const STOP = `(() => {
  const el = document.activeElement, region = document.getElementById('mail-preview');
  if (!region.contains(el)) return { name: '' };
  const group = el.closest('[role=radiogroup]'), shown = group ?? el;
  const r = shown.getBoundingClientRect(), box = region.getBoundingClientRect(), y = region.scrollTop - box.top;
  const at = [r.left, r.top + y, r.right, r.bottom + y].map(Math.round);
  if (el.localName === 'iframe') return { name: 'in the email', whole: true, at };
  return { name: group?.getAttribute('aria-label') ?? el.closest('ui-button')?.getAttribute('aria-label')
    ?? el.getAttribute('aria-label') ?? el.textContent.trim(), at,
    whole: r.top >= box.top - 1 && r.bottom <= box.bottom + 1 && r.top >= 0 && r.bottom <= innerHeight };
})()`;

// What an author needs of a note: it is close to its control, under it or to its right (the gap in px), it is whole in
// the box, and nothing else stands in the gap between them.
const NOTES = `(() => {
  const box = document.getElementById('mail-preview').getBoundingClientRect();
  const parts = [...document.querySelectorAll(
    '#mail-preview :is([data-slot=button], [role=radio], p, h3, iframe)')];
  const far = (note, control) => {
    const n = document.querySelector('#mail-preview ' + note).getBoundingClientRect();
    const c = document.querySelector('#mail-preview ' + control).getBoundingClientRect();
    const under = n.top >= c.bottom, gap = under ? n.top - c.bottom : n.left - c.right;
    const [left, top, right, bottom] = under ? [Math.max(n.left, c.left), c.bottom, Math.min(n.right, c.right), n.top]
      : [c.right, Math.max(n.top, c.top), n.left, Math.min(n.bottom, c.bottom)];
    const between = parts.filter((part) => { const r = part.getBoundingClientRect();
      return part.checkVisibility() && r.width > 0 && r.left < right - 1 && r.right > left + 1 && r.top < bottom - 1
        && r.bottom > top + 1; }).map((part) => part.textContent.trim() || part.localName);
    return { gap: Math.round(gap), under, between, lined: right > left && bottom >= top, whole: n.height > 0 &&
      n.top >= box.top - 1 && n.bottom <= box.bottom + 1
        && n.left >= box.left && n.right <= box.right };
  };
  return { images: far('[data-slot=agility-mail-images] p', '[aria-label="Load images"] [data-slot=button]'),
    dark: far('[data-slot=agility-mail-dark-description]', '[data-slot=segmented-control][aria-label^=Dark]') };
})()`;
// The next save waits until the test lets it go.
const HOLD = `(() => { const send = window.fetch;
  window.fetch = async (path, init) => {
    if (init?.method !== 'PUT') return send(path, init);
    window.fetch = send;
    await new Promise((done) => { window.letGo = done; });
    return send(path, init);
  }; })()`;
const near = (/** @type {any} */ { gap, between, lined, whole }) => whole && lined && gap >= 0 && gap <= 16
  && !between.length;
const DARK = (/** @type {string} */ value) => `#mail-preview [aria-label="Dark-mode checks"] [value=${value}]`;

for (const [width, height, least, schemes] of /** @type {[number, number, number, ('light' | 'dark')[]][]} */ ([
  [1440, 900, 280, ['light', 'dark']], [390, 844, 90, ['light', 'dark']],
  [959, 900, 0, ['light']], [960, 900, 0, ['light']]])) {
  for (const scheme of schemes) {
    test(`Email's top shows, Tab follows the eye and notes stand by their controls, ${width} x ${height} ${scheme}`, {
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

      // While the page saves, and once it has, the email keeps its room.
      await evaluate(HOLD);
      ok(await evaluate(`${EDITOR}.apply({ op: 'patch-block', id: 'h1', set: { heading: 'Welcome in' } })`));
      await wait(`${EDITOR}.getAttribute('draft-saving') === 'save' && !!window.letGo`);
      await settle();
      const saving = await evaluate(LOOK('mail-preview', '[data-slot=agility-mail-stage]'));
      await shot('first-saving');
      await evaluate('window.letGo()');
      await wait(`!${EDITOR}.hasAttribute('draft-saving') && ${mailBodyIn()}.textContent.includes('Welcome in')`);
      await settle();
      const saved = await evaluate(LOOK('mail-preview', '[data-slot=agility-mail-stage]'));
      t.diagnostic(`${width} ${scheme} saving ${JSON.stringify(saving)}, saved ${JSON.stringify(saved)}`);

      const heading = await evaluate(`document.querySelector('[data-slot=agility-mail-sheet] h3').textContent`);

      // From the switch, by keyboard, to the end of the sheet.
      await evaluate(`document.querySelector('${SURFACE('email')}').focus()`);
      /** @type {{ name: string, whole: boolean, at: number[] }[]} */ const stops = [];
      for (let i = 0; i < 14 && stops.at(-1)?.name !== 'View HTML source'; i++) {
        await press('Tab');
        await settle();
        const stop = await evaluate(STOP);
        if (stop.name) stops.push(stop);
        if (stop.name === 'Load images') await shot('first-pictures');
      }
      t.diagnostic(`${width} ${scheme} Tab ${stops.map(({ name, at }) => `${name} ${at}`).join(' > ')}`);
      // Each stop is under the one before, or to its right: never back up. A link is inside the email's own region.
      const back = stops.filter(({ name, at }, i) => i && name !== 'in the email'
        && at[1] < stops[i - 1].at[3] - 1 && at[0] < stops[i - 1].at[2] - 1).map(({ name }) => name);

      // The picture button by keyboard and by mouse, and dark mode's note, each with its words beside it.
      await evaluate(`document.getElementById('mail-preview').scrollTop = 0`);
      await evaluate(`document.querySelector('${IMAGES}').focus()`);
      await press('Enter');
      const pressed = () => evaluate(`document.querySelector('${IMAGES}').getAttribute('aria-pressed')`);
      equal(await pressed(), 'true', 'Enter on Load images loads them');
      ok((await evaluate(`document.querySelector('[data-slot=agility-mail-images] p').textContent`))
        .startsWith('Loaded images'), 'the note follows');
      await settle();
      await pointerClick(tab, IMAGES);
      equal(await pressed(), 'false', 'a press turns them off');
      await pointerClick(tab, DARK('on'));
      await settle();
      const notes = await evaluate(NOTES);
      const dark = await evaluate(LOOK('mail-preview', '[data-slot=agility-mail-stage]'));
      t.diagnostic(`${width} ${scheme} notes ${JSON.stringify(notes)}, dark on: ${JSON.stringify(dark)}`);
      await shot('first-dark-on');

      equal(heading, 'Desktop preview (600 px)');
      ok(near(notes.images) && near(notes.dark), JSON.stringify(notes));
      deepEqual(stops.filter(({ whole }) => !whole), [], 'every stop is whole in the box');
      deepEqual(back, [], 'Tab never goes back up');
      ok(email.topInView && email.scrolled === 0, `the top of the email shows: ${JSON.stringify(email)}`);
      ok(saving.topInView && saving.seen >= least, `while the page saves: ${JSON.stringify(saving)}`);
      deepEqual(saved, email, 'after a save, as before it');
      ok(dark.topInView, `with dark mode on too: ${JSON.stringify(dark)}`);
      ok(email.seen >= least, `${email.seen} px of the email show, at least ${least}`);
      const scaled = stops.some(({ name }) => name === 'Open at 100%');
      equal(scaled, await evaluate(`!!document.querySelector('#mail-preview iframe').style.transform`));
      deepEqual(stops.map(({ name }) => name), ['Email width', 'Dark-mode checks', 'Load images',
        ...(scaled ? ['Open at 100%'] : []), 'Email content preview', 'in the email', 'View HTML source']);
    });
  }
}
