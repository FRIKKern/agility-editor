// In headless Chrome, on the page the judge embeds <bp-agility> in, with no width picker and no `frame`: the editor
// starts in the layout that fits (Compact on a 390 px phone, with nothing spilling out of its box; Wide at 1440 px),
// follows a resize across 768 px, and holds a Screen size the author picks with the keyboard, focus ring shown.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { createM1Page } from '../model/m1-page.js';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';
const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1440, height: 900 };

const STATE = `(() => {
  const el = document.querySelector('bp-agility');
  const canvas = el.querySelector('[data-slot="agility-canvas"]');
  const active = document.activeElement;
  const css = getComputedStyle(active);
  return {
    frame: el.frame, attr: el.getAttribute('frame'), drawn: canvas.dataset.frame,
    checked: [...el.querySelectorAll('ui-segmented-control-item[data-checked]')].map((n) => n.getAttribute('value')),
    spilled: [...canvas.querySelectorAll('[data-slot="agility-block"]')]
      .filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.dataset.blockId),
    pageScrolls: document.documentElement.scrollWidth > innerWidth,
    focus: active.closest('ui-segmented-control')?.getAttribute('aria-label') ?? null,
    ring: active.matches(':focus-visible') && css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0,
  };
})()`;

describe('an embedded <bp-agility> starts in the layout that fits', { skip }, () => {
  /** @type {number} */ let port;
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>>} */ let tab;

  before(async (t) => {
    port = await freePort();
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port, { signal: t.signal });
    srv = await startServer();
    tab = await openTab(port);
    await tab.send('Page.enable');
  });

  after(async () => {
    try {
      try { await tab?.close(); } finally { await srv?.close(); }
    } finally {
      await stopOwnedChrome(port, pid);
    }
  });

  /** @param {{ width: number, height: number }} size */
  const resize = (size) => tab.send('Emulation.setDeviceMetricsOverride',
    { ...size, deviceScaleFactor: 1, mobile: false });
  const state = () => tab.evaluate(STATE);
  /** Wait for the frame a resize leads to: the element follows it on its next ResizeObserver turn. */
  const settle = async (/** @type {string} */ frame) => {
    for (let i = 0; i < 50 && (await state()).drawn !== frame; i++) {
      await tab.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
    }
    return state();
  };
  /** @param {{ width: number, height: number }} size @param {'light' | 'dark'} scheme */
  async function open(size, scheme) {
    await resize(size);
    await tab.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
    await tab.send('Page.navigate', { url: srv?.url });
    await tab.evaluate(`(async () => {
      await Promise.all(['bp-agility', 'ui-segmented-control'].map((tag) => customElements.whenDefined(tag)));
      const el = document.createElement('bp-agility');
      el.section = ${JSON.stringify(createM1Page())};
      document.querySelector('main').replaceChildren(el);
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    return state();
  }

  for (const scheme of /** @type {const} */ (['light', 'dark'])) {
    test(`a 390 px phone starts in Compact with nothing spilling, and follows a resize (${scheme})`, async () => {
      const start = await open(PHONE, scheme);
      const shown = [start.frame, start.drawn, start.checked, start.attr];
      assert.deepEqual(shown, ['compact', 'compact', ['compact'], null]);
      assert.deepEqual(start.spilled, []);
      assert.equal(start.pageScrolls, false);
      await resize(DESKTOP);
      const wide = await settle('wide');
      assert.deepEqual([wide.frame, wide.drawn, wide.checked, wide.attr], ['wide', 'wide', ['wide'], null]);
      await resize(PHONE);
      assert.deepEqual((await settle('compact')).checked, ['compact']);
    });

    test(`a 1440 px screen starts in Wide; an author's keyboard pick holds through resizes (${scheme})`, async () => {
      const start = await open(DESKTOP, scheme);
      assert.deepEqual([start.frame, start.drawn, start.checked, start.attr], ['wide', 'wide', ['wide'], null]);
      await tab.key('Tab');
      const focused = await state();
      assert.equal(focused.focus, 'Screen size');
      assert.equal(focused.ring, true, 'Screen size shows a focus ring');
      await tab.key('ArrowRight');
      const picked = await state();
      assert.deepEqual([picked.frame, picked.drawn, picked.attr, picked.ring], ['compact', 'compact', 'compact', true]);
      await resize(PHONE);
      await settle('compact');
      await resize(DESKTOP);
      await settle('wide');
      const held = await state();
      assert.deepEqual([held.frame, held.drawn, held.checked], ['compact', 'compact', ['compact']]);
    });
  }
});
