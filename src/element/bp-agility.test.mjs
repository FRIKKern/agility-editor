// Headless Chrome tests for <bp-agility>: rendering, pointer & Tab focus selection (J02), outline, ArrowRight +
// Seam 4 { ops, rev } acceptance, ui-button Undo, Space lift/drop/readonly abort, ui-segmented-control frame switch,
// wide-only implied compact frame, attributes.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';
import { takeBlock } from '../../test-support/grip.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;

const SECTION = {
  type: 'section', id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16], z: 1 },
        img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] } } },
      compact: { cols: 8, pin: { by: 'owner', reason: 'figure first on phones' },
        places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
};
const WIDE_ONLY = { ...SECTION, layout: { ...SECTION.layout, frames: { wide: SECTION.layout.frames.wide } } };
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> in headless Chrome', { skip }, () => {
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

  const mount = (
    /** @type {Record<string, any>} */ attrs = { frame: 'wide', skin: 'neutral', scheme: 'light', contract: '0.1' },
    /** @type {any} */ sec = SECTION,
  ) =>
    tab.evaluate(`(async () => {
      const root = document.getElementById('mount');
      root.replaceChildren();
      const events = [], el = document.createElement('bp-agility');
      for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) {
        if (v === true) el.setAttribute(k, ''); else if (v !== false && v != null) el.setAttribute(k, String(v));
      }
      for (const n of ['ready', 'select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
      }
      window.__agility = { el, events };
      root.append(el);
      el.section = ${JSON.stringify(sec)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return events;
    })()`);

  const snap = () => tab.evaluate(`(() => {
    const { el, events } = window.__agility;
    const q = (s) => el.querySelector(s);
    const blocks = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => {
      const cs = getComputedStyle(n);
      return {
        id: n.getAttribute('data-block-id'), role: n.getAttribute('role'), label: n.getAttribute('aria-label'),
        area: n.getAttribute('data-area'), gridRow: n.style.gridRow, gridColumn: n.style.gridColumn,
        selected: n.getAttribute('aria-selected'), dataSelected: n.hasAttribute('data-selected'),
        grabbed: n.getAttribute('aria-grabbed'), line: cs.border, shadow: cs.boxShadow,
      };
    });
    const wide = q('ui-segmented-control-item[value="wide"]');
    const compact = q('ui-segmented-control-item[value="compact"]');
    const undo = q('ui-button [data-slot="button"]');
    const canvas = q('[data-slot="agility-canvas"]');
    return {
      blocks, events, rev: el.rev, frame: el.getAttribute('frame'), skin: el.getAttribute('data-skin'),
      scheme: el.getAttribute('data-color-scheme'), dataReadonly: el.hasAttribute('data-readonly'),
      canvasFrame: canvas.getAttribute('data-frame'), cols: canvas.getAttribute('data-cols'),
      wideChecked: wide.hasAttribute('data-checked'), compactChecked: compact.hasAttribute('data-checked'),
      compactDisabled: compact.hasAttribute('data-disabled'), undoDisabled: undo.hasAttribute('data-disabled'),
      undoRole: undo.getAttribute('role'), undoText: undo.textContent,
      modelWide: el.section.layout.frames.wide.places.h1.area,
      modelCompact: el.section.layout.frames.compact?.places?.h1?.area ?? null,
      modelImg: el.section.layout.frames.wide.places.img.area,
    };
  })()`);

  test('renders two blocks in reading order, emits ready, and initializes BarkUI chrome', async () => {
    assert.deepEqual(await mount(), [{ name: 'ready', detail: { contract: '0.1' } }]);
    const s = await snap();
    assert.equal(s.skin, 'neutral');
    assert.equal(s.scheme, 'light');
    assert.equal(s.cols, '24');
    assert.equal(s.wideChecked, true);
    assert.equal(s.compactChecked, false);
    assert.equal(s.undoDisabled, true);
    assert.equal(s.undoRole, 'button');
    assert.equal(s.undoText, 'Undo');
    assert.deepEqual(s.blocks.map(({ id, role, label, area, gridRow, gridColumn, selected }) =>
      ({ id, role, label, area, gridRow, gridColumn, selected })), [
      { id: 'h1', role: 'group', label: 'Heading: Hero', area: '1,2,5,16', gridRow: '1 / 5', gridColumn: '2 / 16',
        selected: 'false' },
      { id: 'img', role: 'group', label: 'Image: Figure', area: '1,14,12,25', gridRow: '1 / 12', gridColumn: '14 / 25',
        selected: 'false' },
    ]);
  });

  test('press selects with one thin line, ArrowRight emits { ops, rev }, Undo reverses it', async () => {
    await mount();
    await takeBlock(tab, '[data-block-id="h1"]');
    const s1 = await snap();
    assert.deepEqual(s1.events.filter((e) => e.name === 'select'), [{ name: 'select', detail: { ids: ['h1'] } }]);
    assert.equal(s1.blocks[0].selected, 'true');
    assert.equal(s1.blocks[0].dataSelected, true);
    assert.match(s1.blocks[0].line, /^1px solid rgb\(/);
    assert.equal(s1.blocks[0].shadow, 'none');

    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    const s2 = await snap();
    assert.equal(s2.blocks[0].area, '1,3,5,17');
    assert.equal(s2.undoDisabled, false);
    assert.deepEqual(s2.events.filter((e) => e.name === 'ops'), [{ name: 'ops',
      detail: { ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17], ifRev: '0' }],
        rev: '1' } }]);

    await tab.click('ui-button [data-slot="button"]');
    const s3 = await snap();
    assert.equal(s3.blocks[0].area, '1,2,5,16');
    assert.equal(s3.undoDisabled, true);
    assert.equal(s3.rev, '2');
    assert.equal(s3.events.filter((e) => e.name === 'ops')[1].detail.rev, '2');
  });

  test('J02: Tab and arrow focus select the focused block so Space and Alt+arrows act on it immediately', async () => {
    await mount();
    await tab.key('Tab');
    await tab.key('Tab');
    const s1 = await snap();
    assert.equal(s1.blocks[0].selected, 'true');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    assert.deepEqual((await snap()).modelWide, [1, 3, 5, 17]);

    await tab.key('ArrowDown');
    const s2 = await snap();
    assert.equal(s2.blocks[0].selected, 'false');
    assert.equal(s2.blocks[1].selected, 'true');
    await tab.key('ArrowLeft', 'ArrowLeft', ALT_BIT);
    const s3 = await snap();
    assert.deepEqual(s3.modelWide, [1, 3, 5, 17]);
    assert.deepEqual(s3.modelImg, [1, 13, 12, 24]);
  });

  test('Space lift/drop is one undo step, and enabling readonly aborts a lift cleanly', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="h1"]');
    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    assert.equal((await snap()).blocks[0].grabbed, 'true');
    assert.equal((await snap()).events.filter((e) => e.name === 'ops').length, 0);

    await tab.key(' ', 'Space');
    const dropped = await snap();
    assert.equal(dropped.blocks[0].grabbed, null);
    assert.equal(dropped.blocks[0].area, '1,4,5,18');
    await tab.click('ui-button [data-slot="button"]');
    assert.deepEqual((await snap()).modelWide, [1, 2, 5, 16]);

    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    const applied = await tab.evaluate(`(() => {
      const { el } = window.__agility;
      el.setAttribute('readonly', '');
      el.setAttribute('skin', 'ember');
      el.setAttribute('scheme', 'dark');
      return el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
    })()`);
    const aborted = await snap();
    assert.equal(applied, false);
    assert.equal(aborted.blocks[0].grabbed, null);
    assert.equal(aborted.dataReadonly, true);
    assert.equal(aborted.skin, 'ember');
    assert.equal(aborted.scheme, 'dark');
    assert.deepEqual(aborted.modelWide, [1, 2, 5, 16]);
    assert.equal(aborted.events.filter((e) => e.name === 'ops').length, 2);
    assert.equal(aborted.events.filter((e) => e.name === 'error')[0].detail.code, 'readonly');
    assert.equal(aborted.undoDisabled, true);
  });

  test('Seam 4 async acceptance defers bp-agility:ops until accepted with server rev', async () => {
    await mount();
    await tab.chooseBlock('[data-block-id="h1"]');
    await tab.evaluate(`window.__agility.el.accept = () => new Promise((r) => { window.__resolveAccept = r; })`);
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    assert.equal((await snap()).events.filter((e) => e.name === 'ops').length, 0);
    await tab.evaluate(`window.__resolveAccept({ rev: 'srv-9' })`);
    const s = await snap();
    assert.equal(s.rev, 'srv-9');
    assert.deepEqual(s.events.filter((e) => e.name === 'ops'), [{ name: 'ops',
      detail: { ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17], ifRev: '0' }],
        rev: 'srv-9' } }]);
  });

  test('frame switch sets compact with data-checked; wide-only edits the compact frame wide implies', async () => {
    await mount();
    await tab.click('ui-segmented-control-item[value="compact"]');
    const c = await snap();
    assert.equal(c.frame, 'compact');
    assert.equal(c.cols, '8');
    assert.equal(c.wideChecked, false);
    assert.equal(c.compactChecked, true);
    assert.equal(c.blocks[0].area, '6,1,9,9');
    assert.equal(c.events.filter((e) => e.name === 'ops').length, 0);

    await mount({ frame: 'wide', skin: 'fjord', scheme: 'dark', contract: '0.1' }, WIDE_ONLY);
    assert.equal((await snap()).compactDisabled, false);
    await tab.click('ui-segmented-control-item[value="compact"]');
    await tab.chooseBlock('[data-block-id="h1"]');
    const d = await snap();
    assert.deepEqual([d.canvasFrame, d.cols, d.compactChecked, d.modelCompact], ['compact', '8', true, null]);
    await tab.key('ArrowDown', 'ArrowDown', ALT_BIT);
    const w = await snap();
    assert.deepEqual([d, w].map(({ blocks }) => blocks.map(({ area }) => area).join(' ')),
      ['1,1,5,9 5,1,16,9', '2,1,6,9 5,1,16,9']);
    assert.deepEqual([w.modelCompact, w.modelWide], [[2, 1, 6, 9], [1, 2, 5, 16]]);
  });
});
