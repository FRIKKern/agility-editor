// The region an email is drawn in is the email's Tab stop while it shows one, and it is ringed while focus is in it.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { contrast } from '../../test-support/look-tab.mjs';
import { openChrome } from './chrome-test.mjs';
import { inspectSection } from './mail-preview-view.js';
import { createMailFrame } from './mail-frame.js';
import { fitPreviews } from './preview-dock.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom');

const skip = !findChrome() && 'no Chrome found (set CHROME)';
const section = {
  id: 'news', type: 'section', layout: { mode: 'place' },
  blocks: [{ id: 'h', type: 'heading', heading: 'Trail news', level: 1 }, { id: 'p', type: 'paragraph', text: 'Hi.' }],
};

test('the email region is a Tab stop only while it shows an email, and ringed in the page\'s colours while focused',
  { skip, timeout: 60000 }, async (t) => {
    const { evaluate, send } = await openChrome(t, [], 600);
    // A headless page has no window focus: without this, focus() moves no ring, as it fires no focus event.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    // A dark page around an email region pinned light, as the Email panel pins it (ADR 0010).
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
    const html = inspectSection(section, undefined, section.blocks).html;
    assert.ok(html);
    const result = await evaluate(`(async () => {
      const { createMailFrame } = await import('/src/chrome/mail-frame.js');
      document.documentElement.dataset.skin = 'neutral';
      const region = Object.assign(document.createElement('div'), { role: 'region' });
      Object.assign(region.dataset, { skin: 'neutral', colorScheme: 'light' });
      region.setAttribute('aria-label', 'Email content preview');
      const after = Object.assign(document.createElement('div'), { tabIndex: 0, textContent: 'Next' });
      document.querySelector('main').append(region, after);
      const mail = createMailFrame(document, region);
      const view = { width: 600, label: 'Desktop email (600 px)', dark: false, images: false };
      const later = () => new Promise((done) => setTimeout(done, 50));
      const state = () => ({ stop: region.tabIndex, ring: getComputedStyle(region).outlineStyle,
        focused: document.activeElement === region, stage: !mail.stage.hidden });
      const seen = { mounted: mail.stage.parentElement === region };
      mail.show('', view);
      seen.empty = state();
      mail.show(${JSON.stringify(html)}, view);
      seen.shown = state();
      region.focus();
      seen.focused = (await later(), state());
      const page = getComputedStyle(document.documentElement).backgroundColor;
      const colors = [getComputedStyle(region).outlineColor, page];
      // A refused email while focus is on the region: no stop, and focus is not dropped.
      mail.show('<p>not a checked email</p>', view);
      seen.refused = (await later(), state());
      after.focus();
      seen.left = (await later(), state());
      return { seen, colors };
    })()`);
    const { seen: states, colors: [ring, page] } = result;
    assert.ok(contrast(ring, page) >= 3, `the ring ${ring} stands out on the dark page ${page}`);
    assert.deepEqual(states, {
      mounted: true,
      empty: { stop: -1, ring: 'none', focused: false, stage: false },
      shown: { stop: 0, ring: 'none', focused: false, stage: true },
      focused: { stop: 0, ring: 'solid', focused: true, stage: true },
      refused: { stop: -1, ring: 'solid', focused: true, stage: false },
      left: { stop: -1, ring: 'none', focused: false, stage: false },
    });
  });

// Pull request 575: one Tab on from the region, into the email's link, the region lost its fit to a box shorter
// than the email, stood at its full height around the link, and the box cut its ring at the top or the foot.
test('Tab from the region into the email\'s link keeps the region no taller than its box, its ring whole in it',
  { skip, timeout: 60000 }, async (t) => {
    const { evaluate, send } = await openChrome(t, [], 600);
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    const link = { id: 'a', type: 'action', label: 'Read the guide', href: 'https://example.test/' };
    const words = { id: 'p', type: 'paragraph', text: 'Trail news for the week. '.repeat(30) };
    const blocks = [section.blocks[0], words, link];
    const html = inspectSection({ ...section, blocks }, undefined, blocks).html;
    assert.ok(html?.includes('https://example.test/'));
    const tab = (type) => send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const fit = `(() => {
      const region = document.querySelector('[role=region]'), r = region.getBoundingClientRect();
      const box = region.parentElement.getBoundingClientRect();
      return { at: document.activeElement.localName, capped: !!region.style.maxHeight, ring: region.style.outlineStyle,
        whole: r.top - 4 >= box.top && r.bottom + 4 <= box.bottom };
    })()`;
    await evaluate(`(async () => {
      const { createMailFrame } = await import('/src/chrome/mail-frame.js');
      // A scroll box shorter than the email, with room for the ring as the dock's scroll padding gives it.
      const box = document.createElement('div');
      box.style.cssText = 'overflow-y: auto; height: 160px; padding: 8px';
      const region = Object.assign(document.createElement('div'), { role: 'region' });
      region.setAttribute('aria-label', 'Email content preview');
      box.append(region);
      document.querySelector('main').append(box);
      const mail = createMailFrame(document, region);
      const loaded = new Promise((done) => mail.frame.addEventListener('load', done, { once: true }));
      mail.show(${JSON.stringify(html)}, { width: 600, label: 'Desktop email (600 px)', dark: false, images: false });
      await loaded;
      region.focus();
      await new Promise((done) => setTimeout(done, 50));
    })()`);
    assert.deepEqual(await evaluate(fit), { at: 'div', capped: true, ring: 'solid', whole: true }, 'on the region');
    await tab('rawKeyDown');
    await tab('keyUp');
    await evaluate('new Promise((done) => setTimeout(done, 400))');
    assert.deepEqual(await evaluate(fit), { at: 'iframe', capped: true, ring: 'solid', whole: true }, 'on its link');
  });

// Main run 49336008159: focus took over 250 ms to reach the email. In jsdom, model a 1200 px region in a
// 176 px box and move focus by hand. Node's mock timers run zero-delay callbacks after later ones, so use a
// clock that preserves their order.
function boxed(/** @type {import('node:test').TestContext} */ t) {
  let now = 0, id = 0;
  /** @type {Map<number, [number, number, () => void]>} */
  const due = new Map();
  /** @param {() => void} run */
  const later = (run, ms = 0) => (due.set(++id, [now + ms, id, run]), id);
  t.mock.method(globalThis, 'setTimeout', later);
  t.mock.method(globalThis, 'clearTimeout', (/** @type {number} */ key) => due.delete(key));
  /** @param {number} ms */
  const tick = (ms) => {
    for (const end = now + ms; ;) {
      const next = [...due.values()].filter(([at]) => at <= end).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
      if (!next) return void (now = end);
      due.delete(next[1]);
      now = next[0];
      next[2]();
    }
  };
  const { window } = new JSDOM('<main></main>'), { document } = window;
  const box = Object.assign(document.createElement('div'), { style: 'overflow-y: auto' });
  const region = document.createElement('div');
  region.dataset.slot = 'agility-mail-content';
  box.append(region);
  document.querySelector('main').append(box);
  /** @type {Element} */
  let at = document.body;
  Object.defineProperty(document, 'activeElement', { get: () => at });
  Object.defineProperty(box, 'clientHeight', { value: 176 });
  Object.defineProperty(region, 'offsetHeight', { get: () => parseFloat(region.style.maxHeight) || 1200 });
  const { frame } = createMailFrame(document, region);
  t.after(() => window.close());
  /** @param {Element} to @param {EventTarget} hears @param {string} type */
  const dispatch = (to, hears, type) => {
    at = to;
    hears.dispatchEvent(new window.FocusEvent(type, { bubbles: type.startsWith('focus') }));
  };
  /** @param {Element} to @param {EventTarget} hears @param {string} type @param {number} [wait] */
  const move = (to, hears, type, wait = 0) => {
    dispatch(to, hears, type);
    tick(wait);
  };
  const seen = () => ({ maxHeight: region.style.maxHeight, overflowY: region.style.overflowY,
    ringed: region.style.outlineOffset === '2px' });
  return { document, window, box, region, frame, dispatch, move, seen, tick };
}
const FIT = { maxHeight: '160px', overflowY: 'auto', ringed: true };

test('focus that reaches the email after the 250 ms look fits the region to its box again, its ring with it', (t) => {
  const { document, window, region, frame, move, seen, tick } = boxed(t);
  move(region, region, 'focus');
  move(region, region, 'focusin');
  assert.deepEqual(seen(), FIT, 'on the region');
  move(document.body, region, 'focusout');
  assert.deepEqual(seen(), { ...FIT, ringed: false }, 'on the body for a moment: the fit stays, the ring goes');
  tick(300);
  assert.deepEqual(seen(), { maxHeight: '', overflowY: '', ringed: false }, 'still on the body at 250 ms');
  move(frame, window, 'blur');
  assert.deepEqual(seen(), FIT, 'in the email at last, as Shift+Tab also enters it without the region\'s focus');
});

test('a look that finds focus in the region cancels the pending one, which wipes no fit or ring later', (t) => {
  const { document, window, region, frame, move, seen } = boxed(t);
  move(region, region, 'focus');
  move(region, region, 'focusin');
  move(document.body, region, 'focusout', 100);
  move(frame, window, 'blur', 100);
  assert.deepEqual(seen(), FIT, 'in the email before the 250 ms look');
  // Out of the email again, a pass over the body opens a fresh 250 ms: the first look, due at 250 ms, must not run.
  move(document.body, window, 'focus', 100);
  assert.deepEqual(seen(), { ...FIT, ringed: false }, 'at 300 ms, the fit kept while focus passes');
  move(frame, window, 'blur', 1000);
  assert.deepEqual(seen(), FIT, 'back in the email, and long after');
});

// Main run 49367770124: the ring was present and its top visible, but the dock cut its bottom.
test('scrolling to a link inside the email leaves the ring whole when the dock observes focus first', async (t) => {
  const { document, window, box, region, frame, dispatch, move, seen, tick } = boxed(t);
  fitPreviews(box.parentElement, document.createElement('div'));
  let above = 264;
  box.getBoundingClientRect = () => new window.DOMRect(0, 0, 600, box.clientHeight);
  region.getBoundingClientRect = () => new window.DOMRect(0, above - box.scrollTop, 600, region.offsetHeight);
  frame.getBoundingClientRect = () => new window.DOMRect(0, above - box.scrollTop - region.scrollTop, 600, 1200);
  move(region, region, 'focus');
  move(region, region, 'focusin');
  assert.equal(box.scrollTop, 256);
  move(document.body, region, 'focusout');
  await Promise.resolve();

  // A panel update lets the dock record the focused iframe before Chrome scrolls the link into view.
  dispatch(frame, window, 'blur');
  box.append(document.createElement('p'));
  await Promise.resolve();
  region.scrollTop = 200;
  tick(0); // The window blur's look fits the region and the ring style triggers the dock observer again.
  await Promise.resolve();
  assert.deepEqual(seen(), FIT);
  assert.equal(box.scrollTop, 256, 'only the inside of the email scrolled');
  assert.ok(region.getBoundingClientRect().bottom + 4 <= box.clientHeight, 'the bottom of the ring is visible');

  above += 32;
  box.prepend(document.createElement('p'));
  await Promise.resolve();
  assert.equal(box.scrollTop, 288, 'the dock still compensates for content arriving above the email');
});
