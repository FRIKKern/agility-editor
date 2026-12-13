// The region an email is drawn in is the email's Tab stop while it shows one, and it is ringed while focus is in it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findChrome } from '../../scripts/lib/chrome.mjs';
import { contrast } from '../../test-support/look-tab.mjs';
import { openChrome } from './chrome-test.mjs';
import { inspectSection } from './mail-preview-view.js';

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
