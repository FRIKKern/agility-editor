// Headless Chrome edge-case regression tests for <bp-agility>:
// 1. Tabbing away while lifted drops through acceptance; Tab leaves the canvas, one Tab stop, and Hero stays selected.
// 2. Stale async acceptance/rejection after swapping el.section does not overwrite the new section.
// 3. Mutating an op object passed to apply() while acceptance is pending cannot alter the applied/emitted area.
// 4. Document/dataset-bound elements require an acceptor instead of fabricating a server revision.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromeUp, findChrome, startChrome, stopOwnedChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

/** CDP's Alt bit: Alt+arrows move a block, plain arrows move focus between blocks. */
const ALT_BIT = 1;

const S1 = {
  type: 'section', id: 's1', _rev: 'server-original',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } },
      compact: { cols: 8, places: { img: { area: [1, 1, 6, 9] }, h1: { area: [6, 1, 9, 9] } } },
    },
    relations: [],
  },
};
const S2 = { ...S1, id: 's2', _rev: 's2-rev' };
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

describe('<bp-agility> edge regressions in headless Chrome', { skip }, () => {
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

  const mount = (/** @type {Record<string, any>} */ attrs = { frame: 'wide' }, /** @type {any} */ sec = S1) =>
    tab.evaluate(`(async () => {
      const root = document.getElementById('mount');
      root.replaceChildren();
      const events = [], el = document.createElement('bp-agility');
      for (const [k, v] of Object.entries(${JSON.stringify(attrs)})) el.setAttribute(k, String(v));
      for (const n of ['ready', 'select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
      }
      window.__edge = { el, events };
      root.append(el);
      el.section = ${JSON.stringify(sec)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);

  test('Tab away while lifted drops through acceptance and leaves the canvas', async () => {
    await mount({ frame: 'wide' }, { ...S1, _rev: '0' });
    await tab.key('Tab');
    await tab.key('Tab');
    await tab.key(' ', 'Space');
    await tab.key('ArrowRight');
    await tab.key('Tab');

    const res = await tab.evaluate(`(() => {
      const { el, events } = window.__edge;
      const hero = el.querySelector('[data-block-id="h1"]');
      const fig = el.querySelector('[data-block-id="img"]');
      return {
        activeId: document.activeElement?.getAttribute('data-block-id') ?? null,
        inCanvas: el.querySelector('[data-slot="agility-canvas"]').contains(document.activeElement),
        heroGrabbed: hero.getAttribute('aria-grabbed'),
        heroSelected: hero.getAttribute('aria-selected'),
        figSelected: fig.getAttribute('aria-selected'),
        heroArea: el.section.layout.frames.wide.places.h1.area,
        rev: el.rev,
        ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
      };
    })()`);

    assert.equal(res.activeId, null);
    assert.equal(res.inCanvas, false);
    assert.equal(res.heroGrabbed, null);
    assert.equal(res.heroSelected, 'true');
    assert.equal(res.figSelected, 'false');
    assert.deepEqual(res.heroArea, [1, 3, 5, 17]);
    assert.equal(res.rev, '1');
    assert.equal(res.ops.length, 1);
    assert.deepEqual(res.ops[0].ops[0].area, [1, 3, 5, 17]);
    assert.equal(res.ops[0].rev, '1');
  });

  test('stale async response after assigning el.section = s2 does not overwrite s2', async () => {
    await mount();
    const res = await tab.evaluate(`(async () => {
      const { el, events } = window.__edge;
      let finishAccept;
      el.accept = () => new Promise((r) => { finishAccept = r; });
      el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      el.section = ${JSON.stringify(S2)};
      finishAccept({ rev: 'stale-s1-rev' });
      await new Promise((r) => setTimeout(r, 20));
      let failAccept;
      el.accept = () => new Promise((_, rej) => { failAccept = rej; });
      el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      el.section = ${JSON.stringify(S1)};
      failAccept(new Error('late reject'));
      await new Promise((r) => setTimeout(r, 20));
      return {
        sectionId: el.section.id,
        rev: el.rev,
        heroArea: el.section.layout.frames.wide.places.h1.area,
        ops: events.filter((e) => e.name === 'ops'),
        errors: events.filter((e) => e.name === 'error'),
      };
    })()`);

    assert.equal(res.sectionId, 's1');
    assert.equal(res.rev, 'server-original');
    assert.deepEqual(res.heroArea, [1, 2, 5, 16]);
    assert.equal(res.ops.length, 0);
    assert.equal(res.errors.length, 0);
  });

  test('mutating an apply() op while acceptance is pending cannot alter rendered or emitted area', async () => {
    await mount();
    const res = await tab.evaluate(`(async () => {
      const { el, events } = window.__edge;
      let finish;
      el.accept = () => new Promise((r) => { finish = r; });
      const op = { op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] };
      el.apply(op);
      op.area[1] = 4;
      op.area[3] = 18;
      finish({ rev: 'srv-accepted' });
      await new Promise((r) => setTimeout(r, 20));
      return {
        domArea: el.querySelector('[data-block-id="h1"]').getAttribute('data-area'),
        modelArea: el.section.layout.frames.wide.places.h1.area,
        emitted: events.filter((e) => e.name === 'ops')[0]?.detail,
      };
    })()`);

    assert.equal(res.domArea, '1,3,5,17');
    assert.deepEqual(res.modelArea, [1, 3, 5, 17]);
    assert.deepEqual(res.emitted.ops[0].area, [1, 3, 5, 17]);
    assert.equal(res.emitted.rev, 'srv-accepted');
  });

  test('doc-id + dataset without acceptor refuses instead of fabricating server rev', async () => {
    await mount({ 'doc-id': 'page-home', dataset: 'production', frame: 'wide' }, S1);
    await tab.click('[data-block-id="h1"]');
    await tab.key('Escape');
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);

    const beforeAcceptor = await tab.evaluate(`(() => {
      const { el, events } = window.__edge;
      return {
        rev: el.rev,
        area: el.section.layout.frames.wide.places.h1.area,
        ops: events.filter((e) => e.name === 'ops'),
        errors: events.filter((e) => e.name === 'error').map((e) => e.detail),
      };
    })()`);

    assert.equal(beforeAcceptor.rev, 'server-original');
    assert.deepEqual(beforeAcceptor.area, [1, 2, 5, 16]);
    assert.equal(beforeAcceptor.ops.length, 0);
    assert.equal(beforeAcceptor.errors.length, 1);
    assert.equal(beforeAcceptor.errors[0].code, 'no-acceptor');

    await tab.evaluate(`window.__edge.el.accept = async () => ({ rev: 'server-2' })`);
    await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
    const afterAcceptor = await tab.evaluate(`(async () => {
      await new Promise((r) => setTimeout(r, 20));
      const { el, events } = window.__edge;
      return { rev: el.rev, area: el.section.layout.frames.wide.places.h1.area,
        ops: events.filter((e) => e.name === 'ops').map((e) => e.detail) };
    })()`);

    assert.equal(afterAcceptor.rev, 'server-2');
    assert.deepEqual(afterAcceptor.area, [1, 3, 5, 17]);
    assert.equal(afterAcceptor.ops.length, 1);
    assert.equal(afterAcceptor.ops[0].rev, 'server-2');
    assert.equal(afterAcceptor.ops[0].ops[0].ifRev, 'server-original');
  });

  test('re-entrant section swap in focusin during async accept emits no s1/s2-rev ops batch', async () => {
    await mount();
    await tab.click('[data-block-id="h1"]');
    const res = await tab.evaluate(`(async () => {
      const { el, events } = window.__edge;
      let finish;
      el.accept = () => new Promise((r) => { finish = r; });
      el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
      el.addEventListener('focusin', () => { el.section = ${JSON.stringify(S2)}; }, { once: true });
      finish({ rev: 's1-accepted' });
      await new Promise((r) => setTimeout(r, 20));
      return {
        sectionId: el.section.id, rev: el.rev,
        ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
      };
    })()`);

    assert.equal(res.sectionId, 's2');
    assert.equal(res.rev, 's2-rev');
    assert.equal(res.ops.length, 0);
  });

  test('re-entrant section swap in bp-agility:select during async undo/redo emits no stale ops', async () => {
    for (const mode of ['undo', 'redo']) {
      await mount({ frame: 'wide' }, { ...S1, _rev: '0' });
      await tab.click('[data-block-id="h1"]');
      await tab.key('Escape');
      await tab.key('ArrowRight', 'ArrowRight', ALT_BIT);
      if (mode === 'redo') await tab.evaluate(`window.__edge.el.undo()`);
      await tab.click('[data-block-id="img"]');

      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__edge;
        events.length = 0;
        let finish;
        el.accept = () => new Promise((r) => { finish = r; });
        el.addEventListener('bp-agility:select', () => { el.section = ${JSON.stringify(S2)}; }, { once: true });
        el[${JSON.stringify(mode)}]();
        finish({ rev: 's1-${mode}-rev' });
        await new Promise((r) => setTimeout(r, 20));
        return {
          sectionId: el.section.id, rev: el.rev,
          ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
        };
      })()`);

      assert.equal(res.sectionId, 's2', mode);
      assert.equal(res.rev, 's2-rev', mode);
      assert.equal(res.ops.length, 0, `${mode} must not emit stale s1/s2-rev ops`);
    }
  });
});
