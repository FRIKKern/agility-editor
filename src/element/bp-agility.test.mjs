// Real headless Chrome tests for <bp-agility>: rendering, pointer selection with BarkUI's knit outline,
// ArrowRight place op, ui-button Undo, Space lift/drop/cancel, ui-segmented-control frame switch, and readonly.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { openTab, startServer } from './chrome-harness.mjs';

const SECTION = {
  type: 'section',
  id: 's1',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place',
    grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: {
        cols: 24,
        ref: true,
        places: {
          h1: { area: [1, 2, 5, 16], z: 1 },
          img: { area: [1, 14, 12, 25], z: 0, focal: [0.4, 0.3] },
        },
      },
      compact: {
        cols: 8,
        pin: { by: 'owner', reason: 'figure first on phones' },
        places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } },
      },
    },
    relations: [{ rel: 'lead', block: 'h1' }],
  },
};

const chrome = findChrome();
const skip = chrome ? false : 'no Chrome found (set CHROME to a Chrome binary): the CI job with Chrome runs these';

describe('<bp-agility> in headless Chrome', { skip }, () => {
  const port = 9900 + (process.pid % 600);
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>> | null} */ let tab = null;

  before(async () => {
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port);
    srv = await startServer();
    tab = await openTab(port);
    await tab.send('Page.enable');
    await tab.send('Emulation.setDeviceMetricsOverride',
      { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await tab.send('Page.navigate', { url: srv.url });
    await tab.evaluate(`new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const poll = () => {
        if (customElements.get('bp-agility')
          && customElements.get('ui-button')
          && customElements.get('ui-segmented-control')) return resolve(true);
        if (Date.now() > deadline) return reject(new Error('custom elements did not upgrade'));
        setTimeout(poll, 30);
      };
      poll();
    })`);
  });

  after(async () => {
    if (tab) await tab.close();
    if (srv) await srv.close();
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

  async function mount(attrs = { frame: 'wide', skin: 'neutral', scheme: 'light', contract: '0.1' }) {
    return tab.evaluate(`(async () => {
      const mount = document.getElementById('mount');
      mount.replaceChildren();
      const events = [];
      const el = document.createElement('bp-agility');
      for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) {
        if (v === true) el.setAttribute(k, '');
        else if (v !== false && v != null) el.setAttribute(k, String(v));
      }
      for (const name of ['ready', 'select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + name, (e) => events.push({ name, detail: e.detail }));
      }
      window.__agility = { el, events };
      mount.append(el);
      el.section = ${JSON.stringify(SECTION)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return events;
    })()`);
  }

  const snapshot = () => tab.evaluate(`(() => {
    const { el, events } = window.__agility;
    const blocks = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => {
      const cs = getComputedStyle(n);
      return {
        id: n.getAttribute('data-block-id'),
        role: n.getAttribute('role'),
        label: n.getAttribute('aria-label'),
        area: n.getAttribute('data-area'),
        gridRow: n.style.gridRow,
        gridColumn: n.style.gridColumn,
        selected: n.getAttribute('aria-selected'),
        dataSelected: n.hasAttribute('data-selected'),
        grabbed: n.getAttribute('aria-grabbed'),
        clipPath: cs.clipPath,
        boxShadow: cs.boxShadow,
      };
    });
    const wide = el.querySelector('ui-segmented-control-item[value="wide"]');
    const compact = el.querySelector('ui-segmented-control-item[value="compact"]');
    const undoSlot = el.querySelector('ui-button [data-slot="button"]');
    return {
      blocks,
      events,
      frame: el.getAttribute('frame'),
      skin: el.getAttribute('data-skin'),
      scheme: el.getAttribute('data-color-scheme'),
      dataReadonly: el.hasAttribute('data-readonly'),
      cols: el.querySelector('[data-slot="agility-canvas"]').getAttribute('data-cols'),
      wideChecked: wide.hasAttribute('data-checked'),
      compactChecked: compact.hasAttribute('data-checked'),
      undoDisabled: undoSlot.hasAttribute('data-disabled'),
      undoRole: undoSlot.getAttribute('role'),
      undoText: undoSlot.textContent,
      modelWide: el.section.layout.frames.wide.places.h1.area,
    };
  })()`);

  test('renders two blocks in reading order, emits ready, and initializes BarkUI chrome', async () => {
    const ready = await mount();
    assert.deepEqual(ready, [{ name: 'ready', detail: { contract: '0.1' } }]);

    const s = await snapshot();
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
      { id: 'h1', role: 'group', label: 'Hero', area: '1,2,5,16', gridRow: '1 / 5', gridColumn: '2 / 16',
        selected: 'false' },
      { id: 'img', role: 'group', label: 'Figure', area: '1,14,12,25', gridRow: '1 / 12', gridColumn: '14 / 25',
        selected: 'false' },
    ]);
  });

  test('press selects with BarkUI knit outline, ArrowRight emits place op, Undo reverses it', async () => {
    await mount();
    await tab.click('[data-block-id="h1"]');

    const s1 = await snapshot();
    assert.deepEqual(s1.events.filter((e) => e.name === 'select'), [{ name: 'select', detail: { ids: ['h1'] } }]);
    assert.equal(s1.blocks[0].selected, 'true');
    assert.equal(s1.blocks[0].dataSelected, true);
    assert.match(s1.blocks[0].clipPath, /^polygon\(/, `expected BarkUI knit clip-path, got ${s1.blocks[0].clipPath}`);
    assert.notEqual(s1.blocks[0].boxShadow, 'none', 'expected BarkUI knit inset ring');

    await tab.key('ArrowRight');
    const s2 = await snapshot();
    assert.equal(s2.blocks[0].area, '1,3,5,17');
    assert.equal(s2.blocks[0].gridColumn, '3 / 17');
    assert.deepEqual(s2.modelWide, [1, 3, 5, 17]);
    assert.equal(s2.undoDisabled, false);
    assert.deepEqual(s2.events.filter((e) => e.name === 'ops'), [{
      name: 'ops',
      detail: { ops: [{ op: 'place', section: 's1', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] }] },
    }]);

    await tab.click('ui-button [data-slot="button"]');
    const s3 = await snapshot();
    assert.equal(s3.blocks[0].area, '1,2,5,16');
    assert.deepEqual(s3.modelWide, [1, 2, 5, 16]);
    assert.equal(s3.undoDisabled, true);
    const ops = s3.events.filter((e) => e.name === 'ops');
    assert.equal(ops.length, 2);
    assert.deepEqual(ops[1].detail.ops[0].area, [1, 2, 5, 16]);
  });

  test('Space lift + arrows + Space drop is one undo step, and Escape cancels', async () => {
    await mount();
    await tab.click('[data-block-id="h1"]');
    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    await tab.key('ArrowRight');

    const lifted = await snapshot();
    assert.equal(lifted.blocks[0].grabbed, 'true');
    assert.equal(lifted.events.filter((e) => e.name === 'ops').length, 0);

    await tab.key(' ', 'Space');
    const dropped = await snapshot();
    assert.equal(dropped.blocks[0].grabbed, null);
    assert.equal(dropped.blocks[0].area, '1,4,5,18');
    assert.equal(dropped.events.filter((e) => e.name === 'ops').length, 1);

    await tab.click('ui-button [data-slot="button"]');
    assert.deepEqual((await snapshot()).modelWide, [1, 2, 5, 16]);

    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    await tab.key('Escape');
    const canceled = await snapshot();
    assert.deepEqual(canceled.modelWide, [1, 2, 5, 16]);
    assert.equal(canceled.events.filter((e) => e.name === 'ops').length, 2);
  });

  test('clicking ui-segmented-control switches to compact with data-checked and writes no ops', async () => {
    await mount();
    await tab.click('ui-segmented-control-item[value="compact"]');

    const s = await snapshot();
    assert.equal(s.frame, 'compact');
    assert.equal(s.cols, '8');
    assert.equal(s.wideChecked, false);
    assert.equal(s.compactChecked, true);
    assert.equal(s.blocks[0].area, '6,1,9,9');
    assert.equal(s.blocks[1].area, '1,1,6,9');
    assert.equal(s.events.filter((e) => e.name === 'ops').length, 0);
    assert.equal(s.undoDisabled, true);
  });

  test('readonly blocks edits and attributes reflect skin, scheme and frame', async () => {
    await mount({ frame: 'wide', skin: 'fjord', scheme: 'dark', contract: '0.1', readonly: true });
    await tab.click('[data-block-id="h1"]');
    await tab.key('ArrowRight');

    const applied = await tab.evaluate(`(() => {
      const { el } = window.__agility;
      const ok = el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      el.setAttribute('frame', 'compact');
      el.setAttribute('skin', 'ember');
      el.setAttribute('scheme', 'light');
      return ok;
    })()`);
    const s = await snapshot();
    assert.equal(applied, false);
    assert.deepEqual(s.modelWide, [1, 2, 5, 16]);
    assert.equal(s.dataReadonly, true);
    assert.equal(s.skin, 'ember');
    assert.equal(s.scheme, 'light');
    assert.equal(s.cols, '8');
    assert.equal(s.compactChecked, true);
    assert.equal(s.events.filter((e) => e.name === 'ops').length, 0);
    const errors = s.events.filter((e) => e.name === 'error');
    assert.equal(errors.length, 1);
    assert.equal(errors[0].detail.code, 'readonly');
  });
});
