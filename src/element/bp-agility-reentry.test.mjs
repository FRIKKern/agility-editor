// Headless Chrome re-entrancy regressions for <bp-agility>:
// 1. A focusout listener that assigns a new section during a deferred settlement leaves the canvas on that section.
// 2. A capturing focusin listener that assigns a new section never lets a detached block be selected or emitted.
// 3. A nested deferred apply() started during focus restoration keeps its pending token across apply/undo/redo.
// 4. Readonly turned on by a bp-agility:ops listener while dropLift() commits stops the outer apply()/undo().

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { chromeUp, findChrome, profileDir, startChrome } from '../../scripts/lib/chrome.mjs';
import { freePort, openTab, startServer } from './chrome-harness.mjs';

const S1 = {
  type: 'section', id: 's1', _rev: '0',
  blocks: [
    { type: 'heading', id: 'h1', level: 1, label: 'Hero', heading: 'Welcome' },
    { type: 'figure', id: 'img', label: 'Figure', caption: 'Spring overview' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: { wide: { cols: 24, ref: true, places: { h1: { area: [1, 2, 5, 16] }, img: { area: [1, 14, 12, 25] } } } },
    relations: [],
  },
};
const ALT = {
  type: 'section', id: 's-alt', _rev: 'alt-rev',
  blocks: [
    { type: 'heading', id: 'alt-a', level: 2, label: 'Alt A', heading: 'Alt A' },
    { type: 'figure', id: 'alt-b', label: 'Alt B', caption: 'Alt B' },
  ],
  layout: {
    mode: 'place', grid: { row: 'token:row.m', gap: 'token:gap.m' },
    frames: {
      wide: { cols: 24, ref: true, places: { 'alt-a': { area: [1, 1, 4, 13] }, 'alt-b': { area: [4, 1, 8, 25] } } },
    },
    relations: [],
  },
};
const skip = findChrome() ? false : 'no Chrome found (set CHROME): the CI job with Chrome runs these';

// Snapshot of the element as seen by a host: section, rev, painted block ids, focus, selections and ops.
const STATE = `(() => {
  const { el, events } = window.__re;
  const canvas = el.querySelector('[data-slot="agility-canvas"]');
  return {
    sectionId: el.section?.id ?? null, rev: el.rev, selected: el.selected, readOnly: el.readOnly,
    blockIds: [...canvas.querySelectorAll('[data-slot="agility-block"]')].map((n) => n.getAttribute('data-block-id')),
    places: el.section?.layout.frames.wide.places ?? null,
    selects: events.filter((e) => e.name === 'select').map((e) => e.detail.ids),
    ops: events.filter((e) => e.name === 'ops').map((e) => e.detail),
    errors: events.filter((e) => e.name === 'error').map((e) => e.detail.code),
  };
})()`;
const wait = 'await new Promise((r) => setTimeout(r, 20));';

describe('<bp-agility> re-entrancy in headless Chrome', { skip }, () => {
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

  /** Mounts a fresh element on S1 and focuses Hero with a real click. */
  const mount = async () => {
    await tab.evaluate(`(async () => {
      const root = document.getElementById('mount');
      root.replaceChildren();
      const events = [], el = document.createElement('bp-agility');
      el.setAttribute('frame', 'wide');
      for (const n of ['select', 'ops', 'error']) {
        el.addEventListener('bp-agility:' + n, (e) => events.push({ name: n, detail: e.detail }));
      }
      window.__re = { el, events };
      root.append(el);
      el.section = ${JSON.stringify(S1)};
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    })()`);
    await tab.click('[data-block-id="h1"]');
  };

  /** Starts a deferred apply, installs `listener` on the element, settles it and returns the host-visible state. */
  const swapDuringSettle = (/** @type {string} */ type, /** @type {string} */ opts) => tab.evaluate(`(async () => {
    const { el, events } = window.__re;
    let finish, fired = 0;
    el.accept = () => new Promise((r) => { finish = r; });
    el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 3, 5, 17] });
    events.length = 0;
    el.addEventListener(${JSON.stringify(type)}, () => { fired += 1; el.section = ${JSON.stringify(ALT)}; }, ${opts});
    finish({ rev: 's1-accepted' });
    ${wait}
    return { fired, ...${STATE} };
  })()`);

  test('focusout listener swapping el.section during deferred settlement leaves the canvas on it', async () => {
    await mount();
    const res = await swapDuringSettle('focusout', '{ once: true }');
    assert.equal(res.fired, 1, 'the focusout listener must run during settlement');
    assert.equal(res.sectionId, 's-alt');
    assert.equal(res.rev, 'alt-rev');
    assert.deepEqual(res.blockIds, ['alt-a', 'alt-b'], 'canvas must paint the current el.section, not stale s1');
    assert.equal(res.ops.length, 0);
  });

  test('capturing focusin swap during render focus restoration never selects a detached s1 block', async () => {
    await mount();
    const res = await swapDuringSettle('focusin', '{ capture: true, once: true }');
    assert.equal(res.fired, 1, 'the capturing focusin listener must run during settlement');
    assert.equal(res.sectionId, 's-alt');
    assert.deepEqual(res.blockIds, ['alt-a', 'alt-b']);
    assert.deepEqual(res.selected, []);
    const altIds = new Set(ALT.blocks.map((b) => b.id));
    for (const id of res.selects.flat()) {
      assert.ok(altIds.has(id), `bp-agility:select emitted ${id}, absent from s-alt`);
    }
    assert.equal(res.ops.length, 0);
  });

  test('nested deferred apply started in focus restoration keeps pending across apply/undo/redo', async () => {
    for (const mode of ['apply', 'undo', 'redo']) {
      await mount();
      if (mode !== 'apply') await tab.key('ArrowRight');
      if (mode === 'redo') await tab.evaluate('window.__re.el.undo()');
      const outer = mode === 'apply' ? `el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 4, 5, 18] })`
        : `el.${mode}()`;
      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__re;
        events.length = 0;
        el.accept = null;
        let finish, nested = null;
        el.addEventListener('focusin', () => {
          el.accept = () => new Promise((r) => { finish = r; });
          nested = el.apply({ op: 'place', frame: 'wide', id: 'img', area: [1, 13, 12, 24] });
        }, { once: true });
        const outer = ${outer};
        const third = el.apply({ op: 'place', frame: 'wide', id: 'h1', area: [1, 5, 5, 19] });
        const revBefore = el.rev;
        finish({ rev: 'nested-accepted' });
        ${wait}
        return { outer, nested, third, revBefore, ...${STATE} };
      })()`);

      assert.equal(res.outer, true, mode);
      assert.equal(res.nested, true, `${mode}: nested apply starts after the outer settled`);
      assert.equal(res.third, false, `${mode}: a third apply must not run while the nested one is pending`);
      assert.equal(res.rev, 'nested-accepted', mode);
      assert.equal(res.ops.length, 2, mode);
      assert.equal(res.ops[1].ops[0].ifRev, res.revBefore, `${mode}: nested request is fenced on the outer rev`);
      assert.deepEqual(res.places.img.area, [1, 13, 12, 24], mode);
    }
  });

  test('readonly set by a bp-agility:ops listener during dropLift stops the outer apply/undo', async () => {
    for (const mode of ['apply', 'undo']) {
      await mount();
      await tab.key('ArrowRight');
      await tab.key(' ', 'Space');
      await tab.key('ArrowRight');
      const call = mode === 'apply' ? `el.apply({ op: 'place', frame: 'wide', id: 'img', area: [1, 13, 12, 24] })`
        : 'el.undo()';
      const res = await tab.evaluate(`(async () => {
        const { el, events } = window.__re;
        events.length = 0;
        el.addEventListener('bp-agility:ops', () => { el.readOnly = true; }, { once: true });
        const result = ${call};
        ${wait}
        return { result, ...${STATE} };
      })()`);

      assert.equal(res.result, false, `${mode} must refuse once readonly`);
      assert.equal(res.readOnly, true, mode);
      assert.equal(res.ops.length, 1, `${mode}: only the lift drop commits`);
      assert.equal(res.rev, '2', mode);
      assert.deepEqual(res.places.h1.area, [1, 4, 5, 18], mode);
      assert.deepEqual(res.places.img.area, [1, 14, 12, 25], mode);
      assert.deepEqual(res.errors, mode === 'apply' ? ['readonly'] : [], mode);
    }
  });
});
