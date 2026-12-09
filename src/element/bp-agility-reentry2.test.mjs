// Headless Chrome re-entrancy regressions for <bp-agility> (6 DOM/focus/selection/rebinding scenarios):
// 1. A blur->focus(B)->blur(new section) chain never lets the outer repaint erase the new canvas.
// 2. Blur calling focusBlock(B) or capturing focus redirecting to B keeps focus, selection and outline in sync.
// 3. A nested synchronous apply() started from A's blur listener preserves keyboard focus on A.
// 4. Undo focus redirect never emits stale selection, and rejected deferred Undo keeps user's new selection.
// 5. Capturing pointerdown replacing section + focusing B never lets bubbling clear B's selection.
// 6. Changing doc-id while a deferred apply() is pending invalidates the old document's settlement.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

const S1 = {
  type: 'section', id: 's1', _rev: '0',
  blocks: [
    { type: 'heading', id: 'a', level: 1, label: 'Block A', heading: 'Alpha' },
    { type: 'figure', id: 'b', label: 'Block B', caption: 'Beta' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { a: { area: [1, 2, 5, 10] }, b: { area: [1, 12, 5, 20] } } } },
    relations: [],
  },
};
const S2 = {
  type: 'section', id: 's2', _rev: 's2-rev',
  blocks: [
    { type: 'heading', id: 'x', level: 1, label: 'Block X', heading: 'Xray' },
    { type: 'figure', id: 'b', label: 'Block B2', caption: 'Beta 2' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { x: { area: [1, 1, 4, 12] }, b: { area: [4, 1, 8, 24] } } } },
    relations: [],
  },
};
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

const STATE = `(() => {
  const { el, events } = window.__r2;
  const canvas = el.querySelector('[data-slot="agility-canvas"]');
  const blocks = [...canvas.querySelectorAll('[data-slot="agility-block"]')].map((n) => ({
    id: n.getAttribute('data-block-id'),
    selected: n.getAttribute('aria-selected'),
    dataSelected: n.hasAttribute('data-selected'),
  }));
  return {
    sectionId: el.section?.id ?? null, rev: el.rev, selected: el.selected,
    activeTag: document.activeElement?.tagName ?? null,
    activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
    blockIds: blocks.map((b) => b.id), blocks,
    places: el.section?.layout.frames.wide.places ?? null,
    selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
    ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
  };
})()`;

describe('<bp-agility> focus/render/rebinding re-entrancy in Chrome', { skip }, () => {
  /** @type {number} */ let port;
  /** @type {number | null} */ let pid = null;
  /** @type {Awaited<ReturnType<typeof startServer>> | null} */ let srv = null;
  /** @type {Awaited<ReturnType<typeof openTab>> | null} */ let tab = null;

  before(async () => {
    port = await freePort();
    if (await chromeUp(port)) throw new Error(`port ${port} already has a Chrome`);
    pid = await startChrome(port);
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
    if (tab) await tab.close();
    if (srv) await srv.close();
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

  const mount = async (/** @type {Record<string, string>} */ attrs = { frame: 'wide' }) => {
    await tab.evaluate(`(async () => {
      const root = document.getElementById('mount');
      root.replaceChildren();
      const events = [], el = document.createElement('bp-agility');
      for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) el.setAttribute(k, v);
      for (const n of ['select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
      }
      window.__r2 = { el, events };
      root.append(el);
      el.section = ${JSON.stringify(S1)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    await tab.click('[data-block-id="a"]');
  };

  test('1. A blur -> focus B -> B blur assigns s2 does not leave an empty canvas', async () => {
    await mount();
    const res = await tab.evaluate(`(() => {
      const { el } = window.__r2;
      const a = el.querySelector('[data-block-id="a"]');
      const b = el.querySelector('[data-block-id="b"]');
      a.addEventListener('blur', () => { b.focus(); }, { once: true });
      b.addEventListener('blur', () => { el.section = ${JSON.stringify(S2)}; }, { once: true });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      return ${STATE};
    })()`);

    assert.equal(res.sectionId, 's2');
    assert.equal(res.rev, 's2-rev');
    assert.deepEqual(res.blockIds, ['x', 'b']);
  });

  test('2. Blur focusBlock(B) and capturing focus redirect to B keep outline, selection and focus synced', async () => {
    await mount();
    const resA = await tab.evaluate(`(() => {
      const { el } = window.__r2;
      const a = el.querySelector('[data-block-id="a"]');
      a.addEventListener('blur', () => { el.focusBlock('b'); }, { once: true });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      return ${STATE};
    })()`);
    assert.deepEqual(resA.selected, ['b']);
    assert.equal(resA.activeId, 'b');
    assert.deepEqual(resA.blocks.map((x) => [x.id, x.selected, x.dataSelected]),
      [['a', 'false', false], ['b', 'true', true]]);

    await mount();
    await tab.evaluate(`(() => {
      const { el } = window.__r2;
      el.addEventListener('focus', (ev) => {
        if (ev.target?.getAttribute?.('data-block-id') === 'a') {
          el.querySelector('[data-block-id="b"]')?.focus();
        }
      }, { capture: true, once: true });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
    })()`);
    await tab.key('ArrowRight');
    const resB = await tab.evaluate(STATE);
    assert.equal(resB.activeId, 'b');
    assert.deepEqual(resB.selected, ['b']);
    assert.deepEqual(resB.blocks.map((x) => [x.id, x.selected, x.dataSelected]),
      [['a', 'false', false], ['b', 'true', true]]);
    assert.deepEqual(resB.places.a.area, [1, 3, 5, 11]);
    assert.deepEqual(resB.places.b.area, [1, 13, 5, 21]);
  });

  test('3. Nested synchronous apply() started from A blur preserves keyboard focus on A', async () => {
    await mount();
    const res = await tab.evaluate(`(() => {
      const { el, events } = window.__r2;
      events.length = 0;
      const a = el.querySelector('[data-block-id="a"]');
      a.addEventListener('blur', () => {
        el.apply({ op: 'place', frame: 'wide', id: 'b', area: [1, 13, 5, 21] });
      }, { once: true });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      return ${STATE};
    })()`);

    assert.equal(res.activeId, 'a');
    assert.deepEqual(res.ops.map((o) => [o.ops[0].id, o.rev]), [['a', '1'], ['b', '2']]);
  });

  test('4. Undo focusin redirect emits no stale select, and rejected deferred Undo keeps new selection', async () => {
    await mount();
    await tab.key('ArrowRight');
    await tab.click('[data-block-id="b"]');
    const resA = await tab.evaluate(`(() => {
      const { el, events } = window.__r2;
      events.length = 0;
      el.addEventListener('focusin', () => { el.focusBlock('b'); }, { once: true });
      el.undo();
      return ${STATE};
    })()`);
    assert.deepEqual(resA.selected, ['b']);
    assert.deepEqual(resA.selects.at(-1), ['b']);
    assert.equal(resA.selects.some((ids) => ids[0] === 'a'), false, 'must not emit stale select([a])');

    await mount();
    await tab.key('ArrowRight');
    const resB = await tab.evaluate(`(async () => {
      const { el, events } = window.__r2;
      events.length = 0;
      let fail;
      el.accept = () => new Promise((_, rej) => { fail = rej; });
      el.undo();
      el.focusBlock('b');
      fail(new Error('conflict'));
      await new Promise((r) => setTimeout(r, 20));
      return ${STATE};
    })()`);
    assert.deepEqual(resB.selected, ['b']);
    assert.equal(resB.activeId, 'b');
    assert.deepEqual(resB.blocks.map((x) => [x.id, x.selected]), [['a', 'false'], ['b', 'true']]);
  });

  test('5. Capturing pointerdown swapping section + focusing B never lets bubbling clear selection', async () => {
    await mount();
    await tab.evaluate(`(() => {
      const { el, events } = window.__r2;
      events.length = 0;
      el.addEventListener('pointerdown', () => {
        el.section = ${JSON.stringify(S2)};
        el.focusBlock('b');
      }, { capture: true, once: true });
    })()`);
    await tab.click('[data-block-id="a"]');
    const res = await tab.evaluate(STATE);
    assert.equal(res.sectionId, 's2');
    assert.deepEqual(res.selected, ['b']);
    assert.equal(res.activeId, 'b');
    assert.equal(res.selects.some((ids) => ids.length === 0), false, 'detached pointerdown must not clear selection');
  });

  test('6. Changing doc-id while deferred apply() is pending invalidates the old doc settlement', async () => {
    await mount({ frame: 'wide', 'doc-id': 'old-doc', dataset: 'production' });
    const res = await tab.evaluate(`(async () => {
      const { el, events } = window.__r2;
      events.length = 0;
      let finish;
      el.accept = () => new Promise((r) => { finish = r; });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      el.setAttribute('doc-id', 'new-doc');
      finish({ rev: 'old-doc-rev-1' });
      await new Promise((r) => setTimeout(r, 20));
      return { docId: el.docId, ...${STATE} };
    })()`);

    assert.equal(res.docId, 'new-doc');
    assert.equal(res.rev, '0');
    assert.deepEqual(res.places.a.area, [1, 2, 5, 10]);
    assert.equal(res.ops.length, 0);
  });
});
