// Headless Chrome re-entrancy regressions for <bp-agility> (4 deeper DOM/ShadowRoot/keydown/undo edge cases):
// 1. (a) 17-block blur chain replacing section on block 17, and (b) single blur inside a ShadowRoot.
// 2. Native focus redirect (a.focus() -> b.focus()) in capturing focusin keeps B selected/outlined for ArrowRight.
// 3. Capturing keydown replacing section + focusing B ignores detached keydown so B in s2 does not move.
// 4. (a) Nested blur-Undo emits no stale select([b]); (b) deferred Undo after focus(B) emits select([a]).

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

function makeMany(/** @type {number} */ n) {
  const blocks = [], places = {};
  for (let i = 1; i <= n; i++) {
    const id = `b${i}`;
    blocks.push({ type: 'heading', id, level: 2, label: `Block ${i}`, heading: `B${i}` });
    places[id] = { area: [i, 1, i + 1, 10] };
  }
  return {
    type: 'section', id: 's-many', _rev: '0', blocks,
    layout: { mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
      frames: { wide: { cols: 24, ref: true, places } }, relations: [] },
  };
}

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
    frames: { wide: { cols: 24, ref: true, places: { x: { area: [1, 1, 4, 12] }, b: { area: [4, 1, 8, 20] } } } },
    relations: [],
  },
};
const MANY_17 = makeMany(17);
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> deep re-entrancy & ShadowRoot edge cases in Chrome', { skip }, () => {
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
    if (tab) await tab.close();
    if (srv) await srv.close();
    if (!pid) return;
    try { process.kill(-pid, 'SIGTERM'); } catch { try { process.kill(pid, 'SIGTERM'); } catch { /* gone */ } }
    for (let i = 0; i < 50 && await chromeUp(port); i++) await new Promise((r) => setTimeout(r, 100));
    rmSync(profileDir(port), { recursive: true, force: true, maxRetries: 3 });
  });

  const mount = (/** @type {any} */ sec = S1, shadow = false) => tab.evaluate(`(async () => {
    const root = document.getElementById('mount');
    root.replaceChildren();
    let container = root;
    if (${JSON.stringify(shadow)}) {
      const host = document.createElement('div');
      root.append(host);
      container = host.attachShadow({ mode: 'open' });
    }
    const events = [], el = document.createElement('bp-agility');
    el.setAttribute('frame', 'wide');
    for (const n of ['select', 'ops', 'error']) {
      el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
    }
    window.__r3 = { el, events, container };
    container.append(el);
    el.section = ${JSON.stringify(sec)};
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  })()`);

  test('1a. 17-block blur chain replacing section on block 17 paints the new section', async () => {
    await mount(MANY_17, false);
    const res = await tab.evaluate(`(() => {
      const { el } = window.__r3;
      let blurs = 0;
      for (let i = 1; i <= 16; i++) {
        const cur = el.querySelector('[data-block-id="b' + i + '"]');
        const next = el.querySelector('[data-block-id="b' + (i + 1) + '"]');
        cur.addEventListener('blur', () => { blurs += 1; next.focus(); }, { once: true });
      }
      el.querySelector('[data-block-id="b17"]').addEventListener('blur', () => {
        blurs += 1;
        el.section = ${JSON.stringify(S2)};
      }, { once: true });
      el.focusBlock('b1');
      el.apply({ op: 'place', frame: 'wide', id: 'b1', area: [1, 2, 2, 11] });
      const ids = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => n.getAttribute('data-block-id'));
      return { blurs, sectionId: el.section.id, rev: el.rev, ids };
    })()`);

    assert.equal(res.blurs, 17);
    assert.equal(res.sectionId, 's2');
    assert.equal(res.rev, 's2-rev');
    assert.deepEqual(res.ids, ['x', 'b']);
  });

  test('1b. Blur-triggered section swap inside a ShadowRoot paints the new section', async () => {
    await mount(S1, true);
    const res = await tab.evaluate(`(() => {
      const { el } = window.__r3;
      let blurs = 0;
      el.focusBlock('a');
      el.querySelector('[data-block-id="a"]').addEventListener('blur', () => {
        blurs += 1;
        el.section = ${JSON.stringify(S2)};
      }, { once: true });
      el.apply({ op: 'place', frame: 'wide', id: 'a', area: [1, 3, 5, 11] });
      const ids = [...el.querySelectorAll('[data-slot="agility-block"]')].map((n) => n.getAttribute('data-block-id'));
      return { blurs, sectionId: el.section.id, rev: el.rev, ids };
    })()`);

    assert.equal(res.blurs, 1);
    assert.equal(res.sectionId, 's2');
    assert.equal(res.rev, 's2-rev');
    assert.deepEqual(res.ids, ['x', 'b']);
  });

  test('2. Capturing focusin redirecting a.focus() to b.focus() keeps B selected for ArrowRight', async () => {
    await mount(S1, false);
    await tab.click('[data-block-id="b"]');
    await tab.evaluate(`(() => {
      const { el } = window.__r3;
      const a = el.querySelector('[data-block-id="a"]');
      const b = el.querySelector('[data-block-id="b"]');
      el.addEventListener('focusin', (ev) => {
        if (ev.target === a) b.focus();
      }, { capture: true, once: true });
      a.focus();
    })()`);
    await tab.key('ArrowRight');

    const res = await tab.evaluate(`(() => {
      const { el } = window.__r3;
      return {
        activeId: document.activeElement?.getAttribute?.('data-block-id') ?? null,
        selected: el.selected,
        aSel: el.querySelector('[data-block-id="a"]').getAttribute('aria-selected'),
        bSel: el.querySelector('[data-block-id="b"]').getAttribute('aria-selected'),
        aArea: el.section.layout.frames.wide.places.a.area,
        bArea: el.section.layout.frames.wide.places.b.area,
      };
    })()`);

    assert.equal(res.activeId, 'b');
    assert.deepEqual(res.selected, ['b']);
    assert.equal(res.aSel, 'false');
    assert.equal(res.bSel, 'true');
    assert.deepEqual(res.aArea, [1, 2, 5, 10]);
    assert.deepEqual(res.bArea, [1, 13, 5, 21]);
  });

  test('3. Capturing keydown replacing section + focusing B ignores detached keydown', async () => {
    await mount(S1, false);
    await tab.click('[data-block-id="a"]');
    await tab.evaluate(`(() => {
      const { el } = window.__r3;
      el.addEventListener('keydown', () => {
        el.section = ${JSON.stringify(S2)};
        el.focusBlock('b');
      }, { capture: true, once: true });
    })()`);
    await tab.key('ArrowRight');

    const res = await tab.evaluate(`(() => {
      const { el, events } = window.__r3;
      return {
        sectionId: el.section.id,
        selected: el.selected,
        bArea: el.section.layout.frames.wide.places.b.area,
        ops: events.filter((e) => e.name === 'ops'),
      };
    })()`);

    assert.equal(res.sectionId, 's2');
    assert.deepEqual(res.selected, ['b']);
    assert.deepEqual(res.bArea, [4, 1, 8, 20]);
    assert.equal(res.ops.length, 0);
  });

  test('4a/4b. Nested blur-Undo emits no stale select([b]); deferred Undo after B emits select([a])', async () => {
    // 4a: Move A, Move B, focus A, call Undo with blur calling Undo again -> no stale select([b]).
    await mount(S1, false);
    await tab.click('[data-block-id="a"]');
    await tab.key('ArrowRight');
    await tab.click('[data-block-id="b"]');
    await tab.key('ArrowRight');
    await tab.click('[data-block-id="a"]');
    const resA = await tab.evaluate(`(() => {
      const { el, events } = window.__r3;
      events.length = 0;
      el.querySelector('[data-block-id="a"]').addEventListener('blur', () => { el.undo(); }, { once: true });
      el.undo();
      return {
        selected: el.selected,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
        aArea: el.section.layout.frames.wide.places.a.area,
        bArea: el.section.layout.frames.wide.places.b.area,
      };
    })()`);
    assert.deepEqual(resA.selected, ['a']);
    assert.deepEqual(resA.aArea, [1, 2, 5, 10]);
    assert.deepEqual(resA.bArea, [1, 12, 5, 20]);
    assert.equal(resA.selects.some((ids) => ids[0] === 'b'), false, 'must not emit stale select([b])');

    // 4b: Move A, start deferred Undo, focus B while pending, accept Undo -> must emit select([a]).
    await mount(S1, false);
    await tab.click('[data-block-id="a"]');
    await tab.key('ArrowRight');
    const resB = await tab.evaluate(`(async () => {
      const { el, events } = window.__r3;
      events.length = 0;
      let finish;
      el.accept = () => new Promise((r) => { finish = r; });
      el.undo();
      el.focusBlock('b');
      finish({ rev: '2' });
      await new Promise((r) => setTimeout(r, 20));
      return {
        selected: el.selected,
        selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
      };
    })()`);
    assert.deepEqual(resB.selected, ['a']);
    assert.deepEqual(resB.selects, [['b'], ['a']]);
  });
});
