// Headless Chrome re-entrancy regressions for <bp-agility> (outbox select staleness & post-dropLift focus):
// 1. Nested blur-Undo + outer bp-agility:ops calling focusBlock('c') must drop stale queued select(['a']).
// 2. Tabbing away from a lifted block when bp-agility:ops calls focusBlock('c') keeps C focused/selected for arrows.
// 3. Clicking another block while lifted when bp-agility:ops calls focusBlock('c') keeps C focused/selected.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;

const S3 = {
  type: 'section', id: 's3', _rev: '0',
  blocks: [
    { type: 'heading', id: 'a', level: 1, label: 'Block A', heading: 'Alpha' },
    { type: 'figure', id: 'b', label: 'Block B', caption: 'Beta' },
    { type: 'figure', id: 'c', label: 'Block C', caption: 'Gamma' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 24, ref: true,
        places: {
          a: { area: [1, 2, 4, 8] },
          b: { area: [1, 10, 4, 16] },
          c: { area: [5, 2, 8, 8] },
        },
      },
    },
    relations: [],
  },
};

const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> outbox select & post-dropLift focus regressions in Chrome', { skip }, () => {
  /** @type {number} */ let port;
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>> | null} */ let tab = null;

  before(async (t) => {
    port = await freePort();
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port, { signal: t.signal });
    srv = await startServer();
    tab = await openTab(port);
    await tab.send('Page.enable');
    await tab.send('Page.bringToFront');
    await tab.send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Page.navigate', { url: srv.url });
    await tab.evaluate(`new Promise((res, rej) => {
      const end = Date.now() + 15000;
      const poll = () => {
        if (customElements.get('bp-agility') && customElements.get('ui-button')
          && customElements.get('ui-segmented-control')) return res(true);
        if (Date.now() > end) return rej(new Error('custom elements did not upgrade'));
        setTimeout(poll, 30);
      };
      poll();
    })`);
  });

  after(async () => {
    try {
      try { await tab?.close(); } finally { await srv?.close(); }
    } finally {
      await stopOwnedChrome(port, pid);
    }
  });

  const mount = () => tab.evaluate(`(async () => {
    const root = document.getElementById('mount');
    root.replaceChildren();
    const events = [], el = document.createElement('bp-agility');
    el.setAttribute('frame', 'wide');
    for (const n of ['select', 'ops', 'error']) {
      el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
    }
    window.__r4 = { el, events };
    root.append(el);
    el.section = ${JSON.stringify(S3)};
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);

  test('1. Nested blur-Undo drops stale queued select([a]) after outer ops focuses C', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="a"]');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    await tab.click('[data-block-id="b"]');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

    const res = await tab.evaluate(`(() => {
      const { el, events } = window.__r4;
      events.length = 0;
      el.querySelector('[data-block-id="b"]').addEventListener('blur', () => { el.undo(); }, { once: true });
      el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
      el.undo();
      return {
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        selected: el.selected,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        opsCount: events.filter((e) => e.name === 'ops').length,
        aArea: el.section.layout.frames.wide.places.a.area,
        bArea: el.section.layout.frames.wide.places.b.area,
      };
    })()`);

    assert.equal(res.activeId, 'c');
    assert.deepEqual(res.selected, ['c']);
    assert.deepEqual(res.selects, [['c']], 'stale queued select([a]) must not fire after select([c])');
    assert.equal(res.opsCount, 2, 'both accepted Undo op batches must still be emitted');
    assert.deepEqual(res.aArea, [1, 2, 4, 8]);
    assert.deepEqual(res.bArea, [1, 10, 4, 16]);
  });

  test('2. Tab after lift keeps C focused/selected when bp-agility:ops calls focusBlock(c)', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="a"]');
    await tab.key(' ');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    await tab.evaluate(`(() => {
      const { el, events } = window.__r4;
      events.length = 0;
      el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
    })()`);
    await tab.key('Tab');

    const afterTab = await tab.evaluate(`(() => {
      const { el, events } = window.__r4;
      return {
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        selected: el.selected,
        aSel: el.querySelector('[data-block-id="a"]').getAttribute('aria-selected'),
        bSel: el.querySelector('[data-block-id="b"]').getAttribute('aria-selected'),
        cSel: el.querySelector('[data-block-id="c"]').getAttribute('aria-selected'),
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        aArea: el.section.layout.frames.wide.places.a.area,
      };
    })()`);

    assert.equal(afterTab.activeId, 'c');
    assert.deepEqual(afterTab.selected, ['c']);
    assert.equal(afterTab.aSel, 'false');
    assert.equal(afterTab.bSel, 'false');
    assert.equal(afterTab.cSel, 'true');
    assert.deepEqual(afterTab.selects, [['c']]);
    assert.deepEqual(afterTab.aArea, [1, 3, 4, 9]);

    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    const afterArrow = await tab.evaluate(`(() => {
      const { el } = window.__r4;
      return {
        bArea: el.section.layout.frames.wide.places.b.area,
        cArea: el.section.layout.frames.wide.places.c.area,
      };
    })()`);

    assert.deepEqual(afterArrow.bArea, [1, 10, 4, 16]);
    assert.deepEqual(afterArrow.cArea, [4, 3, 7, 9]);
  });

  test('3. Clicking B while lifted keeps C focused/selected when bp-agility:ops calls focusBlock(c)', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="a"]');
    await tab.key(' ');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    await tab.evaluate(`(() => {
      const { el, events } = window.__r4;
      events.length = 0;
      el.addEventListener('bp-agility:ops', () => { el.focusBlock('c'); }, { once: true });
    })()`);
    await tab.click('[data-block-id="b"]');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

    const res = await tab.evaluate(`(() => {
      const { el, events } = window.__r4;
      return {
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        selected: el.selected,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        bArea: el.section.layout.frames.wide.places.b.area,
        cArea: el.section.layout.frames.wide.places.c.area,
      };
    })()`);

    assert.equal(res.activeId, 'c');
    assert.deepEqual(res.selected, ['c']);
    assert.deepEqual(res.selects, [['c']]);
    assert.deepEqual(res.bArea, [1, 10, 4, 16]);
    assert.deepEqual(res.cArea, [4, 3, 7, 9]);
  });
});
